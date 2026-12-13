/* Youth Ladder Zambia: Author Self-Service Post Take-Down
   Run ONCE in Supabase -> SQL Editor, AFTER supabase-setup.sql. */

-- 1. RLS policies allowing authenticated authors to read & take down only their own posts
drop policy if exists "posts read own" on public.posts;
create policy "posts read own" on public.posts
  for select to authenticated
  using (auth.uid() = author_id);

drop policy if exists "posts delete own" on public.posts;
create policy "posts delete own" on public.posts
  for delete to authenticated
  using (auth.uid() = author_id);

-- 2. RPC returning only the signed-in user's own post IDs & status
create or replace function public.my_post_ids()
returns table (id bigint, status text)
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
  select p.id, p.status
  from public.posts p
  where p.author_id = v_uid;
end $$;

-- 3. RPC allowing a signed-in user to delete only their own post
create or replace function public.delete_my_post(p_post_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not logged in';
  end if;

  delete from public.posts
  where id = p_post_id
    and author_id = v_uid;

  if not found then
    raise exception 'post not found or you do not have permission to take it down';
  end if;
end $$;

revoke all on function public.my_post_ids() from public, anon;
revoke all on function public.delete_my_post(bigint) from public, anon;

grant execute on function public.my_post_ids() to authenticated;
grant execute on function public.delete_my_post(bigint) to authenticated;
