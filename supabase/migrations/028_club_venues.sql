-- Where the club plays (the Home card, the check-in window, the bot's morning reminder): the usual court in the row
-- 'default', and a row per session date ('2026-12-19') when that one session moves to another court.
-- Review manually before applying (Supabase SQL editor); do not auto-apply to production. Safe to run more than once.
--
-- Rollback:
--   alter publication supabase_realtime drop table public.club_venues;
--   drop table if exists public.club_venues;

create table if not exists public.club_venues (
  key text primary key check (key = 'default' or key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  name text not null check (char_length(name) between 1 and 80),
  address text not null check (char_length(address) between 1 and 200),
  -- A Google Maps link; without one the app searches Maps for the name and address.
  map_url text check (map_url is null or (map_url like 'https://%' and char_length(map_url) <= 1000)),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

alter table public.club_venues enable row level security;
revoke all on public.club_venues from anon, authenticated;
grant select on public.club_venues to authenticated;
grant select, insert, update, delete on public.club_venues to service_role;

-- Every member reads it; writes go through POST / DELETE /api/venue (Admin or Sub-admin) with the service role only.
drop policy if exists "club venues are readable" on public.club_venues;
create policy "club venues are readable" on public.club_venues for select to authenticated using (true);

-- Realtime, so a changed court appears on every open screen at once.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'club_venues') then
    alter publication supabase_realtime add table public.club_venues;
  end if;
end $$;

-- Must list club_venues.
select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by tablename;
