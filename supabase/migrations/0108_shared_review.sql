-- 0108: one "to re-check" form in each of several warehouses, holding only the
-- products given (Giorgi, 25.12): one warehouse has a surplus and another a
-- shortage of the same product, so both count it once more. The newest
-- re-check is the final result (0106), nothing else changes.
--   * owner / admin only; stocktakes and products of the caller's company only.
--   * p_stocktakes: open ordinary stock counts, one per warehouse.
--   * pressed twice: an open form with the same products and nothing written in
--     it yet is given back, no second one is made.
--   * no count, balance or existing form is touched.
create or replace function public.open_shared_review(p_stocktakes uuid[], p_products uuid[])
returns uuid[]
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  co uuid := public.auth_company_id();
  st public.stocktakes;
  want uuid[];
  form uuid;
  made uuid[] := '{}';
begin
  if co is null or coalesce(public.auth_role()::text, '') not in ('owner', 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select array_agg(p.id order by p.id) into want
    from public.products p where p.id = any (p_products) and p.company_id = co;
  if want is null then raise exception 'no products'; end if;
  perform pg_advisory_xact_lock(hashtext('shared_review:' || co::text));
  for st in
    select s.* from public.stocktakes s
     where s.id = any (p_stocktakes) and s.company_id = co and s.kind = 'stock'
       and s.form_kind is null and s.status = 'open' and s.archived_at is null
       and s.cycle_id is not null
     order by s.number
  loop
    select f.id into form from public.stocktakes f
     where f.company_id = co and f.cycle_id = st.cycle_id and f.form_kind = 'review'
       and f.status = 'open' and f.archived_at is null
       and not exists (select 1 from public.stocktake_entries e where e.stocktake_id = f.id)
       and (select array_agg(distinct b.product_id order by b.product_id)
              from public.stocktake_book b where b.stocktake_id = f.id) = want
     order by f.created_at desc limit 1;
    if form is null then
      insert into public.stocktakes
        (company_id, name, client_name, branch, address, lat, lng, kind, created_by, form_kind, cycle_id)
      values
        (co, st.name, st.client_name, st.branch, st.address, st.lat, st.lng, 'stock',
         auth.uid(), 'review', st.cycle_id)
      returning id into form;
      insert into public.stocktake_book
        (company_id, stocktake_id, product_id, location_id, book_qty, unit_cost, expiry_date)
      select co, form, b.product_id, b.location_id, b.book_qty, b.unit_cost, b.expiry_date
        from public.stocktake_book b
       where b.stocktake_id = st.id and b.product_id = any (want);
      insert into public.stocktake_book (company_id, stocktake_id, product_id, book_qty)
      select co, form, w, 0 from unnest(want) w
       where not exists (select 1 from public.stocktake_book b
                          where b.stocktake_id = form and b.product_id = w);
    end if;
    made := made || form;
  end loop;
  if cardinality(made) < 2 then raise exception 'two warehouses'; end if;
  return made;
end;
$function$;
revoke all on function public.open_shared_review(uuid[], uuid[]) from public, anon;
grant execute on function public.open_shared_review(uuid[], uuid[]) to authenticated;
