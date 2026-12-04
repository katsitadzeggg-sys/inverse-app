-- The product's name in the accounting program (1C / Balance "ნომენკლატურა")
-- when it differs from the name counters see (Giorgi, 04.12): the barcode is
-- the key; both names are searched while counting. The maker goes to the
-- existing products.brand.
alter table public.products add column if not exists alt_name text;
