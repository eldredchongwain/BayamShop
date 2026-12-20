-- Treat 677112233, +237 677 11 22 33 and 00237677112233 as the same number.
create or replace function public.digits(p text) returns text
language sql immutable as $$
  select case
    when d ~ '^00237\d{9}$' then substr(d, 6)
    when d ~ '^237\d{9}$' then substr(d, 4)
    else d end
  from (select regexp_replace(coalesce(p,''), '\D', '', 'g') as d) x
$$;
