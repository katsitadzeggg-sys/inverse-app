-- Where a warehouse's racks really stand (Giorgi, 03.12): drawn on the
-- warehouse's plan page, used by the 3D map. {w, d, racks: {A: {x, z, rot}}},
-- metres; null = racks laid out by themselves, as before.
alter table public.sites add column if not exists layout jsonb;
