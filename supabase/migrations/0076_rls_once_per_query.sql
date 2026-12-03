-- 0076: row-level security checked once per query, not once per row
-- (Giorgi, 03.12: "at times the app slows down").
--
-- Every policy called auth_company_id() / auth_role() / auth_can_write() /
-- auth.uid() for each row it looked at. Each call reads user_profiles, so a
-- 4 600-line balance meant 4 600+ lookups per read, and the counter's screens
-- (balance, shelves, pool) took 0.5–7 s at busy moments.
--
-- Wrapping each call in a sub-select, "(select auth_company_id())", lets
-- Postgres work it out once per query (Supabase's own advice). The rules are
-- word for word the same: same company, same role, same writer — tenant
-- isolation does not change. Only the policies' text is rewritten; no data.

do $$
declare
  p record;
  q text;
  c text;
  fix constant text[] := array['auth_company_id', 'auth_role', 'auth_can_write'];
  f text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
  loop
    q := p.qual;
    c := p.with_check;
    foreach f in array fix loop
      q := regexp_replace(q, '(?<!select )\m' || f || '\(\)', '(select ' || f || '())', 'g');
      c := regexp_replace(c, '(?<!select )\m' || f || '\(\)', '(select ' || f || '())', 'g');
    end loop;
    q := regexp_replace(q, '(?<!select )auth\.uid\(\)', '(select auth.uid())', 'g');
    c := regexp_replace(c, '(?<!select )auth\.uid\(\)', '(select auth.uid())', 'g');
    if q is distinct from p.qual then
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, q);
    end if;
    if c is distinct from p.with_check then
      execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, c);
    end if;
  end loop;
end $$;

-- The counter's shelf screen reads the balance by stocktake and shelf.
create index if not exists stocktake_book_shelf_idx on public.stocktake_book (stocktake_id, location_id);
