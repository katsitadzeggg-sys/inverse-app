-- 0110 — a wrong asset photo can be cancelled (Giorgi, 26.12: „დანარჩენი გაუშვი“).
--
-- The photo and its path stay (nothing is deleted); the card only stops showing
-- it. Photos taken in the count are cancelled the same way: the count itself is
-- not touched.
-- Tenants: the new column is under the row-level security property_assets
-- already has (company_id = auth_company_id() and property_manager()).
--
-- Back: alter table public.property_assets drop column photos_off;

alter table public.property_assets add column photos_off text[] not null default '{}';
grant update (photos_off) on public.property_assets to authenticated;
