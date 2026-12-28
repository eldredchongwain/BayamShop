-- 0022: a card plan ends straight away when its payment is fully refunded or its subscription is cancelled at once.
alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments add constraint payments_status_check check (status in ('pending','paid','failed','refunded'));

-- Called only by the payments server function. Finds the shop by its Stripe customer (or subscription),
-- puts it back on Free from now, stops renewal, and (on a refund) marks its latest card payment refunded.
-- Returns the shop id, or null when no shop matches.
create or replace function public.end_card_plan(p_customer text, p_subscription text, p_refund boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare sh shops;
begin
  select * into sh from shops
   where (p_customer is not null and stripe_customer_id = p_customer)
      or (p_subscription is not null and stripe_subscription_id = p_subscription)
   limit 1 for update;
  if sh.id is null then return null; end if;
  update shops set plan = 'free', plan_until = least(coalesce(plan_until, now()), now()), auto_renew = false,
         stripe_subscription_id = case when p_subscription is null or stripe_subscription_id = p_subscription then null else stripe_subscription_id end
   where id = sh.id;
  if p_refund then
    update payments set status = 'refunded'
     where id = (select id from payments where shop_id = sh.id and provider = 'stripe' and status = 'paid' order by paid_at desc nulls last limit 1);
  end if;
  return sh.id;
end $$;
revoke execute on function public.end_card_plan(text,text,boolean) from public, anon, authenticated;
