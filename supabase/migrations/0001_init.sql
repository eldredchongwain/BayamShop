-- Bayam shop kit: initial schema
-- Sellers sign in (Supabase Auth). Buyers don't need an account:
-- they place, track and review orders through the functions below,
-- which check everything on the server.

create extension if not exists pgcrypto;

-- ---------- helpers ----------
create or replace function public.digits(p text) returns text
language sql immutable as $$ select regexp_replace(coalesce(p,''), '\D', '', 'g') $$;

create or replace function public.short_code(n int default 8) returns text
language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random()*32)::int, 1), '')
  from generate_series(1, n)
$$;

-- ---------- tables ----------
create table public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  handle text not null unique check (handle ~ '^[a-z0-9][a-z0-9-]{2,29}$'),
  phone text not null check (char_length(public.digits(phone)) between 8 and 15),
  city text not null check (city in ('Douala','Yaoundé','Buea','Bamenda','Bafoussam','Limbe','Garoua','Kribi','Other')),
  hood text not null check (char_length(hood) between 2 and 60),
  verified boolean not null default false,
  plan text not null default 'free' check (plan in ('free','pro')),
  show_on_leaderboard boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  price int not null check (price between 100 and 10000000),
  stock int not null default 1 check (stock >= 0),
  photo_path text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.products (shop_id) where active;

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  tracking_code text not null unique default public.short_code(8),
  shop_id uuid not null references public.shops(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  buyer_name text not null check (char_length(buyer_name) between 1 and 60),
  buyer_phone text not null check (char_length(buyer_phone) between 8 and 15),
  hood text not null check (char_length(hood) between 2 and 80),
  pay_method text not null check (pay_method in ('mtn_momo','orange_money')),
  price int not null,
  discount int not null default 0,
  deposit int not null,
  status text not null default 'deposit_pending'
    check (status in ('deposit_pending','deposit_paid','packed','rider_booked','delivered','cancelled')),
  rider_name text,
  rider_fare int,
  referral_code text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index on public.orders (shop_id, created_at desc);
create index on public.orders (shop_id, delivered_at) where status = 'delivered';

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  order_id uuid not null unique references public.orders(id) on delete cascade,
  buyer_name text not null,
  rating int not null check (rating between 1 and 5),
  body text check (char_length(body) <= 400),
  created_at timestamptz not null default now()
);

create table public.drops (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  starts_at timestamptz not null,
  watchers int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.drops (shop_id, starts_at);

-- A buyer gets one code per shop after their first delivered order.
create table public.referral_codes (
  code text primary key,
  shop_id uuid not null references public.shops(id) on delete cascade,
  buyer_phone text not null,
  uses int not null default 0,
  rewards_claimed int not null default 0,
  unique (shop_id, buyer_phone)
);

-- ---------- row level security ----------
alter table public.shops enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.reviews enable row level security;
alter table public.drops enable row level security;
alter table public.referral_codes enable row level security;

create policy "shops are public" on public.shops for select using (true);
create policy "owner creates shop" on public.shops for insert to authenticated with check (owner_id = auth.uid() and verified = false and plan = 'free');
create policy "owner edits shop" on public.shops for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- verified and plan can't be changed by the seller directly
create or replace function public.protect_shop_fields() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' then
    new.verified := old.verified;
    new.plan := old.plan;
    new.owner_id := old.owner_id;
  end if;
  return new;
end $$;
create trigger shops_protect before update on public.shops for each row execute function public.protect_shop_fields();

create policy "active products are public" on public.products for select using (active or shop_id in (select id from public.shops where owner_id = auth.uid()));
create policy "owner adds products" on public.products for insert to authenticated with check (shop_id in (select id from public.shops where owner_id = auth.uid()));
create policy "owner edits products" on public.products for update to authenticated using (shop_id in (select id from public.shops where owner_id = auth.uid()));
create policy "owner deletes products" on public.products for delete to authenticated using (shop_id in (select id from public.shops where owner_id = auth.uid()));

-- Free plan: at most 10 active products
create or replace function public.check_product_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; p text;
begin
  select plan into p from shops where id = new.shop_id;
  if p = 'free' and new.active then
    select count(*) into n from products where shop_id = new.shop_id and active and id <> new.id;
    if n >= 10 then raise exception 'free_plan_limit' using hint = 'The free plan holds 10 products.'; end if;
  end if;
  return new;
end $$;
create trigger products_limit before insert or update of active on public.products for each row execute function public.check_product_limit();

-- Orders: only the seller reads them; changes go through functions.
create policy "owner reads orders" on public.orders for select to authenticated using (shop_id in (select id from public.shops where owner_id = auth.uid()));

create policy "reviews are public" on public.reviews for select using (true);

create policy "drops are public" on public.drops for select using (true);
create policy "owner adds drops" on public.drops for insert to authenticated with check (shop_id in (select id from public.shops where owner_id = auth.uid()));
create policy "owner deletes drops" on public.drops for delete to authenticated using (shop_id in (select id from public.shops where owner_id = auth.uid()));

create policy "owner reads referral codes" on public.referral_codes for select to authenticated using (shop_id in (select id from public.shops where owner_id = auth.uid()));

-- ---------- buyer functions (no account needed) ----------

-- Place an order. Price, deposit and discounts are worked out here, never trusted from the browser.
create or replace function public.place_order(
  p_product uuid, p_buyer_name text, p_buyer_phone text, p_hood text, p_pay text, p_ref text default null)
returns table (tracking_code text, price int, discount int, deposit int, balance int, shop_name text, pay_method text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare pr products; sh shops; ph text := digits(p_buyer_phone); disc int := 0; rc referral_codes; own referral_codes; o orders;
begin
  select * into pr from products where id = p_product for update;
  if not found or not pr.active then raise exception 'product_unavailable'; end if;
  if pr.stock < 1 then raise exception 'sold_out'; end if;
  if char_length(ph) not between 8 and 15 then raise exception 'bad_phone'; end if;
  if p_pay not in ('mtn_momo','orange_money') then raise exception 'bad_pay_method'; end if;
  select * into sh from shops where id = pr.shop_id;

  -- someone else's referral code: 500 FCFA off a first order at this shop
  if coalesce(trim(p_ref),'') <> '' then
    select * into rc from referral_codes where code = upper(trim(p_ref)) and shop_id = sh.id;
    if found and rc.buyer_phone <> ph and not exists (select 1 from orders where shop_id = sh.id and buyer_phone = ph and status <> 'cancelled') then
      disc := 500;
    end if;
  end if;
  -- the buyer's own code: 10% off once per 3 friends who ordered
  select * into own from referral_codes where shop_id = sh.id and buyer_phone = ph for update;
  if found and own.uses / 3 > own.rewards_claimed then
    disc := disc + round(pr.price * 0.10);
    update referral_codes set rewards_claimed = rewards_claimed + 1 where code = own.code;
  end if;
  disc := least(disc, pr.price - 100);

  insert into orders (shop_id, product_id, product_name, buyer_name, buyer_phone, hood, pay_method, price, discount, deposit, referral_code)
  values (sh.id, pr.id, pr.name, trim(p_buyer_name), ph, trim(p_hood), p_pay, pr.price, disc,
          (ceil((pr.price - disc) * 0.20 / 50.0) * 50)::int, case when disc > 0 and rc.code is not null then rc.code end)
  returning * into o;

  if o.referral_code is not null then update referral_codes set uses = uses + 1 where code = o.referral_code; end if;
  update products set stock = stock - 1 where id = pr.id;

  return query select o.tracking_code, o.price, o.discount, o.deposit, o.price - o.discount - o.deposit, sh.name, o.pay_method;
end $$;

-- Track an order with its code and the buyer's phone number.
create or replace function public.track_order(p_code text, p_phone text)
returns table (tracking_code text, product_name text, shop_name text, shop_handle text, status text,
               price int, discount int, deposit int, rider_name text, created_at timestamptz, delivered_at timestamptz,
               my_referral_code text, can_review boolean)
language sql security definer set search_path = public stable as $$
  select o.tracking_code, o.product_name, s.name, s.handle, o.status, o.price, o.discount, o.deposit, o.rider_name, o.created_at, o.delivered_at,
         (select code from referral_codes r where r.shop_id = o.shop_id and r.buyer_phone = o.buyer_phone),
         o.status = 'delivered' and not exists (select 1 from reviews v where v.order_id = o.id)
  from orders o join shops s on s.id = o.shop_id
  where o.tracking_code = upper(trim(p_code)) and o.buyer_phone = digits(p_phone)
$$;

-- Review a delivered order (one review per order).
create or replace function public.leave_review(p_code text, p_phone text, p_rating int, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where tracking_code = upper(trim(p_code)) and buyer_phone = digits(p_phone);
  if not found then raise exception 'order_not_found'; end if;
  if o.status <> 'delivered' then raise exception 'not_delivered'; end if;
  insert into reviews (shop_id, order_id, buyer_name, rating, body) values (o.shop_id, o.id, o.buyer_name, p_rating, nullif(trim(p_body),''));
end $$;

-- "Remind me" on a drop.
create or replace function public.remind_drop(p_drop uuid) returns int
language sql security definer set search_path = public as $$
  update drops set watchers = watchers + 1 where id = p_drop and starts_at > now() - interval '1 hour' returning watchers
$$;

-- ---------- seller functions ----------

-- Days in a row (Douala time) with at least one delivered order, counting today or yesterday.
create or replace function public.sales_streak(p_shop uuid) returns int
language plpgsql security definer set search_path = public stable as $$
declare d date := (now() at time zone 'Africa/Douala')::date; n int := 0; days date[];
begin
  select array_agg(distinct (delivered_at at time zone 'Africa/Douala')::date) into days
  from orders where shop_id = p_shop and status = 'delivered' and delivered_at > now() - interval '400 days';
  if days is null then return 0; end if;
  if not d = any(days) then d := d - 1; end if;
  while d = any(days) loop n := n + 1; d := d - 1; end loop;
  return n;
end $$;

-- Public shop stats: rating, review count, hot-seller badge.
create or replace function public.shop_public_stats(p_shop uuid)
returns table (rating numeric, reviews int, streak int)
language sql security definer set search_path = public stable as $$
  select (select round(avg(rating)::numeric, 1) from reviews where shop_id = p_shop),
         (select count(*)::int from reviews where shop_id = p_shop),
         public.sales_streak(p_shop)
$$;

create or replace function public.my_stats()
returns table (week_sales int, open_orders int, streak int, delivered_days date[])
language sql security definer set search_path = public stable as $$
  with s as (select id from shops where owner_id = auth.uid())
  select
    coalesce((select sum(price - discount)::int from orders o, s where o.shop_id = s.id and o.status = 'delivered'
              and o.delivered_at >= date_trunc('week', now() at time zone 'Africa/Douala') at time zone 'Africa/Douala'), 0),
    (select count(*)::int from orders o, s where o.shop_id = s.id and o.status not in ('delivered','cancelled')),
    (select public.sales_streak(s.id) from s),
    (select array_agg(distinct (o.delivered_at at time zone 'Africa/Douala')::date) from orders o, s
      where o.shop_id = s.id and o.status = 'delivered' and o.delivered_at > now() - interval '8 days')
$$;

-- Move an order forward. Only the shop owner can call it, and only along the allowed steps.
create or replace function public.set_order_status(p_order uuid, p_status text, p_rider text default null, p_fare int default null)
returns void language plpgsql security definer set search_path = public as $$
declare o orders; ok boolean;
begin
  select o2.* into o from orders o2 join shops s on s.id = o2.shop_id where o2.id = p_order and s.owner_id = auth.uid() for update of o2;
  if not found then raise exception 'order_not_found'; end if;
  ok := (o.status, p_status) in (
    ('deposit_pending','deposit_paid'), ('deposit_paid','packed'), ('packed','rider_booked'), ('rider_booked','delivered'),
    ('deposit_pending','cancelled'), ('deposit_paid','cancelled'), ('packed','cancelled'));
  if not ok then raise exception 'bad_transition'; end if;
  update orders set status = p_status,
    rider_name = case when p_status = 'rider_booked' then p_rider else rider_name end,
    rider_fare = case when p_status = 'rider_booked' then p_fare else rider_fare end,
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end
  where id = o.id;
  if p_status = 'cancelled' and o.product_id is not null then
    update products set stock = stock + 1 where id = o.product_id;
  end if;
  -- first delivered order: give the buyer a referral code for this shop
  if p_status = 'delivered' then
    insert into referral_codes (code, shop_id, buyer_phone)
    select upper(left(regexp_replace(s.handle, '[^a-z0-9]', '', 'g'), 6)) || short_code(4), s.id, o.buyer_phone
    from shops s where s.id = o.shop_id
    on conflict (shop_id, buyer_phone) do nothing;
  end if;
end $$;

-- Weekly leaderboard for one neighbourhood (delivered sales since Monday, Douala time).
create or replace function public.leaderboard(p_city text, p_hood text)
returns table (shop_name text, handle text, total int)
language sql security definer set search_path = public stable as $$
  select s.name, s.handle, coalesce(sum(o.price - o.discount), 0)::int as total
  from shops s left join orders o on o.shop_id = s.id and o.status = 'delivered'
    and o.delivered_at >= date_trunc('week', now() at time zone 'Africa/Douala') at time zone 'Africa/Douala'
  where s.city = p_city and lower(s.hood) = lower(trim(p_hood)) and s.show_on_leaderboard
  group by s.id order by total desc limit 20
$$;

-- Lock down function access: buyers (anon) get only the buyer functions.
revoke execute on all functions in schema public from public, anon;
grant execute on function public.place_order(uuid,text,text,text,text,text), public.track_order(text,text),
  public.leave_review(text,text,int,text), public.remind_drop(uuid), public.shop_public_stats(uuid),
  public.leaderboard(text,text) to anon, authenticated;
grant execute on function public.my_stats(), public.set_order_status(uuid,text,text,int), public.sales_streak(uuid) to authenticated;
grant execute on function public.digits(text), public.short_code(int) to anon, authenticated;

-- ---------- product photos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-photos', 'product-photos', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "photos are public" on storage.objects for select using (bucket_id = 'product-photos');
create policy "owner uploads photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-photos' and (storage.foldername(name))[1] in (select id::text from public.shops where owner_id = auth.uid()));
create policy "owner deletes photos" on storage.objects for delete to authenticated
  using (bucket_id = 'product-photos' and (storage.foldername(name))[1] in (select id::text from public.shops where owner_id = auth.uid()));
