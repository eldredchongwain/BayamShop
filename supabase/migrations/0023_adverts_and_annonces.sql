-- 0023: adverts (sponsored products and shops, brand banners, Boutikwat promos) and annonces (classified ads).
-- Sellers pay for 7- or 30-day boosts through the payments function; the admin creates banners and promos and checks annonces.

-- ---------- prices (FCFA). Change them here. ----------
create or replace function public.ad_price(p_kind text, p_days int) returns int
language sql immutable as $$
  select case
    when p_kind = 'product' and p_days = 7  then 1000
    when p_kind = 'product' and p_days = 30 then 3500
    when p_kind = 'shop'    and p_days = 7  then 2500
    when p_kind = 'shop'    and p_days = 30 then 8000
  end
$$;

-- ---------- adverts ----------
create table if not exists public.ads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('product','shop','banner','promo')),
  shop_id uuid references public.shops(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  title text check (char_length(title) <= 80),
  body text check (char_length(body) <= 160),
  image_path text,
  link_url text check (link_url is null or link_url ~ '^(https://|\?)'),
  cta text check (char_length(cta) <= 24),
  advertiser text check (char_length(advertiser) <= 80),
  placements text[] not null default '{home,search,product}',
  city text,
  category text,
  days int,
  price int not null default 0,
  status text not null default 'awaiting_payment' check (status in ('awaiting_payment','active','paused','ended','rejected')),
  starts_at timestamptz,
  ends_at timestamptz,
  views int not null default 0,
  clicks int not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (kind <> 'product' or product_id is not null),
  check (kind not in ('product','shop') or shop_id is not null),
  check (kind not in ('banner','promo') or (title is not null and (image_path is not null or body is not null))),
  check (placements <@ array['home','search','product','annonces'])
);
create index if not exists ads_live_idx on public.ads (status, ends_at);
create index if not exists ads_shop_idx on public.ads (shop_id);
alter table public.ads enable row level security;
drop policy if exists "sellers see their ads" on public.ads;
create policy "sellers see their ads" on public.ads for select to authenticated
  using (shop_id in (select id from public.shops where owner_id = auth.uid()) or public.is_admin());

-- Plan payments can now also pay for a boost.
alter table public.payments add column if not exists purpose text not null default 'plan' check (purpose in ('plan','promo'));
alter table public.payments add column if not exists ad_id uuid references public.ads(id) on delete set null;
alter table public.payments alter column plan drop not null;
alter table public.payments alter column months drop not null;
alter table public.payments drop constraint if exists payments_purpose_fields;
alter table public.payments add constraint payments_purpose_fields check (
  (purpose = 'plan' and plan is not null and months is not null) or (purpose = 'promo' and ad_id is not null));

-- Called by the payments function before checkout: a boost waiting for its payment. Returns the ad id and price.
create or replace function public.start_boost(p_shop uuid, p_kind text, p_product uuid, p_days int)
returns table (ad_id uuid, price int)
language plpgsql security definer set search_path = public as $$
declare pr int := ad_price(p_kind, p_days); a uuid; s shops;
begin
  if pr is null then raise exception 'bad_boost'; end if;
  select * into s from shops where id = p_shop;
  if s.id is null or not shop_is_public(s.id) then raise exception 'shop_not_public'; end if;
  if p_kind = 'product' and not exists (select 1 from products where id = p_product and shop_id = p_shop and active and review_status = 'ok') then
    raise exception 'product_not_found'; end if;
  insert into ads (kind, shop_id, product_id, days, price, status, city, category, created_by)
  values (p_kind, p_shop, case when p_kind = 'product' then p_product end, p_days, pr, 'awaiting_payment', s.city,
          (select category from products where id = p_product), (select owner_id from shops where id = p_shop))
  returning id into a;
  return query select a, pr;
end $$;

-- A paid boost starts now, or after the same item's boost that is still running.
create or replace function public.activate_boost(p_ad uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare ad ads; base timestamptz;
begin
  select * into ad from ads where id = p_ad for update;
  if ad.id is null then raise exception 'ad_not_found'; end if;
  if ad.status = 'active' then return ad.ends_at; end if;
  select greatest(now(), coalesce(max(x.ends_at), now())) into base from ads x
   where x.id <> ad.id and x.status = 'active' and x.kind = ad.kind and x.shop_id = ad.shop_id
     and x.product_id is not distinct from ad.product_id and x.ends_at > now();
  update ads set status = 'active', starts_at = base, ends_at = base + make_interval(days => ad.days) where id = ad.id;
  return base + make_interval(days => ad.days);
end $$;

-- apply_payment: a promo payment turns its boost on instead of changing the plan.
create or replace function public.apply_payment(p_payment uuid, p_until timestamptz default null) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare pay payments; sh shops; base timestamptz; credit interval := interval '0'; new_until timestamptz; cur text;
begin
  select * into pay from payments where id = p_payment for update;
  if pay.id is null then raise exception 'payment_not_found'; end if;
  if pay.status = 'paid' then return pay.plan_until; end if;
  if pay.purpose = 'promo' then
    new_until := activate_boost(pay.ad_id);
    update payments set status = 'paid', paid_at = now(), plan_until = new_until, error = null where id = pay.id;
    return new_until;
  end if;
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

-- A refunded boost payment ends the boost (the plan is not touched).
create or replace function public.end_boost_payment(p_ref text) returns uuid
language plpgsql security definer set search_path = public as $$
declare pay payments;
begin
  select * into pay from payments where provider_ref = p_ref and purpose = 'promo' for update;
  if pay.id is null then return null; end if;
  update payments set status = 'refunded' where id = pay.id;
  update ads set status = 'ended', ends_at = least(coalesce(ends_at, now()), now()) where id = pay.ad_id;
  return pay.id;
end $$;

-- ---------- what buyers see ----------
-- Live adverts for one place on the site. Product boosts follow the product's rules (approved, in stock, public shop).
create or replace function public.public_ads(p_placement text, p_city text default null, p_category text default null,
  p_q text default null, p_exclude uuid default null, p_limit int default 6)
returns table (id uuid, kind text, title text, body text, image_path text, link_url text, cta text, advertiser text,
  product_id uuid, name text, price int, category text, photo_path text,
  shop_id uuid, shop_name text, shop_handle text, city text, hood text, verified boolean, deposit_percent int)
language sql stable security definer set search_path = public as $$
  select a.id, a.kind, a.title, a.body, a.image_path, a.link_url, a.cta, a.advertiser,
         p.id, p.name, p.price, p.category, p.photo_path,
         s.id, s.name, s.handle, s.city, s.hood, s.verified, s.deposit_percent
  from ads a
  left join products p on p.id = a.product_id
  left join shops s on s.id = a.shop_id
  where a.status = 'active' and a.starts_at <= now() and a.ends_at > now()
    and p_placement = any(a.placements)
    and (p_exclude is null or a.product_id is distinct from p_exclude)
    and (case
      when a.kind in ('banner','promo') then (a.city is null or coalesce(p_city, '') = '' or a.city = p_city)
      when a.kind = 'shop' then shop_is_public(s.id) and (coalesce(p_city, '') = '' or s.city = p_city)
      else p.active and p.review_status = 'ok' and p.stock > 0 and p.photo_path is not null and shop_is_public(s.id)
           and (coalesce(p_city, '') = '' or s.city = p_city)
           and (coalesce(p_category, '') = '' or p.category = p_category)
           and (coalesce(trim(p_q), '') = '' or search_score(search_terms(p_q), norm(p.name || ' ' || s.name || ' ' || p.category)) >= 0.45)
    end)
  order by random()
  limit least(greatest(coalesce(p_limit, 6), 1), 12)
$$;

-- Counting views and taps (a few per visitor per day at most).
create table if not exists public.ad_events (ad_id uuid not null references public.ads(id) on delete cascade, kind text not null,
  ip_hash text, day date not null default (now() at time zone 'Africa/Douala')::date, unique (ad_id, kind, ip_hash, day));
alter table public.ad_events enable row level security;
create or replace function public.ad_seen(p_ids uuid[], p_kind text default 'view') returns void
language plpgsql security definer set search_path = public as $$
declare iph text := coalesce(request_ip_hash(), 'none'); i uuid; n int;
begin
  if p_kind not in ('view','click') or p_ids is null then return; end if;
  foreach i in array p_ids[1:12] loop
    insert into ad_events (ad_id, kind, ip_hash) select i, p_kind, iph where exists (select 1 from ads where id = i)
      on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then
      if p_kind = 'view' then update ads set views = views + 1 where id = i; else update ads set clicks = clicks + 1 where id = i; end if;
    end if;
  end loop;
end $$;

-- A seller's own boosts.
create or replace function public.my_ads() returns setof ads
language sql stable security definer set search_path = public as $$
  select a.* from ads a join shops s on s.id = a.shop_id where s.owner_id = auth.uid() and a.status <> 'awaiting_payment'
  order by a.created_at desc limit 50
$$;

-- ---------- admin ----------
create or replace function public.admin_ads() returns table (ad ads, shop_name text, shop_handle text, product_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return query select a, s.name, s.handle, p.name from ads a left join shops s on s.id = a.shop_id left join products p on p.id = a.product_id
    where a.status <> 'awaiting_payment' order by (a.status = 'active') desc, a.created_at desc limit 200;
end $$;

-- Create or change a banner or promo (or a free boost the admin gives a seller). p: the fields as JSON.
create or replace function public.admin_save_ad(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare a uuid := nullif(p->>'id', '')::uuid; k text := p->>'kind'; pr products;
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  if k not in ('banner','promo','product','shop') then raise exception 'bad_kind'; end if;
  if k = 'product' then select * into pr from products where id = (p->>'product_id')::uuid; if pr.id is null then raise exception 'product_not_found'; end if; end if;
  if a is null then
    insert into ads (kind, shop_id, product_id, title, body, image_path, link_url, cta, advertiser, placements, city, category, price, status, starts_at, ends_at, days)
    values (k, coalesce(pr.shop_id, nullif(p->>'shop_id', '')::uuid), pr.id, nullif(p->>'title', ''), nullif(p->>'body', ''), nullif(p->>'image_path', ''),
      nullif(p->>'link_url', ''), nullif(p->>'cta', ''), nullif(p->>'advertiser', ''),
      coalesce((select array_agg(x) from jsonb_array_elements_text(p->'placements') x), '{home}'),
      nullif(p->>'city', ''), coalesce(nullif(p->>'category', ''), pr.category), coalesce((p->>'price')::int, 0), 'active',
      coalesce(nullif(p->>'starts_at', '')::timestamptz, now()), nullif(p->>'ends_at', '')::timestamptz,
      greatest(1, ceil(extract(epoch from (nullif(p->>'ends_at', '')::timestamptz - coalesce(nullif(p->>'starts_at', '')::timestamptz, now()))) / 86400)::int))
    returning id into a;
  else
    update ads set title = nullif(p->>'title', ''), body = nullif(p->>'body', ''), image_path = coalesce(nullif(p->>'image_path', ''), image_path),
      link_url = nullif(p->>'link_url', ''), cta = nullif(p->>'cta', ''), advertiser = nullif(p->>'advertiser', ''),
      placements = coalesce((select array_agg(x) from jsonb_array_elements_text(p->'placements') x), placements),
      city = nullif(p->>'city', ''), price = coalesce((p->>'price')::int, price),
      starts_at = coalesce(nullif(p->>'starts_at', '')::timestamptz, starts_at), ends_at = coalesce(nullif(p->>'ends_at', '')::timestamptz, ends_at)
    where id = a;
  end if;
  if (select ends_at from ads where id = a) is null then raise exception 'ends_at_needed'; end if;
  return a;
end $$;

create or replace function public.admin_set_ad_status(p_ad uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  if p_status not in ('active','paused','ended','rejected') then raise exception 'bad_status'; end if;
  update ads set status = p_status, ends_at = case when p_status = 'ended' then least(coalesce(ends_at, now()), now()) else ends_at end where id = p_ad;
end $$;

-- Banner pictures (admin uploads, everyone sees).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ad-images', 'ad-images', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
drop policy if exists "ad images are public" on storage.objects;
create policy "ad images are public" on storage.objects for select using (bucket_id = 'ad-images');
drop policy if exists "admin uploads ad images" on storage.objects;
create policy "admin uploads ad images" on storage.objects for insert to authenticated with check (bucket_id = 'ad-images' and public.is_admin());
drop policy if exists "admin deletes ad images" on storage.objects;
create policy "admin deletes ad images" on storage.objects for delete to authenticated using (bucket_id = 'ad-images' and public.is_admin());

-- ---------- annonces (classified ads) ----------
create table if not exists public.classifieds (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 80),
  body text not null check (char_length(body) between 10 and 1000),
  price int check (price is null or price between 0 and 100000000),
  category text not null check (category in ('item','job','service','housing','event','other')),
  city text not null,
  hood text check (char_length(hood) <= 60),
  phone text not null,
  photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 4),
  status text not null default 'pending' check (status in ('pending','live','rejected','sold','expired','removed')),
  review_note text,
  flags text[] not null default '{}',
  views int not null default 0,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  expires_at timestamptz not null default now() + interval '30 days'
);
create index if not exists classifieds_live_idx on public.classifieds (status, expires_at);
create index if not exists classifieds_owner_idx on public.classifieds (owner_id);
alter table public.classifieds enable row level security;
drop policy if exists "owners see their annonces" on public.classifieds;
create policy "owners see their annonces" on public.classifieds for select to authenticated using (owner_id = auth.uid() or public.is_admin());

create table if not exists public.classified_reports (
  id uuid primary key default gen_random_uuid(),
  classified_id uuid not null references public.classifieds(id) on delete cascade,
  reason text not null check (reason in ('scam','prohibited','fake','abusive','other')),
  details text check (char_length(details) <= 500),
  ip_hash text,
  created_at timestamptz not null default now()
);
alter table public.classified_reports enable row level security;

-- Post an annonce: checked by the admin before it goes live; at most 3 waiting or live per account.
create or replace function public.post_classified(p_title text, p_body text, p_price int, p_category text, p_city text,
  p_hood text, p_phone text, p_photos text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c uuid; f text[];
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if (select count(*) from classifieds where owner_id = me and status in ('pending','live') and expires_at > now()) >= 3 then raise exception 'annonce_limit'; end if;
  if not is_cm_mobile(p_phone) then raise exception 'bad_phone'; end if;
  if exists (select 1 from unnest(coalesce(p_photos, '{}')) x where x not like me::text || '/%') then raise exception 'bad_photo'; end if;
  f := banned_matches(coalesce(p_title, '') || ' ' || coalesce(p_body, ''));
  insert into classifieds (owner_id, title, body, price, category, city, hood, phone, photo_paths, flags)
  values (me, trim(p_title), trim(p_body), p_price, p_category, p_city, nullif(trim(p_hood), ''), '+237' || digits(p_phone), coalesce(p_photos, '{}'), f)
  returning id into c;
  return c;
end $$;

-- The owner marks it sold, takes it down, or renews it for 30 more days (a live one stays live).
create or replace function public.my_classified_action(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $$
declare c classifieds;
begin
  select * into c from classifieds where id = p_id and owner_id = auth.uid() for update;
  if c.id is null then raise exception 'not_found'; end if;
  if p_action = 'sold' then update classifieds set status = 'sold' where id = c.id;
  elsif p_action = 'remove' then update classifieds set status = 'removed' where id = c.id;
  elsif p_action = 'renew' and c.status in ('live','expired') and c.approved_at is not null then
    update classifieds set status = 'live', expires_at = now() + interval '30 days' where id = c.id;
  else raise exception 'bad_action'; end if;
end $$;

create or replace function public.browse_classifieds(p_q text default null, p_city text default null, p_category text default null,
  p_limit int default 24, p_offset int default 0)
returns table (id uuid, title text, body text, price int, category text, city text, hood text, phone text, photo_paths text[], created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.title, c.body, c.price, c.category, c.city, c.hood, c.phone, c.photo_paths, c.approved_at
  from classifieds c
  where c.status = 'live' and c.expires_at > now()
    and (coalesce(p_city, '') = '' or c.city = p_city)
    and (coalesce(p_category, '') = '' or c.category = p_category)
    and (coalesce(trim(p_q), '') = '' or search_score(search_terms(p_q), norm(c.title || ' ' || c.body)) >= 0.45)
  order by c.approved_at desc nulls last
  limit least(greatest(coalesce(p_limit, 24), 1), 60) offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Three different people reporting within 30 days sends it back for review.
create or replace function public.report_classified(p_id uuid, p_reason text, p_details text default null) returns void
language plpgsql security definer set search_path = public as $$
declare iph text := request_ip_hash();
begin
  if not exists (select 1 from classifieds where id = p_id) then raise exception 'not_found'; end if;
  if p_reason not in ('scam','prohibited','fake','abusive','other') then raise exception 'bad_reason'; end if;
  if iph is not null then
    if (select count(*) from classified_reports where ip_hash = iph and created_at > now() - interval '1 hour') >= 5 then raise exception 'order_limit'; end if;
    if exists (select 1 from classified_reports where ip_hash = iph and classified_id = p_id and created_at > now() - interval '1 day') then return; end if;
  end if;
  insert into classified_reports (classified_id, reason, details, ip_hash) values (p_id, p_reason, nullif(trim(p_details), ''), iph);
  if (select count(distinct coalesce(ip_hash, id::text)) from classified_reports where classified_id = p_id and created_at > now() - interval '30 days') >= 3 then
    update classifieds set status = 'pending', review_note = 'reported' where id = p_id and status = 'live';
  end if;
end $$;

create or replace function public.admin_classifieds(p_status text default 'pending')
returns table (c classifieds, owner_email text, reports bigint)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return query select x, u.email::text, (select count(*) from classified_reports r where r.classified_id = x.id)
    from classifieds x left join auth.users u on u.id = x.owner_id
    where p_status = 'all' or x.status = p_status order by x.created_at desc limit 200;
end $$;

create or replace function public.admin_set_classified(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  if p_status not in ('live','rejected','removed') then raise exception 'bad_status'; end if;
  update classifieds set status = p_status, review_note = nullif(trim(p_note), ''),
    approved_at = case when p_status = 'live' then now() else approved_at end,
    expires_at = case when p_status = 'live' then greatest(expires_at, now() + interval '30 days') else expires_at end
  where id = p_id;
end $$;

-- Annonce photos: the poster uploads into a folder named after their account.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('classified-photos', 'classified-photos', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
drop policy if exists "annonce photos are public" on storage.objects;
create policy "annonce photos are public" on storage.objects for select using (bucket_id = 'classified-photos');
drop policy if exists "poster uploads annonce photos" on storage.objects;
create policy "poster uploads annonce photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'classified-photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "poster deletes annonce photos" on storage.objects;
create policy "poster deletes annonce photos" on storage.objects for delete to authenticated
  using (bucket_id = 'classified-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ---------- who can call what ----------
revoke execute on function public.start_boost(uuid,text,uuid,int), public.activate_boost(uuid), public.end_boost_payment(text),
  public.apply_payment(uuid,timestamptz) from public, anon, authenticated;
revoke execute on function public.public_ads(text,text,text,text,uuid,int), public.ad_seen(uuid[],text), public.my_ads(),
  public.admin_ads(), public.admin_save_ad(jsonb), public.admin_set_ad_status(uuid,text),
  public.post_classified(text,text,int,text,text,text,text,text[]), public.my_classified_action(uuid,text),
  public.browse_classifieds(text,text,text,int,int), public.report_classified(uuid,text,text),
  public.admin_classifieds(text), public.admin_set_classified(uuid,text,text) from public;
grant execute on function public.public_ads(text,text,text,text,uuid,int), public.ad_seen(uuid[],text),
  public.browse_classifieds(text,text,text,int,int), public.report_classified(uuid,text,text), public.ad_price(text,int) to anon, authenticated;
grant execute on function public.my_ads(), public.admin_ads(), public.admin_save_ad(jsonb), public.admin_set_ad_status(uuid,text),
  public.post_classified(text,text,int,text,text,text,text,text[]), public.my_classified_action(uuid,text),
  public.admin_classifieds(text), public.admin_set_classified(uuid,text,text) to authenticated;
