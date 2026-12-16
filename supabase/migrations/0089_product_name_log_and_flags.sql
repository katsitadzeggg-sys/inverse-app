-- Product names (Giorgi, 16.12): a book upload renamed ~950 Extra products
-- (Zedazeni lemonades became "plastic cups", "salami"…) and the old names were
-- lost. Two tables:
--
-- product_name_log  — every rename by a book upload: old name, new name, which
--                     stocktake/upload, who and when. Lets a manager put a
--                     whole upload's names back.
-- product_name_flags — a counter's "the name does not match the item" on a
--                     product card; managers see the list and fix the names
--                     in the accounting program.
--
-- Both are per company (RLS on auth_company_id()); nothing is deleted, a flag
-- is resolved with resolved_at.

create table if not exists public.product_name_log (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  old_name text not null,
  new_name text not null,
  stocktake_id uuid references public.stocktakes (id) on delete set null,
  upload_id uuid,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now(),
  reverted_at timestamptz
);

create index if not exists product_name_log_company_time
  on public.product_name_log (company_id, changed_at desc);
create index if not exists product_name_log_upload on public.product_name_log (upload_id);
create index if not exists product_name_log_product on public.product_name_log (product_id);

alter table public.product_name_log enable row level security;

create policy product_name_log_select on public.product_name_log
  for select using (company_id = (select public.auth_company_id()));

create policy product_name_log_insert on public.product_name_log
  for insert with check (
    company_id = (select public.auth_company_id())
    and coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
    and exists (
      select 1 from public.products p
       where p.id = product_name_log.product_id
         and p.company_id = (select public.auth_company_id())
    )
  );

create policy product_name_log_update on public.product_name_log
  for update using (
    company_id = (select public.auth_company_id())
    and coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
  ) with check (company_id = (select public.auth_company_id()));

create table if not exists public.product_name_flags (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  stocktake_id uuid references public.stocktakes (id) on delete set null,
  location_id uuid references public.locations (id) on delete set null,
  note text,
  flagged_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid
);

create index if not exists product_name_flags_open
  on public.product_name_flags (company_id, created_at desc) where resolved_at is null;
-- One open flag per product.
create unique index if not exists product_name_flags_one_open
  on public.product_name_flags (company_id, product_id) where resolved_at is null;

alter table public.product_name_flags enable row level security;

create policy product_name_flags_select on public.product_name_flags
  for select using (company_id = (select public.auth_company_id()));

-- Any active member of the company flags (a counter on the shelf).
create policy product_name_flags_insert on public.product_name_flags
  for insert with check (
    company_id = (select public.auth_company_id())
    and (select public.auth_can_write())
    and flagged_by = (select auth.uid())
    and exists (
      select 1 from public.products p
       where p.id = product_name_flags.product_id
         and p.company_id = (select public.auth_company_id())
    )
  );

-- Only managers resolve.
create policy product_name_flags_update on public.product_name_flags
  for update using (
    company_id = (select public.auth_company_id())
    and coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
  ) with check (company_id = (select public.auth_company_id()));
