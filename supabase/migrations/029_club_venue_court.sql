-- The court number inside the venue («Sân 3», «3, 4», «A2»), for the usual court and a session's own alike. Optional.
-- Review manually before applying (Supabase SQL editor); do not auto-apply to production. Safe to run more than once.
--
-- Rollback:
--   alter table public.club_venues drop column if exists court;

alter table public.club_venues add column if not exists court text;

alter table public.club_venues drop constraint if exists club_venues_court_length;
alter table public.club_venues add constraint club_venues_court_length check (court is null or char_length(court) between 1 and 20);

-- Must list the column «court».
select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = 'club_venues' order by ordinal_position;
