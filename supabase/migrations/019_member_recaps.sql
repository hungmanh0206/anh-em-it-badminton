-- AI comment on a member's form (lib/member-recap.ts), shown on their Thành viên page: written the first time the page
-- is opened and rewritten when the member's results change. One row per member; an empty content means someone removed
-- it on purpose. Realtime is on, so a change shows on every open page at once.
-- Review manually before applying (Supabase SQL editor); do not auto-apply to production. Safe to run more than once.
--
-- Rollback:
--   alter publication supabase_realtime drop table public.member_recaps;
--   drop table if exists public.member_recaps;

create table if not exists public.member_recaps (
  member_id uuid primary key references public.profiles(id) on delete cascade,
  content text not null,
  -- Fingerprint of the results the comment was written from; a different one means it is out of date.
  source_hash text not null,
  model text,
  generated_at timestamptz not null default now()
);

alter table public.member_recaps enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'member_recaps' and policyname = 'member recaps are readable') then
    create policy "member recaps are readable" on public.member_recaps for select to authenticated using (true);
  end if;
end;
$$;
-- Writes go through server routes with the service role only (no insert/update/delete policies).

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'member_recaps') then
    alter publication supabase_realtime add table public.member_recaps;
  end if;
end $$;

-- The tables realtime sends: member_recaps must be among them.
select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by tablename;
