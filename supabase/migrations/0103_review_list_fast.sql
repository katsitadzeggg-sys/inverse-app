-- 0103 — review_list (0102) answered in 16 s on Vera's real form (627 products)
-- and was cut at the 8 s limit (24.12, 11:17). Same result, same checks: each
-- step is now worked out once (materialized) instead of again for every product.

create or replace function public.review_list(p_stocktake uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  st public.stocktakes;
  src uuid;
begin
  if not public.review_form_ok(p_stocktake) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into st from public.stocktakes where id = p_stocktake;
  select b.stocktake_id into src
    from public.stocktake_book b join public.stocktakes s on s.id = b.stocktake_id
   where s.company_id = st.company_id and s.cycle_id = st.cycle_id
     and s.form_kind is null and s.kind = st.kind and s.archived_at is null
   group by b.stocktake_id order by max(b.created_at) desc limit 1;
  return coalesce((
    with bk as materialized (
      select product_id pid, sum(book_qty) q, max(unit_cost) cost
        from public.stocktake_book where stocktake_id = st.id group by 1
    ), old as (             -- every count of the cycle but the re-checks
      select e.product_id pid, e.quantity q, e.created_at at, l.code
        from public.stocktake_entries e
        join public.stocktakes s on s.id = e.stocktake_id
        left join public.locations l on l.id = e.location_id
       where s.company_id = st.company_id and s.cycle_id = st.cycle_id
         and s.kind = st.kind and s.form_kind is distinct from 'review'
         and e.product_id in (select pid from bk)
    ), cnt as materialized (
      select pid, sum(q) q, max(at) at,
             coalesce(array_agg(distinct code) filter (where code is not null), '{}') shelves
        from old group by pid
    ), snap as (            -- every balance loaded, the present one included
      select l.version_id::text v, l.product_id pid, l.qty q
        from public.stocktake_book_log l join bk on bk.pid = l.product_id
       where l.stocktake_id = src
      union all
      select 'now', b.product_id, b.book_qty
        from public.stocktake_book b join bk on bk.pid = b.product_id
       where b.stocktake_id = src
    ), vs as materialized (
      select v.id::text v, v.loaded_at ts from public.stocktake_book_versions v
       where v.stocktake_id = src and v.status = 'replaced'
      union all
      select 'now', min(b.created_at) from public.stocktake_book b where b.stocktake_id = src
    ), sq as materialized (
      select v, pid, sum(q) q from snap group by 1, 2
    ), near as materialized (            -- the balance before the count and the one after it
      select c.pid, c.q,
             (select v from vs where ts <= c.at order by ts desc limit 1) v0,
             (select v from vs where ts > c.at order by ts limit 1) v1
        from cnt c
    ), sec as materialized (
      select distinct x.product_id pid from public.stocktake_second_entries x
        join public.stocktakes s on s.id = x.stocktake_id
       where s.company_id = st.company_id and s.cycle_id = st.cycle_id
         and x.product_id is not null
    ), same as materialized (
      select n.pid from near n
        left join sq a on a.v = n.v0 and a.pid = n.pid
        left join sq b on b.v = n.v1 and b.pid = n.pid
       where ((n.v0 is not null and n.q = coalesce(a.q, 0))
              or (n.v1 is not null and n.q = coalesce(b.q, 0)))
         -- a second count, kept apart, may have differed: such a one stays first
         and n.pid not in (select pid from sec)
    ), mine as materialized (
      select e.product_id pid,
             coalesce(array_agg(distinct l.code) filter (where l.code is not null), '{}') shelves
        from public.stocktake_entries e left join public.locations l on l.id = e.location_id
       where e.stocktake_id = st.id and e.product_id is not null group by 1
    )
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'code', coalesce(p.barcode, p.sku), 'name', p.name,
             'unit', p.unit, 'brand', p.brand, 'group', c.name,
             'shelves', to_jsonb(coalesce(o.shelves, '{}')),
             'book', case when st.show_book then bk.q end,
             'step', case when s.pid is not null then 3
                          when abs(coalesce(o.q, 0) - bk.q) * coalesce(bk.cost, 0) >= 10 then 1
                          else 2 end,
             'found', m.pid is not null
                      and (coalesce(cardinality(o.shelves), 0) < 2 or o.shelves <@ m.shelves))
           order by p.name)
      from bk
      join public.products p on p.id = bk.pid and p.company_id = st.company_id
      left join public.categories c on c.id = p.category_id
      left join cnt o on o.pid = bk.pid
      left join same s on s.pid = bk.pid
      left join mine m on m.pid = bk.pid
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.review_list(uuid) from public, anon;
grant execute on function public.review_list(uuid) to authenticated;
