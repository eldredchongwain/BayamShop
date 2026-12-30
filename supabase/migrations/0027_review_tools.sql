-- 0027: review tools. Sellers reply to reviews, the admin hides abusive ones, shop ratings for product cards.

alter table public.reviews add column if not exists hidden boolean not null default false;
alter table public.reviews add column if not exists hidden_reason text check (char_length(hidden_reason) <= 200);
alter table public.reviews add column if not exists reply text check (char_length(reply) <= 500);
alter table public.reviews add column if not exists replied_at timestamptz;

-- Everyone sees reviews that are not hidden; the shop's owner and the admin also see hidden ones.
drop policy if exists "reviews are public" on public.reviews;
drop policy if exists "visible reviews are public" on public.reviews;
create policy "visible reviews are public" on public.reviews for select
  using (not hidden or public.is_admin() or shop_id in (select id from public.shops where owner_id = auth.uid()));

-- Shop rating leaves hidden reviews out.
create or replace function public.shop_public_stats(p_shop uuid)
returns table (rating numeric, reviews integer, streak integer)
language sql stable security definer set search_path = public as $$
  select (select round(avg(rating)::numeric, 1) from reviews where shop_id = p_shop and not hidden),
         (select count(*)::int from reviews where shop_id = p_shop and not hidden),
         public.sales_streak(p_shop)
$$;

-- Ratings for many shops at once (stars on product cards).
create or replace function public.shop_ratings(p_ids uuid[])
returns table (shop_id uuid, rating numeric, reviews integer)
language sql stable security definer set search_path = public as $$
  select r.shop_id, round(avg(r.rating)::numeric, 1), count(*)::int
  from reviews r where r.shop_id = any(p_ids[1:60]) and not r.hidden group by r.shop_id
$$;

-- The seller answers a review once (they can change or remove the answer).
create or replace function public.reply_review(p_review uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare txt text := nullif(trim(coalesce(p_text, '')), '');
begin
  if not exists (select 1 from reviews r join shops s on s.id = r.shop_id where r.id = p_review and s.owner_id = auth.uid()) then
    raise exception 'not_found'; end if;
  if char_length(txt) > 500 then raise exception 'too_long'; end if;
  update reviews set reply = txt, replied_at = case when txt is null then null else now() end where id = p_review;
end $$;

-- Admin: recent reviews (all shops), and hide or show one with a short reason.
create or replace function public.admin_reviews(p_only_hidden boolean default false)
returns table (id uuid, shop_name text, shop_handle text, buyer_name text, rating int, body text, reply text, hidden boolean, hidden_reason text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return query select r.id, s.name, s.handle, r.buyer_name, r.rating, r.body, r.reply, r.hidden, r.hidden_reason, r.created_at
    from reviews r join shops s on s.id = r.shop_id
    where not p_only_hidden or r.hidden order by r.created_at desc limit 200;
end $$;
create or replace function public.admin_hide_review(p_review uuid, p_hidden boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  update reviews set hidden = p_hidden, hidden_reason = case when p_hidden then nullif(trim(p_reason), '') end where id = p_review;
end $$;

revoke execute on function public.shop_ratings(uuid[]), public.reply_review(uuid,text), public.admin_reviews(boolean), public.admin_hide_review(uuid,boolean,text) from public;
grant execute on function public.shop_ratings(uuid[]) to anon, authenticated;
grant execute on function public.reply_review(uuid,text), public.admin_reviews(boolean), public.admin_hide_review(uuid,boolean,text) to authenticated;
