-- Phone rules and ordering for someone else.
-- Sellers: Cameroon mobile only (9 digits starting with 6), stored as +2376XXXXXXXX.
-- Buyers: a Cameroon mobile, or an international number with its country code (any country).
-- Recipient (optional, e.g. a diaspora buyer ordering for family): name + Cameroon mobile.

create or replace function public.is_cm_mobile(p text) returns boolean
language sql immutable set search_path = public as $$ select digits(p) ~ '^6\d{8}$' $$;

-- A buyer number is OK if it is a Cameroon mobile, or 8-15 digits that start with a country code (not 0).
create or replace function public.is_buyer_phone(p text) returns boolean
language sql immutable set search_path = public as $$
  select digits(p) ~ '^6\d{8}$' or (digits(p) ~ '^[1-9]\d{7,14}$' and char_length(digits(p)) <> 9)
$$;

create or replace function public.normalize_shop_phone() returns trigger
language plpgsql set search_path = public as $$
begin
  if is_cm_mobile(new.phone) then new.phone := '+237' || digits(new.phone); end if;
  return new;
end $$;
drop trigger if exists shops_phone_normalize on public.shops;
create trigger shops_phone_normalize before insert or update of phone on public.shops for each row execute function public.normalize_shop_phone();
-- NOT VALID: existing shops keep working; new shops and phone changes must pass.
alter table public.shops drop constraint if exists shops_phone_cm;
alter table public.shops add constraint shops_phone_cm check (public.is_cm_mobile(phone)) not valid;

alter table public.orders add column if not exists recipient_name text check (char_length(recipient_name) between 1 and 60),
  add column if not exists recipient_phone text;

drop function if exists public.place_order(uuid,text,text,text,text,text);
create or replace function public.place_order(
  p_product uuid, p_buyer_name text, p_buyer_phone text, p_hood text, p_pay text, p_ref text default null,
  p_recipient_name text default null, p_recipient_phone text default null)
returns table (tracking_code text, price int, discount int, deposit int, balance int, shop_name text, pay_method text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare pr products; sh shops; ph text := digits(p_buyer_phone); disc int := 0; rc referral_codes; own referral_codes; o orders;
  ip text; iph text; hdrs json; rname text := nullif(trim(p_recipient_name), ''); rphone text := nullif(digits(p_recipient_phone), '');
begin
  perform expire_pending_orders(p_product);

  select * into pr from products where id = p_product for update;
  if not found or not pr.active then raise exception 'product_unavailable'; end if;
  if pr.stock < 1 then raise exception 'sold_out'; end if;
  if not is_buyer_phone(ph) then raise exception 'bad_phone'; end if;
  if p_pay not in ('mtn_momo','orange_money') then raise exception 'bad_pay_method'; end if;
  -- someone else receives it: both name and a Cameroon number. A buyer abroad must name a recipient.
  if (rname is null) <> (rphone is null) then raise exception 'bad_recipient'; end if;
  if rphone is not null and not is_cm_mobile(rphone) then raise exception 'bad_recipient'; end if;
  if rphone is null and not is_cm_mobile(ph) then raise exception 'need_recipient'; end if;
  select * into sh from shops where id = pr.shop_id;

  if exists (select 1 from blocked_phones b where b.shop_id = sh.id and b.phone = ph) then raise exception 'order_limit'; end if;
  if (select count(*) from orders x where x.shop_id = sh.id and x.buyer_phone = ph and x.status = 'deposit_pending') >= 2 then raise exception 'order_limit'; end if;
  if (select count(*) from orders x where x.buyer_phone = ph and x.created_at > now() - interval '1 hour') >= 5 then raise exception 'order_limit'; end if;
  begin hdrs := current_setting('request.headers', true)::json; exception when others then hdrs := null; end;
  ip := trim(split_part(coalesce(hdrs->>'cf-connecting-ip', hdrs->>'x-forwarded-for', ''), ',', 1));
  if ip <> '' then
    iph := encode(extensions.digest(ip || ':bayam', 'sha256'), 'hex');
    if (select count(*) from orders x where x.ip_hash = iph and x.created_at > now() - interval '1 hour') >= 10 then raise exception 'order_limit'; end if;
  end if;

  if coalesce(trim(p_ref),'') <> '' then
    select * into rc from referral_codes where code = upper(trim(p_ref)) and shop_id = sh.id;
    if found and rc.buyer_phone <> ph and not exists (select 1 from orders where shop_id = sh.id and buyer_phone = ph and status <> 'cancelled') then
      disc := 500;
    end if;
  end if;
  select * into own from referral_codes where shop_id = sh.id and buyer_phone = ph for update;
  if found and own.uses / 3 > own.rewards_claimed then
    disc := disc + round(pr.price * 0.10);
    update referral_codes set rewards_claimed = rewards_claimed + 1 where code = own.code;
  end if;
  disc := least(disc, pr.price - 100);

  insert into orders (shop_id, product_id, product_name, buyer_name, buyer_phone, hood, pay_method, price, discount, deposit, referral_code, ip_hash, recipient_name, recipient_phone)
  values (sh.id, pr.id, pr.name, trim(p_buyer_name), ph, trim(p_hood), p_pay, pr.price, disc,
          least(pr.price - disc, (ceil((pr.price - disc) * sh.deposit_percent / 100.0 / 50.0) * 50)::int),
          case when disc > 0 and rc.code is not null then rc.code end, iph, rname, rphone)
  returning * into o;

  if o.referral_code is not null then update referral_codes set uses = uses + 1 where code = o.referral_code; end if;
  update products set stock = stock - 1 where id = pr.id;

  return query select o.tracking_code, o.price, o.discount, o.deposit, o.price - o.discount - o.deposit, sh.name, o.pay_method;
end $$;

revoke execute on function public.normalize_shop_phone() from public, anon, authenticated;
grant execute on function public.is_cm_mobile(text), public.is_buyer_phone(text) to anon, authenticated;
grant execute on function public.place_order(uuid,text,text,text,text,text,text,text) to anon, authenticated;
