-- Typo-tolerant search that ignores accents and understands French and English words for the same thing.
create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists fuzzystrmatch with schema extensions;

-- lower case, no accents: "Crème Beauté" -> "creme beaute"
create or replace function public.norm(p text) returns text
language sql immutable parallel safe set search_path = public, extensions as $$ select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p, ''))) $$;

-- Words that mean the same thing (French, English, Cameroonian usage). Both directions are used.
create table if not exists public.search_synonyms (a text not null, b text not null, primary key (a, b));
alter table public.search_synonyms enable row level security;
insert into public.search_synonyms (a, b) values
  ('jupe','skirt'), ('robe','dress'), ('kaba','dress'), ('pagne','ankara'), ('pagne','wax'), ('wax','ankara'), ('kitenge','ankara'),
  ('chaussure','shoe'), ('chaussures','shoes'), ('basket','sneaker'), ('baskets','sneakers'), ('sandale','sandal'), ('talon','heel'), ('talons','heels'),
  ('chemise','shirt'), ('pantalon','trousers'), ('pantalon','jeans'), ('jean','jeans'), ('veste','jacket'), ('manteau','coat'), ('casquette','cap'), ('chapeau','hat'), ('bob','hat'),
  ('sac','bag'), ('montre','watch'), ('bijou','jewelry'), ('bijoux','jewelry'), ('collier','necklace'), ('bracelet','bracelet'), ('boucle','earring'), ('perle','bead'), ('perles','beads'),
  ('perruque','wig'), ('meche','weave'), ('meches','hair'), ('cheveux','hair'), ('tresse','braid'), ('tresses','braids'),
  ('creme','cream'), ('savon','soap'), ('parfum','perfume'), ('huile','oil'), ('karite','shea'), ('beurre','butter'), ('maquillage','makeup'), ('ongle','nail'), ('ongles','nails'),
  ('telephone','phone'), ('portable','phone'), ('chargeur','charger'), ('ecouteur','earphone'), ('ecouteurs','earphones'), ('coque','case'), ('ordinateur','laptop'), ('tablette','tablet'),
  ('nourriture','food'), ('gateau','cake'), ('jus','juice'), ('poulet','chicken'), ('poisson','fish'), ('plantain','plantain'),
  ('maison','home'), ('cuisine','kitchen'), ('drap','sheet'), ('draps','sheets'), ('rideau','curtain'), ('marmite','pot'),
  ('enfant','kids'), ('enfants','kids'), ('bebe','baby'), ('jouet','toy'), ('jouets','toys'),
  ('mode','fashion'), ('vetement','clothes'), ('vetements','clothes'), ('habit','clothes'), ('habits','clothes'), ('beaute','beauty'), ('friperie','thrift'), ('fripe','thrift')
on conflict do nothing;

-- The words to look for: the query's words, each without a trailing s, plus their synonyms.
create or replace function public.search_terms(p_q text) returns text[]
language sql stable set search_path = public, extensions as $$
  with w as (
    select distinct x from regexp_split_to_table(norm(p_q), '[^a-z0-9]+') x where length(x) >= 2
    union select regexp_replace(x, 's$', '') from regexp_split_to_table(norm(p_q), '[^a-z0-9]+') x where length(x) >= 4
  ), k as (
    select s.a as k, s.b as v from search_synonyms s union select s.b, s.a from search_synonyms s
  ), e as (
    select x from w
    union select k.v from k join w on k.k = w.x
    -- synonyms of a misspelled word too ("perruqe" -> "perruque" -> "wig")
    union select k.v from k join w on length(w.x) >= 5 and length(k.k) >= 5 and extensions.levenshtein(w.x, k.k) <= case when length(w.x) >= 7 then 2 else 1 end
  )
  select coalesce(array_agg(distinct x), '{}') from e
$$;

-- How well one product matches: 1 = contains the word, 0.6 = a typo away from one of its words, 0 = no match.
-- Typos handled: wrong letter, missing or extra letter, two neighbouring letters swapped. Short words (3 letters or fewer) must appear as typed.
create or replace function public.search_score(p_terms text[], p_hay text) returns real
language sql immutable parallel safe set search_path = public, extensions as $$
  select coalesce(max(greatest(
    case when p_hay like '%' || t || '%' then 1.0 else 0 end,
    case when length(t) >= 5 and extensions.word_similarity(t, p_hay) >= 0.6 then extensions.word_similarity(t, p_hay) else 0 end,
    case when length(t) >= 4 and exists (
      select 1 from regexp_split_to_table(p_hay, '[^a-z0-9]+') tok
      where length(tok) >= 3 and (
        (length(t) >= 5 and length(tok) >= length(t) - 1 and extensions.levenshtein(t, left(tok, length(t))) <= case when length(t) >= 7 then 2 else 1 end)
        or (length(t) >= 5 and length(tok) > length(t) and extensions.levenshtein(t, left(tok, length(t) + 1)) <= 1)
        or exists (select 1 from generate_series(1, length(t) - 1) i
                   where overlay(t placing substr(t, i + 1, 1) || substr(t, i, 1) from i for 2) = left(tok, length(t)))
        or exists (select 1 from generate_series(1, length(t)) i where overlay(t placing '' from i for 1) = tok)))
      then 0.6 else 0 end
  )), 0)::real
  from unnest(p_terms) t
$$;

create or replace function public.browse_products(
  p_q text default null, p_city text default null, p_hood text default null, p_category text default null,
  p_min int default null, p_max int default null, p_sort text default 'recommended', p_limit int default 24, p_offset int default 0)
returns table (id uuid, name text, price int, category text, photo_path text, created_at timestamptz,
               shop_id uuid, shop_name text, shop_handle text, city text, hood text, verified boolean, deposit_percent int)
language sql stable security definer set search_path = public as $$
  with q as (select coalesce(trim(p_q), '') <> '' as has_q, search_terms(p_q) as terms),
  hits as (
    select p.*, s.name as sname, s.handle, s.city as scity, s.hood as shood, s.verified as sverified, s.deposit_percent as sdep,
      case when q.has_q then search_score(q.terms, norm(p.name || ' ' || s.name || ' ' || p.category)) else 1 end as score
    from products p join shops s on s.id = p.shop_id, q
    where p.active and p.stock > 0 and p.photo_path is not null and shop_is_public(s.id)
      and (p_city is null or p_city = '' or s.city = p_city)
      and (p_hood is null or trim(p_hood) = '' or norm(s.hood) like '%' || norm(trim(p_hood)) || '%')
      and (p_category is null or p_category = '' or p.category = p_category)
      and (p_min is null or p.price >= p_min) and (p_max is null or p.price <= p_max)
  )
  select h.id, h.name, h.price, h.category, h.photo_path, h.created_at, h.shop_id, h.sname, h.handle, h.scity, h.shood, h.sverified, h.sdep
  from hits h
  where h.score >= 0.45
  order by
    case when p_sort = 'recommended' then h.score end desc,
    case when p_sort = 'recommended' then h.sverified end desc nulls last,
    case when p_sort = 'price_asc' then h.price end asc,
    case when p_sort = 'price_desc' then h.price end desc,
    h.created_at desc
  limit least(greatest(coalesce(p_limit, 24), 1), 60) offset greatest(coalesce(p_offset, 0), 0)
$$;

revoke execute on function public.search_terms(text), public.search_score(text[], text) from public, anon, authenticated;
grant execute on function public.norm(text) to anon, authenticated;
grant execute on function public.browse_products(text,text,text,text,int,int,text,int,int) to anon, authenticated;
