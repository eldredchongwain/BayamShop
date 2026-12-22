-- 0012: three plans (Free / Pro 2,500 / Premium 5,000 FCFA a month) and cost-of-goods editing.

-- ---------- plans ----------
alter table public.shops drop constraint if exists shops_plan_check;
alter table public.shops add constraint shops_plan_check check (plan in ('free','pro','premium'));
alter table public.shops add column if not exists plan_until timestamptz;

-- The plan that applies now: a paid plan only counts until plan_until.
create or replace function public.shop_plan(p_shop uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when s.plan in ('pro','premium') and (s.plan_until is null or s.plan_until > now()) then s.plan else 'free' end
  from shops s where s.id = p_shop
$$;
grant execute on function public.shop_plan(uuid) to anon, authenticated;

-- Sellers can't change their own plan, its end date or their badge.
create or replace function public.protect_shop_fields() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.role() = 'authenticated' then
    new.verified := old.verified;
    new.plan := old.plan;
    new.plan_until := old.plan_until;
    new.owner_id := old.owner_id;
  end if;
  return new;
end $$;

-- Product limits: Free 10, Pro 50, Premium unlimited.
create or replace function public.check_product_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; p text; lim int;
begin
  if not new.active then return new; end if;
  p := shop_plan(new.shop_id);
  lim := case p when 'free' then 10 when 'pro' then 50 else null end;
  if lim is not null then
    select count(*) into n from products where shop_id = new.shop_id and active and id <> new.id;
    if n >= lim then
      raise exception '%', case p when 'free' then 'free_plan_limit' else 'pro_plan_limit' end using hint = 'Plan product limit reached.';
    end if;
  end if;
  return new;
end $$;

-- Drops planned at the same time: Free 1, Pro 3, Premium 10.
create or replace function public.check_drop_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; p text; lim int;
begin
  p := shop_plan(new.shop_id);
  lim := case p when 'free' then 1 when 'pro' then 3 else 10 end;
  select count(*) into n from drops where shop_id = new.shop_id and starts_at > now() and id <> new.id;
  if n >= lim then raise exception 'drop_limit' using hint = 'Plan drop limit reached.'; end if;
  return new;
end $$;
drop trigger if exists drops_limit on public.drops;
create trigger drops_limit before insert on public.drops for each row execute function public.check_drop_limit();
revoke execute on function public.check_drop_limit(), public.check_product_limit(), public.protect_shop_fields() from public, anon, authenticated;

-- A seller asks for a paid plan; Bayam contacts them to pay, then activates it.
create table if not exists public.plan_requests (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  plan text not null check (plan in ('pro','premium')),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
alter table public.plan_requests enable row level security;
create policy "owner reads plan requests" on public.plan_requests for select to authenticated
  using (shop_id in (select id from public.shops where owner_id = auth.uid()));

create or replace function public.request_plan(p_plan text) returns void
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if p_plan not in ('pro','premium') then raise exception 'bad_plan'; end if;
  select id into sid from shops where owner_id = auth.uid();
  if sid is null then raise exception 'no_shop'; end if;
  if exists (select 1 from plan_requests where shop_id = sid and handled_at is null and created_at > now() - interval '1 day') then
    update plan_requests set plan = p_plan where shop_id = sid and handled_at is null;
  else
    insert into plan_requests (shop_id, plan) values (sid, p_plan);
  end if;
end $$;
revoke execute on function public.request_plan(text) from public, anon;
grant execute on function public.request_plan(text) to authenticated;

-- For Bayam only (run in the SQL editor): activate a plan after payment.
--   select activate_plan('mimistyles', 'premium', 1);
create or replace function public.activate_plan(p_handle text, p_plan text, p_months int default 1) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare sid uuid; cur timestamptz; until_ts timestamptz;
begin
  if p_plan not in ('free','pro','premium') then raise exception 'bad_plan'; end if;
  select id, case when plan = p_plan and plan_until > now() then plan_until else now() end into sid, cur from shops where handle = p_handle;
  if sid is null then raise exception 'shop_not_found'; end if;
  until_ts := case when p_plan = 'free' then null else cur + make_interval(months => greatest(p_months, 1)) end;
  update shops set plan = p_plan, plan_until = until_ts where id = sid;
  update plan_requests set handled_at = now() where shop_id = sid and handled_at is null;
  return until_ts;
end $$;
revoke execute on function public.activate_plan(text,text,int) from public, anon, authenticated;

-- ---------- search: Premium first, then Pro; and a featured strip ----------
drop function if exists public.browse_products(text,text,text,text,int,int,text,int,int);
create function public.browse_products(
  p_q text default null, p_city text default null, p_hood text default null, p_category text default null,
  p_min int default null, p_max int default null, p_sort text default 'recommended', p_limit int default 24, p_offset int default 0)
returns table (id uuid, name text, price int, category text, photo_path text, created_at timestamptz,
               shop_id uuid, shop_name text, shop_handle text, city text, hood text, verified boolean, deposit_percent int, plan text)
language sql stable security definer set search_path = public as $$
  with q as (select coalesce(trim(p_q), '') <> '' as has_q, search_terms(p_q) as terms),
  hits as (
    select p.*, s.name as sname, s.handle, s.city as scity, s.hood as shood, s.verified as sverified, s.deposit_percent as sdep,
      shop_plan(s.id) as splan,
      case when q.has_q then search_score(q.terms, norm(p.name || ' ' || s.name || ' ' || p.category)) else 1 end as score
    from products p join shops s on s.id = p.shop_id, q
    where p.active and p.stock > 0 and p.photo_path is not null and shop_is_public(s.id)
      and (p_city is null or p_city = '' or s.city = p_city)
      and (p_hood is null or trim(p_hood) = '' or norm(s.hood) like '%' || norm(trim(p_hood)) || '%')
      and (p_category is null or p_category = '' or p.category = p_category)
      and (p_min is null or p.price >= p_min) and (p_max is null or p.price <= p_max)
  )
  select h.id, h.name, h.price, h.category, h.photo_path, h.created_at, h.shop_id, h.sname, h.handle, h.scity, h.shood, h.sverified, h.sdep, h.splan
  from hits h
  where h.score >= 0.45
  order by
    -- a better text match still wins; among close matches, paid plans come first
    case when p_sort = 'recommended' then round(h.score::numeric, 1) end desc,
    case when p_sort = 'recommended' then case h.splan when 'premium' then 2 when 'pro' then 1 else 0 end end desc,
    case when p_sort = 'recommended' then h.sverified end desc nulls last,
    case when p_sort = 'price_asc' then h.price end asc,
    case when p_sort = 'price_desc' then h.price end desc,
    h.created_at desc
  limit least(greatest(coalesce(p_limit, 24), 1), 60) offset greatest(coalesce(p_offset, 0), 0)
$$;
grant execute on function public.browse_products(text,text,text,text,int,int,text,int,int) to anon, authenticated;

-- Featured on the home page and the gift page: up to 2 products per Premium shop, shuffled.
create or replace function public.browse_featured(p_city text default null, p_limit int default 8)
returns table (id uuid, name text, price int, category text, photo_path text, created_at timestamptz,
               shop_id uuid, shop_name text, shop_handle text, city text, hood text, verified boolean, deposit_percent int, plan text)
language sql volatile security definer set search_path = public as $$
  with ranked as (
    select p.*, s.name as sname, s.handle, s.city as scity, s.hood as shood, s.verified as sverified, s.deposit_percent as sdep,
      row_number() over (partition by s.id order by random()) as rn
    from products p join shops s on s.id = p.shop_id
    where p.active and p.stock > 0 and p.photo_path is not null and shop_is_public(s.id)
      and shop_plan(s.id) = 'premium'
      and (p_city is null or p_city = '' or s.city = p_city)
  )
  select r.id, r.name, r.price, r.category, r.photo_path, r.created_at, r.shop_id, r.sname, r.handle, r.scity, r.shood, r.sverified, r.sdep, 'premium'
  from ranked r where r.rn <= 2
  order by random()
  limit least(greatest(coalesce(p_limit, 8), 1), 20)
$$;
grant execute on function public.browse_featured(text,int) to anon, authenticated;

-- ---------- cost of goods ----------
-- Set a product's cost price and, if asked, fill it in on past sales that had none.
create or replace function public.set_product_cost(p_product uuid, p_cost int, p_fill_past boolean default true) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if p_cost is not null and p_cost < 0 then raise exception 'bad_cost'; end if;
  update products set cost_price = p_cost
   where id = p_product and shop_id in (select id from shops where owner_id = auth.uid());
  if not found then raise exception 'product_not_found'; end if;
  if p_fill_past and p_cost is not null then
    update orders set unit_cost = p_cost where product_id = p_product and unit_cost is null;
    get diagnostics n = row_count;
  end if;
  return n;
end $$;

-- Set the cost on one sale (for example a size that cost more).
create or replace function public.set_order_cost(p_order uuid, p_cost int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_cost is not null and p_cost < 0 then raise exception 'bad_cost'; end if;
  update orders set unit_cost = p_cost
   where id = p_order and shop_id in (select id from shops where owner_id = auth.uid());
  if not found then raise exception 'order_not_found'; end if;
end $$;
revoke execute on function public.set_product_cost(uuid,int,boolean), public.set_order_cost(uuid,int) from public, anon;
grant execute on function public.set_product_cost(uuid,int,boolean), public.set_order_cost(uuid,int) to authenticated;
