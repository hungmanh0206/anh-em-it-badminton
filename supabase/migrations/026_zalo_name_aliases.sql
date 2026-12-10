begin;

-- Zalo names that do not contain the member's name in the app (e.g. a handle), so the bot still recognises them in the
-- group. Filled by the admin in the SQL Editor; the names are not kept in this public repository.
create table public.zalo_name_aliases (
  zalo_name text primary key check (char_length(zalo_name) between 1 and 100),
  member_id uuid not null references public.profiles(id) on delete cascade
);

alter table public.zalo_name_aliases enable row level security;
revoke all on public.zalo_name_aliases from anon, authenticated;
grant select, insert, update, delete on public.zalo_name_aliases to service_role;

commit;
