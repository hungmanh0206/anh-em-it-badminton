begin;

-- 1. The Zalo name each linked member was last seen with, so "@Tên Zalo" in a message can be read as that member.
alter table public.zalo_member_links add column if not exists display_name text;

-- 2. A score an admin sent the bot, waiting for their «đúng» before it is saved (10 minutes).
create table public.zalo_pending_scores (
  chat_id text not null,
  sender_id text not null,
  session_id uuid not null references public.play_sessions(id) on delete cascade,
  match_no smallint not null check (match_no between 1 and 99),
  score_a smallint not null check (score_a between 0 and 99),
  score_b smallint not null check (score_b between 0 and 99),
  expires_at timestamptz not null,
  primary key (chat_id, sender_id)
);

-- 3. Questions the bot could not answer, or that a member said it got wrong, for admins to review (kept 30 days).
-- No Zalo id or name is stored: only the question, what the bot made of it and when.
create table public.zalo_unanswered (
  id bigint generated always as identity primary key,
  question text not null check (char_length(question) <= 500),
  reason text not null check (reason in ('not_understood', 'no_data', 'reported_wrong')),
  answer text check (char_length(answer) <= 500),
  created_at timestamptz not null default now()
);

create index zalo_unanswered_created_at on public.zalo_unanswered (created_at desc);

alter table public.zalo_pending_scores enable row level security;
alter table public.zalo_unanswered enable row level security;
revoke all on public.zalo_pending_scores, public.zalo_unanswered from anon, authenticated;
grant select, insert, update, delete on public.zalo_pending_scores, public.zalo_unanswered to service_role;

commit;
