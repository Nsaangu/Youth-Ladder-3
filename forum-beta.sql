/* Youth Ladder Zambia: Forum Engagement Beta Features
   Run ONCE in Supabase -> SQL Editor, AFTER supabase-community.sql. */

-- 1. Seed boolean beta feature flags (all OFF by default)
insert into public.site_settings (key, value) values
  ('beta_reactions_enabled', false),
  ('beta_prompt_enabled', false),
  ('beta_topics_enabled', false),
  ('beta_dock_share_enabled', false),
  ('beta_polls_enabled', false)
on conflict (key) do nothing;

-- 2. Allow any developer to toggle beta_% boolean settings, while keeping core settings head-developer-only
drop function if exists public.set_site_setting(text, jsonb);
create or replace function public.set_site_setting(p_key text, p_value boolean)
returns void language plpgsql security definer set search_path = public as $$
declare caller public.profiles;
begin
  select * into caller from public.profiles where id = auth.uid();
  if not found then raise exception 'not logged in'; end if;

  if p_key like 'beta\_%' escape '\' then
    if caller.role <> 'developer' and not coalesce(caller.is_head_developer, false) then
      raise exception 'only developers can update beta settings';
    end if;
  else
    if not coalesce(caller.is_head_developer, false) then
      raise exception 'only the head developer can update core settings';
    end if;
  end if;

  insert into public.site_settings (key, value)
  values (p_key, coalesce(p_value, false))
  on conflict (key) do update set value = excluded.value;
end $$;

revoke all on function public.set_site_setting(text, boolean) from public, anon;
grant execute on function public.set_site_setting(text, boolean) to authenticated;

-- 2b. JSON configuration table for prompt text & poll builder
create table if not exists public.site_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.site_config enable row level security;

drop policy if exists "site config read" on public.site_config;
create policy "site config read" on public.site_config
  for select to authenticated using (true);

drop function if exists public.set_site_config(text, jsonb);
create or replace function public.set_site_config(p_key text, p_value jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare caller public.profiles;
begin
  select * into caller from public.profiles where id = auth.uid();
  if not found then raise exception 'not logged in'; end if;
  if caller.role <> 'developer' and not coalesce(caller.is_head_developer, false) then
    raise exception 'only developers can update config';
  end if;

  insert into public.site_config (key, value, updated_at)
  values (p_key, p_value, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

revoke all on function public.set_site_config(text, jsonb) from public, anon;
grant execute on function public.set_site_config(text, jsonb) to authenticated;

-- 3. Supportive post reactions (care / strength / relate)
create table if not exists public.post_reactions (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reaction text not null check (reaction in ('care', 'strength', 'relate')),
  created_at timestamptz not null default now(),
  unique (post_id, user_id, reaction)
);

alter table public.post_reactions enable row level security;

drop policy if exists "reactions read" on public.post_reactions;
create policy "reactions read" on public.post_reactions
  for select to authenticated using (true);

drop policy if exists "reactions insert own" on public.post_reactions;
create policy "reactions insert own" on public.post_reactions
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "reactions delete own" on public.post_reactions;
create policy "reactions delete own" on public.post_reactions
  for delete to authenticated using (auth.uid() = user_id);

-- 4. Anonymous community check-in poll votes
create table if not exists public.forum_poll_votes (
  poll_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  option_index int not null check (option_index >= 0 and option_index <= 10),
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);

alter table public.forum_poll_votes enable row level security;

drop policy if exists "poll votes read" on public.forum_poll_votes;
create policy "poll votes read" on public.forum_poll_votes
  for select to authenticated using (true);

drop policy if exists "poll votes insert own" on public.forum_poll_votes;
create policy "poll votes insert own" on public.forum_poll_votes
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "poll votes update own" on public.forum_poll_votes;
create policy "poll votes update own" on public.forum_poll_votes
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "poll votes delete own" on public.forum_poll_votes;
create policy "poll votes delete own" on public.forum_poll_votes
  for delete to authenticated using (auth.uid() = user_id);
