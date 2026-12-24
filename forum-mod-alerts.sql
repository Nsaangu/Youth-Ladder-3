/* Youth Ladder Zambia: posts go live straight away, moderators are alerted
   Run ONCE in Supabase -> SQL Editor (safe to run again).

   1. create_post(text): publishes a post immediately (no approval queue), with a posting-speed limit.
   2. Every post that is published creates an alert row with the post's content.
      Only moderators, admins and developers can read the alerts (they show up in the 🔔 list).
      The author's identity is NOT in the alert: moderators see the same anonymous emoji as everyone.
   3. Posts that mention things like self-harm or abuse are flagged "needs attention" so moderators can act quickly.
   Alerts are deleted after 7 days. Moderators can still remove any post afterwards (status 'rejected'). */

create table if not exists public.mod_post_alerts (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.posts(id) on delete cascade,
  content text not null,
  author_emoji text null,
  needs_attention boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists mod_post_alerts_recent_idx on public.mod_post_alerts (id desc);

alter table public.mod_post_alerts enable row level security;
revoke all on public.mod_post_alerts from public, anon, authenticated;
grant select on public.mod_post_alerts to authenticated;

drop policy if exists "staff read post alerts" on public.mod_post_alerts;
create policy "staff read post alerts" on public.mod_post_alerts
  for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('moderator', 'admin', 'developer')
  ));

-- every newly published post leaves an alert for the moderators
create or replace function public.notify_mods_of_post()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'published' then
    insert into public.mod_post_alerts (post_id, content, author_emoji, needs_attention)
    values (
      new.id, left(new.content, 2000), new.author_emoji,
      new.content ~* '(suicid|kill myself|end my life|want to die|self[- ]?harm|cut myself|hurt myself|rape|abus|beat me|hits me|molest)'
    );
    delete from public.mod_post_alerts where created_at < now() - interval '7 days';
  end if;
  return new;
end $$;

revoke all on function public.notify_mods_of_post() from public, anon, authenticated;

drop trigger if exists posts_notify_mods on public.posts;
create trigger posts_notify_mods
  after insert on public.posts
  for each row execute function public.notify_mods_of_post();

-- publish a post right away
drop function if exists public.create_post(text);
create or replace function public.create_post(p_content text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_text text := btrim(coalesce(p_content, ''));
  v_recent int;
  v_id bigint;
begin
  if v_uid is null then raise exception 'please log in first'; end if;
  if not exists (select 1 from public.profiles where id = v_uid) then raise exception 'profile not found'; end if;
  if char_length(v_text) = 0 then raise exception 'please write your post first'; end if;
  if char_length(v_text) > 2000 then raise exception 'posts can be at most 2000 characters'; end if;

  select count(*) into v_recent from public.posts where author_id = v_uid and created_at > now() - interval '1 hour';
  if v_recent >= 12 then raise exception 'you are posting very quickly, please wait a little'; end if;

  insert into public.posts (author_id, content, status)
  values (v_uid, v_text, 'published')
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

revoke all on function public.create_post(text) from public, anon;
grant execute on function public.create_post(text) to authenticated;
