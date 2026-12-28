-- Admin on/off switches for each way to pay a plan (card, MTN MoMo, Orange Money).
create table if not exists public.payment_methods (
  method text primary key check (method in ('card', 'mtn', 'orange')),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into public.payment_methods (method) values ('card'), ('mtn'), ('orange') on conflict do nothing;
alter table public.payment_methods enable row level security;  -- no policies: read by the payments function (service role) and the admin functions below

create or replace function public.admin_payment_methods()
returns table (method text, enabled boolean, updated_at timestamptz, updated_by text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  return query select m.method, m.enabled, m.updated_at, m.updated_by from payment_methods m
    order by array_position(array['mtn', 'orange', 'card'], m.method);
end $$;

create or replace function public.admin_set_payment_method(p_method text, p_enabled boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_admin'; end if;
  update payment_methods set enabled = p_enabled, updated_at = now(), updated_by = auth.email() where method = p_method;
  if not found then raise exception 'bad_method'; end if;
end $$;

revoke all on function public.admin_payment_methods() from public;
revoke all on function public.admin_set_payment_method(text, boolean) from public;
grant execute on function public.admin_payment_methods() to authenticated;
grant execute on function public.admin_set_payment_method(text, boolean) to authenticated;
