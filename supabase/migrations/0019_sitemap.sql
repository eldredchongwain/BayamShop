-- Public shops and their approved, active products, for the search-engine sitemap.
-- Same rule as the home page: a shop must be listed and not hidden by reports.
create or replace function public.sitemap_entries()
returns table (kind text, key text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select 'shop', s.handle, s.created_at from shops s where public.shop_is_public(s.id)
  union all
  select 'product', p.id::text, p.created_at from products p join shops s on s.id = p.shop_id
   where p.active and p.review_status = 'ok' and public.shop_is_public(s.id)
$$;
revoke all on function public.sitemap_entries() from public;
grant execute on function public.sitemap_entries() to anon, authenticated;
