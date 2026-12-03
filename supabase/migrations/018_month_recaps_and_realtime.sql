-- AI summary of a closed month (lib/month-recap.ts): a short write-up of the month's champion, podium and highlights,
-- written by an AI model when the month is closed and rewritten when its results change. One row per month.
-- An empty content means an Admin removed it on purpose (it is not written again on its own).
-- Also turns on realtime for session_recaps (017) and month_recaps, so a review written or removed by one member
-- appears on everyone's screen at once.
-- Review manually before applying (Supabase SQL editor); do not auto-apply to production. Safe to run more than once.
--
-- Rollback:
--   alter publication supabase_realtime drop table public.session_recaps;
--   drop table if exists public.month_recaps;

create table if not exists public.month_recaps (
  month date primary key,
  content text not null,
  -- Fingerprint of the results the summary was written from; a different one means it is out of date.
  source_hash text not null,
  model text,
  generated_at timestamptz not null default now()
);

alter table public.month_recaps enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'month_recaps' and policyname = 'month recaps are readable') then
    create policy "month recaps are readable" on public.month_recaps for select to authenticated using (true);
  end if;
end;
$$;
-- Writes go through server routes with the service role only (no insert/update/delete policies).

-- Realtime for both AI tables. The last statement lists the tables realtime sends: session_recaps and month_recaps
-- must be among them.
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'no supabase_realtime publication';
    return;
  end if;
  foreach t in array array['session_recaps', 'month_recaps'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
      raise notice 'added %', t;
    end if;
  end loop;
end $$;

select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by tablename;
