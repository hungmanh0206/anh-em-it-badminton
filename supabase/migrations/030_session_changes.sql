-- A week's session moved to another day («Dời buổi») or not played («Hủy buổi»), set by Admin / Sub-admin in the app or
-- through the Zalo bot, so a change of day no longer needs a code change. One row per regular Saturday that changed.
-- Review manually before applying (Supabase SQL editor); do not auto-apply to production. Safe to run more than once.
--
-- Rollback:
--   alter publication supabase_realtime drop table public.session_changes;
--   drop table if exists public.session_changes;

create table if not exists public.session_changes (
  -- The Saturday the session belonged to.
  original_date date primary key,
  kind text not null check (kind in ('moved', 'cancelled')),
  -- The day it is played instead (moved only).
  session_date date unique,
  -- The time when it is not the usual 07:00 – 09:00 (moved only), e.g. '17:00 – 19:00'.
  session_time text check (session_time is null or char_length(session_time) <= 20),
  -- The day the change was made (Vietnam time): check-in for a moved session opens from then at the latest.
  changed_on date not null default ((now() at time zone 'Asia/Ho_Chi_Minh')::date),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'moved') = (session_date is not null)),
  check (kind = 'moved' or session_time is null)
);

alter table public.session_changes enable row level security;
revoke all on public.session_changes from anon, authenticated;
grant select on public.session_changes to authenticated;
grant select, insert, update, delete on public.session_changes to service_role;

-- Every member reads it; writes go through /api/session-change (Admin or Sub-admin) with the service role only.
drop policy if exists "session changes are readable" on public.session_changes;
create policy "session changes are readable" on public.session_changes for select to authenticated using (true);

-- Realtime, so a moved or cancelled session appears on every open screen at once.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'session_changes') then
    alter publication supabase_realtime add table public.session_changes;
  end if;
end $$;

-- Must list session_changes.
select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by tablename;
