-- 0112 — What stage each stock count is at, for the list on the counter's phone
-- (Giorgi, 30.12): counted so far, looking for the missed, re-check, finished.
--
-- One read-only function; no table, policy, data or counting rule changes.
-- The book is closed to counters, so it runs with the owner's rights and checks
-- the caller itself: stocktakes of the caller's own company (auth_company_id())
-- that the caller may count in (can_count_in). It returns numbers of products
-- only: no name, quantity, price or difference.
--   book / counted   products in the book, and those of them already written
--   missed_*         the newest "missed" form: open or not, products still to
--                    be found (missed_list's rule)
--   review_*         the newest "review" form: open or not, its products and
--                    those still to be re-counted (review_list's rule: a product
--                    counted on several shelves needs every one of them)
-- Forms belong to the newest ordinary stocktake of their cycle, as in 0106.
-- Back: drop function public.count_stages(uuid[]).

create or replace function public.count_stages(p_ids uuid[])
returns table (
  stocktake_id uuid, book int, counted int,
  missed_open boolean, missed_left int,
  review_open boolean, review_total int, review_left int
)
language sql stable security definer set search_path = public, pg_temp
as $$
  with st as materialized (
    select s.id, s.company_id, s.cycle_id, s.kind,
           s.cycle_id is not null and s.id = (
             select m.id from public.stocktakes m
              where m.company_id = s.company_id and m.cycle_id = s.cycle_id
                and m.kind = s.kind and m.form_kind is null and m.archived_at is null
              order by m.created_at desc, m.id desc limit 1) newest
      from public.stocktakes s
     where s.id = any (p_ids) and s.company_id = public.auth_company_id()
       and s.kind = 'stock' and s.form_kind is null
       and public.can_count_in(s.id)
  ), forms as materialized (
    select distinct on (st.id, f.form_kind) st.id sid, f.id fid, f.form_kind fk, f.status = 'open' op
      from st join public.stocktakes f
        on f.company_id = st.company_id and f.cycle_id = st.cycle_id and f.kind = st.kind
       and f.form_kind is not null and f.archived_at is null
     where st.newest
     order by st.id, f.form_kind, f.created_at desc, f.id desc
  ), bk as materialized (
    select b.stocktake_id sid, b.product_id pid from public.stocktake_book b
     where b.stocktake_id in (select id from st)
     group by 1, 2 having sum(b.book_qty) > 0
  ), own as materialized (
    select distinct e.stocktake_id sid, e.product_id pid from public.stocktake_entries e
     where e.stocktake_id in (select id from st) and e.product_id is not null
  ), cyc as materialized (  -- written anywhere in the cycle
    select distinct st.id sid, e.product_id pid
      from st join public.stocktakes s on s.company_id = st.company_id and s.cycle_id = st.cycle_id
      join public.stocktake_entries e on e.stocktake_id = s.id
     where st.newest and e.product_id is not null
  ), rb as materialized (
    select distinct f.sid, f.fid, b.product_id pid
      from forms f join public.stocktake_book b on b.stocktake_id = f.fid
     where f.fk = 'review'
  ), old as materialized (  -- the shelves of the counts before the re-check
    select st.id sid, e.product_id pid, array_agg(distinct e.location_id) locs
      from st join public.stocktakes s
        on s.company_id = st.company_id and s.cycle_id = st.cycle_id and s.kind = st.kind
       and s.form_kind is distinct from 'review'
      join public.stocktake_entries e on e.stocktake_id = s.id
     where st.newest and e.product_id is not null and e.location_id is not null
     group by 1, 2
  ), mine as materialized (
    select f.sid, e.product_id pid,
           coalesce(array_agg(distinct e.location_id) filter (where e.location_id is not null), '{}') locs
      from forms f join public.stocktake_entries e on e.stocktake_id = f.fid
     where f.fk = 'review' and e.product_id is not null group by 1, 2
  ), c as (
    select bk.sid, count(*) n, count(own.pid) done, count(*) filter (where cyc.pid is null) lft
      from bk left join own on own.sid = bk.sid and own.pid = bk.pid
      left join cyc on cyc.sid = bk.sid and cyc.pid = bk.pid
     group by 1
  ), r as (
    select rb.sid, count(*) n,
           count(*) filter (where m.pid is null
             or (coalesce(cardinality(o.locs), 0) > 1 and not o.locs <@ m.locs)) lft
      from rb left join mine m on m.sid = rb.sid and m.pid = rb.pid
      left join old o on o.sid = rb.sid and o.pid = rb.pid
     group by 1
  )
  select st.id, coalesce(c.n, 0)::int, coalesce(c.done, 0)::int,
         mf.op, case when mf.fid is not null then coalesce(c.lft, 0)::int end,
         rf.op, case when rf.fid is not null then coalesce(r.n, 0)::int end,
         case when rf.fid is not null then coalesce(r.lft, 0)::int end
    from st
    left join c on c.sid = st.id
    left join forms mf on mf.sid = st.id and mf.fk = 'missed'
    left join forms rf on rf.sid = st.id and rf.fk = 'review'
    left join r on r.sid = st.id;
$$;

revoke all on function public.count_stages(uuid[]) from public, anon;
grant execute on function public.count_stages(uuid[]) to authenticated;
