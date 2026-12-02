-- 0074: a new balance does not move products of counted shelves (Giorgi, 02.12).
-- A count runs for days: shelves counted on day 1–4 keep the shelves the
-- balance had for their products when the balance is loaded again mid-count.
-- Only the quantity (and price) comes from the new file.
--
-- keep_counted_shelves(stocktake), called right after a stock balance is
-- loaded and before it is spread to the warehouse's other open stocktakes:
--   * counted shelves = shelves finished (zone 'done') in the stocktake or in
--     the other stocktakes of its count cycle;
--   * a product is kept when the previous balance had it on a counted shelf,
--     or it was counted on one;
--   * its new total goes over the shelves it had in the previous balance, in
--     the same shares (whole units stay whole, the biggest shelf takes the rest); a product the
--     previous balance had on no shelf is left as the new file has it, and so
--     is a product missing from the new file.
-- Nothing is deleted for good: the previous balance is already in
-- stocktake_book_log (0071) and the new file's own shelves stay there too, as
-- the loaded version is logged before it is changed here.
-- Stock (📦) only; expiry checks (⏳) and fixed assets (🏷) are not touched.
-- Isolation: security definer, owner/admin only, every row checked against
-- auth_company_id().

create or replace function public.keep_counted_shelves(p_stocktake uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  co uuid := public.auth_company_id();
  st public.stocktakes;
  prev uuid;
  kept integer := 0;
begin
  if coalesce(public.auth_role()::text, '') not in ('owner', 'admin') then
    raise exception 'not allowed';
  end if;
  select * into st from public.stocktakes where id = p_stocktake and company_id = co;
  if st.id is null then raise exception 'not found'; end if;
  if st.status <> 'open' or st.kind <> 'stock' then return 0; end if;

  -- The balance before this load: the version logged last (importBook logs it).
  select version_id into prev from public.stocktake_book_log
   where stocktake_id = st.id and company_id = co and version_id is not null
   order by logged_at desc limit 1;
  if prev is null then return 0; end if;

  create temporary table kcs_done on commit drop as
    select distinct z.location_id
      from public.stocktake_zones z
      join public.stocktakes s on s.id = z.stocktake_id
     where s.company_id = co and z.company_id = co and z.status = 'done'
       and s.kind = 'stock'
       and (s.id = st.id or (st.cycle_id is not null and s.cycle_id = st.cycle_id));
  if not exists (select 1 from kcs_done) then return 0; end if;

  create temporary table kcs_old on commit drop as
    select l.product_id, l.location_id, sum(l.qty) qty
      from public.stocktake_book_log l
     where l.version_id = prev and l.company_id = co and l.location_id is not null
     group by l.product_id, l.location_id;

  create temporary table kcs_products on commit drop as
    select o.product_id from kcs_old o join kcs_done d using (location_id)
    union
    select e.product_id
      from public.stocktake_entries e
      join public.stocktakes s on s.id = e.stocktake_id
      join kcs_done d on d.location_id = e.location_id
     where s.company_id = co and e.company_id = co and e.product_id is not null
       and s.kind = 'stock'
       and (s.id = st.id or (st.cycle_id is not null and s.cycle_id = st.cycle_id));
  -- Only products the previous balance had on shelves and the new file still has.
  delete from kcs_products p
   where not exists (select 1 from kcs_old o where o.product_id = p.product_id and o.qty > 0)
      or not exists (select 1 from public.stocktake_book b
                      where b.stocktake_id = st.id and b.product_id = p.product_id);

  -- The new file's lines of these products: their total and price.
  create temporary table kcs_new on commit drop as
    select b.product_id, sum(b.book_qty) total, max(b.unit_cost) unit_cost
      from public.stocktake_book b join kcs_products p using (product_id)
     where b.stocktake_id = st.id and b.company_id = co
     group by b.product_id;

  -- The loaded file is kept as it came, as a version of its own; the caller
  -- (spreadBook) then records the changed balance as the active version.
  perform public.new_book_version(st.id, null, 'ფაილი, როგორც ჩაიტვირთა (თაროებამდე)');
  perform public.log_book(st.id);

  delete from public.stocktake_book b using kcs_new n
   where b.stocktake_id = st.id and b.company_id = co and b.product_id = n.product_id;

  insert into public.stocktake_book (company_id, stocktake_id, product_id, location_id, book_qty, unit_cost)
  select co, st.id, y.product_id, y.location_id,
         case when y.rn = y.cnt then y.total - coalesce(y.before, 0) else y.share end,
         y.unit_cost
    from (
      select x.*,
             sum(x.share) over (partition by x.product_id order by x.rn
                                rows between unbounded preceding and 1 preceding) before
        from (
          select o.product_id, o.location_id, n.total, n.unit_cost,
                 -- Whole units stay whole (the remainder goes to the biggest shelf).
                 case when n.total = trunc(n.total)
                      then floor(n.total * o.qty / sum(o.qty) over (partition by o.product_id))
                      else round(n.total * o.qty / sum(o.qty) over (partition by o.product_id), 3)
                 end share,
                 row_number() over (partition by o.product_id order by o.qty, o.location_id) rn,
                 count(*) over (partition by o.product_id) cnt
            from kcs_old o join kcs_new n using (product_id)
           where o.qty > 0
        ) x
    ) y
   where y.rn = y.cnt or y.share <> 0;
  get diagnostics kept = row_count;

  return (select count(*) from kcs_new);
end;
$$;
revoke all on function public.keep_counted_shelves(uuid) from public, anon;
grant execute on function public.keep_counted_shelves(uuid) to authenticated;
