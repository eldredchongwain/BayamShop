-- 0017: admins are listed by email (checked against the signed-in, code-verified email),
-- so a new admin works on first sign-in without needing an account to exist first.
create table if not exists public.admin_emails (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);
alter table public.admin_emails enable row level security;
insert into public.admin_emails (email) values ('ayongnestudio@gmail.com') on conflict do nothing;
delete from public.admins; -- the old account-based list is no longer used

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from admin_emails where email = lower(coalesce(auth.email(), '')))
$$;
-- Add another admin:  insert into admin_emails (email) values ('someone@example.com');
