-- Daily expiry files kept in the app (Giorgi, 17.12): the branches' purchases
-- (with expiry dates) and transfers come by e-mail almost every day; they are
-- uploaded once and the forecast takes them from here, so only the stock
-- (once or twice a week) is uploaded with it.
--
--  - expiry_uploads: one row per uploaded file (kind, name, date, from/to).
--    The same content twice is refused (content_hash); a file with the same
--    name replaces the earlier one (done by the app: old upload deleted).
--  - expiry_movements: the file's lines (receipt: location; transfer: from/to).
--    Deleted with their upload (on delete cascade).
--  - expiry_location_aliases: one branch under two names (ვერა = მელიქიშვილი),
--    shared by everyone in the company instead of each browser's own memory.
--  - expiry_snapshots.skus: how many different products (SKU) per colour.
--
-- Per company (RLS on auth_company_id()); everyone in the company reads,
-- owners/admins write and delete.

create table if not exists public.expiry_uploads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('receipts', 'transfers')),
  file_name text not null,
  content_hash text not null,
  lines integer not null default 0,
  moved_on date,
  location text,
  from_loc text,
  to_loc text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (company_id, content_hash)
);

create index if not exists expiry_uploads_company_time
  on public.expiry_uploads (company_id, created_at desc);

create table if not exists public.expiry_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  upload_id uuid not null references public.expiry_uploads (id) on delete cascade,
  kind text not null check (kind in ('receipts', 'transfers')),
  location text,
  from_loc text,
  to_loc text,
  barcode text not null,
  qty numeric not null,
  expiry date,
  no_expiry boolean not null default false,
  moved_on date
);

create index if not exists expiry_movements_company_date
  on public.expiry_movements (company_id, moved_on);
create index if not exists expiry_movements_upload on public.expiry_movements (upload_id);

create table if not exists public.expiry_location_aliases (
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null,
  same_as text not null,
  updated_at timestamptz not null default now(),
  primary key (company_id, name)
);

alter table public.expiry_snapshots add column if not exists skus integer not null default 0;

alter table public.expiry_uploads enable row level security;
alter table public.expiry_movements enable row level security;
alter table public.expiry_location_aliases enable row level security;

create policy expiry_uploads_select on public.expiry_uploads
  for select using (company_id = (select public.auth_company_id()));
create policy expiry_uploads_insert on public.expiry_uploads
  for insert with check (
    company_id = (select public.auth_company_id())
    and coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
  );
create policy expiry_uploads_delete on public.expiry_uploads
  for delete using (
    company_id = (select public.auth_company_id())
    and coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
  );

create policy expiry_movements_select on public.expiry_movements
  for select using (company_id = (select public.auth_company_id()));
create policy expiry_movements_insert on public.expiry_movements
  for insert with check (
    company_id = (select public.auth_company_id())
    and coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
    and exists (
      select 1 from public.expiry_uploads u
      where u.id = upload_id and u.company_id = expiry_movements.company_id
    )
  );

create policy expiry_location_aliases_select on public.expiry_location_aliases
  for select using (company_id = (select public.auth_company_id()));
create policy expiry_location_aliases_write on public.expiry_location_aliases
  for all using (
    company_id = (select public.auth_company_id())
    and coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
  ) with check (
    company_id = (select public.auth_company_id())
    and coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
  );
