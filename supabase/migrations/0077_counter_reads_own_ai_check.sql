-- 0077: a counter sees the photo checks they ran themselves (Giorgi, 03.12).
-- Until now only owner / admin could read stored checks, so a counter's
-- result vanished on reload. A check holds the shelf's photos, the frames,
-- what was counted and what the photos show — never the balance — so the
-- counter who ran it may read it back. Same company only.
create policy shelf_ai_checks_select_own on public.shelf_ai_checks
  for select to authenticated
  using (company_id = (select public.auth_company_id()) and created_by = (select auth.uid()));
