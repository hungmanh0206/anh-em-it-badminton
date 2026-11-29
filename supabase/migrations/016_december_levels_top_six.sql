-- December 2026 ranking: level_next_month by the top 6 ELO.
-- November was closed on 2026-11-28, before Level 1 became the top 6 (014), so December's rows were created with the
-- top-4 split. This sets them the way the month close does now: active members ranked by ELO (ties by member id),
-- the first 6 Level 1, the others Level 2. Only month 2026-12-01 changes; profiles already follow the top 6 (014).
-- Safe to run more than once. Run in the Supabase SQL Editor; the last statement lists December's rows by ELO.

with ranked as (
  select p.id as member_id,
         row_number() over (order by coalesce(r.elo_rating, 1000) desc, p.id asc) as position
    from public.profiles p
    left join public.elo_ratings r on r.member_id = p.id
   where p.is_active
)
update public.monthly_results mr
   set level_next_month = case when ranked.position <= 6 then '1'::public.member_level else '2'::public.member_level end
  from ranked
 where mr.month = date '2026-12-01'
   and mr.member_id = ranked.member_id;

select p.full_name, round(r.elo_rating, 1) as elo, mr.level_next_month, p.level as level_now
  from public.monthly_results mr
  join public.profiles p on p.id = mr.member_id
  left join public.elo_ratings r on r.member_id = mr.member_id
 where mr.month = date '2026-12-01'
 order by r.elo_rating desc nulls last;
