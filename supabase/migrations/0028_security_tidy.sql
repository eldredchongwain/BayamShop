-- Security tidy-up (1 Jan 2027), from the Supabase security scan.
-- 1. Signed-out visitors can no longer call the admin functions at all.
--    They already refused anyone but the admin ("not_admin"); this removes the door too.
revoke execute on function
  public.admin_payment_methods(),
  public.admin_set_payment_method(text, boolean),
  public.admin_insights(text, integer),
  public.admin_alerts(),
  public.admin_set_test_shop(uuid, boolean),
  public.admin_shops(text)
from public, anon;

grant execute on function
  public.admin_payment_methods(),
  public.admin_set_payment_method(text, boolean),
  public.admin_insights(text, integer),
  public.admin_alerts(),
  public.admin_set_test_shop(uuid, boolean),
  public.admin_shops(text)
to authenticated, service_role;

-- 2. Pin plan_price's search path so it can't be pointed at look-alike tables.
alter function public.plan_price(text) set search_path = public;
