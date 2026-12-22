-- 0013: paying for Pro / Premium by card (Stripe), MTN MoMo or Orange Money (Notch Pay).
-- Prices live here, never in the app, so a buyer of a plan can't change them.

create or replace function public.plan_price(p_plan text) returns int
language sql immutable as $$ select case p_plan when 'pro' then 2500 when 'premium' then 5000 end $$;
grant execute on function public.plan_price(text) to anon, authenticated;

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  plan text not null check (plan in ('pro','premium')),
  months int not null check (months in (1,3,6,12)),
  amount int not null check (amount > 0),
  currency text not null default 'XAF',
  method text not null check (method in ('card','mtn','orange')),
  provider text not null check (provider in ('stripe','notchpay')),
  provider_ref text unique,
  phone text,
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  error text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  plan_until timestamptz
);
create index if not exists payments_shop on public.payments (shop_id, created_at desc);
alter table public.payments enable row level security;
create policy "owner reads payments" on public.payments for select to authenticated
  using (shop_id in (select id from public.shops where owner_id = auth.uid()));

alter table public.shops add column if not exists stripe_customer_id text,
  add column if not exists stripe_subscription_id text,
  add column if not exists auto_renew boolean not null default false;

-- Sellers can't change these themselves either.
create or replace function public.protect_shop_fields() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.role() = 'authenticated' then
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

-- Mark a payment paid and extend the plan. Safe to call twice: the second call does nothing.
-- Same plan: adds the months after the current end date.
-- Upgrade Pro -> Premium: unused Pro days become Premium days at the price ratio (2,500/5,000 = half).
-- p_until: for card subscriptions, the end of the period Stripe just billed.
create or replace function public.apply_payment(p_payment uuid, p_until timestamptz default null) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare pay payments; sh shops; base timestamptz; credit interval := interval '0'; new_until timestamptz; cur text;
begin
  select * into pay from payments where id = p_payment for update;
  if pay.id is null then raise exception 'payment_not_found'; end if;
  if pay.status = 'paid' then return pay.plan_until; end if;
  select * into sh from shops where id = pay.shop_id for update;
  cur := shop_plan(sh.id);
  if cur = pay.plan then
    base := greatest(now(), sh.plan_until);
  else
    base := now();
    if cur <> 'free' and sh.plan_until > now() and plan_price(cur) < plan_price(pay.plan) then
      credit := (sh.plan_until - now()) * (plan_price(cur)::float / plan_price(pay.plan));
    end if;
  end if;
  if p_until is not null then
    new_until := greatest(coalesce(sh.plan_until, now()), p_until + interval '1 day');
    if cur <> pay.plan then new_until := p_until + interval '1 day' + credit; end if;
  else
    new_until := base + make_interval(months => pay.months) + credit;
  end if;
  update shops set plan = pay.plan, plan_until = new_until where id = sh.id;
  update payments set status = 'paid', paid_at = now(), plan_until = new_until, error = null where id = pay.id;
  update plan_requests set handled_at = now() where shop_id = sh.id and handled_at is null;
  return new_until;
end $$;

create or replace function public.fail_payment(p_payment uuid, p_error text) returns void
language sql security definer set search_path = public as $$
  update payments set status = 'failed', error = left(p_error, 200) where id = p_payment and status = 'pending'
$$;

-- A card renewal Stripe billed: record it once (by invoice id) and extend the plan.
create or replace function public.record_card_renewal(p_subscription text, p_invoice text, p_amount int, p_until timestamptz) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare sh shops; pid uuid;
begin
  select * into sh from shops where stripe_subscription_id = p_subscription;
  if sh.id is null then return null; end if;
  select id into pid from payments where provider_ref = p_invoice;
  if pid is null then
    insert into payments (shop_id, plan, months, amount, method, provider, provider_ref)
      values (sh.id, case when sh.plan in ('pro','premium') then sh.plan else 'pro' end, 1, p_amount, 'card', 'stripe', p_invoice)
      returning id into pid;
  end if;
  return apply_payment(pid, p_until);
end $$;

-- Only the server functions (service role) may run these.
revoke execute on function public.apply_payment(uuid,timestamptz), public.fail_payment(uuid,text),
  public.record_card_renewal(text,text,int,timestamptz) from public, anon, authenticated;
