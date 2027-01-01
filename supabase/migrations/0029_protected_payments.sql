-- Pay with Boutikwat (protected payment), OFF until the admin turns it on.
-- The buyer pays the full price (plus a small fee) to Boutikwat by MoMo, Orange Money or card.
-- The money is held until delivery, then released to the seller: when the buyer confirms receipt,
-- or by itself a few days after the seller marks the order delivered, unless the buyer reports a problem.
-- The admin then pays the seller (and records the reference), or refunds the buyer.
-- Buyers' money is kept apart from Boutikwat's own payments (plans, boosts) so it never counts as revenue.

-- ---------- settings (one row) ----------
create table if not exists public.order_protection (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  fee_percent int not null default 3 check (fee_percent between 0 and 15),
  release_days int not null default 3 check (release_days between 1 and 14),
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into public.order_protection (id) values (true) on conflict do nothing;
alter table public.order_protection enable row level security;  -- no policies: read through the functions below

-- ---------- orders ----------
alter table public.orders drop constraint if exists orders_pay_method_check;
alter table public.orders add constraint orders_pay_method_check check (pay_method in ('mtn_momo', 'orange_money', 'card'));
alter table public.orders
  add column if not exists pay_mode text not null default 'direct' check (pay_mode in ('direct', 'protected')),
  add column if not exists fee int not null default 0,
  add column if not exists escrow_status text check (escrow_status in ('awaiting_payment', 'held', 'disputed', 'released', 'refund_due', 'refunded', 'paid_out')),
  add column if not exists release_at timestamptz,
  add column if not exists released_at timestamptz,
  add column if not exists paid_out_at timestamptz,
  add column if not exists payout_ref text check (char_length(payout_ref) <= 120),
  add column if not exists dispute_reason text check (char_length(dispute_reason) <= 400),
  add column if not exists escrow_note text check (char_length(escrow_note) <= 400);
create index if not exists orders_escrow_idx on public.orders (escrow_status) where escrow_status is not null;

-- ---------- buyers' payments ----------
create table if not exists public.order_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  amount int not null check (amount > 0),
  fee int not null default 0,
  currency text not null default 'XAF',
  method text not null check (method in ('card', 'mtn', 'orange')),
  provider text check (provider in ('stripe', 'notchpay', 'flutterwave')),
  provider_ref text,
  phone text,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'refunded')),
  error text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists order_payments_order_idx on public.order_payments (order_id);
create index if not exists order_payments_ref_idx on public.order_payments (provider_ref);
alter table public.order_payments enable row level security;  -- no policies: service role and the functions below only

-- ---------- starting a payment (called by the payments function only) ----------
create or replace function public.start_order_payment(p_code text, p_phone text, p_method text, p_provider text, p_pay_phone text default null)
returns table (payment_id uuid, amount int, fee int, order_id uuid, tracking_code text, product_name text, shop_name text)
language plpgsql security definer set search_path = public as $$
declare cfg order_protection; o orders; tot int; f int; pid uuid; sname text;
begin
  select * into cfg from order_protection where id;
  if not coalesce(cfg.enabled, false) then raise exception 'protection_off'; end if;
  if p_method not in ('card', 'mtn', 'orange') then raise exception 'bad_method'; end if;
  select * into o from orders x where x.tracking_code = upper(trim(p_code)) and x.buyer_phone = digits(p_phone) for update;
  if not found then raise exception 'order_not_found'; end if;
  if o.status <> 'deposit_pending' or o.created_at < now() - interval '4 hours' then raise exception 'order_not_payable'; end if;
  if o.pay_mode = 'protected' and o.escrow_status <> 'awaiting_payment' then raise exception 'order_not_payable'; end if;
  if (select count(*) from order_payments p where p.order_id = o.id and p.created_at > now() - interval '1 hour') >= 5 then raise exception 'too_many_attempts'; end if;
  update order_payments p set status = 'failed', error = 'replaced' where p.order_id = o.id and p.status = 'pending';
  tot := o.price - o.discount;
  f := case when cfg.fee_percent > 0 then (ceil(tot * cfg.fee_percent / 100.0 / 50.0) * 50)::int else 0 end;
  update orders set pay_mode = 'protected', escrow_status = 'awaiting_payment', fee = f, deposit = tot,
    pay_method = case p_method when 'card' then 'card' when 'mtn' then 'mtn_momo' else 'orange_money' end
  where id = o.id;
  insert into order_payments (order_id, shop_id, amount, fee, method, provider, phone)
  values (o.id, o.shop_id, tot + f, f, p_method, p_provider, p_pay_phone) returning id into pid;
  select s.name into sname from shops s where s.id = o.shop_id;
  return query select pid, tot + f, f, o.id, o.tracking_code, o.product_name, sname;
end $$;

-- Money received: the order counts as paid and the money is held.
create or replace function public.apply_order_payment(p_payment uuid) returns text
language plpgsql security definer set search_path = public as $$
declare pay order_payments; o orders; st int;
begin
  select * into pay from order_payments where id = p_payment for update;
  if pay.id is null then raise exception 'payment_not_found'; end if;
  if pay.status = 'paid' then return 'paid'; end if;
  update order_payments set status = 'paid', paid_at = now(), error = null where id = pay.id;
  select * into o from orders where id = pay.order_id for update;
  if o.status = 'deposit_pending' then
    update orders set status = 'deposit_paid', escrow_status = 'held' where id = o.id;
  elsif o.status = 'cancelled' and o.cancel_reason = 'expired' then
    -- paid after the 4-hour limit: keep the order if it is still in stock, else the buyer gets a refund
    if o.variant_id is not null then select stock into st from product_variants where id = o.variant_id for update;
    else select stock into st from products where id = o.product_id for update; end if;
    if coalesce(st, 0) >= 1 then
      perform order_unstock(o.product_id, o.variant_id);
      update orders set status = 'deposit_paid', cancel_reason = null, escrow_status = 'held' where id = o.id;
    else
      update orders set escrow_status = 'refund_due', escrow_note = 'paid after the order expired; sold out' where id = o.id;
    end if;
  else
    update orders set escrow_status = 'refund_due', escrow_note = 'paid for an order that was ' || o.status where id = o.id;
  end if;
  return 'paid';
end $$;

create or replace function public.fail_order_payment(p_payment uuid, p_error text default null) returns void
language sql security definer set search_path = public as $$
  update order_payments set status = 'failed', error = left(p_error, 300) where id = p_payment and status = 'pending';
$$;

-- A card payment refunded in Stripe (found by its payment intent).
create or replace function public.refund_order_payment(p_ref text) returns uuid
language plpgsql security definer set search_path = public as $$
declare pay order_payments; o orders;
begin
  select * into pay from order_payments where provider_ref = p_ref for update;
  if pay.id is null then return null; end if;
  update order_payments set status = 'refunded' where id = pay.id;
  select * into o from orders where id = pay.order_id for update;
  update orders set escrow_status = 'refunded' where id = o.id;
  if o.status in ('deposit_pending', 'deposit_paid', 'packed', 'rider_booked') then
    update orders set status = 'cancelled', cancel_reason = 'seller' where id = o.id;
    perform order_restock(o.product_id, o.variant_id);
  end if;
  return pay.id;
end $$;

-- ---------- seller side: the status changes know about held money ----------
create or replace function public.set_order_status(p_order uuid, p_status text, p_rider text default null, p_fare int default null, p_rider_paid_by text default 'seller')
returns void language plpgsql security definer set search_path = public as $$
declare o orders; ok boolean; st int; days int;
begin
  select o2.* into o from orders o2 join shops s on s.id = o2.shop_id where o2.id = p_order and s.owner_id = auth.uid() for update of o2;
  if not found then raise exception 'order_not_found'; end if;
  -- A protected order is marked paid by the payment itself, never by hand.
  if o.pay_mode = 'protected' and p_status = 'deposit_paid' then raise exception 'protected_wait'; end if;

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
  select release_days into days from order_protection where id;
  update orders set status = p_status,
    cancel_reason = case when p_status = 'cancelled' then 'seller' else cancel_reason end,
    rider_name = case when p_status = 'rider_booked' then p_rider else rider_name end,
    rider_fare = case when p_status = 'rider_booked' then greatest(coalesce(p_fare, 0), 0) else rider_fare end,
    rider_paid_by = case when p_status = 'rider_booked' then (case when p_rider_paid_by = 'buyer' then 'buyer' else 'seller' end) else rider_paid_by end,
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
    -- held money: released a few days after delivery; a cancelled paid order is refunded
    release_at = case when p_status = 'delivered' and o.escrow_status = 'held' then now() + make_interval(days => coalesce(days, 3)) else release_at end,
    escrow_status = case when p_status = 'cancelled' and o.escrow_status in ('held', 'disputed') then 'refund_due' else escrow_status end,
    escrow_note = case when p_status = 'cancelled' and o.escrow_status in ('held', 'disputed') then 'cancelled by the seller' else escrow_note end
  where id = o.id;
  if p_status = 'cancelled' then perform order_restock(o.product_id, o.variant_id); end if;
  if p_status = 'delivered' then
    insert into referral_codes (code, shop_id, buyer_phone)
    select upper(left(regexp_replace(s.handle, '[^a-z0-9]', '', 'g'), 6)) || short_code(4), s.id, o.buyer_phone
    from shops s where s.id = o.shop_id
    on conflict (shop_id, buyer_phone) do nothing;
  end if;
end $$;

-- ---------- buyer side (code + phone, like tracking) ----------
create or replace function public.confirm_received(p_code text, p_phone text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where tracking_code = upper(trim(p_code)) and buyer_phone = digits(p_phone) for update;
  if not found then raise exception 'order_not_found'; end if;
  if o.status <> 'delivered' or o.escrow_status <> 'held' then raise exception 'bad_transition'; end if;
  update orders set escrow_status = 'released', released_at = now(), escrow_note = 'confirmed by the buyer' where id = o.id;
end $$;

create or replace function public.report_order_problem(p_code text, p_phone text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare o orders; r text := nullif(trim(p_reason), '');
begin
  if r is null or char_length(r) < 5 then raise exception 'reason_needed'; end if;
  select * into o from orders where tracking_code = upper(trim(p_code)) and buyer_phone = digits(p_phone) for update;
  if not found then raise exception 'order_not_found'; end if;
  if o.escrow_status is distinct from 'held' then raise exception 'too_late'; end if;
  update orders set escrow_status = 'disputed', dispute_reason = left(r, 400) where id = o.id;
end $$;

-- Held money whose waiting time after delivery is over goes to the seller (run every hour).
create or replace function public.release_due_orders() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update orders set escrow_status = 'released', released_at = now(), escrow_note = coalesce(escrow_note, 'released automatically')
  where escrow_status = 'held' and status = 'delivered' and release_at is not null and release_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;

do $$ begin
  perform cron.unschedule('boutikwat-release-held') where exists (select 1 from cron.job where jobname = 'boutikwat-release-held');
  perform cron.schedule('boutikwat-release-held', '17 * * * *', 'select public.release_due_orders()');
end $$;

-- Tracking now shows the protected payment.
drop function if exists public.track_order(text, text);
create function public.track_order(p_code text, p_phone text)
returns table (tracking_code text, product_name text, variant_label text, shop_name text, shop_handle text, status text, price int, discount int,
  deposit int, rider_name text, created_at timestamptz, delivered_at timestamptz, my_referral_code text, can_review boolean,
  pay_mode text, fee int, escrow_status text, release_at timestamptz, pay_method text)
language sql stable security definer set search_path = public as $$
  select o.tracking_code, o.product_name, o.variant_label, s.name, s.handle, o.status, o.price, o.discount, o.deposit, o.rider_name, o.created_at, o.delivered_at,
         (select code from referral_codes r where r.shop_id = o.shop_id and r.buyer_phone = o.buyer_phone),
         o.status = 'delivered' and not exists (select 1 from reviews v where v.order_id = o.id),
         o.pay_mode, o.fee, o.escrow_status, o.release_at, o.pay_method
  from orders o join shops s on s.id = o.shop_id
  where o.tracking_code = upper(trim(p_code)) and o.buyer_phone = digits(p_phone)
$$;

-- ---------- admin ----------
create or replace function public.admin_protection() returns order_protection
language plpgsql stable security definer set search_path = public as $$
declare r order_protection;
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  select * into r from order_protection where id;
  return r;
end $$;

create or replace function public.admin_set_protection(p_enabled boolean, p_fee int, p_days int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  update order_protection set enabled = p_enabled, fee_percent = p_fee, release_days = p_days, updated_at = now(), updated_by = auth.email() where id;
end $$;

create or replace function public.admin_held_orders(p_filter text default 'open')
returns table (id uuid, tracking_code text, created_at timestamptz, shop_name text, shop_handle text, shop_phone text, product_name text,
  buyer_name text, buyer_phone text, status text, escrow_status text, total int, fee int, payout int, pay_method text,
  provider text, provider_ref text, release_at timestamptz, released_at timestamptz, paid_out_at timestamptz, payout_ref text,
  dispute_reason text, escrow_note text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return query
  select o.id, o.tracking_code, o.created_at, s.name, s.handle, s.phone, o.product_name, o.buyer_name, o.buyer_phone, o.status, o.escrow_status,
         o.price - o.discount + o.fee, o.fee, o.price - o.discount, o.pay_method,
         p.provider, p.provider_ref, o.release_at, o.released_at, o.paid_out_at, o.payout_ref, o.dispute_reason, o.escrow_note
  from orders o join shops s on s.id = o.shop_id
  left join lateral (select x.provider, x.provider_ref from order_payments x where x.order_id = o.id and x.status in ('paid', 'refunded') order by x.paid_at desc nulls last limit 1) p on true
  where o.pay_mode = 'protected' and o.escrow_status is not null
    and (p_filter = 'all'
      or (p_filter = 'open' and o.escrow_status in ('held', 'disputed', 'released', 'refund_due'))
      or o.escrow_status = p_filter)
  order by case o.escrow_status when 'disputed' then 0 when 'refund_due' then 1 when 'released' then 2 when 'held' then 3 else 4 end, o.created_at desc
  limit 300;
end $$;

-- release (held or disputed -> released), refund (the admin refunds the buyer in Stripe / Flutterwave, then records it here),
-- paid_out (the admin has sent the seller's money; p_note = the MoMo reference)
create or replace function public.admin_escrow(p_order uuid, p_action text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare o orders; n text := nullif(left(trim(coalesce(p_note, '')), 400), '');
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  select * into o from orders where id = p_order and pay_mode = 'protected' for update;
  if not found then raise exception 'order_not_found'; end if;
  if p_action = 'release' then
    if o.escrow_status not in ('held', 'disputed') then raise exception 'bad_transition'; end if;
    update orders set escrow_status = 'released', released_at = now(), escrow_note = coalesce(n, 'released by Boutikwat') where id = o.id;
  elsif p_action = 'refund' then
    if o.escrow_status not in ('held', 'disputed', 'refund_due') then raise exception 'bad_transition'; end if;
    update orders set escrow_status = 'refunded', escrow_note = coalesce(n, 'refunded by Boutikwat') where id = o.id;
    update order_payments set status = 'refunded' where order_id = o.id and status = 'paid';
    if o.status in ('deposit_pending', 'deposit_paid', 'packed', 'rider_booked') then
      update orders set status = 'cancelled', cancel_reason = 'seller' where id = o.id;
      perform order_restock(o.product_id, o.variant_id);
    end if;
  elsif p_action = 'paid_out' then
    if o.escrow_status <> 'released' then raise exception 'bad_transition'; end if;
    if n is null then raise exception 'ref_needed'; end if;
    update orders set escrow_status = 'paid_out', paid_out_at = now(), payout_ref = left(n, 120) where id = o.id;
  else
    raise exception 'bad_action';
  end if;
end $$;

-- ---------- who may call what ----------
revoke all on function public.start_order_payment(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.apply_order_payment(uuid) from public, anon, authenticated;
revoke all on function public.fail_order_payment(uuid, text) from public, anon, authenticated;
revoke all on function public.refund_order_payment(text) from public, anon, authenticated;
revoke all on function public.release_due_orders() from public, anon, authenticated;
grant execute on function public.start_order_payment(text, text, text, text, text), public.apply_order_payment(uuid),
  public.fail_order_payment(uuid, text), public.refund_order_payment(text), public.release_due_orders() to service_role;

revoke all on function public.admin_protection(), public.admin_set_protection(boolean, int, int), public.admin_held_orders(text),
  public.admin_escrow(uuid, text, text) from public, anon;
grant execute on function public.admin_protection(), public.admin_set_protection(boolean, int, int), public.admin_held_orders(text),
  public.admin_escrow(uuid, text, text) to authenticated;

revoke all on function public.track_order(text, text), public.confirm_received(text, text), public.report_order_problem(text, text, text) from public;
grant execute on function public.track_order(text, text), public.confirm_received(text, text), public.report_order_problem(text, text, text) to anon, authenticated;
