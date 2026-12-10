begin;

create table public.zalo_link_codes (
  zalo_id text primary key,
  code_hash text unique not null,
  expires_at timestamptz not null
);

create table public.zalo_member_links (
  zalo_id text primary key,
  member_id uuid unique not null references public.profiles(id) on delete cascade
);

alter table public.zalo_link_codes enable row level security;
alter table public.zalo_member_links enable row level security;
revoke all on public.zalo_link_codes, public.zalo_member_links from anon, authenticated;
grant select, insert, update, delete on public.zalo_link_codes, public.zalo_member_links to service_role;

create function public.redeem_zalo_link(p_code_hash text, p_member_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  sender_id text;
begin
  delete from public.zalo_link_codes
  where code_hash = p_code_hash and expires_at > now()
  returning zalo_id into sender_id;
  if sender_id is null then
    return false;
  end if;

  insert into public.zalo_member_links (zalo_id, member_id)
  values (sender_id, p_member_id)
  on conflict (zalo_id) do nothing;
  return found;
end;
$$;

revoke all on function public.redeem_zalo_link(text, uuid) from public, anon, authenticated;
grant execute on function public.redeem_zalo_link(text, uuid) to service_role;

commit;
