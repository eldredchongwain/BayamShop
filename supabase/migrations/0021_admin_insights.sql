-- Admin Insights (growth, money, reach) and Alerts (suspicious activity).
-- Both are read-only summaries for admins; they never change data.

-- Test shops are left out of Insights (they still work normally everywhere else).
alter table public.shops add column if not exists is_test boolean not null default false;
update public.shops set is_test = true where handle = 'tes-shop';

-- Refunds and card disputes reported by Stripe (filled by the payments function's webhook).
create table if not exists public.payment_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('refund', 'dispute')),
  provider text not null default 'stripe',
  provider_ref text not null,
  shop_id uuid references public.shops(id) on delete set null,
  amount integer,
  currency text,
  reason text,
  created_at timestamptz not null default now(),
  unique (kind, provider_ref)
);
alter table public.payment_alerts enable row level security;  -- no policies: written by the payments function, read by admin functions

create or replace function public.admin_set_test_shop(p_shop uuid, p_test boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  update shops set is_test = p_test where id = p_shop;
end $$;

-- p_period: 'week' or 'month'; p_count: how many periods back (including the current one).
create or replace function public.admin_insights(p_period text default 'week', p_count int default 12)
returns json language plpgsql stable security definer set search_path = public as $$
declare
  per text := case when p_period = 'month' then 'month' else 'week' end;
  n int := greatest(2, least(coalesce(p_count, 12), 52));
  step interval := case when p_period = 'month' then interval '1 month' else interval '1 week' end;
  first_bucket timestamptz := date_trunc(case when p_period = 'month' then 'month' else 'week' end, now()) - (n - 1) * (case when p_period = 'month' then interval '1 month' else interval '1 week' end);
  res json;
begin
  if not is_admin() then raise exception 'not_admin'; end if;

  with s as (select * from shops where not is_test),
  o as (
    select o.*, (o.price - coalesce(o.discount, 0)) as value, p.category
    from orders o join s on s.id = o.shop_id left join products p on p.id = o.product_id
  ),
  d as (select * from o where status = 'delivered'),
  pay as (select py.* from payments py join s on s.id = py.shop_id where py.status = 'paid'),
  paying as (select * from s where plan in ('pro', 'premium') and plan_until > now()),
  buckets as (select g as start, g + step as stop from generate_series(first_bucket, date_trunc(per, now()), step) g),
  first_order as (select buyer_phone, min(created_at) ts from o group by buyer_phone)
  select json_build_object(
    'period', per,
    'generated_at', now(),
    'kpis', json_build_object(
      'shops', (select count(*) from s),
      'shops_new_30d', (select count(*) from s where created_at > now() - interval '30 days'),
      'shops_active_30d', (select count(distinct shop_id) from o where created_at > now() - interval '30 days'),
      'shops_with_products', (select count(distinct p.shop_id) from products p join s on s.id = p.shop_id),
      'products_live', (select count(*) from products p join s on s.id = p.shop_id where p.active and p.review_status = 'ok'),
      'paying_shops', (select count(*) from paying),
      'pro', (select count(*) from paying where plan = 'pro'),
      'premium', (select count(*) from paying where plan = 'premium'),
      'mrr', (select coalesce(sum(case plan when 'premium' then 5000 else 2500 end), 0) from paying),
      'plan_revenue_30d', (select coalesce(sum(amount), 0) from pay where coalesce(paid_at, created_at) > now() - interval '30 days'),
      'plan_revenue_total', (select coalesce(sum(amount), 0) from pay),
      'ever_paid_shops', (select count(distinct shop_id) from pay),
      'orders', (select count(*) from o),
      'orders_30d', (select count(*) from o where created_at > now() - interval '30 days'),
      'delivered', (select count(*) from d),
      'delivered_30d', (select count(*) from d where coalesce(delivered_at, created_at) > now() - interval '30 days'),
      'cancelled', (select count(*) from o where status = 'cancelled'),
      'expired', (select count(*) from o where status = 'cancelled' and cancel_reason = 'expired'),
      'gmv', (select coalesce(sum(value), 0) from d),
      'gmv_30d', (select coalesce(sum(value), 0) from d where coalesce(delivered_at, created_at) > now() - interval '30 days'),
      'avg_order_value', (select coalesce(round(avg(value)), 0) from d),
      'deposits', (select coalesce(sum(deposit), 0) from o where status in ('deposit_paid', 'packed', 'rider_booked', 'delivered')),
      'buyers', (select count(distinct buyer_phone) from o),
      'repeat_buyers', (select count(*) from (select buyer_phone from d group by buyer_phone having count(*) >= 2) x),
      'gift_orders', (select count(*) from o where recipient_phone is not null),
      'referral_orders', (select count(*) from o where referral_code is not null),
      'reviews', (select count(*) from reviews r join s on s.id = r.shop_id),
      'avg_rating', (select round(avg(rating)::numeric, 1) from reviews r join s on s.id = r.shop_id),
      'cities', (select count(distinct city) from s)
    ),
    'series', (select json_agg(json_build_object(
        'start', b.start,
        'new_shops', (select count(*) from s where created_at >= b.start and created_at < b.stop),
        'total_shops', (select count(*) from s where created_at < b.stop),
        'active_shops', (select count(distinct shop_id) from o where created_at >= b.start and created_at < b.stop),
        'orders', (select count(*) from o where created_at >= b.start and created_at < b.stop),
        'delivered', (select count(*) from d where coalesce(delivered_at, created_at) >= b.start and coalesce(delivered_at, created_at) < b.stop),
        'gmv', (select coalesce(sum(value), 0) from d where coalesce(delivered_at, created_at) >= b.start and coalesce(delivered_at, created_at) < b.stop),
        'plan_revenue', (select coalesce(sum(amount), 0) from pay where coalesce(paid_at, created_at) >= b.start and coalesce(paid_at, created_at) < b.stop),
        'new_buyers', (select count(*) from first_order where ts >= b.start and ts < b.stop)
      ) order by b.start) from buckets b),
    'by_city', (select coalesce(json_agg(x order by x.gmv desc, x.shops desc), '[]') from (
        select s.city, count(distinct s.id) shops,
          (select count(*) from o where o.shop_id in (select id from s s2 where s2.city = s.city)) orders,
          (select coalesce(sum(value), 0) from d where d.shop_id in (select id from s s2 where s2.city = s.city)) gmv
        from s group by s.city) x),
    'by_category', (select coalesce(json_agg(x order by x.gmv desc, x.orders desc), '[]') from (
        select coalesce(category, 'other') category, count(*) orders,
          coalesce(sum(value) filter (where status = 'delivered'), 0) gmv
        from o group by 1) x),
    'top_shops', (select coalesce(json_agg(x), '[]') from (
        select s.name, s.handle, s.city, s.plan,
          count(d.id) delivered, coalesce(sum(d.value), 0) gmv
        from s left join d on d.shop_id = s.id and coalesce(d.delivered_at, d.created_at) > now() - interval '30 days'
        group by s.id, s.name, s.handle, s.city, s.plan having count(d.id) > 0 order by gmv desc limit 10) x),
    'funnel', json_build_array(
      json_build_object('step', 'signed_up', 'n', (select count(*) from s)),
      json_build_object('step', 'added_product', 'n', (select count(distinct p.shop_id) from products p join s on s.id = p.shop_id)),
      json_build_object('step', 'first_order', 'n', (select count(distinct shop_id) from o)),
      json_build_object('step', 'first_delivery', 'n', (select count(distinct shop_id) from d)),
      json_build_object('step', 'paid_plan', 'n', (select count(distinct shop_id) from pay))
    ),
    'test_shops_left_out', (select count(*) from shops where is_test)
  ) into res;
  return res;
end $$;

-- Suspicious activity, newest and most serious first. Computed on the fly from existing data.
create or replace function public.admin_alerts()
returns json language plpgsql stable security definer set search_path = public as $$
declare res json;
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  with a as (
    -- one phone number behind several shops
    select 'shared_phone' kind, 2 sev, null::uuid shop_id,
      string_agg(name, ', ' order by created_at) shops, max(created_at) ts,
      json_build_object('phone', phone, 'count', count(*)) info
    from shops where phone is not null and phone <> '' group by phone having count(*) > 1
    union all
    -- a buyer number placing orders that never get paid (expired), across shops, last 7 days
    select 'unpaid_orders', case when count(*) >= 6 then 3 else 2 end, null,
      string_agg(distinct s.name, ', '), max(o.created_at),
      json_build_object('phone', o.buyer_phone, 'count', count(*), 'shops', count(distinct o.shop_id))
    from orders o join shops s on s.id = o.shop_id
    where o.status = 'cancelled' and o.cancel_reason = 'expired' and o.created_at > now() - interval '7 days'
    group by o.buyer_phone having count(*) >= 3
    union all
    -- many orders from one connection in a day
    select 'orders_one_device', 2, null,
      string_agg(distinct s.name, ', '), max(o.created_at),
      json_build_object('count', count(*), 'phones', count(distinct o.buyer_phone))
    from orders o join shops s on s.id = o.shop_id
    where o.ip_hash is not null and o.created_at > now() - interval '24 hours'
    group by o.ip_hash having count(*) >= 8
    union all
    -- a number blocked by several sellers
    select 'blocked_by_many', 2, null,
      string_agg(s.name, ', '), max(b.created_at),
      json_build_object('phone', b.phone, 'count', count(*))
    from blocked_phones b join shops s on s.id = b.shop_id
    group by b.phone having count(*) >= 2
    union all
    -- repeated failed or unfinished plan payments
    select 'failed_payments', 1, p.shop_id, max(s.name), max(p.created_at),
      json_build_object('count', count(*), 'failed', count(*) filter (where p.status = 'failed'))
    from payments p join shops s on s.id = p.shop_id
    where p.status in ('failed', 'pending') and p.created_at > now() - interval '24 hours'
    group by p.shop_id having count(*) >= 3
    union all
    -- sellers who keep listing banned products
    select 'banned_products', case when count(*) filter (where pr.review_status = 'rejected') >= 2 then 3 else 2 end,
      pr.shop_id, max(s.name), max(pr.created_at),
      json_build_object('rejected', count(*) filter (where pr.review_status = 'rejected'), 'waiting', count(*) filter (where pr.review_status = 'review'))
    from products pr join shops s on s.id = pr.shop_id
    where pr.review_status in ('rejected', 'review') and pr.created_at > now() - interval '30 days'
    group by pr.shop_id having count(*) >= 2
    union all
    -- shops with open reports (hidden after 3 different people)
    select 'reported', case when not shop_is_public(r.shop_id) and s.listed then 3 else 1 end,
      r.shop_id, max(s.name), max(r.created_at),
      json_build_object('count', count(distinct coalesce(r.ip_hash, r.id::text)), 'hidden', not shop_is_public(r.shop_id) and s.listed)
    from reports r join shops s on s.id = r.shop_id
    where r.cleared_at is null and r.created_at > now() - interval '30 days'
    group by r.shop_id, s.listed
    union all
    -- a sudden jump in a shop's orders (last 24 h vs its usual day over the 14 days before)
    select 'order_spike', 1, o.shop_id, max(s.name), max(o.created_at),
      json_build_object('last_24h', count(*) filter (where o.created_at > now() - interval '24 hours'),
        'usual_per_day', round((count(*) filter (where o.created_at <= now() - interval '24 hours'))::numeric / 14, 1))
    from orders o join shops s on s.id = o.shop_id
    where o.created_at > now() - interval '15 days'
    group by o.shop_id
    having count(*) filter (where o.created_at > now() - interval '24 hours') >= 5
       and count(*) filter (where o.created_at > now() - interval '24 hours') > 3 * greatest(1, (count(*) filter (where o.created_at <= now() - interval '24 hours'))::numeric / 14)
    union all
    -- refunds and card disputes from Stripe
    select pa.kind, case when pa.kind = 'dispute' then 3 else 1 end, pa.shop_id, s.name, pa.created_at ts,
      json_build_object('amount', pa.amount, 'currency', pa.currency, 'reason', pa.reason)
    from payment_alerts pa left join shops s on s.id = pa.shop_id
    where pa.created_at > now() - interval '90 days'
  )
  select coalesce(json_agg(json_build_object('kind', kind, 'severity', sev, 'shop_id', shop_id, 'shops', shops, 'at', ts, 'info', info)
    order by sev desc, ts desc), '[]') into res from a;
  return res;
end $$;

revoke all on function public.admin_insights(text, int) from public;
revoke all on function public.admin_alerts() from public;
revoke all on function public.admin_set_test_shop(uuid, boolean) from public;
grant execute on function public.admin_insights(text, int) to authenticated;
grant execute on function public.admin_alerts() to authenticated;
grant execute on function public.admin_set_test_shop(uuid, boolean) to authenticated;

-- admin_shops: also return is_test (so the Shops tab can mark and toggle test shops)
drop function if exists public.admin_shops(text);
create function public.admin_shops(p_q text default null)
returns table(id uuid, handle text, name text, phone text, city text, hood text, plan text, plan_until timestamptz, verified boolean,
  listed boolean, is_public boolean, products bigint, orders bigint, delivered bigint, open_reports bigint, created_at timestamptz, owner_email text, is_test boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return query select s.id, s.handle, s.name, s.phone, s.city, s.hood, shop_plan(s.id), s.plan_until, s.verified,
      s.listed, shop_is_public(s.id),
      (select count(*) from products p where p.shop_id = s.id and p.active),
      (select count(*) from orders o where o.shop_id = s.id),
      (select count(*) from orders o where o.shop_id = s.id and o.status = 'delivered'),
      (select count(*) from reports r where r.shop_id = s.id and r.cleared_at is null),
      s.created_at, u.email::text, s.is_test
    from shops s left join auth.users u on u.id = s.owner_id
    where p_q is null or trim(p_q) = '' or norm(s.name || ' ' || s.handle || ' ' || coalesce(s.phone,'') || ' ' || s.city || ' ' || s.hood) like '%' || norm(trim(p_q)) || '%'
    order by s.created_at desc limit 200;
end $$;
revoke all on function public.admin_shops(text) from public;
grant execute on function public.admin_shops(text) to authenticated;
