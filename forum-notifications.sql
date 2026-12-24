/* Youth Ladder Zambia: Update announcements from the head developer
   Run ONCE in Supabase -> SQL Editor (safe to run again).
   Everyone who is logged in can READ active announcements.
   Only the HEAD DEVELOPER can post or retract one (checked inside the database,
   not just in the page). Nothing here touches anyone's private Dock: that data
   never leaves the person's own device. */

create table if not exists public.app_announcements (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 1 and 80),
  body text not null default '' check (char_length(body) <= 600),
  kind text not null default 'update' check (kind in ('update', 'maintenance', 'info')),
  version text null check (version is null or char_length(version) <= 24),
  scheduled_for timestamptz null,
  created_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  retracted_at timestamptz null
);

create index if not exists app_announcements_recent_idx
  on public.app_announcements (created_at desc);

alter table public.app_announcements enable row level security;
revoke all on public.app_announcements from public, anon, authenticated;
grant select on public.app_announcements to authenticated;

drop policy if exists "announcements read" on public.app_announcements;
create policy "announcements read" on public.app_announcements
  for select to authenticated
  using (retracted_at is null);

drop function if exists public.post_app_announcement(text, text, text, text, timestamptz);
drop function if exists public.retract_app_announcement(bigint);
drop function if exists public.dev_list_app_announcements();

-- Head developer only: send a notice about an upcoming update
create or replace function public.post_app_announcement(
  p_title text, p_body text, p_kind text default 'update', p_version text default null, p_scheduled_for timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  caller public.profiles;
  v_id bigint;
  v_recent int;
begin
  select * into caller from public.profiles where id = auth.uid();
  if not found then raise exception 'not logged in'; end if;
  if not coalesce(caller.is_head_developer, false) then
    raise exception 'only the head developer can send update notices';
  end if;
  if p_title is null or char_length(btrim(p_title)) = 0 then raise exception 'please add a title'; end if;
  if coalesce(p_kind, 'update') not in ('update', 'maintenance', 'info') then raise exception 'unknown kind'; end if;

  select count(*) into v_recent from public.app_announcements where created_at > now() - interval '1 hour';
  if v_recent >= 10 then raise exception 'too many notices in the last hour, please wait'; end if;

  insert into public.app_announcements (title, body, kind, version, scheduled_for, created_by)
  values (btrim(p_title), coalesce(btrim(p_body), ''), coalesce(p_kind, 'update'), nullif(btrim(coalesce(p_version, '')), ''), p_scheduled_for, auth.uid())
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Head developer only: take a notice back (it disappears for everyone)
create or replace function public.retract_app_announcement(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare caller public.profiles;
begin
  select * into caller from public.profiles where id = auth.uid();
  if not found then raise exception 'not logged in'; end if;
  if not coalesce(caller.is_head_developer, false) then
    raise exception 'only the head developer can retract update notices';
  end if;
  update public.app_announcements set retracted_at = now() where id = p_id and retracted_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- Head developer only: the recent notices including retracted ones (for the control panel)
create or replace function public.dev_list_app_announcements()
returns table (id bigint, title text, body text, kind text, version text, scheduled_for timestamptz, created_at timestamptz, retracted_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare caller public.profiles;
begin
  select * into caller from public.profiles where profiles.id = auth.uid();
  if not found or not coalesce(caller.is_head_developer, false) then return; end if;
  return query
    select a.id, a.title, a.body, a.kind, a.version, a.scheduled_for, a.created_at, a.retracted_at
    from public.app_announcements a order by a.created_at desc limit 15;
end $$;

revoke all on function public.post_app_announcement(text, text, text, text, timestamptz) from public, anon;
revoke all on function public.retract_app_announcement(bigint) from public, anon;
revoke all on function public.dev_list_app_announcements() from public, anon;
grant execute on function public.post_app_announcement(text, text, text, text, timestamptz) to authenticated;
grant execute on function public.retract_app_announcement(bigint) to authenticated;
grant execute on function public.dev_list_app_announcements() to authenticated;
