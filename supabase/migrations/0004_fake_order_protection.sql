-- Protection against fake orders that tie up stock.
-- 1. Unconfirmed orders expire after 4 hours and their stock comes back.
--    A seller can still confirm an expired order if the item is in stock (the buyer may have paid late).
-- 2. Limits per buyer phone and per network address.
-- 3. Sellers can block a phone number from ordering at their shop.

alter table public.orders add column if not exists ip_hash text, add column if not exists cancel_reason text
  check (cancel_reason in ('expired','seller','blocked'));
create index if not exists orders_pending_idx on public.orders (created_at) where status = 'deposit_pending';
create index if not exists orders_phone_idx on public.orders (buyer_phone, created_at);
create index if not exists orders_ip_idx on public.orders (ip_hash, created_at) where ip_hash is not null;

create table if not exists public.blocked_phones (
  shop_id uuid not null references public.shops(id) on delete cascade,
  phone text not null,
  created_at timestamptz not null default now(),
  primary key (shop_id, phone)
);
alter table public.blocked_phones enable row level security;
create policy "owner reads blocked" on public.blocked_phones for select to authenticated using (shop_id in (select id from public.shops where owner_id = auth.uid()));
create policy "owner unblocks" on public.blocked_phones for delete to authenticated using (shop_id in (select id from public.shops where owner_id = auth.uid()));

-- Cancel unconfirmed orders older than 4 hours and give their stock back.
create or replace function public.expire_pending_orders(p_product uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with x as (
    update orders set status = 'cancelled', cancel_reason = 'expired'
    where status = 'deposit_pending' and created_at < now() - interval '4 hours'
      and (p_product is null or product_id = p_product)
    returning product_id
  ), c as (select product_id, count(*) as k from x where product_id is not null group by product_id),
  u as (update products p set stock = p.stock + c.k from c where p.id = c.product_id returning 1)
  select count(*) into n from x;
  return n;
end $$;

create or replace function public.place_order(
  p_product uuid, p_buyer_name text, p_buyer_phone text, p_hood text, p_pay text, p_ref text default null)
returns table (tracking_code text, price int, discount int, deposit int, balance int, shop_name text, pay_method text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare pr products; sh shops; ph text := digits(p_buyer_phone); disc int := 0; rc referral_codes; own referral_codes; o orders;
  ip text; iph text; hdrs json;
begin
  perform expire_pending_orders(p_product);

  select * into pr from products where id = p_product for update;
  if not found or not pr.active then raise exception 'product_unavailable'; end if;
  if pr.stock < 1 then raise exception 'sold_out'; end if;
  if char_length(ph) not between 8 and 15 then raise exception 'bad_phone'; end if;
  if p_pay not in ('mtn_momo','orange_money') then raise exception 'bad_pay_method'; end if;
  select * into sh from shops where id = pr.shop_id;

  -- limits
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

  insert into orders (shop_id, product_id, product_name, buyer_name, buyer_phone, hood, pay_method, price, discount, deposit, referral_code, ip_hash)
  values (sh.id, pr.id, pr.name, trim(p_buyer_name), ph, trim(p_hood), p_pay, pr.price, disc,
          (ceil((pr.price - disc) * 0.20 / 50.0) * 50)::int, case when disc > 0 and rc.code is not null then rc.code end, iph)
  returning * into o;

  if o.referral_code is not null then update referral_codes set uses = uses + 1 where code = o.referral_code; end if;
  update products set stock = stock - 1 where id = pr.id;

  return query select o.tracking_code, o.price, o.discount, o.deposit, o.price - o.discount - o.deposit, sh.name, o.pay_method;
end $$;

create or replace function public.set_order_status(p_order uuid, p_status text, p_rider text default null, p_fare int default null)
returns void language plpgsql security definer set search_path = public as $$
declare o orders; ok boolean; st int;
begin
  select o2.* into o from orders o2 join shops s on s.id = o2.shop_id where o2.id = p_order and s.owner_id = auth.uid() for update of o2;
  if not found then raise exception 'order_not_found'; end if;

  -- an expired order can be revived if the deposit arrived late and the item is still in stock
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
    rider_fare = case when p_status = 'rider_booked' then p_fare else rider_fare end,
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

-- Seller blocks the buyer of an order: blocks the number at this shop and cancels the order if it isn't delivered.
create or replace function public.block_buyer(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select o2.* into o from orders o2 join shops s on s.id = o2.shop_id where o2.id = p_order and s.owner_id = auth.uid() for update of o2;
  if not found then raise exception 'order_not_found'; end if;
  insert into blocked_phones (shop_id, phone) values (o.shop_id, o.buyer_phone) on conflict do nothing;
  if o.status in ('deposit_pending','deposit_paid','packed') then
    update orders set status = 'cancelled', cancel_reason = 'blocked' where id = o.id;
    if o.product_id is not null then update products set stock = stock + 1 where id = o.product_id; end if;
  end if;
end $$;

revoke execute on function public.expire_pending_orders(uuid) from public, anon, authenticated;
grant execute on function public.block_buyer(uuid) to authenticated;
grant execute on function public.place_order(uuid,text,text,text,text,text) to anon, authenticated;
grant execute on function public.set_order_status(uuid,text,text,int) to authenticated;
