-- The product's supplier (მომწოდებელი) from the book file (Giorgi, 04.12):
-- it can change between loads, and every supplier a product has had is kept.
-- products.supplier is the current one; product_supplier_log has each one with
-- when it was first and last seen in a loaded book.

alter table public.products add column if not exists supplier text;

create table if not exists public.product_supplier_log (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  supplier text not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique (company_id, product_id, supplier)
);

create index if not exists product_supplier_log_product on public.product_supplier_log (product_id);

alter table public.product_supplier_log enable row level security;

create policy product_supplier_log_select on public.product_supplier_log
  for select using (company_id = (select public.auth_company_id()));

create policy product_supplier_log_insert on public.product_supplier_log
  for insert with check (
    company_id = (select public.auth_company_id())
    and coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
    and exists (
      select 1 from public.products p
       where p.id = product_supplier_log.product_id
         and p.company_id = (select public.auth_company_id())
    )
  );

create policy product_supplier_log_update on public.product_supplier_log
  for update using (
    company_id = (select public.auth_company_id())
    and coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
  ) with check (company_id = (select public.auth_company_id()));
