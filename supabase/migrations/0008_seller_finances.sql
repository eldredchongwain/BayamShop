-- Seller finances: cost prices, who paid the rider, expenses, and a per-period summary.

alter table public.products add column if not exists cost_price int check (cost_price >= 0);
alter table public.orders add column if not exists unit_cost int,
  add column if not exists rider_paid_by text not null default 'seller' check (rider_paid_by in ('seller','buyer'));

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  spent_on date not null default ((now() at time zone 'Africa/Douala')::date),
  category text not null check (category in ('stock','transport','packaging','data','rent','other')),
  amount int not null check (amount between 1 and 100000000),
  note text check (char_length(note) <= 120),
  created_at timestamptz not null default now()
);
create index if not exists expenses_shop_idx on public.expenses (shop_id, spent_on);
alter table public.expenses enable row level security;
create policy "owner reads expenses" on public.expenses for select to authenticated using (shop_id in (select id from public.shops where owner_id = auth.uid()));
create policy "owner adds expenses" on public.expenses for insert to authenticated with check (shop_id in (select id from public.shops where owner_id = auth.uid()));
create policy "owner deletes expenses" on public.expenses for delete to authenticated using (shop_id in (select id from public.shops where owner_id = auth.uid()));

-- Each sale keeps the cost price it had when ordered.
create or replace function public.place_order(
  p_product uuid, p_buyer_name text, p_buyer_phone text, p_hood text, p_pay text, p_ref text default null,
  p_recipient_name text default null, p_recipient_phone text default null)
returns table (tracking_code text, price int, discount int, deposit int, balance int, shop_name text, pay_method text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare pr products; sh shops; ph text := digits(p_buyer_phone); disc int := 0; rc referral_codes; own referral_codes; o orders;
  ip text; iph text; hdrs json; rname text := nullif(trim(p_recipient_name), ''); rphone text := nullif(digits(p_recipient_phone), '');
begin
  perform expire_pending_orders(p_product);

  select * into pr from products where id = p_product for update;
  if not found or not pr.active then raise exception 'product_unavailable'; end if;
  if pr.stock < 1 then raise exception 'sold_out'; end if;
  if not is_buyer_phone(ph) then raise exception 'bad_phone'; end if;
  if p_pay not in ('mtn_momo','orange_money') then raise exception 'bad_pay_method'; end if;
  -- someone else receives it: both name and a Cameroon number. A buyer abroad must name a recipient.
  if (rname is null) <> (rphone is null) then raise exception 'bad_recipient'; end if;
  if rphone is not null and not is_cm_mobile(rphone) then raise exception 'bad_recipient'; end if;
  if rphone is null and not is_cm_mobile(ph) then raise exception 'need_recipient'; end if;
  select * into sh from shops where id = pr.shop_id;

  if exists (select 1 from blocked_phones b where b.shop_id = sh.id and b.phone = ph) then raise exception 'order_limit'; end if;
  if (select count(*) from orders x where x.shop_id = sh.id and x.buyer_phone = ph and x.status = 'deposit_pending') >= 2 then raise exception 'order_limit'; end if;
  if (select count(*) from orders x where x.buyer_phone = ph and x.created_at > now() - interval '1 hour') >= 5 then raise exception 'order_limit'; end if;
  begin hdrs := current_setting('request.headers', true)::json; exception when others then hdrs := null; end;
  ip := trim(split_part(coalesce(hdrs->>'cf-connecting-ip', hdrs->>'x-forwarded-for', ''), ',', 1));
  if ip <> '' then
    iph := encode(extensions.digest(ip || ':bayam', 'sha256'), 'hex');
    if (select count(*) from orders x where x.ip_hash = iph and x.created_at > now() - interval '1 hour') >= 10 then raise exception 'order_limit'; end if;
  end if;

  if coalesce(trim(p_ref),'') <> '' then
    select * into rc from referral_codes where code = upper(trim(p_ref)) and shop_id = sh.id;
    if found and rc.buyer_phone <> ph and not exists (select 1 from orders where shop_id = sh.id and buyer_phone = ph and status <> 'cancelled') then
      disc := 500;
    end if;
  end if;
  select * into own from referral_codes where shop_id = sh.id and buyer_phone = ph for update;
  if found and own.uses / 3 > own.rewards_claimed then
    disc := disc + round(pr.price * 0.10);
    update referral_codes set rewards_claimed = rewards_claimed + 1 where code = own.code;
  end if;
  disc := least(disc, pr.price - 100);

  insert into orders (shop_id, product_id, product_name, buyer_name, buyer_phone, hood, pay_method, price, discount, deposit, referral_code, ip_hash, recipient_name, recipient_phone, unit_cost)
  values (sh.id, pr.id, pr.name, trim(p_buyer_name), ph, trim(p_hood), p_pay, pr.price, disc,
          least(pr.price - disc, (ceil((pr.price - disc) * sh.deposit_percent / 100.0 / 50.0) * 50)::int),
          case when disc > 0 and rc.code is not null then rc.code end, iph, rname, rphone, pr.cost_price)
  returning * into o;

  if o.referral_code is not null then update referral_codes set uses = uses + 1 where code = o.referral_code; end if;
  update products set stock = stock - 1 where id = pr.id;

  return query select o.tracking_code, o.price, o.discount, o.deposit, o.price - o.discount - o.deposit, sh.name, o.pay_method;
end $$;


-- set_order_status gains who paid the rider.
drop function if exists public.set_order_status(uuid,text,text,int);
create or replace function public.set_order_status(p_order uuid, p_status text, p_rider text default null, p_fare int default null, p_rider_paid_by text default 'seller')
returns void language plpgsql security definer set search_path = public as $$
declare o orders; ok boolean; st int;
begin
  select o2.* into o from orders o2 join shops s on s.id = o2.shop_id where o2.id = p_order and s.owner_id = auth.uid() for update of o2;
  if not found then raise exception 'order_not_found'; end if;

  if o.status = 'cancelled' and o.cancel_reason = 'expired' and p_status = 'deposit_paid' then
    select stock into st from products where id = o.product_id for update;
    if coalesce(st, 0) < 1 then raise exception 'sold_out'; end if;
    update products set stock = stock - 1 where id = o.product_id;
    update orders set status = 'deposit_paid', cancel_reason = null where id = o.id;
    return;
  end if;

  ok := (o.status, p_status) in (
    ('deposit_pending','deposit_paid'), ('deposit_paid','packed'), ('packed','rider_booked'), ('rider_booked','delivered'),
    ('deposit_pending','cancelled'), ('deposit_paid','cancelled'), ('packed','cancelled'));
  if not ok then raise exception 'bad_transition'; end if;
  update orders set status = p_status,
    cancel_reason = case when p_status = 'cancelled' then 'seller' else cancel_reason end,
    rider_name = case when p_status = 'rider_booked' then p_rider else rider_name end,
    rider_fare = case when p_status = 'rider_booked' then greatest(coalesce(p_fare, 0), 0) else rider_fare end,
    rider_paid_by = case when p_status = 'rider_booked' then (case when p_rider_paid_by = 'buyer' then 'buyer' else 'seller' end) else rider_paid_by end,
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end
  where id = o.id;
  if p_status = 'cancelled' and o.product_id is not null then
    update products set stock = stock + 1 where id = o.product_id;
  end if;
  if p_status = 'delivered' then
    insert into referral_codes (code, shop_id, buyer_phone)
    select upper(left(regexp_replace(s.handle, '[^a-z0-9]', '', 'g'), 6)) || short_code(4), s.id, o.buyer_phone
    from shops s where s.id = o.shop_id
    on conflict (shop_id, buyer_phone) do nothing;
  end if;
end $$;

-- Totals per week / month / quarter / year (Douala dates) for the signed-in seller.
-- A sale counts on the day it was delivered.
create or replace function public.my_finances(p_from date, p_to date, p_bucket text)
returns table (bucket date, orders int, sales int, deposits int, cash int, cogs int, missing_cost int, rider_costs int, expenses int, profit int)
language plpgsql security definer set search_path = public stable as $$
#variable_conflict use_column
begin
  if p_bucket not in ('day','week','month','quarter','year') then raise exception 'bad_bucket'; end if;
  if p_to < p_from or p_to - p_from > 4000 then raise exception 'bad_range'; end if;
  return query
  with s as (select id from shops where owner_id = auth.uid()),
  o as (
    select date_trunc(p_bucket, (x.delivered_at at time zone 'Africa/Douala'))::date as b,
      (x.price - x.discount) as sale, x.deposit as dep, coalesce(x.unit_cost, 0) as cost, (x.unit_cost is null) as nocost,
      case when x.rider_paid_by = 'seller' then coalesce(x.rider_fare, 0) else 0 end as rider
    from orders x join s on x.shop_id = s.id
    where x.status = 'delivered' and (x.delivered_at at time zone 'Africa/Douala')::date between p_from and p_to),
  e as (
    select date_trunc(p_bucket, x.spent_on::timestamp)::date as b, x.amount
    from expenses x join s on x.shop_id = s.id where x.spent_on between p_from and p_to),
  ob as (select b, count(*)::int n, sum(sale)::int sa, sum(dep)::int de, sum(cost)::int co, count(*) filter (where nocost)::int nc, sum(rider)::int ri from o group by b),
  eb as (select b, sum(amount)::int ex from e group by b)
  select coalesce(ob.b, eb.b), coalesce(ob.n,0), coalesce(ob.sa,0), coalesce(ob.de,0), coalesce(ob.sa,0) - coalesce(ob.de,0),
    coalesce(ob.co,0), coalesce(ob.nc,0), coalesce(ob.ri,0), coalesce(eb.ex,0),
    coalesce(ob.sa,0) - coalesce(ob.co,0) - coalesce(ob.ri,0) - coalesce(eb.ex,0)
  from ob full join eb on ob.b = eb.b
  order by 1;
end $$;

grant execute on function public.place_order(uuid,text,text,text,text,text,text,text) to anon, authenticated;
grant execute on function public.set_order_status(uuid,text,text,int,text) to authenticated;
grant execute on function public.my_finances(date,date,text) to authenticated;
revoke execute on function public.my_finances(date,date,text) from anon, public;
