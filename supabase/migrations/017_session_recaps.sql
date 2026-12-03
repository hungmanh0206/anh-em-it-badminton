-- AI recap of a played session (lib/session-recap.ts): a few lines of commentary written by an AI model once every match
-- of the session has a score, rewritten when a score changes. One row per session; deleting the session drops it.
-- Review manually before applying (Supabase SQL editor); do not auto-apply to production.
--
-- Rollback:
--   drop table if exists public.session_recaps;

create table if not exists public.session_recaps (
  session_id uuid primary key references public.play_sessions(id) on delete cascade,
  content text not null,
  -- Fingerprint of the results the recap was written from; a different one means the recap is out of date.
  source_hash text not null,
  model text,
  generated_at timestamptz not null default now()
);

alter table public.session_recaps enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'session_recaps' and policyname = 'session recaps are readable') then
    create policy "session recaps are readable" on public.session_recaps for select to authenticated using (true);
  end if;
end;
$$;
-- Writes go through server routes with the service role only (no insert/update/delete policies).
