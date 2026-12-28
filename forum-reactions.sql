-- Run once in the Supabase SQL editor (after forum-games.sql and the support SQL).
alter table public.game_rooms add column if not exists turn_started_at timestamptz not null default now(), add column if not exists grace_ms int not null default 0;
create or replace function public.ylz_turn_reset() returns trigger language plpgsql as $$
begin
  if new.status = 'active' and (old.status <> 'active' or new.turn <> old.turn or new.move_count <> old.move_count) then
    new.turn_started_at := now(); new.grace_ms := 0;
  end if;
  return new;
end $$;
drop trigger if exists ylz_turn_reset on public.game_rooms;
create trigger ylz_turn_reset before update on public.game_rooms for each row execute function public.ylz_turn_reset();

create or replace function public.turn_clock(p_room bigint, p_ping int) returns int language plpgsql security definer set search_path = public as $$
declare r public.game_rooms; secs int;
begin
  select * into r from game_rooms where id = p_room for update;
  if not found or r.status <> 'active' or exists (select 1 from react_flags where key = 'timer' and not enabled) then return null; end if;
  if auth.uid() = (case r.turn when 1 then r.player1_id else r.player2_id end) then
    r.grace_ms := greatest(r.grace_ms, least(greatest(p_ping, 0) * 5, 15000));
    update game_rooms set grace_ms = r.grace_ms where id = p_room;
  end if;
  secs := ceil((case r.game_key when 'chess' then 180 else 60 end) + r.grace_ms / 1000.0 - extract(epoch from now() - r.turn_started_at));
  if secs <= 0 and auth.uid() in (r.player1_id, r.player2_id) then
    update game_rooms set status = 'finished', winner = 3 - r.turn, last_move = 'Time ran out', updated_at = now() where id = p_room;
  end if;
  return greatest(secs, 0);
end $$;

create table if not exists public.react_flags (key text primary key, enabled boolean not null default true);
insert into public.react_flags (key) values ('clap'), ('trumpet'), ('sigh'), ('walk'), ('queue'), ('timer') on conflict do nothing;
alter table public.react_flags enable row level security;
drop policy if exists react_read on public.react_flags;
create policy react_read on public.react_flags for select to authenticated using (true);
drop policy if exists react_write on public.react_flags;
create policy react_write on public.react_flags for update to authenticated using (public.is_support_manager()) with check (public.is_support_manager());

create or replace function public.create_game_room(p_game_key text, p_board_state jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_active int;
  v_emoji text;
  v_room public.game_rooms;
begin
  if v_uid is null then
    raise exception 'not logged in';
  end if;

  if p_game_key not in (
    'oware', 'ayoayo', 'bao', 'morabaraba', 'shisima',
    'tsoro', 'achi', 'seega', 'dara', 'fanorona', 'yote',
    'chess', 'checkers'
  ) then
    raise exception 'unsupported game';
  end if;

  if p_board_state is null then
    raise exception 'missing initial board state';
  end if;

  -- Serialize room creation to strictly enforce the 5-instance ceiling
  perform pg_advisory_xact_lock(7842105);
  perform public.cleanup_stale_game_rooms();

  select count(*) into v_active
  from public.game_rooms
  where status in ('waiting', 'active')
    and game_key = p_game_key;

  if v_active >= 15 then
    return jsonb_build_object(
      'ok', false,
      'reason', 'max_instances',
      'game_key', p_game_key,
      'active_count', v_active
    );
  end if;

  select emoji_combo into v_emoji
  from public.profiles
  where id = v_uid;

  insert into public.game_rooms (
    game_key, player1_id, player1_emoji, status, turn, move_count, board_state
  ) values (
    p_game_key, v_uid, v_emoji, 'waiting', 1, 0, p_board_state
  )
  returning * into v_room;

  return jsonb_build_object(
    'ok', true,
    'active_count', v_active + 1,
    'room', row_to_json(v_room)
  );
end $$;

-- Join an open waiting table as Player 2
create or replace function public.join_game_room(p_room_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_emoji text;
  v_room public.game_rooms;
begin
  if v_uid is null then
    raise exception 'not logged in';
  end if;

  select * into v_room
  from public.game_rooms
  where id = p_room_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_room.player1_id = v_uid or v_room.player2_id = v_uid then
    return jsonb_build_object('ok', true, 'room', row_to_json(v_room));
  end if;

  if v_room.status <> 'waiting' or v_room.player2_id is not null then
    return jsonb_build_object('ok', false, 'reason', 'already_full');
  end if;

  select emoji_combo into v_emoji
  from public.profiles
  where id = v_uid;

  update public.game_rooms
     set player2_id = v_uid,
         player2_emoji = v_emoji,
         status = 'active',
         last_move = 'Player 2 joined — game started',
         updated_at = now()
   where id = p_room_id
   returning * into v_room;

  return jsonb_build_object('ok', true, 'room', row_to_json(v_room));
end $$;

-- Submit a turn (enforces active state, player turn ownership, and move sequence)
create or replace function public.submit_game_move(
  p_room_id bigint,
  p_expected_move int,
  p_next_state jsonb,
  p_next_turn smallint,
  p_winner smallint default null,
  p_last_move text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.game_rooms;
  v_next_status text;
begin
  if v_uid is null then
    raise exception 'not logged in';
  end if;

  select * into v_room
  from public.game_rooms
  where id = p_room_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_room.status <> 'active' then
    return jsonb_build_object('ok', false, 'reason', 'not_active');
  end if;

  if not ((v_room.turn = 1 and v_room.player1_id = v_uid) or (v_room.turn = 2 and v_room.player2_id = v_uid)) then
    return jsonb_build_object('ok', false, 'reason', 'not_your_turn');
  end if;

  if v_room.move_count <> p_expected_move then
    return jsonb_build_object('ok', false, 'reason', 'stale_move', 'room', row_to_json(v_room));
  end if;

  if p_next_turn not in (1, 2) then
    raise exception 'invalid turn';
  end if;

  if p_winner is not null and p_winner not in (0, 1, 2) then
    raise exception 'invalid winner';
  end if;

  v_next_status := case when p_winner is not null then 'finished' else 'active' end;

  update public.game_rooms
     set board_state = p_next_state,
         turn = p_next_turn,
         move_count = v_room.move_count + 1,
         winner = p_winner,
         status = v_next_status,
         last_move = left(coalesce(p_last_move, ''), 120),
         updated_at = now()
   where id = p_room_id
   returning * into v_room;

  return jsonb_build_object('ok', true, 'room', row_to_json(v_room));
end $$;

-- Leave / resign / close a waiting or active table to free up a slot
create or replace function public.leave_game_room(p_room_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_room public.game_rooms;
begin
  if v_uid is null then
    raise exception 'not logged in';
  end if;

  select * into v_room
  from public.game_rooms
  where id = p_room_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if v_room.player1_id <> v_uid and coalesce(v_room.player2_id, v_uid) <> v_uid then
    raise exception 'only seated players can close or resign';
  end if;

  if v_room.status = 'waiting' and v_room.player1_id = v_uid then
    update public.game_rooms
       set status = 'abandoned',
           last_move = 'Host closed table',
           updated_at = now()
     where id = p_room_id
     returning * into v_room;
  elsif v_room.status = 'active' then
    update public.game_rooms
       set status = 'finished',
           winner = case when v_room.player1_id = v_uid then 2 else 1 end,
           last_move = case when v_room.player1_id = v_uid then 'Player 1 resigned' else 'Player 2 resigned' end,
           updated_at = now()
     where id = p_room_id
     returning * into v_room;
  end if;

  return jsonb_build_object('ok', true, 'room', row_to_json(v_room));
end $$;

-- Anonymous real-time spectator hype or encouragement for an active table
create or replace function public.send_game_hype(p_room_id bigint, p_kind text default 'hype')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_kind text := case when lower(coalesce(p_kind, 'hype')) = 'encourage' then 'encourage' else 'hype' end;
  v_room public.game_rooms;
begin
  if v_uid is null then
    raise exception 'not logged in';
  end if;

  update public.game_rooms
     set hype_count = hype_count + case when v_kind = 'hype' then 1 else 0 end,
         encourage_count = encourage_count + case when v_kind = 'encourage' then 1 else 0 end
   where id = p_room_id
     and status in ('waiting', 'active')
   returning * into v_room;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'room_closed');
  end if;

  return jsonb_build_object(
    'ok', true,
    'kind', v_kind,
    'hype_count', v_room.hype_count,
    'encourage_count', v_room.encourage_count
  );
end $$;

revoke all on function public.cleanup_stale_game_rooms() from public, anon, authenticated;
revoke all on function public.create_game_room(text, jsonb) from public, anon;
revoke all on function public.join_game_room(bigint) from public, anon;
revoke all on function public.submit_game_move(bigint, int, jsonb, smallint, smallint, text) from public, anon;
revoke all on function public.leave_game_room(bigint) from public, anon;
revoke all on function public.send_game_hype(bigint, text) from public, anon;

grant execute on function public.create_game_room(text, jsonb) to authenticated;
grant execute on function public.join_game_room(bigint) to authenticated;
grant execute on function public.submit_game_move(bigint, int, jsonb, smallint, smallint, text) to authenticated;
grant execute on function public.leave_game_room(bigint) to authenticated;
grant execute on function public.send_game_hype(bigint, text) to authenticated;
