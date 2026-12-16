-- Expiry forecast history (Giorgi, 17.12): the forecast is worked out in the
-- browser from the weekly files; "save" keeps the result's totals so past
-- weeks can be compared on screen.
--
-- One row per (snapshot, location, colour): quantity, value and batches.
-- A snapshot = one save (snapshot_id), with the forecast date it was made for.
-- Colours as in the workbook: red / green / yellow / ok / unknown / none.
-- Per company (RLS on auth_company_id()); managers write, everyone in the
-- company reads; nothing is deleted.

create table if not exists public.expiry_snapshots (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  snapshot_id uuid not null,
  forecast_on date not null,
  location text not null,
  outlet boolean not null default false,
  tone text not null check (tone in ('red', 'green', 'yellow', 'ok', 'unknown', 'none')),
  qty numeric not null default 0,
  value numeric not null default 0,
  lines integer not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists expiry_snapshots_company_time
  on public.expiry_snapshots (company_id, created_at desc);
create index if not exists expiry_snapshots_snapshot on public.expiry_snapshots (snapshot_id);

alter table public.expiry_snapshots enable row level security;

create policy expiry_snapshots_select on public.expiry_snapshots
  for select using (company_id = (select public.auth_company_id()));

create policy expiry_snapshots_insert on public.expiry_snapshots
  for insert with check (
    company_id = (select public.auth_company_id())
    and coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
  );
