-- 0075: no stray balance versions (Giorgi, 02.12).
--
-- Found on the 02.12 loads (Vera, Saburtalo, 1P, outlet):
--   1. book_active_version made a version of whatever the balance held when a
--      page opened mid-load (1 000 lines, between two parts of a file). Such a
--      version has no lines of its own, and cancelling the balance after it
--      would bring back nothing: an empty balance.
--   2. keep_counted_shelves (0074) kept the file "as loaded" as a version even
--      when no shelf was kept, and cancelling the balance brought that file back
--      instead of the balance before it.
-- Now:
--   1. book_active_version makes a version only for a balance that has never had
--      one (balances loaded before 0071); mid-load it leaves the balance alone.
--   2. keep_counted_shelves changes nothing, and adds no version, when the kept
--      shelves are what the file says anyway. When it does keep shelves, the file
--      as loaded stays in the list, marked cancelled: it is never brought back
--      by a cancel, and its lines do not count in missed / re-check (the active
--      balance has the same products).
--   3. The stray versions already made are marked cancelled: those with no lines
--      of their own that are not active, and the "as loaded" ones. Nothing is
--      deleted.
-- Stock (📦) only; expiry checks (⏳) and fixed assets (🏷) are not touched.

create or replace function public.book_active_version(p_stocktake uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  co uuid := public.auth_company_id();
  v uuid;
begin
  if not exists (select 1 from public.stocktakes where id = p_stocktake and company_id = co) then
    raise exception 'not found';
  end if;
  select id into v from public.stocktake_book_versions
   where stocktake_id = p_stocktake and status = 'active'
   order by loaded_at desc limit 1;
  if v is null
     and exists (select 1 from public.stocktake_book where stocktake_id = p_stocktake)
     and not exists (select 1 from public.stocktake_book_versions where stocktake_id = p_stocktake) then
    insert into public.stocktake_book_versions
      (company_id, stocktake_id, loaded_at, lines, units, value, status)
    select co, p_stocktake, min(created_at), count(*), coalesce(sum(book_qty), 0),
           coalesce(sum(book_qty * coalesce(unit_cost, 0)), 0), 'active'
      from public.stocktake_book where stocktake_id = p_stocktake
    returning id into v;
  end if;
  return v;
end;
$$;
revoke all on function public.book_active_version(uuid) from public, anon;
grant execute on function public.book_active_version(uuid) to authenticated;

create or replace function public.keep_counted_shelves(p_stocktake uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  co uuid := public.auth_company_id();
  st public.stocktakes;
  prev uuid;
  filev uuid;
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
  delete from kcs_products p
   where not exists (select 1 from kcs_old o where o.product_id = p.product_id and o.qty > 0)
      or not exists (select 1 from public.stocktake_book b
                      where b.stocktake_id = st.id and b.product_id = p.product_id);

  create temporary table kcs_new on commit drop as
    select b.product_id, sum(b.book_qty) total, max(b.unit_cost) unit_cost
      from public.stocktake_book b join kcs_products p using (product_id)
     where b.stocktake_id = st.id and b.company_id = co
     group by b.product_id;

  -- What the balance of these products would be with the shelves kept.
  create temporary table kcs_target on commit drop as
    select y.product_id, y.location_id,
           case when y.rn = y.cnt then y.total - coalesce(y.before, 0) else y.share end as qty,
           y.unit_cost
      from (
        select x.*,
               sum(x.share) over (partition by x.product_id order by x.rn
                                  rows between unbounded preceding and 1 preceding) before
          from (
            select o.product_id, o.location_id, n.total, n.unit_cost,
                   case when n.total = trunc(n.total)
                        then floor(n.total * o.qty / sum(o.qty) over (partition by o.product_id))
                        else round(n.total * o.qty / sum(o.qty) over (partition by o.product_id), 3)
                   end share,
                   row_number() over (partition by o.product_id order by o.qty, o.location_id) rn,
                   count(*) over (partition by o.product_id) cnt
              from kcs_old o join kcs_new n using (product_id)
             where o.qty > 0
          ) x
      ) y;
  delete from kcs_target t
   where t.qty = 0
     and exists (select 1 from kcs_target u where u.product_id = t.product_id and u.qty <> 0);

  -- Only the products whose shelves would change.
  delete from kcs_new n
   where not exists (
     (select t.location_id, t.qty from kcs_target t where t.product_id = n.product_id
      except
      select b.location_id, sum(b.book_qty) from public.stocktake_book b
       where b.stocktake_id = st.id and b.product_id = n.product_id group by b.location_id)
     union all
     (select b.location_id, sum(b.book_qty) from public.stocktake_book b
       where b.stocktake_id = st.id and b.product_id = n.product_id group by b.location_id
      except
      select t.location_id, t.qty from kcs_target t where t.product_id = n.product_id));
  if not exists (select 1 from kcs_new) then return 0; end if;

  -- The file as loaded stays in the list, cancelled: never brought back by a cancel.
  filev := public.new_book_version(st.id, null, 'ფაილი, როგორც ჩაიტვირთა (თაროებამდე)');
  perform public.log_book(st.id);
  update public.stocktake_book_versions
     set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid()
   where id = filev;

  delete from public.stocktake_book b using kcs_new n
   where b.stocktake_id = st.id and b.company_id = co and b.product_id = n.product_id;

  insert into public.stocktake_book (company_id, stocktake_id, product_id, location_id, book_qty, unit_cost)
  select co, st.id, t.product_id, t.location_id, t.qty, t.unit_cost
    from kcs_target t join kcs_new n using (product_id);
  get diagnostics kept = row_count;

  return (select count(*) from kcs_new);
end;
$$;
revoke all on function public.keep_counted_shelves(uuid) from public, anon;
grant execute on function public.keep_counted_shelves(uuid) to authenticated;

-- 3. The stray versions already made (02.12): marked cancelled, nothing deleted.
update public.stocktake_book_versions v
   set status = 'cancelled', cancelled_at = now()
 where v.status = 'replaced'
   and (v.note = 'ფაილი, როგორც ჩაიტვირთა (თაროებამდე)'
        or not exists (select 1 from public.stocktake_book_log l where l.version_id = v.id));
