-- Public browsing for buyers, product categories, seller opt-out, and reporting shops.

alter table public.products add column if not exists category text not null default 'other'
  check (category in ('fashion','beauty','phones','food','home','kids','other'));
alter table public.shops add column if not exists listed boolean not null default true;
create index if not exists products_browse_idx on public.products (created_at desc) where active and stock > 0 and photo_path is not null;

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  reason text not null check (reason in ('scam','prohibited','fake','abusive','other')),
  details text check (char_length(details) <= 300),
  ip_hash text,
  created_at timestamptz not null default now()
);
create index if not exists reports_shop_idx on public.reports (shop_id, created_at);
alter table public.reports enable row level security;  -- no policies: only server functions and the dashboard owner (you) can read it

-- A shop is on the public home page if the seller allows it and fewer than 3 different people reported it in 30 days.
create or replace function public.shop_is_public(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select s.listed and (select count(distinct coalesce(r.ip_hash, r.id::text)) from reports r
                        where r.shop_id = s.id and r.created_at > now() - interval '30 days') < 3
  from shops s where s.id = p_shop
$$;

create or replace function public.request_ip_hash() returns text
language plpgsql stable set search_path = public as $$
declare hdrs json; ip text;
begin
  begin hdrs := current_setting('request.headers', true)::json; exception when others then return null; end;
  ip := trim(split_part(coalesce(hdrs->>'cf-connecting-ip', hdrs->>'x-forwarded-for', ''), ',', 1));
  if ip = '' then return null; end if;
  return encode(extensions.digest(ip || ':bayam', 'sha256'), 'hex');
end $$;

-- Browse products from all public shops. Only in-stock products with a photo appear.
create or replace function public.browse_products(
  p_q text default null, p_city text default null, p_hood text default null, p_category text default null,
  p_min int default null, p_max int default null, p_sort text default 'recommended', p_limit int default 24, p_offset int default 0)
returns table (id uuid, name text, price int, category text, photo_path text, created_at timestamptz,
               shop_id uuid, shop_name text, shop_handle text, city text, hood text, verified boolean, deposit_percent int)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.price, p.category, p.photo_path, p.created_at,
         s.id, s.name, s.handle, s.city, s.hood, s.verified, s.deposit_percent
  from products p join shops s on s.id = p.shop_id
  where p.active and p.stock > 0 and p.photo_path is not null and shop_is_public(s.id)
    and (p_q is null or trim(p_q) = '' or p.name ilike '%' || trim(p_q) || '%' or s.name ilike '%' || trim(p_q) || '%')
    and (p_city is null or p_city = '' or s.city = p_city)
    and (p_hood is null or trim(p_hood) = '' or s.hood ilike '%' || trim(p_hood) || '%')
    and (p_category is null or p_category = '' or p.category = p_category)
    and (p_min is null or p.price >= p_min) and (p_max is null or p.price <= p_max)
  order by
    case when p_sort = 'recommended' then s.verified end desc nulls last,
    case when p_sort = 'price_asc' then p.price end asc,
    case when p_sort = 'price_desc' then p.price end desc,
    p.created_at desc
  limit least(greatest(coalesce(p_limit, 24), 1), 60) offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Drops starting in the next 3 days or live in the last hour, from public shops.
create or replace function public.browse_drops(p_city text default null)
returns table (id uuid, name text, starts_at timestamptz, watchers int, shop_name text, shop_handle text, city text)
language sql stable security definer set search_path = public as $$
  select d.id, d.name, d.starts_at, d.watchers, s.name, s.handle, s.city
  from drops d join shops s on s.id = d.shop_id
  where d.starts_at between now() - interval '1 hour' and now() + interval '3 days' and shop_is_public(s.id)
    and (p_city is null or p_city = '' or s.city = p_city)
  order by d.starts_at limit 12
$$;

-- Shops: newest (last 30 days) or top sellers this week, with at least one product on show.
create or replace function public.browse_shops(p_kind text, p_city text default null)
returns table (shop_name text, handle text, city text, hood text, verified boolean, week_sales int, products int, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select * from (
    select s.name, s.handle, s.city, s.hood, s.verified,
      coalesce((select sum(o.price - o.discount)::int from orders o where o.shop_id = s.id and o.status = 'delivered'
                and o.delivered_at >= date_trunc('week', now() at time zone 'Africa/Douala') at time zone 'Africa/Douala'), 0) as ws,
      (select count(*)::int from products p where p.shop_id = s.id and p.active and p.stock > 0 and p.photo_path is not null) as np,
      s.created_at as ca
    from shops s
    where shop_is_public(s.id) and (p_city is null or p_city = '' or s.city = p_city)
      and exists (select 1 from products p where p.shop_id = s.id and p.active and p.stock > 0 and p.photo_path is not null)
      and (p_kind <> 'new' or s.created_at > now() - interval '30 days')
  ) x
  where p_kind <> 'top' or x.ws > 0
  order by case when p_kind = 'top' then x.ws end desc nulls last, x.ca desc
  limit 8
$$;

-- Report a shop. Max 5 reports per network address per hour; one per shop per address per day.
create or replace function public.report_shop(p_shop uuid, p_reason text, p_details text default null)
returns void language plpgsql security definer set search_path = public as $$
declare iph text := request_ip_hash();
begin
  if not exists (select 1 from shops where id = p_shop) then raise exception 'not_found'; end if;
  if p_reason not in ('scam','prohibited','fake','abusive','other') then raise exception 'bad_reason'; end if;
  if iph is not null then
    if (select count(*) from reports where ip_hash = iph and created_at > now() - interval '1 hour') >= 5 then raise exception 'order_limit'; end if;
    if exists (select 1 from reports where ip_hash = iph and shop_id = p_shop and created_at > now() - interval '1 day') then return; end if;
  end if;
  insert into reports (shop_id, reason, details, ip_hash) values (p_shop, p_reason, nullif(trim(p_details), ''), iph);
end $$;

revoke execute on function public.shop_is_public(uuid), public.request_ip_hash() from public, anon, authenticated;
grant execute on function public.browse_products(text,text,text,text,int,int,text,int,int), public.browse_drops(text),
  public.browse_shops(text,text), public.report_shop(uuid,text,text) to anon, authenticated;
