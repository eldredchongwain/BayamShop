-- Sizes and colours, buyer favourites (client-side), back-in-stock requests, delivery fares.

-- ---------- variants ----------
create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  size text check (char_length(size) between 1 and 20),
  color text check (char_length(color) between 1 and 30),
  stock int not null default 0 check (stock >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (size is not null or color is not null)
);
create unique index if not exists product_variants_uniq on public.product_variants (product_id, lower(coalesce(size,'')), lower(coalesce(color,''))) where active;
alter table public.product_variants enable row level security;
create policy "variants are public" on public.product_variants for select using (true);
create policy "owner adds variants" on public.product_variants for insert to authenticated
  with check (product_id in (select p.id from products p join shops s on s.id = p.shop_id where s.owner_id = auth.uid()));
create policy "owner edits variants" on public.product_variants for update to authenticated
  using (product_id in (select p.id from products p join shops s on s.id = p.shop_id where s.owner_id = auth.uid()));
create policy "owner deletes variants" on public.product_variants for delete to authenticated
  using (product_id in (select p.id from products p join shops s on s.id = p.shop_id where s.owner_id = auth.uid()));

alter table public.orders add column if not exists variant_id uuid references public.product_variants(id) on delete set null,
  add column if not exists variant_label text;

create or replace function public.variant_label(p_size text, p_color text) returns text
language sql immutable set search_path = public as $$ select concat_ws(' · ', p_size, p_color) $$;

-- A product with sizes/colours keeps its stock as the sum of its variants' stock.
create or replace function public.sync_product_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare pid uuid := coalesce(new.product_id, old.product_id);
begin
  if exists (select 1 from product_variants where product_id = pid and active) then
    update products set stock = (select coalesce(sum(stock), 0) from product_variants where product_id = pid and active) where id = pid;
  end if;
  return null;
end $$;
drop trigger if exists variants_sync_stock on public.product_variants;
create trigger variants_sync_stock after insert or update or delete on public.product_variants for each row execute function public.sync_product_stock();

-- Take one item out of stock / put one back (the variant if there is one, else the product).
create or replace function public.order_unstock(p_product uuid, p_variant uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_variant is not null then update product_variants set stock = stock - 1 where id = p_variant;
  elsif p_product is not null then update products set stock = stock - 1 where id = p_product; end if;
end $$;
create or replace function public.order_restock(p_product uuid, p_variant uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_variant is not null and exists (select 1 from product_variants where id = p_variant) then update product_variants set stock = stock + 1 where id = p_variant;
  elsif p_product is not null then update products set stock = stock + 1 where id = p_product; end if;
end $$;

create or replace function public.expire_pending_orders(p_product uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in update orders set status = 'cancelled', cancel_reason = 'expired'
    where status = 'deposit_pending' and created_at < now() - interval '4 hours' and (p_product is null or product_id = p_product)
    returning product_id, variant_id
  loop
    perform order_restock(r.product_id, r.variant_id); n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.block_buyer(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select o2.* into o from orders o2 join shops s on s.id = o2.shop_id where o2.id = p_order and s.owner_id = auth.uid() for update of o2;
  if not found then raise exception 'order_not_found'; end if;
  insert into blocked_phones (shop_id, phone) values (o.shop_id, o.buyer_phone) on conflict do nothing;
  if o.status in ('deposit_pending','deposit_paid','packed') then
    update orders set status = 'cancelled', cancel_reason = 'blocked' where id = o.id;
    perform order_restock(o.product_id, o.variant_id);
  end if;
end $$;

drop function if exists public.place_order(uuid,text,text,text,text,text,text,text);
create or replace function public.place_order(
  p_product uuid, p_buyer_name text, p_buyer_phone text, p_hood text, p_pay text, p_ref text default null,
  p_recipient_name text default null, p_recipient_phone text default null, p_variant uuid default null)
returns table (tracking_code text, price int, discount int, deposit int, balance int, shop_name text, pay_method text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare pr products; sh shops; ph text := digits(p_buyer_phone); disc int := 0; rc referral_codes; own referral_codes; o orders;
  ip text; iph text; hdrs json; rname text := nullif(trim(p_recipient_name), ''); rphone text := nullif(digits(p_recipient_phone), ''); va product_variants; has_var boolean;
begin
  perform expire_pending_orders(p_product);

  select * into pr from products where id = p_product for update;
  if not found or not pr.active then raise exception 'product_unavailable'; end if;
  has_var := exists (select 1 from product_variants v where v.product_id = pr.id and v.active);
  if has_var then
    select * into va from product_variants v where v.id = p_variant and v.product_id = pr.id and v.active for update;
    if not found then raise exception 'pick_variant'; end if;
    if va.stock < 1 then raise exception 'sold_out'; end if;
  elsif pr.stock < 1 then raise exception 'sold_out'; end if;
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

  insert into orders (shop_id, product_id, product_name, buyer_name, buyer_phone, hood, pay_method, price, discount, deposit, referral_code, ip_hash, recipient_name, recipient_phone, unit_cost, variant_id, variant_label)
  values (sh.id, pr.id, pr.name, trim(p_buyer_name), ph, trim(p_hood), p_pay, pr.price, disc,
          least(pr.price - disc, (ceil((pr.price - disc) * sh.deposit_percent / 100.0 / 50.0) * 50)::int),
          case when disc > 0 and rc.code is not null then rc.code end, iph, rname, rphone, pr.cost_price, case when has_var then va.id end, case when has_var then variant_label(va.size, va.color) end)
  returning * into o;

  if o.referral_code is not null then update referral_codes set uses = uses + 1 where code = o.referral_code; end if;
  perform order_unstock(pr.id, case when has_var then va.id end);

  return query select o.tracking_code, o.price, o.discount, o.deposit, o.price - o.discount - o.deposit, sh.name, o.pay_method;
end $$;



create or replace function public.set_order_status(p_order uuid, p_status text, p_rider text default null, p_fare int default null, p_rider_paid_by text default 'seller')
returns void language plpgsql security definer set search_path = public as $$
declare o orders; ok boolean; st int;
begin
  select o2.* into o from orders o2 join shops s on s.id = o2.shop_id where o2.id = p_order and s.owner_id = auth.uid() for update of o2;
  if not found then raise exception 'order_not_found'; end if;

  if o.status = 'cancelled' and o.cancel_reason = 'expired' and p_status = 'deposit_paid' then
    if o.variant_id is not null then select stock into st from product_variants where id = o.variant_id for update;
    else select stock into st from products where id = o.product_id for update; end if;
    if coalesce(st, 0) < 1 then raise exception 'sold_out'; end if;
    perform order_unstock(o.product_id, o.variant_id);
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
  if p_status = 'cancelled' then perform order_restock(o.product_id, o.variant_id); end if;
  if p_status = 'delivered' then
    insert into referral_codes (code, shop_id, buyer_phone)
    select upper(left(regexp_replace(s.handle, '[^a-z0-9]', '', 'g'), 6)) || short_code(4), s.id, o.buyer_phone
    from shops s where s.id = o.shop_id
    on conflict (shop_id, buyer_phone) do nothing;
  end if;
end $$;


-- ---------- delivery fares (shown to buyers) ----------
alter table public.shops add column if not exists fare_hood int check (fare_hood between 0 and 100000),
  add column if not exists fare_city int check (fare_city between 0 and 100000),
  add column if not exists fare_other int check (fare_other between 0 and 200000);

-- ---------- back-in-stock requests ----------
create table if not exists public.restock_requests (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  phone text not null,
  created_at timestamptz not null default now(),
  notified_at timestamptz
);
create unique index if not exists restock_requests_uniq on public.restock_requests (product_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), phone) where notified_at is null;
alter table public.restock_requests enable row level security;
create policy "owner reads restock requests" on public.restock_requests for select to authenticated
  using (product_id in (select p.id from products p join shops s on s.id = p.shop_id where s.owner_id = auth.uid()));
create policy "owner marks restock requests" on public.restock_requests for update to authenticated
  using (product_id in (select p.id from products p join shops s on s.id = p.shop_id where s.owner_id = auth.uid()));

create or replace function public.request_restock(p_product uuid, p_variant uuid, p_phone text) returns void
language plpgsql security definer set search_path = public as $$
declare ph text := digits(p_phone); iph text := request_ip_hash();
begin
  if not is_buyer_phone(ph) then raise exception 'bad_phone'; end if;
  if not exists (select 1 from products where id = p_product and active) then raise exception 'product_unavailable'; end if;
  if p_variant is not null and not exists (select 1 from product_variants where id = p_variant and product_id = p_product) then raise exception 'product_unavailable'; end if;
  if (select count(*) from restock_requests where phone = ph and created_at > now() - interval '1 day') >= 20 then raise exception 'order_limit'; end if;
  insert into restock_requests (product_id, variant_id, phone) values (p_product, p_variant, ph) on conflict do nothing;
end $$;

revoke execute on function public.sync_product_stock(), public.order_unstock(uuid,uuid), public.order_restock(uuid,uuid), public.expire_pending_orders(uuid) from public, anon, authenticated;
grant execute on function public.variant_label(text,text) to anon, authenticated;
grant execute on function public.place_order(uuid,text,text,text,text,text,text,text,uuid) to anon, authenticated;
grant execute on function public.set_order_status(uuid,text,text,int,text), public.block_buyer(uuid) to authenticated;
grant execute on function public.request_restock(uuid,uuid,text) to anon, authenticated;

-- ---------- tracking shows the size/colour ----------
drop function if exists public.track_order(text,text);
create or replace function public.track_order(p_code text, p_phone text)
returns table (tracking_code text, product_name text, variant_label text, shop_name text, shop_handle text, status text,
               price int, discount int, deposit int, rider_name text, created_at timestamptz, delivered_at timestamptz,
               my_referral_code text, can_review boolean)
language sql security definer set search_path = public stable as $$
  select o.tracking_code, o.product_name, o.variant_label, s.name, s.handle, o.status, o.price, o.discount, o.deposit, o.rider_name, o.created_at, o.delivered_at,
         (select code from referral_codes r where r.shop_id = o.shop_id and r.buyer_phone = o.buyer_phone),
         o.status = 'delivered' and not exists (select 1 from reviews v where v.order_id = o.id)
  from orders o join shops s on s.id = o.shop_id
  where o.tracking_code = upper(trim(p_code)) and o.buyer_phone = digits(p_phone)
$$;
grant execute on function public.track_order(text,text) to anon, authenticated;
