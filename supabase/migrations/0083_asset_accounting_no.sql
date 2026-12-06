-- Fixed assets: the accounting inventory number (ბუღალტრული საინვენტარო №),
-- as it stands in the client's accounting program, kept apart from the label
-- code on the sticker (inv_no) and the internal number (internal_no).
-- Giorgi, 29.11 / 07.12. Columns only: the tables' existing row-level
-- security (company_id = auth_company_id()) covers them unchanged.

alter table public.asset_register add column if not exists accounting_no text;
alter table public.asset_checks add column if not exists accounting_no text;

create index if not exists asset_register_accounting_no
  on public.asset_register (stocktake_id, accounting_no)
  where accounting_no is not null;
