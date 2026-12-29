-- 0024: signed-out visitors cannot call the signed-in adverts and annonces functions; fixed search path.
revoke execute on function public.my_ads(), public.admin_ads(), public.admin_save_ad(jsonb), public.admin_set_ad_status(uuid,text),
  public.post_classified(text,text,int,text,text,text,text,text[]), public.my_classified_action(uuid,text),
  public.admin_classifieds(text), public.admin_set_classified(uuid,text,text) from anon;
revoke execute on function public.start_boost(uuid,text,uuid,int), public.activate_boost(uuid), public.end_boost_payment(text) from anon, authenticated;
alter function public.ad_price(text,int) set search_path = public;
