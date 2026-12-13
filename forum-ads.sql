/* Youth Ladder Zambia: Google AdSense & Per-Account Ad Preference
   Run ONCE in Supabase -> SQL Editor, AFTER supabase-setup.sql. */

alter table public.profiles
  add column if not exists ads_enabled boolean not null default true;

create table if not exists public.site_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.site_config enable row level security;

drop policy if exists "site config read" on public.site_config;
create policy "site config read" on public.site_config
  for select to authenticated using (true);

insert into public.site_config (key, value) values
  ('adsense_config', '{"enabled":true,"clientId":"","slotId":""}'::jsonb)
on conflict (key) do nothing;

do $$ begin
  if to_regclass('public.site_settings') is not null then
    insert into public.site_settings (key, value) values
      ('beta_adsense_enabled', true)
    on conflict (key) do nothing;
  end if;
end $$;

drop function if exists public.set_site_config(text, jsonb);
create or replace function public.set_site_config(p_key text, p_value jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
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

drop function if exists public.set_my_ads_enabled(boolean);

create or replace function public.set_my_ads_enabled(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_enabled boolean := coalesce(p_enabled, true);
begin
  if v_uid is null then
    raise exception 'not logged in';
  end if;

  update public.profiles
     set ads_enabled = v_enabled
   where id = v_uid;

  return jsonb_build_object('ok', true, 'ads_enabled', v_enabled);
end $$;

revoke all on function public.set_my_ads_enabled(boolean) from public, anon;
grant execute on function public.set_my_ads_enabled(boolean) to authenticated;
