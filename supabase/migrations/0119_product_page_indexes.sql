-- 0119 — Indexes for the product's page (Giorgi, 31.12): all counts, balances and
-- putaways of one product. Only speed; no data and no access rule changes.
create index if not exists stocktake_book_log_product on public.stocktake_book_log (product_id);
create index if not exists stocktake_book_product on public.stocktake_book (product_id);
create index if not exists stocktake_entries_product on public.stocktake_entries (product_id);
create index if not exists putaways_product on public.putaways (product_id);
create index if not exists expiry_movements_barcode on public.expiry_movements (company_id, barcode);
