/* Youth Ladder Zambia: Support page
   Run ONCE in Supabase -> SQL Editor, AFTER supabase-setup.sql. SAFE TO RE-RUN.

   Adds:
   1. "Events" beta (countdown + banner + pop-up calendar). OFF by default and only the
      head developer or a lead developer can switch it or edit events.
   2. "Talk to the team": private help requests from members, answered by moderators,
      admins and developers. Members only ever see their own requests. */

alter table public.profiles add column if not exists is_lead_developer boolean not null default false;

-- ---------------------------------------------------------------------------
-- Who may manage the events beta? Head developer, or a developer marked as lead.
-- ---------------------------------------------------------------------------
create or replace function public.is_support_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (coalesce(p.is_head_developer, false)
           or (p.role = 'developer' and coalesce(p.is_lead_developer, false)))
  );
$$;

create or replace function public.is_support_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role in ('moderator', 'admin', 'developer') or coalesce(p.is_head_developer, false))
  );
$$;

revoke all on function public.is_support_manager() from public, anon;
revoke all on function public.is_support_staff() from public, anon;
grant execute on function public.is_support_manager() to authenticated;
grant execute on function public.is_support_staff() to authenticated;

-- ---------------------------------------------------------------------------
-- 1. Events beta
-- ---------------------------------------------------------------------------
create table if not exists public.support_flags (
  key text primary key,
  enabled boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.support_flags (key, enabled) values ('events_beta', false)
on conflict (key) do nothing;

alter table public.support_flags enable row level security;
drop policy if exists "support flags read" on public.support_flags;
create policy "support flags read" on public.support_flags
  for select to authenticated using (true);
-- (no insert/update policy: writes only through set_support_events_beta below)

create or replace function public.support_events_on()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.support_flags where key = 'events_beta'), false);
$$;
revoke all on function public.support_events_on() from public, anon;
grant execute on function public.support_events_on() to authenticated;

create table if not exists public.support_events (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 1 and 80),
  details text check (details is null or char_length(details) <= 400),
  starts_at timestamptz not null,
  ends_at timestamptz,
  emoji text not null default '🌱' check (char_length(emoji) <= 8),
  tone text not null default 'sage' check (tone in ('sage', 'peach', 'sky', 'lavender', 'butter', 'rose')),
  banner text check (
    banner is null
    or (char_length(banner) <= 220000
        and (banner ~ '^https://' or banner ~ '^data:image/(png|jpeg|webp);base64,'))
  ),
  pinned boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
create index if not exists support_events_starts_idx on public.support_events (starts_at);

alter table public.support_events enable row level security;
drop policy if exists "support events read" on public.support_events;
create policy "support events read" on public.support_events
  for select to authenticated
  using (public.support_events_on() or public.is_support_manager());

drop function if exists public.set_support_events_beta(boolean);
create or replace function public.set_support_events_beta(p_enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_support_manager() then
    raise exception 'only the head developer or a lead developer can change the events beta';
  end if;
  insert into public.support_flags (key, enabled, updated_by, updated_at)
  values ('events_beta', coalesce(p_enabled, false), auth.uid(), now())
  on conflict (key) do update
    set enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = now();
end $$;

drop function if exists public.save_support_event(bigint, text, text, timestamptz, timestamptz, text, text, text, boolean);
create or replace function public.save_support_event(
  p_id bigint, p_title text, p_details text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_emoji text, p_tone text, p_banner text, p_pinned boolean
) returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not public.is_support_manager() then
    raise exception 'only the head developer or a lead developer can edit events';
  end if;
  if p_id is null and (select count(*) from public.support_events) >= 60 then
    raise exception 'event limit reached (60). Delete an old event first';
  end if;
  if coalesce(p_pinned, false) then
    update public.support_events set pinned = false where pinned and id is distinct from p_id;
  end if;
  if p_id is null then
    insert into public.support_events (title, details, starts_at, ends_at, emoji, tone, banner, pinned, created_by)
    values (btrim(p_title), nullif(btrim(coalesce(p_details, '')), ''), p_starts_at, p_ends_at,
            coalesce(nullif(btrim(p_emoji), ''), '🌱'), coalesce(p_tone, 'sage'), nullif(p_banner, ''),
            coalesce(p_pinned, false), auth.uid())
    returning id into v_id;
  else
    update public.support_events set
      title = btrim(p_title), details = nullif(btrim(coalesce(p_details, '')), ''),
      starts_at = p_starts_at, ends_at = p_ends_at,
      emoji = coalesce(nullif(btrim(p_emoji), ''), '🌱'), tone = coalesce(p_tone, 'sage'),
      banner = nullif(p_banner, ''), pinned = coalesce(p_pinned, false)
    where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'event not found'; end if;
  end if;
  return v_id;
end $$;

drop function if exists public.delete_support_event(bigint);
create or replace function public.delete_support_event(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_support_manager() then
    raise exception 'only the head developer or a lead developer can delete events';
  end if;
  delete from public.support_events where id = p_id;
end $$;

revoke all on function public.set_support_events_beta(boolean) from public, anon;
revoke all on function public.save_support_event(bigint, text, text, timestamptz, timestamptz, text, text, text, boolean) from public, anon;
revoke all on function public.delete_support_event(bigint) from public, anon;
grant execute on function public.set_support_events_beta(boolean) to authenticated;
grant execute on function public.save_support_event(bigint, text, text, timestamptz, timestamptz, text, text, text, boolean) to authenticated;
grant execute on function public.delete_support_event(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Talk to the team (private help requests)
-- ---------------------------------------------------------------------------
create table if not exists public.support_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('talk', 'account', 'report', 'idea', 'other')),
  message text not null check (char_length(message) between 5 and 1000),
  contact_ok boolean not null default false,
  status text not null default 'open' check (status in ('open', 'resolved')),
  staff_reply text check (staff_reply is null or char_length(staff_reply) <= 1000),
  handled_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_requests_user_idx on public.support_requests (user_id, created_at desc);
create index if not exists support_requests_status_idx on public.support_requests (status, created_at);

alter table public.support_requests enable row level security;
drop policy if exists "support requests read own" on public.support_requests;
create policy "support requests read own" on public.support_requests
  for select to authenticated using (auth.uid() = user_id);
-- (no insert/update/delete policy: members use submit_support_request, staff use answer_support_request)

drop function if exists public.submit_support_request(text, text, boolean);
create or replace function public.submit_support_request(p_category text, p_message text, p_contact_ok boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_open int; v_last timestamptz; v_id bigint;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'not_logged_in'); end if;
  if p_category not in ('talk', 'account', 'report', 'idea', 'other') then
    return jsonb_build_object('ok', false, 'reason', 'bad_category');
  end if;
  if char_length(btrim(coalesce(p_message, ''))) < 5 or char_length(p_message) > 1000 then
    return jsonb_build_object('ok', false, 'reason', 'bad_message');
  end if;
  select count(*), max(created_at) into v_open, v_last
  from public.support_requests where user_id = v_uid and status = 'open';
  if v_open >= 3 then return jsonb_build_object('ok', false, 'reason', 'too_many_open'); end if;
  if v_last is not null and v_last > now() - interval '2 minutes' then
    return jsonb_build_object('ok', false, 'reason', 'too_soon');
  end if;
  insert into public.support_requests (user_id, category, message, contact_ok)
  values (v_uid, p_category, btrim(p_message), coalesce(p_contact_ok, false))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Staff inbox. A member's email is shown ONLY if they ticked "okay to email me back".
drop function if exists public.support_inbox();
create or replace function public.support_inbox()
returns table (
  id bigint, category text, message text, status text, staff_reply text,
  created_at timestamptz, member_label text, contact_email text
) language plpgsql security definer set search_path = public as $$
begin
  if not public.is_support_staff() then raise exception 'staff only'; end if;
  return query
    select r.id, r.category, r.message, r.status, r.staff_reply, r.created_at,
           coalesce(nullif(p.emoji_combo, ''), 'Member')::text,
           case when r.contact_ok then p.email::text else null end
    from public.support_requests r
    left join public.profiles p on p.id = r.user_id
    order by (r.status = 'open') desc, (r.category = 'talk') desc, r.created_at desc
    limit 100;
end $$;

drop function if exists public.answer_support_request(bigint, text, boolean);
create or replace function public.answer_support_request(p_id bigint, p_reply text, p_resolve boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_support_staff() then raise exception 'staff only'; end if;
  if char_length(coalesce(p_reply, '')) > 1000 then raise exception 'reply too long'; end if;
  update public.support_requests set
    staff_reply = coalesce(nullif(btrim(coalesce(p_reply, '')), ''), staff_reply),
    status = case when coalesce(p_resolve, false) then 'resolved' else status end,
    handled_by = auth.uid(), updated_at = now()
  where id = p_id;
end $$;

revoke all on function public.submit_support_request(text, text, boolean) from public, anon;
revoke all on function public.support_inbox() from public, anon;
revoke all on function public.answer_support_request(bigint, text, boolean) from public, anon;
grant execute on function public.submit_support_request(text, text, boolean) to authenticated;
grant execute on function public.support_inbox() to authenticated;
grant execute on function public.answer_support_request(bigint, text, boolean) to authenticated;
