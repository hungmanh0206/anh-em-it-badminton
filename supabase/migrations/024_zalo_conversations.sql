begin;

-- The last few questions and answers between one member and the Zalo bot, so a follow-up ("thế còn Quý?") is understood.
-- Kept 30 minutes after the last message; only the server (service role) reads or writes it.
create table public.zalo_conversations (
  chat_id text not null,
  sender_id text not null,
  turns jsonb not null default '[]'::jsonb,
  expires_at timestamptz not null,
  primary key (chat_id, sender_id)
);

create index zalo_conversations_expires_at on public.zalo_conversations (expires_at);

alter table public.zalo_conversations enable row level security;
revoke all on public.zalo_conversations from anon, authenticated;
grant select, insert, update, delete on public.zalo_conversations to service_role;

commit;
