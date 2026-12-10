begin;

create table public.zalo_read_context (
  chat_id text not null,
  sender_id text not null,
  kind text not null check (kind in ('ranking', 'member_ranking', 'title_race', 'match_lookup', 'match_prediction')),
  subject text,
  period jsonb,
  match_no smallint check (match_no between 1 and 99),
  expires_at timestamptz not null,
  primary key (chat_id, sender_id)
);

alter table public.zalo_read_context enable row level security;
revoke all on public.zalo_read_context from anon, authenticated;
grant select, insert, update, delete on public.zalo_read_context to service_role;

commit;
