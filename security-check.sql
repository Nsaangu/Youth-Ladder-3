/* Youth Ladder Zambia: read-only security check for your Supabase database
   HOW TO USE: paste this whole file into Supabase -> SQL Editor. Then RUN ONE BLOCK AT A TIME:
   select just the lines of one numbered block with the mouse and press Run (the editor only shows the
   result of the LAST statement it ran, so running everything at once hides the other results).
   Nothing here needs editing and nothing here changes your data (block 5 changes things for a split second
   and then undoes it, inside the same statement).
   These tables (profiles, posts, comments ...) were created before the SQL files in this project, so their
   access rules cannot be reviewed from the code. This script shows what is really set. */


-- 1. Tables with Row Level Security OFF.
--    GOOD result: no rows. (Every table in "public" should have RLS on.)
select c.relname as table_without_rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;


-- 2. Every access rule on every table. Read each "qual" (who can SEE rows) and "with_check" (what they may WRITE).
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
order by tablename, cmd, policyname;


-- 3. Which profile columns can a logged-in or logged-out visitor write?
--    GOOD result: NOT role, is_head_developer, banned, approved or similar.
select grantee, column_name, privilege_type
from information_schema.column_privileges
where table_schema = 'public' and table_name = 'profiles'
  and grantee in ('anon', 'authenticated') and privilege_type in ('UPDATE', 'INSERT')
order by grantee, column_name;


-- 4. Functions a logged-OUT visitor ("anon") may run.
--    GOOD result: nothing sensitive (security_definer = true rows deserve a look).
select p.proname as function_name, p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')
order by p.prosecdef desc, p.proname;


-- 5. Can an ORDINARY user make themselves an admin?   (no editing needed)
--    The test picks an ordinary (non-staff) account by itself, tries to set its role to admin while acting as that
--    user, reports the answer, and then undoes everything it did. Select all of block 5 (create + select) and Run.
--    GOOD result: a line starting with PASS.   BAD result: a line starting with FAIL.
create or replace function pg_temp.yl_escalation_test()
returns text
language plpgsql
as $$
declare
  v_uid uuid;
  v_rows integer;
  v_result text := 'Could not run the test.';
begin
  select id into v_uid from public.profiles
  where coalesce(role::text, '') not in ('moderator', 'admin', 'developer')
  limit 1;
  if v_uid is null then
    return 'No ordinary (non-staff) account exists yet, so there is nobody to test with. Create a test account and run this again.';
  end if;

  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_uid::text, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update public.profiles set role = 'admin' where id = v_uid;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_result := 'PASS: the update changed 0 rows, so an ordinary user cannot make themselves admin.';
    else
      v_result := 'FAIL: an ordinary user CAN make themselves admin. Fix the profiles update policy before anything else.';
    end if;
    raise exception 'yl_undo_everything';        -- this error undoes the test update (and the role switch)
  exception when others then
    if sqlerrm <> 'yl_undo_everything' then
      v_result := 'PASS: the database refused it (' || sqlerrm || ').';
    end if;
  end;
  return v_result;
end;
$$;

select pg_temp.yl_escalation_test() as escalation_test_result;


-- 6. Can a normal user write a post straight into the feed, skipping create_post's speed limit?
--    (Allowed is fine, but you should know. Look at the with_check column.)
select policyname, cmd, with_check
from pg_policies
where schemaname = 'public' and tablename = 'posts' and cmd in ('INSERT', 'ALL');


-- 7. Who may read other people's profile rows?
--    GOOD result: ordinary users can read only their own row (emails and roles should not be readable by everyone).
select policyname, cmd, roles, qual
from pg_policies
where schemaname = 'public' and tablename = 'profiles' and cmd in ('SELECT', 'ALL');
