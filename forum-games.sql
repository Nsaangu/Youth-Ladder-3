/* Youth Ladder Zambia: Chess, Checkers + 11 African Board Games (Real-Time)
   Run in Supabase -> SQL Editor, AFTER supabase-setup.sql.
   SAFE TO RE-RUN: if you installed an earlier version, run this file again to
   add Chess & Checkers and switch to "max 5 tables PER GAME".
   Enforces max 5 concurrent waiting/active tables per game,
   server-authoritative turn validation, and anonymous spectator hype. */

create table if not exists public.game_rooms (
  id bigint generated always as identity primary key,
  game_key text not null check (game_key in (
    'oware', 'ayoayo', 'bao', 'morabaraba', 'shisima',
    'tsoro', 'achi', 'seega', 'dara', 'fanorona', 'yote',
    'chess', 'checkers'
  )),
  player1_id uuid not null references auth.users(id) on delete cascade,
  player2_id uuid null references auth.users(id) on delete cascade,
  player1_emoji text null,
  player2_emoji text null,
  status text not null default 'waiting' check (status in ('waiting', 'active', 'finished', 'abandoned')),
  turn smallint not null default 1 check (turn in (1, 2)),
  move_count int not null default 0,
  winner smallint null check (winner in (0, 1, 2)),
  last_move text null,
  board_state jsonb not null,
  hype_count int not null default 0,
  encourage_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Existing installs: widen the allowed game list to include chess & checkers
alter table public.game_rooms drop constraint if exists game_rooms_game_key_check;
alter table public.game_rooms add constraint game_rooms_game_key_check check (game_key in (
  'oware', 'ayoayo', 'bao', 'morabaraba', 'shisima',
  'tsoro', 'achi', 'seega', 'dara', 'fanorona', 'yote',
  'chess', 'checkers'
));

create index if not exists game_rooms_status_updated_idx
  on public.game_rooms (status, updated_at desc);

alter table public.game_rooms enable row level security;

-- Authenticated members can read active/recent rooms; all writes go through RPCs below
revoke insert, update, delete on public.game_rooms from public, anon, authenticated;
grant select on public.game_rooms to authenticated;

drop policy if exists "game rooms read" on public.game_rooms;
create policy "game rooms read" on public.game_rooms
  for select to authenticated
  using (true);

-- Enable Supabase Realtime updates for live gameplay and spectating
alter table public.game_rooms replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.game_rooms;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

drop function if exists public.cleanup_stale_game_rooms();
drop function if exists public.create_game_room(text, jsonb);
drop function if exists public.join_game_room(bigint);
drop function if exists public.submit_game_move(bigint, int, jsonb, smallint, smallint, text);
drop function if exists public.leave_game_room(bigint);
drop function if exists public.send_game_hype(bigint, text);

-- Expire idle rooms so abandoned tables never permanently consume the 5-room cap
create or replace function public.cleanup_stale_game_rooms()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.game_rooms
     set status = 'abandoned',
         last_move = coalesce(last_move, 'Table closed due to inactivity'),
         updated_at = now()
   where (status = 'waiting' and updated_at < now() - interval '30 minutes')
      or (status = 'active' and updated_at < now() - interval '45 minutes');
end $$;

-- Create a new game table (strict max 5 concurrent waiting/active instances PER GAME)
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

  if v_active >= 5 then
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
