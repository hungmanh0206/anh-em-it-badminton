begin;

-- What the club teaches the Zalo bot («nhớ là …»), and lessons the bot drafts itself when a member corrects one of its
-- answers. Every answer of the bot (and of «Hỏi AI» in the app) takes the approved lessons into account. The admin's own
-- lessons are approved at once; the others wait for the admin to approve them in the app (Zalo window).
create table public.zalo_lessons (
  id bigint generated always as identity primary key,
  lesson text not null check (char_length(lesson) between 3 and 300),
  source text not null check (source in ('taught', 'correction')),
  author text check (author is null or char_length(author) <= 100),
  context text check (context is null or char_length(context) <= 600),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

create index zalo_lessons_approved_created on public.zalo_lessons (approved, created_at);

alter table public.zalo_lessons enable row level security;
revoke all on public.zalo_lessons from anon, authenticated;
grant select, insert, update, delete on public.zalo_lessons to service_role;

commit;
