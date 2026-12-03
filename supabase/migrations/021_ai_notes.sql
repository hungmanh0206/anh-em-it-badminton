-- Short AI texts that are not tied to one table row: the preview of a session before it is played
-- (key "preview:<session id>", lib/session-preview.ts) and the month's title race (key "race:<YYYY-MM-01>",
-- lib/month-race.ts). Rewritten only when what they were written from changes; an empty content means someone removed
-- it on purpose. Realtime is on, so a change shows on every open screen at once.
-- Review manually before applying (Supabase SQL editor); do not auto-apply to production. Safe to run more than once.
--
-- Rollback:
--   alter publication supabase_realtime drop table public.ai_notes;
--   drop table if exists public.ai_notes;

create table if not exists public.ai_notes (
  key text primary key,
  content text not null,
  -- Fingerprint of what the note was written from; a different one means it is out of date.
  source_hash text not null,
  model text,
  generated_at timestamptz not null default now()
);

alter table public.ai_notes enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ai_notes' and policyname = 'ai notes are readable') then
    create policy "ai notes are readable" on public.ai_notes for select to authenticated using (true);
  end if;
end;
$$;
-- Writes go through server routes with the service role only (no insert/update/delete policies).

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ai_notes') then
    alter publication supabase_realtime add table public.ai_notes;
  end if;
end $$;

-- The tables realtime sends: ai_notes must be among them.
select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by tablename;
