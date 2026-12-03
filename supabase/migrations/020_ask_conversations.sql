-- "Hỏi AI" conversations (app/ui/ask-club.tsx, app/api/ask): each member's own chats with the AI about the club, kept
-- so they can come back to them on any device, rename or delete them. A member only ever reads their own.
-- Review manually before applying (Supabase SQL editor); do not auto-apply to production. Safe to run more than once.
--
-- Rollback:
--   drop table if exists public.ask_conversations;

create table if not exists public.ask_conversations (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  -- [{ "role": "user" | "assistant", "content": "..." }, ...], oldest first.
  turns jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ask_conversations_member_updated_idx on public.ask_conversations (member_id, updated_at desc);

alter table public.ask_conversations enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ask_conversations' and policyname = 'members read their own conversations') then
    create policy "members read their own conversations" on public.ask_conversations for select to authenticated using (member_id = auth.uid());
  end if;
end;
$$;
-- Writes go through /api/ask with the service role only (no insert/update/delete policies).
