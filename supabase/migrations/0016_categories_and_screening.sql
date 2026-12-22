-- 0016: new category (sports) and automatic screening of banned products.

-- ---------- categories ----------
alter table public.products drop constraint if exists products_category_check;
alter table public.products add constraint products_category_check
  check (category in ('fashion','beauty','phones','food','home','kids','sports','other'));

insert into public.search_synonyms (a, b) values
  ('perruque','wig'), ('perruques','wigs'), ('meche','hair'), ('meches','hair'), ('greffage','hair'), ('tissage','weave'),
  ('montre','watch'), ('montres','watches'), ('bague','ring'), ('bagues','rings'), ('lunettes','sunglasses'), ('ceinture','belt'),
  ('maillot','jersey'), ('ballon','ball'), ('crampons','boots'), ('survetement','tracksuit'), ('haltere','dumbbell'), ('halteres','dumbbells'),
  ('friperie','thrift'), ('occasion','used'), ('seconde','used')
on conflict do nothing;

-- ---------- screening ----------
-- Words that send a product to review. Matched as whole words on the product name, without accents or case.
-- rule = which Bayam rule it relates to (r1 medicines, r2 weapons, r3 drugs, r4 counterfeits, r6 adult).
create table if not exists public.banned_terms (
  term text primary key,
  rule text not null check (rule in ('r1','r2','r3','r4','r5','r6'))
);
alter table public.banned_terms enable row level security; -- no policies: only the server reads it

insert into public.banned_terms (term, rule) values
  -- r1 medicines and medical products
  ('medicament','r1'), ('medicaments','r1'), ('medicine','r1'), ('medicines','r1'), ('medication','r1'), ('medications','r1'),
  ('comprime','r1'), ('comprimes','r1'), ('gelule','r1'), ('gelules','r1'), ('pilule','r1'), ('pilules','r1'), ('pill','r1'), ('pills','r1'),
  ('antibiotique','r1'), ('antibiotiques','r1'), ('antibiotic','r1'), ('antibiotics','r1'),
  ('paracetamol','r1'), ('doliprane','r1'), ('efferalgan','r1'), ('ibuprofene','r1'), ('ibuprofen','r1'),
  ('amoxicilline','r1'), ('amoxicillin','r1'), ('tramadol','r1'), ('codeine','r1'), ('viagra','r1'), ('cialis','r1'), ('sildenafil','r1'),
  ('misoprostol','r1'), ('cytotec','r1'), ('ivermectine','r1'), ('ivermectin','r1'), ('chloroquine','r1'), ('quinine','r1'),
  ('coartem','r1'), ('artemether','r1'), ('injection','r1'), ('injectable','r1'), ('seringue','r1'), ('syringe','r1'),
  ('ordonnance','r1'), ('prescription','r1'), ('pharmacie','r1'), ('pharmacy','r1'), ('remede','r1'), ('remedes','r1'),
  ('guerit','r1'), ('guerir','r1'), ('guerison','r1'), ('cures','r1'), ('hydroquinone','r1'), ('clobetasol','r1'), ('corticoide','r1'),
  ('test de grossesse','r1'), ('pregnancy test','r1'),
  -- r2 weapons
  ('arme','r2'), ('armes','r2'), ('arme a feu','r2'), ('pistolet','r2'), ('fusil','r2'), ('revolver','r2'), ('munition','r2'), ('munitions','r2'),
  ('gun','r2'), ('guns','r2'), ('handgun','r2'), ('rifle','r2'), ('ammo','r2'), ('ammunition','r2'),
  ('explosif','r2'), ('explosifs','r2'), ('explosive','r2'), ('explosives','r2'), ('taser','r2'), ('lacrymogene','r2'),
  -- r3 drugs
  ('cannabis','r3'), ('banga','r3'), ('marijuana','r3'), ('weed','r3'), ('kush','r3'), ('cocaine','r3'), ('heroin','r3'), ('crack','r3'),
  ('ecstasy','r3'), ('mdma','r3'), ('lsd','r3'),
  -- r4 counterfeits
  ('replica','r4'), ('replique','r4'), ('repliques','r4'), ('contrefacon','r4'), ('first copy','r4'), ('master copy','r4'),
  ('mirror quality','r4'), ('fake','r4'), ('copie','r4'), ('copy','r4'),
  -- r6 adult
  ('sex','r6'), ('sexe','r6'), ('sexy toy','r6'), ('sextoy','r6'), ('sex toy','r6'), ('porn','r6'), ('porno','r6'), ('xxx','r6'),
  ('vibromasseur','r6'), ('godemiche','r6'), ('dildo','r6'), ('escort','r6'), ('erotique','r6'), ('erotic','r6')
on conflict do nothing;

alter table public.products add column if not exists review_status text not null default 'ok'
  check (review_status in ('ok','review','rejected'));
alter table public.products add column if not exists review_reason text;

-- Which banned terms appear in a text (whole words, no accents, any case).
create or replace function public.banned_matches(p_text text) returns text[]
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(array_agg(b.term || ':' || b.rule order by b.term), '{}')
  from banned_terms b
  where (' ' || regexp_replace(norm(coalesce(p_text, '')), '[^a-z0-9]+', ' ', 'g') || ' ')
        like '% ' || b.term || ' %'
$$;
revoke execute on function public.banned_matches(text) from public, anon, authenticated;

-- Runs when a product is added or renamed. An admin's decision stays until the seller renames the product.
create or replace function public.screen_product() returns trigger
language plpgsql security definer set search_path = public as $$
declare m text[];
begin
  if tg_op = 'UPDATE' and new.name is not distinct from old.name then
    -- sellers can't change the review fields themselves
    if current_user in ('authenticated', 'anon') then
      new.review_status := old.review_status; new.review_reason := old.review_reason;
    end if;
    return new;
  end if;
  m := banned_matches(new.name);
  if array_length(m, 1) > 0 then
    new.review_status := 'review';
    new.review_reason := array_to_string(m, ', ');
  else
    new.review_status := 'ok';
    new.review_reason := null;
  end if;
  return new;
end $$;
drop trigger if exists products_screen on public.products;
create trigger products_screen before insert or update on public.products for each row execute function public.screen_product();
revoke execute on function public.screen_product() from public, anon, authenticated;

-- Only approved products are public.
drop policy if exists "active products are public" on public.products;
create policy "active products are public" on public.products for select
  using ((active and review_status = 'ok') or shop_id in (select id from public.shops where owner_id = auth.uid()));

-- No orders on products that are not approved.
create or replace function public.order_product_ok() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.product_id is not null and exists (select 1 from products where id = new.product_id and review_status <> 'ok') then
    raise exception 'product_unavailable';
  end if;
  return new;
end $$;
drop trigger if exists orders_product_ok on public.orders;
create trigger orders_product_ok before insert on public.orders for each row execute function public.order_product_ok();
revoke execute on function public.order_product_ok() from public, anon, authenticated;

-- Browse functions skip products under review (same as 0012, plus review_status = 'ok').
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
    where p.active and p.review_status = 'ok' and p.stock > 0 and p.photo_path is not null and shop_is_public(s.id)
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
    where p.active and p.review_status = 'ok' and p.stock > 0 and p.photo_path is not null and shop_is_public(s.id)
      and shop_plan(s.id) = 'premium'
      and (p_city is null or p_city = '' or s.city = p_city)
  )
  select r.id, r.name, r.price, r.category, r.photo_path, r.created_at, r.shop_id, r.sname, r.handle, r.scity, r.shood, r.sverified, r.sdep, 'premium'
  from ranked r where r.rn <= 2
  order by random()
  limit least(greatest(coalesce(p_limit, 8), 1), 20)
$$;
grant execute on function public.browse_featured(text,int) to anon, authenticated;


-- ---------- admin: review queue ----------
create or replace function public.admin_review_products()
returns table (id uuid, name text, price int, category text, photo_path text, review_status text, review_reason text, created_at timestamptz,
               shop_id uuid, handle text, shop_name text, phone text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return query select p.id, p.name, p.price, p.category, p.photo_path, p.review_status, p.review_reason, p.created_at, s.id, s.handle, s.name, s.phone
    from products p join shops s on s.id = p.shop_id where p.active and p.review_status = 'review' order by p.created_at;
end $$;

create or replace function public.admin_review_decide(p_product uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  update products set review_status = case when p_approve then 'ok' else 'rejected' end,
    review_reason = case when p_approve then null else coalesce(review_reason, '') end
  where id = p_product;
end $$;
revoke execute on function public.admin_review_products(), public.admin_review_decide(uuid,boolean) from public, anon;
grant execute on function public.admin_review_products(), public.admin_review_decide(uuid,boolean) to authenticated;

-- Overview gets the number waiting for review.
create or replace function public.admin_overview() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return json_build_object(
    'shops', (select count(*) from shops),
    'new_shops_7d', (select count(*) from shops where created_at > now() - interval '7 days'),
    'pro', (select count(*) from shops where shop_plan(id) = 'pro'),
    'premium', (select count(*) from shops where shop_plan(id) = 'premium'),
    'open_requests', (select count(*) from plan_requests where handled_at is null),
    'paid_month', (select coalesce(sum(amount), 0) from payments where status = 'paid' and paid_at >= date_trunc('month', now() at time zone 'Africa/Douala') at time zone 'Africa/Douala'),
    'paid_total', (select coalesce(sum(amount), 0) from payments where status = 'paid'),
    'orders_7d', (select count(*) from orders where created_at > now() - interval '7 days'),
    'delivered_7d', (select count(*) from orders where status = 'delivered' and delivered_at > now() - interval '7 days'),
    'hidden_shops', (select count(*) from shops s where s.listed and not shop_is_public(s.id)),
    'to_review', (select count(*) from products where active and review_status = 'review')
  );
end $$;

-- Screen the products that already exist.
update products p set review_status = 'review', review_reason = array_to_string(banned_matches(p.name), ', ')
  where array_length(banned_matches(p.name), 1) > 0 and p.review_status = 'ok';

-- Fix (applied as a second step): run the screening trigger as the caller, so it can tell a seller's direct
-- change (role "authenticated") from an admin decision made inside admin_review_decide.
create or replace function public.screen_product() returns trigger
language plpgsql security invoker set search_path = public as $$
declare m text[];
begin
  if tg_op = 'UPDATE' and new.name is not distinct from old.name then
    if current_user in ('authenticated', 'anon') then
      new.review_status := old.review_status; new.review_reason := old.review_reason;
    end if;
    return new;
  end if;
  m := banned_matches(new.name);
  if array_length(m, 1) > 0 then
    new.review_status := 'review';
    new.review_reason := array_to_string(m, ', ');
  else
    new.review_status := 'ok';
    new.review_reason := null;
  end if;
  return new;
end $$;
grant execute on function public.banned_matches(text) to authenticated;
