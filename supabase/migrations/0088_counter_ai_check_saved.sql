-- A counter's own photo check of a shelf they counted is saved even when the
-- company's automatic check switch is off (Giorgi, 10.12: Saburtalo AU3 —
-- the check ran on 08.12 but its result was lost, so the next day the shelf
-- showed no checked photos). The switch still decides only whether the check
-- runs by itself; a check the counter starts by hand is kept.
-- Isolation is unchanged: own company, and only a shelf this counter counted.

drop policy if exists shelf_ai_checks_insert_counter on public.shelf_ai_checks;
create policy shelf_ai_checks_insert_counter on public.shelf_ai_checks
  for insert
  with check (
    company_id = (select public.auth_company_id())
    and exists (
      select 1 from public.stocktake_zones z
       where z.stocktake_id = shelf_ai_checks.stocktake_id
         and z.location_id = shelf_ai_checks.location_id
         and z.counter_id = (select auth.uid())
    )
  );
