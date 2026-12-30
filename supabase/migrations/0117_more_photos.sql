-- 0117 — More than one photo of a line, and what a photo's count proposed
-- (Giorgi, 31.12: a second photo in the missed and re-check forms; counting by photo).
--
-- more_photos: the photos after the first (photo_path stays the first one).
-- photo_qty: how many the photo showed, kept beside what the counter wrote, so a
-- manager can see both; empty when nobody asked the photo.
--
-- Two empty columns: no row, policy or function changes. The lines stay under the
-- same row-level security (company_id = auth_company_id()); a photo of another
-- company does not open, its folder is closed by the storage rules.
-- Back: alter table public.stocktake_entries drop column more_photos, drop column photo_qty;

alter table public.stocktake_entries
  add column if not exists more_photos text[],
  add column if not exists photo_qty numeric;

alter table public.stocktake_entries
  add constraint stocktake_entries_more_photos check (more_photos is null or cardinality(more_photos) <= 4),
  add constraint stocktake_entries_photo_qty check (photo_qty is null or photo_qty >= 0);
