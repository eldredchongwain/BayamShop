alter function public.protect_shop_fields() set search_path = public;
alter function public.digits(text) set search_path = public;
alter function public.short_code(int) set search_path = public;
revoke execute on function public.check_product_limit(), public.protect_shop_fields(), public.sales_streak(uuid), public.short_code(int) from authenticated, anon, public;
