-- 0120 — A product's own photos, for teaching the recognition (Giorgi, 31.12).
--
-- One new table. A row is either a photo taken of the product by itself (📷
-- while counting) or a manager's mark that a photo already kept with a counted
-- line is no good for teaching (bad). Counts, balances and lines are not
-- touched, and no photo is deleted.
--
-- Per company (auth_company_id()): the company reads its own; whoever may write
-- adds as themselves; only an owner or admin marks a photo as bad. The product
-- must be the company's own, and so must the photo's folder.
-- Back: drop function public.product_photo_count(uuid); drop table public.product_photos;

create table public.product_photos (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  path text not null check (length(path) <= 300 and path like company_id::text || '/%'),
  bad boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (product_id, path)
);
create index product_photos_company on public.product_photos (company_id, created_at desc);

alter table public.product_photos enable row level security;
revoke all on public.product_photos from public, anon, authenticated;
grant select, insert on public.product_photos to authenticated;
grant update (bad) on public.product_photos to authenticated;

create policy product_photos_select on public.product_photos for select to authenticated
  using (company_id = (select public.auth_company_id()));

create policy product_photos_insert on public.product_photos for insert to authenticated
  with check (
    company_id = (select public.auth_company_id())
    and (select public.auth_can_write())
    and created_by = (select auth.uid())
    and exists (select 1 from public.products p
                 where p.id = product_id and p.company_id = (select public.auth_company_id()))
    and (not bad or (select public.auth_role()) in ('owner', 'admin'))
  );

create policy product_photos_update on public.product_photos for update to authenticated
  using (company_id = (select public.auth_company_id())
         and (select public.auth_role()) in ('owner', 'admin'))
  with check (company_id = (select public.auth_company_id()));

-- How many usable photos a product has. Runs with the caller's own rights, so
-- it counts nothing of another company.
create function public.product_photo_count(p_product uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(distinct x.path)::integer
  from (
    select e.photo_path as path from public.stocktake_entries e
     where e.product_id = p_product and e.company_id = (select public.auth_company_id())
    union all
    select unnest(e.more_photos) from public.stocktake_entries e
     where e.product_id = p_product and e.company_id = (select public.auth_company_id())
    union all
    select e.photo_path from public.stocktake_second_entries e
     where e.product_id = p_product and e.company_id = (select public.auth_company_id())
    union all
    select a.photo_path from public.putaways a
     where a.product_id = p_product and a.company_id = (select public.auth_company_id())
       and a.voided_at is null
    union all
    select h.path from public.product_photos h
     where h.product_id = p_product and h.company_id = (select public.auth_company_id())
  ) x
  where x.path is not null
    and not exists (select 1 from public.product_photos b
                     where b.product_id = p_product and b.path = x.path and b.bad);
$$;
revoke all on function public.product_photo_count(uuid) from public, anon;
grant execute on function public.product_photo_count(uuid) to authenticated;
