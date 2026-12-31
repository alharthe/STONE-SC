create table if not exists public.activation_requests (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 status public.document_status not null default 'pending',
 requested_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 notes text not null default ''
);
alter table public.activation_requests enable row level security;
grant select, insert, update on public.activation_requests to authenticated;
revoke delete on public.activation_requests from authenticated;
create unique index if not exists activation_requests_one_pending_per_user on public.activation_requests(owner_id) where status='pending';
create index if not exists activation_requests_status_requested_idx on public.activation_requests(status,requested_at);

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.guard_activation_review()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.owner_id is distinct from old.owner_id or new.id is distinct from old.id then
    raise exception 'Activation request ownership cannot be changed';
  end if;
  if old.status <> 'pending' or new.status not in ('approved','rejected') then
    raise exception 'Only pending requests can be reviewed';
  end if;
  if new.reviewed_by is distinct from auth.uid() then
    raise exception 'Reviewer identity mismatch';
  end if;
  new.reviewed_at := now();
  return new;
end;
$$;

create or replace function private.apply_activation_approval()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'approved' and old.status = 'pending' then
    update public.profiles set status = 'active' where id = new.owner_id;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_activation_review() from public, anon, authenticated;
revoke all on function private.apply_activation_approval() from public, anon, authenticated;

drop trigger if exists activation_request_guard on public.activation_requests;
create trigger activation_request_guard before update on public.activation_requests
for each row execute function private.guard_activation_review();
drop trigger if exists activation_request_approved on public.activation_requests;
create trigger activation_request_approved after update on public.activation_requests
for each row execute function private.apply_activation_approval();

drop policy if exists activation_requests_read_own on public.activation_requests;
create policy activation_requests_read_own on public.activation_requests for select to authenticated
using (owner_id = (select auth.uid()) or exists (
 select 1 from public.sector_memberships m where m.user_id = (select auth.uid())
 and m.sector_id = 'government' and m.role_key in ('owner','director','deputy_director','admin','manager')
));
drop policy if exists activation_requests_insert_own on public.activation_requests;
create policy activation_requests_insert_own on public.activation_requests for insert to authenticated
with check (owner_id = (select auth.uid()) and status = 'pending' and reviewed_by is null and reviewed_at is null and notes = '');
drop policy if exists activation_requests_review_government on public.activation_requests;
create policy activation_requests_review_government on public.activation_requests for update to authenticated
using (status = 'pending' and exists (
 select 1 from public.sector_memberships m where m.user_id = (select auth.uid())
 and m.sector_id = 'government' and m.role_key in ('owner','director','deputy_director','admin','manager')
))
with check (status in ('approved','rejected') and reviewed_by = (select auth.uid()) and exists (
 select 1 from public.sector_memberships m where m.user_id = (select auth.uid())
 and m.sector_id = 'government' and m.role_key in ('owner','director','deputy_director','admin','manager')
));