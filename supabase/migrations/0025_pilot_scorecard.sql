-- 0025: pilot scorecard for the admin page (seller retention, orders per seller, repeat buyers, paying sellers).
-- Test shops are always left out.

-- One row per shop per day the seller opened their dashboard (Douala time).
create table if not exists public.seller_days (
  shop_id uuid not null references public.shops(id) on delete cascade,
  day date not null default (now() at time zone 'Africa/Douala')::date,
  primary key (shop_id, day)
);
alter table public.seller_days enable row level security;

create or replace function public.touch_seller_day() returns void
language sql security definer set search_path = public as $$
  insert into seller_days (shop_id) select id from shops where owner_id = auth.uid() on conflict do nothing
$$;

-- A seller counts as active on a day if they opened the dashboard, got an order, delivered one or added a product.
create or replace function public.seller_active_days(p_from date)
returns table (shop_id uuid, day date)
language sql stable security definer set search_path = public as $$
  select x.shop_id, x.day from (
    select shop_id, day from seller_days where day >= p_from
    union select shop_id, (created_at at time zone 'Africa/Douala')::date from orders where created_at >= p_from
    union select shop_id, (delivered_at at time zone 'Africa/Douala')::date from orders where delivered_at >= p_from
    union select shop_id, (created_at at time zone 'Africa/Douala')::date from products where created_at >= p_from
  ) x join shops s on s.id = x.shop_id and not s.is_test
$$;

-- p_start: first day of the pilot (default: the day the first real shop opened).
create or replace function public.admin_pilot(p_start date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Africa/Douala')::date;
  st date;
  r jsonb;
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  st := coalesce(p_start, (select min((created_at at time zone 'Africa/Douala')::date) from shops where not is_test), today);
  with
  sellers as (select id, (created_at at time zone 'Africa/Douala')::date as joined from shops where not is_test and (created_at at time zone 'Africa/Douala')::date <= today),
  act as (select * from seller_active_days(st - 7)),
  ord as (
    select o.*, right(regexp_replace(coalesce(o.buyer_phone, ''), '\D', '', 'g'), 9) as buyer, (o.created_at at time zone 'Africa/Douala')::date as d
    from orders o join shops s on s.id = o.shop_id and not s.is_test
    where o.created_at >= st and o.status <> 'cancelled'),
  buyers as (select buyer, count(*) n, min(d) first_d from ord where buyer <> '' group by buyer),
  paid as (
    select p.* , (p.paid_at at time zone 'Africa/Douala')::date d from payments p join shops s on s.id = p.shop_id and not s.is_test
    where p.status = 'paid' and p.paid_at >= st),
  weeks as (select g::int as w, st + g * 7 as ws, least(st + g * 7 + 6, today) as we from generate_series(0, greatest(0, (today - st) / 7)) g),
  -- 1. retention: sellers who joined at least 28 days ago, active in the last 7 days
  ret as (
    select count(*) filter (where joined <= today - 28) as eligible,
           count(*) filter (where joined <= today - 28 and exists (select 1 from act a where a.shop_id = sellers.id and a.day > today - 7))) as kept
    from sellers),
  active7 as (select count(distinct shop_id) n from act where day > today - 7),
  orders7 as (select count(*) n, count(*) filter (where status = 'delivered') delivered from ord where d > today - 7)
  select jsonb_build_object(
    'start', st, 'today', today, 'days', today - st + 1,
    'sellers', (select count(*) from sellers),
    'retention', (select jsonb_build_object('eligible', eligible, 'kept', kept, 'pct', case when eligible > 0 then round(100.0 * kept / eligible) end) from ret),
    'active_7d', (select n from active7),
    'orders_7d', (select n from orders7), 'delivered_7d', (select delivered from orders7),
    'orders_per_active_seller_7d', (select case when a.n > 0 then round(o.n::numeric / a.n, 1) end from active7 a, orders7 o),
    'orders_total', (select count(*) from ord),
    'buyers', (select count(*) from buyers), 'repeat_buyers', (select count(*) from buyers where n >= 2),
    'repeat_pct', (select case when count(*) > 0 then round(100.0 * count(*) filter (where n >= 2) / count(*)) end from buyers),
    'paying_sellers', (select count(distinct shop_id) from paid),
    'paying_pct', (select case when (select count(*) from sellers) > 0 then round(100.0 * count(distinct shop_id) / (select count(*) from sellers)) end from paid),
    'revenue', (select coalesce(sum(amount), 0) from paid),
    'revenue_plans', (select coalesce(sum(amount), 0) from paid where purpose = 'plan'),
    'revenue_boosts', (select coalesce(sum(amount), 0) from paid where purpose = 'promo'),
    'weeks', (select coalesce(jsonb_agg(jsonb_build_object(
        'week', w + 1, 'from', ws, 'to', we,
        'sellers', (select count(*) from sellers where joined <= we),
        'active', (select count(distinct shop_id) from act where day between ws and we),
        'orders', (select count(*) from ord where d between ws and we),
        'buyers', (select count(distinct buyer) from ord where d between ws and we and buyer <> ''),
        'returning', (select count(distinct o.buyer) from ord o join buyers b on b.buyer = o.buyer where o.d between ws and we and b.first_d < ws),
        'revenue', (select coalesce(sum(amount), 0) from paid where d between ws and we)
      ) order by w), '[]'::jsonb) from weeks)
  ) into r;
  return r;
end $$;

revoke execute on function public.touch_seller_day(), public.seller_active_days(date), public.admin_pilot(date) from public, anon;
revoke execute on function public.seller_active_days(date) from authenticated;
grant execute on function public.touch_seller_day(), public.admin_pilot(date) to authenticated;
