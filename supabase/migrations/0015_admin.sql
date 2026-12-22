-- 0015: Bayam admin page (?admin). Only accounts listed in public.admins can use these functions.

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.admins enable row level security; -- no policies: nobody reads it from the app

-- Eldred's account (the one that owns Test Shop). Add others with:
--   insert into admins (user_id) select id from auth.users where email = 'someone@example.com';
insert into public.admins (user_id) select id from auth.users where email = 'mceldred23@gmail.com' on conflict do nothing;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid())
$$;
grant execute on function public.is_admin() to authenticated;

-- The seller guard applies to direct changes from the app (role "authenticated"),
-- not to trusted server functions such as admin_set_plan / apply_payment, which run as their owner.
create or replace function public.protect_shop_fields() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.verified := old.verified;
    new.plan := old.plan;
    new.plan_until := old.plan_until;
    new.owner_id := old.owner_id;
    new.stripe_customer_id := old.stripe_customer_id;
    new.stripe_subscription_id := old.stripe_subscription_id;
    new.auto_renew := old.auto_renew;
  end if;
  return new;
end $$;

-- Reports can be cleared by an admin; cleared reports no longer count towards hiding a shop.
alter table public.reports add column if not exists cleared_at timestamptz;
create or replace function public.shop_is_public(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select s.listed and (select count(distinct coalesce(r.ip_hash, r.id::text)) from reports r
                        where r.shop_id = s.id and r.cleared_at is null and r.created_at > now() - interval '30 days') < 3
  from shops s where s.id = p_shop
$$;

create or replace function public.admin_overview() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return json_build_object(
    'shops', (select count(*) from shops),
    'new_shops_7d', (select count(*) from shops where created_at > now() - interval '7 days'),
    'pro', (select count(*) from shops where shop_plan(id) = 'pro'),
    'premium', (select count(*) from shops where shop_plan(id) = 'premium'),
    'open_requests', (select count(*) from plan_requests where handled_at is null),
    'paid_month', (select coalesce(sum(amount), 0) from payments where status = 'paid' and paid_at >= date_trunc('month', now() at time zone 'Africa/Douala') at time zone 'Africa/Douala'),
    'paid_total', (select coalesce(sum(amount), 0) from payments where status = 'paid'),
    'orders_7d', (select count(*) from orders where created_at > now() - interval '7 days'),
    'delivered_7d', (select count(*) from orders where status = 'delivered' and delivered_at > now() - interval '7 days'),
    'hidden_shops', (select count(*) from shops s where s.listed and not shop_is_public(s.id))
  );
end $$;

create or replace function public.admin_requests()
returns table (id uuid, shop_id uuid, handle text, shop_name text, phone text, plan text, created_at timestamptz, current_plan text, plan_until timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return query select r.id, s.id, s.handle, s.name, s.phone, r.plan, r.created_at, shop_plan(s.id), s.plan_until
    from plan_requests r join shops s on s.id = r.shop_id where r.handled_at is null order by r.created_at;
end $$;

create or replace function public.admin_payments(p_limit int default 50)
returns table (id uuid, handle text, shop_name text, plan text, months int, amount int, method text, provider text, status text, error text, created_at timestamptz, paid_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return query select p.id, s.handle, s.name, p.plan, p.months, p.amount, p.method, p.provider, p.status, p.error, p.created_at, p.paid_at
    from payments p join shops s on s.id = p.shop_id order by p.created_at desc limit least(greatest(p_limit, 1), 200);
end $$;

create or replace function public.admin_shops(p_q text default null)
returns table (id uuid, handle text, name text, phone text, city text, hood text, plan text, plan_until timestamptz, verified boolean,
               listed boolean, is_public boolean, products bigint, orders bigint, delivered bigint, open_reports bigint, created_at timestamptz, owner_email text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return query select s.id, s.handle, s.name, s.phone, s.city, s.hood, shop_plan(s.id), s.plan_until, s.verified,
      s.listed, shop_is_public(s.id),
      (select count(*) from products p where p.shop_id = s.id and p.active),
      (select count(*) from orders o where o.shop_id = s.id),
      (select count(*) from orders o where o.shop_id = s.id and o.status = 'delivered'),
      (select count(*) from reports r where r.shop_id = s.id and r.cleared_at is null),
      s.created_at, u.email::text
    from shops s left join auth.users u on u.id = s.owner_id
    where p_q is null or trim(p_q) = '' or norm(s.name || ' ' || s.handle || ' ' || coalesce(s.phone,'') || ' ' || s.city || ' ' || s.hood) like '%' || norm(trim(p_q)) || '%'
    order by s.created_at desc limit 200;
end $$;

create or replace function public.admin_reports()
returns table (id uuid, shop_id uuid, handle text, shop_name text, reason text, details text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return query select r.id, s.id, s.handle, s.name, r.reason, r.details, r.created_at
    from reports r join shops s on s.id = r.shop_id where r.cleared_at is null order by r.created_at desc limit 200;
end $$;

-- Actions
create or replace function public.admin_set_plan(p_shop uuid, p_plan text, p_months int default 1) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare h text;
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  select handle into h from shops where id = p_shop;
  if h is null then raise exception 'shop_not_found'; end if;
  return activate_plan(h, p_plan, p_months);
end $$;

create or replace function public.admin_set_verified(p_shop uuid, p_verified boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  update shops set verified = p_verified where id = p_shop;
end $$;

create or replace function public.admin_dismiss_request(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  update plan_requests set handled_at = now() where id = p_request;
end $$;

create or replace function public.admin_clear_reports(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  update reports set cleared_at = now() where shop_id = p_shop and cleared_at is null;
end $$;

revoke execute on function public.admin_overview(), public.admin_requests(), public.admin_payments(int), public.admin_shops(text),
  public.admin_reports(), public.admin_set_plan(uuid,text,int), public.admin_set_verified(uuid,boolean),
  public.admin_dismiss_request(uuid), public.admin_clear_reports(uuid) from public, anon;
grant execute on function public.admin_overview(), public.admin_requests(), public.admin_payments(int), public.admin_shops(text),
  public.admin_reports(), public.admin_set_plan(uuid,text,int), public.admin_set_verified(uuid,boolean),
  public.admin_dismiss_request(uuid), public.admin_clear_reports(uuid) to authenticated;
