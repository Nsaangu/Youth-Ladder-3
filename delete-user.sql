-- ============================================================
-- Youth Ladder Zambia: account deletion
-- Run ONCE in Supabase -> SQL Editor, AFTER supabase-setup.sql.
--
-- Deleting the auth user automatically deletes their profile,
-- posts and role applications (they all cascade from auth.users).
-- ============================================================

-- ---------- Audit log (records WHO deleted WHOM, never the email) ----------
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null,            -- no foreign key, so it survives deletions
  action text not null,
  target_id uuid,
  target_role text,
  reason text,
  created_at timestamptz not null default now()
);
alter table public.audit_log enable row level security;

-- Admins and developers can read it. Nobody can write to it directly;
-- only the functions below (security definer) add rows.
create policy "audit read" on public.audit_log for select to authenticated
  using (public.my_role() in ('admin','developer'));

-- ---------- Admin/developer removes another user ----------
create or replace function public.admin_delete_user(target_id uuid, reason text default null)
returns void language plpgsql security definer set search_path = public, auth as $$
declare caller public.profiles; target public.profiles;
begin
  select * into caller from public.profiles where id = auth.uid();
  if caller.role is null or caller.role not in ('admin','developer') then
    raise exception 'not allowed';
  end if;
  if target_id = auth.uid() then
    raise exception 'use "Delete Account" to remove your own account';
  end if;
  select * into target from public.profiles where id = target_id;
  if not found then raise exception 'user not found'; end if;
  if target.is_head_developer then
    raise exception 'the head developer cannot be deleted';
  end if;
  if target.role = 'developer' and not caller.is_head_developer then
    raise exception 'only the head developer can delete developers';
  end if;
  if caller.role = 'admin' and target.role not in ('user','moderator') then
    raise exception 'admins can only delete users and moderators';
  end if;

  insert into public.audit_log (actor_id, action, target_id, target_role, reason)
    values (auth.uid(), 'delete_user', target_id, target.role, left(reason, 500));

  delete from auth.users where id = target_id;
end $$;

-- ---------- A user deletes their own account ----------
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found then raise exception 'not logged in'; end if;
  if me.is_head_developer then
    raise exception 'the head developer account cannot be deleted here';
  end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.admin_delete_user(uuid, text) from public, anon;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.admin_delete_user(uuid, text) to authenticated;
grant execute on function public.delete_my_account() to authenticated;
