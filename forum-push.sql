/* Youth Ladder Zambia: push notifications (works even when the site or app is closed)
   Run ONCE in Supabase -> SQL Editor (safe to run again). Then follow PUSH.md (set the secret and the hook address).

   What it stores: for each person who switched push on, the "push address" of their device (a web address or token that
   the browser / Firebase gives out), which kinds of news they want, and whether "discreet" is on. It stores NO message text.
   People manage it only through the functions below; nobody can read the table directly.
   The website server looks up addresses with push_targets(), which only works with a secret kept in the server's settings. */

create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('webpush', 'fcm')),
  endpoint text null,
  p256dh text null,
  auth text null,
  token text null,
  cats text[] not null default array['games', 'cheers', 'updates', 'mod', 'discreet'],
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  constraint push_kind_fields check (
    (kind = 'webpush' and endpoint is not null and p256dh is not null and auth is not null)
    or (kind = 'fcm' and token is not null)
  )
);
create unique index if not exists push_subs_endpoint_idx on public.push_subscriptions (endpoint) where endpoint is not null;
create unique index if not exists push_subs_token_idx on public.push_subscriptions (token) where token is not null;
create index if not exists push_subs_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;     -- no direct access for anyone

create table if not exists public.push_config (
  key text primary key,
  value text not null
);
alter table public.push_config enable row level security;
revoke all on public.push_config from public, anon, authenticated;

-- ---------- for the logged-in person: switch push on / off for this device ----------
drop function if exists public.push_subscribe(text, text, text, text, text, text[]);
create or replace function public.push_subscribe(
  p_kind text, p_endpoint text, p_p256dh text, p_auth text, p_token text, p_cats text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cats text[];
begin
  if v_uid is null then raise exception 'please log in first'; end if;
  if p_kind not in ('webpush', 'fcm') then raise exception 'unknown kind'; end if;
  v_cats := coalesce((select array_agg(distinct c) from unnest(coalesce(p_cats, '{}')) c where c in ('games', 'cheers', 'updates', 'mod', 'discreet')), '{}');
  if p_kind = 'webpush' then
    if p_endpoint is null or p_endpoint !~ '^https://' or char_length(p_endpoint) > 700 or char_length(coalesce(p_p256dh, '')) not between 20 and 200 or char_length(coalesce(p_auth, '')) not between 10 and 100 then
      raise exception 'invalid push address';
    end if;
    insert into public.push_subscriptions (user_id, kind, endpoint, p256dh, auth, cats)
    values (v_uid, 'webpush', p_endpoint, p_p256dh, p_auth, v_cats)
    on conflict (endpoint) where endpoint is not null
    do update set user_id = v_uid, p256dh = excluded.p256dh, auth = excluded.auth, cats = excluded.cats, last_seen = now();
  else
    if p_token is null or char_length(p_token) not between 20 and 600 then raise exception 'invalid token'; end if;
    insert into public.push_subscriptions (user_id, kind, token, cats)
    values (v_uid, 'fcm', p_token, v_cats)
    on conflict (token) where token is not null
    do update set user_id = v_uid, cats = excluded.cats, last_seen = now();
  end if;
  -- at most 6 devices per person: drop the oldest
  delete from public.push_subscriptions where id in (
    select id from public.push_subscriptions where user_id = v_uid order by last_seen desc offset 6
  );
  return jsonb_build_object('ok', true);
end $$;

drop function if exists public.push_unsubscribe(text, text);
create or replace function public.push_unsubscribe(p_endpoint text, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'please log in first'; end if;
  delete from public.push_subscriptions
  where user_id = auth.uid() and ((p_endpoint is not null and endpoint = p_endpoint) or (p_token is not null and token = p_token));
  return jsonb_build_object('ok', true);
end $$;

drop function if exists public.push_set_cats(text, text, text[]);
create or replace function public.push_set_cats(p_endpoint text, p_token text, p_cats text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_cats text[];
begin
  if auth.uid() is null then raise exception 'please log in first'; end if;
  v_cats := coalesce((select array_agg(distinct c) from unnest(coalesce(p_cats, '{}')) c where c in ('games', 'cheers', 'updates', 'mod', 'discreet')), '{}');
  update public.push_subscriptions set cats = v_cats, last_seen = now()
  where user_id = auth.uid() and ((p_endpoint is not null and endpoint = p_endpoint) or (p_token is not null and token = p_token));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- for the website server only (needs the secret from push_config) ----------
drop function if exists public.push_targets(text, text, uuid[], text);
create or replace function public.push_targets(p_secret text, p_cat text, p_users uuid[], p_audience text)
returns table (id bigint, user_id uuid, kind text, endpoint text, p256dh text, auth text, token text, discreet boolean)
language plpgsql
security definer
set search_path = public
as $$
declare v_secret text;
begin
  select value into v_secret from public.push_config where key = 'server_secret';
  if v_secret is null or p_secret is distinct from v_secret then
    perform pg_sleep(0.4);                                   -- slows down anyone guessing
    raise exception 'not allowed';
  end if;
  if p_cat not in ('games', 'cheers', 'updates', 'mod') then raise exception 'unknown category'; end if;
  return query
    select s.id, s.user_id, s.kind, s.endpoint, s.p256dh, s.auth, s.token, ('discreet' = any (s.cats)) as discreet
    from public.push_subscriptions s
    where p_cat = any (s.cats)
      and (
        (p_users is not null and s.user_id = any (p_users))
        or (p_users is null and p_audience = 'all')
        or (p_users is null and p_audience = 'staff' and exists (
              select 1 from public.profiles p where p.id = s.user_id and p.role in ('moderator', 'admin', 'developer')))
      )
    limit 5000;
end $$;

drop function if exists public.push_prune(text, bigint[]);
create or replace function public.push_prune(p_secret text, p_ids bigint[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_secret text;
begin
  select value into v_secret from public.push_config where key = 'server_secret';
  if v_secret is null or p_secret is distinct from v_secret then perform pg_sleep(0.4); raise exception 'not allowed'; end if;
  delete from public.push_subscriptions where id = any (coalesce(p_ids, '{}'));
end $$;

-- ---------- database -> website server: "something happened that people may want to hear about" ----------
do $$ begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net could not be enabled here. Enable it in Supabase: Database > Extensions > pg_net, then run this file again.';
end $$;

create or replace function public.push_hook(p_body jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_url text; v_secret text;
begin
  select value into v_url from public.push_config where key = 'hook_url';
  select value into v_secret from public.push_config where key = 'server_secret';
  if v_url is null or v_secret is null then return; end if;
  begin
    perform net.http_post(url := v_url, body := p_body,
      headers := jsonb_build_object('Content-Type', 'application/json', 'X-Push-Secret', v_secret), timeout_milliseconds := 3000);
  exception when others then
    null;                                                    -- a push problem must never block a post or a notice
  end;
end $$;

create or replace function public.push_on_cheer() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.push_hook(jsonb_build_object('event', 'cheer', 'user', new.recipient_id, 'kind', new.kind));
  return new;
end $$;

create or replace function public.push_on_update() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.push_hook(jsonb_build_object('event', 'update', 'title', left(new.title, 80)));
  return new;
end $$;

create or replace function public.push_on_modpost() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.push_hook(jsonb_build_object('event', 'modpost', 'flag', new.needs_attention));
  return new;
end $$;

do $$ begin
  if to_regclass('public.post_hypes') is not null then
    drop trigger if exists push_cheer on public.post_hypes;
    create trigger push_cheer after insert on public.post_hypes for each row execute function public.push_on_cheer();
  end if;
  if to_regclass('public.app_announcements') is not null then
    drop trigger if exists push_update on public.app_announcements;
    create trigger push_update after insert on public.app_announcements for each row execute function public.push_on_update();
  end if;
  if to_regclass('public.mod_post_alerts') is not null then
    drop trigger if exists push_modpost on public.mod_post_alerts;
    create trigger push_modpost after insert on public.mod_post_alerts for each row execute function public.push_on_modpost();
  end if;
end $$;

-- permissions
revoke all on function public.push_subscribe(text, text, text, text, text, text[]) from public, anon;
revoke all on function public.push_unsubscribe(text, text) from public, anon;
revoke all on function public.push_set_cats(text, text, text[]) from public, anon;
grant execute on function public.push_subscribe(text, text, text, text, text, text[]) to authenticated;
grant execute on function public.push_unsubscribe(text, text) to authenticated;
grant execute on function public.push_set_cats(text, text, text[]) to authenticated;
-- the server calls these with the public key plus the secret, so "anon" must be allowed to try (the secret is the lock)
revoke all on function public.push_targets(text, text, uuid[], text) from public;
revoke all on function public.push_prune(text, bigint[]) from public;
grant execute on function public.push_targets(text, text, uuid[], text) to anon, authenticated;
grant execute on function public.push_prune(text, bigint[]) to anon, authenticated;
revoke all on function public.push_hook(jsonb) from public, anon, authenticated;
revoke all on function public.push_on_cheer() from public, anon, authenticated;
revoke all on function public.push_on_update() from public, anon, authenticated;
revoke all on function public.push_on_modpost() from public, anon, authenticated;

/* AFTER running the above, set the two settings (replace the two values; PUSH.md says where to find them):

insert into public.push_config (key, value) values
  ('server_secret', 'PASTE-THE-SAME-VALUE-AS-PUSH_SERVER_SECRET-HERE'),
  ('hook_url', 'https://YOUR-SITE.vercel.app/api/push/hook')
on conflict (key) do update set value = excluded.value;
*/
