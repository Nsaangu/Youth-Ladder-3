/* Youth Ladder Zambia: Anonymous Hype Up & Encourage (Posts & Comments)
   Run ONCE in Supabase -> SQL Editor, AFTER supabase-setup.sql and supabase-community.sql. */

create table if not exists public.post_hypes (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.posts(id) on delete cascade,
  comment_id bigint null references public.comments(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'hype',
  hype_day date not null default (timezone('utc', now()))::date,
  delivered_at timestamptz null,
  created_at timestamptz not null default now()
);

alter table public.post_hypes
  add column if not exists comment_id bigint null references public.comments(id) on delete cascade;

alter table public.post_hypes
  add column if not exists kind text not null default 'hype';

do $$ begin
  alter table public.post_hypes
    add constraint post_hypes_kind_check check (kind in ('hype', 'encourage'));
exception
  when duplicate_object then null;
end $$;

-- Replace older global once-a-day constraint (if present) with max 1 per post per day
alter table public.post_hypes
  drop constraint if exists post_hypes_sender_id_hype_day_key;

create unique index if not exists post_hypes_sender_post_day_idx
  on public.post_hypes (sender_id, post_id, hype_day);

create index if not exists post_hypes_recipient_pending_idx
  on public.post_hypes (recipient_id)
  where delivered_at is null;

alter table public.post_hypes enable row level security;

-- Lock down direct table access so sender_id and total counts are never leaked
revoke all on public.post_hypes from public, anon, authenticated;

-- Drop older function signatures before recreating with updated signatures/return columns
drop function if exists public.hyped_posts_today(date);
drop function if exists public.send_post_hype(bigint, date);
drop function if exists public.send_post_hype(bigint, date, text);
drop function if exists public.send_comment_hype(bigint, date);
drop function if exists public.send_comment_hype(bigint, date, text);
drop function if exists public.claim_missed_hypes();

-- List post IDs and chosen kind ('hype' or 'encourage') the signed-in user already sent today
create or replace function public.hyped_posts_today(p_day date default null)
returns table (post_id bigint, kind text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_utc date := (timezone('utc', now()))::date;
  v_day date := coalesce(p_day, v_utc);
begin
  if v_uid is null then
    return;
  end if;
  if v_day < v_utc - 1 or v_day > v_utc + 1 then
    v_day := v_utc;
  end if;
  return query
  select h.post_id, h.kind
  from public.post_hypes h
  where h.sender_id = v_uid and h.hype_day = v_day;
end $$;

-- Send anonymous hype or encouragement to a published post (max 1 per post per day)
create or replace function public.send_post_hype(p_post_id bigint, p_day date default null, p_kind text default 'hype')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_utc date := (timezone('utc', now()))::date;
  v_day date := coalesce(p_day, v_utc);
  v_kind text := case when lower(coalesce(p_kind, 'hype')) = 'encourage' then 'encourage' else 'hype' end;
  v_post record;
begin
  if v_uid is null then
    raise exception 'not logged in';
  end if;
  if v_day < v_utc - 1 or v_day > v_utc + 1 then
    v_day := v_utc;
  end if;

  select id, author_id, status into v_post
  from public.posts
  where id = p_post_id;

  if not found or v_post.status <> 'published' then
    raise exception 'post not found';
  end if;

  insert into public.post_hypes (post_id, comment_id, sender_id, recipient_id, kind, hype_day)
  values (v_post.id, null, v_uid, v_post.author_id, v_kind, v_day);

  return jsonb_build_object('ok', true, 'hype_day', v_day, 'post_id', v_post.id, 'kind', v_kind);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'already_hyped_today');
end $$;

-- Send anonymous hype or encouragement to a published comment (max 1 per post per day)
create or replace function public.send_comment_hype(p_comment_id bigint, p_day date default null, p_kind text default 'hype')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_utc date := (timezone('utc', now()))::date;
  v_day date := coalesce(p_day, v_utc);
  v_kind text := case when lower(coalesce(p_kind, 'hype')) = 'encourage' then 'encourage' else 'hype' end;
  v_comment record;
begin
  if v_uid is null then
    raise exception 'not logged in';
  end if;
  if v_day < v_utc - 1 or v_day > v_utc + 1 then
    v_day := v_utc;
  end if;

  select id, post_id, author_id, status into v_comment
  from public.comments
  where id = p_comment_id;

  if not found or v_comment.status <> 'published' then
    raise exception 'comment not found';
  end if;

  insert into public.post_hypes (post_id, comment_id, sender_id, recipient_id, kind, hype_day)
  values (v_comment.post_id, v_comment.id, v_uid, v_comment.author_id, v_kind, v_day);

  return jsonb_build_object('ok', true, 'hype_day', v_day, 'post_id', v_comment.post_id, 'kind', v_kind);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'already_hyped_today');
end $$;

-- Claim any undelivered anonymous hypes & encouragements for the signed-in user
create or replace function public.claim_missed_hypes()
returns table (id bigint, post_id bigint, comment_id bigint, kind text, created_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return;
  end if;

  return query
  update public.post_hypes h
     set delivered_at = now()
   where h.recipient_id = v_uid
     and h.delivered_at is null
  returning h.id, h.post_id, h.comment_id, h.kind, h.created_at;
end $$;

revoke all on function public.hyped_posts_today(date) from public, anon;
revoke all on function public.send_post_hype(bigint, date, text) from public, anon;
revoke all on function public.send_comment_hype(bigint, date, text) from public, anon;
revoke all on function public.claim_missed_hypes() from public, anon;

grant execute on function public.hyped_posts_today(date) to authenticated;
grant execute on function public.send_post_hype(bigint, date, text) to authenticated;
grant execute on function public.send_comment_hype(bigint, date, text) to authenticated;
grant execute on function public.claim_missed_hypes() to authenticated;
