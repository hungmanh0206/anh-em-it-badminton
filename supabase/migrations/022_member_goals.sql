-- Personal monthly goals (Thành viên page, lib/member-goal.ts): each member may set one goal for the month in progress
-- (reach an ELO, get into Level 1, win N matches, a win rate, come to N sessions). Everyone can read them; only the
-- member sets, changes or removes their own, through /api/member-goal.
-- Review manually before applying (Supabase SQL editor); do not auto-apply to production. Safe to run more than once.
--
-- Rollback:
--   drop table if exists public.member_goals;

create table if not exists public.member_goals (
  member_id uuid not null references public.profiles(id) on delete cascade,
  month date not null,
  kind text not null check (kind in ('elo', 'level1', 'wins', 'winrate', 'attendance')),
  target numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (member_id, month)
);

alter table public.member_goals enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'member_goals' and policyname = 'member goals are readable') then
    create policy "member goals are readable" on public.member_goals for select to authenticated using (true);
  end if;
end;
$$;
-- Writes go through /api/member-goal with the service role only (no insert/update/delete policies).
