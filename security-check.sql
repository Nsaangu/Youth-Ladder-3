/* Youth Ladder Zambia: read-only security check for your Supabase database
   Paste into Supabase -> SQL Editor and run each block. NOTHING here changes data (the one test in block 5 is rolled back).
   These tables (profiles, posts, comments ...) were created before the SQL files in this project, so their access rules
   cannot be reviewed from the code. This script shows you what is really set. */

-- 1. Tables with Row Level Security OFF. Expect: no rows (every table in "public" should have RLS on).
select c.relname as table_without_rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

-- 2. Every access rule on the important tables. Read each "qual" (who can see) and "with_check" (what they may write).
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
order by tablename, cmd, policyname;

-- 3. Which profile columns can a logged-in user write? Expect: NOT role, is_head_developer, banned, approved or similar.
select grantee, column_name, privilege_type
from information_schema.column_privileges
where table_schema = 'public' and table_name = 'profiles' and grantee in ('anon', 'authenticated') and privilege_type in ('UPDATE', 'INSERT')
order by grantee, column_name;

-- 4. Functions that "anon" (not logged in) may run. Expect: nothing sensitive (every security definer function should be authenticated-only).
select p.proname as function_name, p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') and p.prokind = 'f'
order by p.prosecdef desc, p.proname;

-- 5. Privilege-escalation test. Replace BOTH placeholders with the id of an ORDINARY test account (not staff).
--    Expected: an error ("permission denied") or "UPDATE 0". If it says UPDATE 1, anyone can make themselves admin: fix that policy first.
begin;
  set local role authenticated;
  select set_config('request.jwt.claims', json_build_object('sub', 'PUT-A-NORMAL-USER-ID-HERE', 'role', 'authenticated')::text, true);
  update public.profiles set role = 'admin' where id = 'PUT-A-NORMAL-USER-ID-HERE';
rollback;

-- 6. Can a normal user write a post straight into the feed, skipping create_post's speed limit? (allowed is fine, but you should know)
select policyname, cmd, with_check from pg_policies where schemaname = 'public' and tablename = 'posts' and cmd in ('INSERT', 'ALL');

-- 7. Who may read other people's profile rows? (emails and roles should not be readable by everyone)
select policyname, cmd, roles, qual from pg_policies where schemaname = 'public' and tablename = 'profiles' and cmd in ('SELECT', 'ALL');
