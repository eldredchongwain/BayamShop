-- 0026: a shop link is a short name, never a pasted web address.
alter table public.shops drop constraint if exists shops_handle_not_url;
alter table public.shops add constraint shops_handle_not_url check (handle !~ '^(https?|www)(-|$)' and handle !~ '(ayongnestudio|pages-dev)');
