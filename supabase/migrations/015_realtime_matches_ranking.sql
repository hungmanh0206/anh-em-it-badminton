-- Realtime for saved scores and the monthly ranking.
-- 007 added matches and monthly_results to the realtime publication, but on this database it never took effect:
-- on 2026-11-29 the publication held only attendance_change_requests, attendances, elo_ratings and play_sessions.
-- So a score saved on one phone did not appear on the others' schedule, history and stats, and their monthly
-- ranking only followed through the ELO change. Safe to run more than once. Run in the Supabase SQL Editor; the
-- last statement lists the tables realtime sends: matches and monthly_results must be among them.

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'no supabase_realtime publication';
    return;
  end if;
  foreach t in array array['matches', 'monthly_results', 'elo_ratings', 'play_sessions', 'attendances'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
      raise notice 'added %', t;
    end if;
  end loop;
end $$;

select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by tablename;
