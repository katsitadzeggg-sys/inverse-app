-- Extra fields on fixed assets (Giorgi, 07.12): whatever the client's register
-- carries beyond our columns — warranty, supplier, invoice, … — kept as
-- name → value pairs. Optional: an empty object when there is nothing.
--
-- Read and written only through the existing row-level security of
-- asset_register / asset_checks (company_id = auth_company_id()); no new
-- policy, function or grant.

alter table public.asset_register
  add column if not exists extra jsonb not null default '{}'::jsonb;
alter table public.asset_checks
  add column if not exists extra jsonb not null default '{}'::jsonb;

-- Small: a register line is a few fields, not a document.
alter table public.asset_register drop constraint if exists asset_register_extra_size;
alter table public.asset_register add constraint asset_register_extra_size
  check (jsonb_typeof(extra) = 'object' and pg_column_size(extra) < 8000);
alter table public.asset_checks drop constraint if exists asset_checks_extra_size;
alter table public.asset_checks add constraint asset_checks_extra_size
  check (jsonb_typeof(extra) = 'object' and pg_column_size(extra) < 8000);
