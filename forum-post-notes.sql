-- Run once in the Supabase SQL editor, after forum-push.sql. Records which post was cheered, reacted to or commented on.
create table if not exists public.post_notes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id bigint not null references public.posts(id) on delete cascade,
  kind text not null, snippet text not null default '', created_at timestamptz not null default now());
alter table public.post_notes enable row level security;
revoke all on public.post_notes from public, anon, authenticated;
grant select on public.post_notes to authenticated;
drop policy if exists post_notes_own on public.post_notes;
create policy post_notes_own on public.post_notes for select to authenticated using (user_id = auth.uid());

create or replace function public.ylz_post_note() returns trigger language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new); p record; v_kind text; v_actor uuid; v_to uuid;
begin
  select author_id, left(regexp_replace(content, '\s+', ' ', 'g'), 60) as snip into p from posts where id = new.post_id;
  if not found then return new; end if;
  if tg_table_name = 'post_hypes' then
    v_kind := (j->>'kind') || case when j->>'comment_id' is null then '' else '_comment' end;
    v_actor := (j->>'sender_id')::uuid; v_to := (j->>'recipient_id')::uuid;
  elsif tg_table_name = 'post_reactions' then
    v_kind := j->>'reaction'; v_actor := (j->>'user_id')::uuid; v_to := p.author_id;
  else
    if coalesce(j->>'status', 'published') <> 'published' then return new; end if;
    v_kind := 'comment'; v_actor := coalesce(j->>'author_id', j->>'user_id')::uuid; v_to := p.author_id;
  end if;
  if v_to is null or v_to = v_actor then return new; end if;
  insert into post_notes (user_id, post_id, kind, snippet) values (v_to, new.post_id, v_kind, p.snip);
  delete from post_notes where user_id = v_to and created_at < now() - interval '30 days';
  begin
    perform push_hook(jsonb_build_object('event', 'cheer', 'user', v_to, 'kind', v_kind, 'post', new.post_id, 'snippet', p.snip));
  exception when others then null; end;
  return new;
exception when others then return new; -- a notification must never block a post
end $$;
do $$ declare t text; begin
  foreach t in array array['post_hypes', 'post_reactions', 'comments'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists ylz_post_note on public.%I', t);
      execute format('create trigger ylz_post_note after insert on public.%I for each row execute function public.ylz_post_note()', t);
    end if;
  end loop;
  if to_regclass('public.post_hypes') is not null then drop trigger if exists push_cheer on public.post_hypes; end if;
end $$;
