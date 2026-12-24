-- 0102 — The list of a warehouse's products to re-check on the counter's phone
-- (Giorgi, 24.12), for a "review" form only. The counterpart of 0098.
--
-- Read only: one function for the app and its access check. No table, policy
-- or counting rule changes; pool_lines is left as it is.
--
-- The book is closed to counters, so the function runs with the owner's rights
-- and checks the caller itself: own company, allowed to count in this very
-- stocktake, a "review" form. No price and no difference is returned. What is
-- returned beyond 0098:
--   book     the balance's quantity (Giorgi, 24.12), only while the stocktake
--            shows it to counters (show_book, the switch of 0040);
--   shelves  where the product was counted before (it is looked for there);
--   step     1 differs from the balance, 10 GEL or more: first
--            2 differs, less than 10 GEL or no price
--            3 equal to the balance as it was when it was counted; the balance
--              moved later (sales, transfers), so most likely no mistake: last
--   found    counted in this form, on every shelf when it had several.
--
-- The list is the form's own book: the balance frozen when the form was made.

create or replace function public.review_form_ok(p_stocktake uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.stocktakes s
     where s.id = p_stocktake and s.company_id = public.auth_company_id()
       and s.form_kind = 'review' and s.cycle_id is not null
  ) and coalesce(public.can_count_in(p_stocktake), false);
$$;
revoke all on function public.review_form_ok(uuid) from public, anon, authenticated;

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
    with bk as (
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
    ), cnt as (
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
    ), near as (            -- the balance before the count and the one after it
      select c.pid, c.q,
             (select v from vs where ts <= c.at order by ts desc limit 1) v0,
             (select v from vs where ts > c.at order by ts limit 1) v1
        from cnt c
    ), same as (
      select n.pid from near n
        left join sq a on a.v = n.v0 and a.pid = n.pid
        left join sq b on b.v = n.v1 and b.pid = n.pid
       where ((n.v0 is not null and n.q = coalesce(a.q, 0))
              or (n.v1 is not null and n.q = coalesce(b.q, 0)))
         -- a second count, kept apart, may have differed: such a one stays first
         and not exists (select 1 from public.stocktake_second_entries x
                           join public.stocktakes s on s.id = x.stocktake_id
                          where x.product_id = n.pid and s.company_id = st.company_id
                            and s.cycle_id = st.cycle_id)
    ), mine as (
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
