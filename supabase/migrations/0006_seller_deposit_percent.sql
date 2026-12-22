-- Each seller chooses the deposit buyers pay before delivery: 10% to 100%, default 20%.
alter table public.shops add column if not exists deposit_percent int not null default 20 check (deposit_percent between 10 and 100);
-- place_order now uses shops.deposit_percent (full function as applied):
create or replace function public.place_order(
  p_product uuid, p_buyer_name text, p_buyer_phone text, p_hood text, p_pay text, p_ref text default null)
returns table (tracking_code text, price int, discount int, deposit int, balance int, shop_name text, pay_method text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare pr products; sh shops; ph text := digits(p_buyer_phone); disc int := 0; rc referral_codes; own referral_codes; o orders;
  ip text; iph text; hdrs json;
begin
  perform expire_pending_orders(p_product);

  select * into pr from products where id = p_product for update;
  if not found or not pr.active then raise exception 'product_unavailable'; end if;
  if pr.stock < 1 then raise exception 'sold_out'; end if;
  if char_length(ph) not between 8 and 15 then raise exception 'bad_phone'; end if;
  if p_pay not in ('mtn_momo','orange_money') then raise exception 'bad_pay_method'; end if;
  select * into sh from shops where id = pr.shop_id;

  -- limits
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

  insert into orders (shop_id, product_id, product_name, buyer_name, buyer_phone, hood, pay_method, price, discount, deposit, referral_code, ip_hash)
  values (sh.id, pr.id, pr.name, trim(p_buyer_name), ph, trim(p_hood), p_pay, pr.price, disc,
          least(pr.price - disc, (ceil((pr.price - disc) * sh.deposit_percent / 100.0 / 50.0) * 50)::int),
          case when disc > 0 and rc.code is not null then rc.code end, iph)
  returning * into o;

  if o.referral_code is not null then update referral_codes set uses = uses + 1 where code = o.referral_code; end if;
  update products set stock = stock - 1 where id = pr.id;

  return query select o.tracking_code, o.price, o.discount, o.deposit, o.price - o.discount - o.deposit, sh.name, o.pay_method;
end $$;

grant execute on function public.place_order(uuid,text,text,text,text,text) to anon, authenticated;
