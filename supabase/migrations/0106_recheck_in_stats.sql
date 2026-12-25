-- 0106 — The re-check's second count is the final one (Giorgi, 25.12): in the
-- figures of the stocktakes page a re-checked product takes its re-count instead
-- of the first one. Several re-check forms: the newest. A product counted on
-- several shelves takes the re-count only when every one of them was re-counted
-- (the re-check document's own rule). The act does the same in the app
-- (src/lib/stock-act.ts, src/lib/recheck.ts).
--
-- One read-only function, 0105 with the re-check added; no table, policy or data
-- changes: the first count stays written as it was. Only the caller's company
-- (auth_company_id()). Back: run the function from 0105 again.

create or replace function public.stocktake_stats4(p_ids uuid[])
returns table (
  stocktake_id uuid, shelves int, shelves_done int, skus int, counted_qty numeric,
  plus_qty numeric, plus_sum numeric, plus_nocost int,
  minus_qty numeric, minus_sum numeric,
  left_qty numeric, left_sum numeric, left_shelves int, left_skus int
)
language sql stable security definer set search_path = public, pg_temp
as $$
  with ids as (
    select id, status = 'closed' fin from public.stocktakes
     where id = any (p_ids) and company_id = public.auth_company_id()
  ), par as (             -- a missed form counts for its cycle's newest stocktake
    select f.id fid, (select m.id from public.stocktakes m
                       where m.company_id = f.company_id and m.cycle_id = f.cycle_id
                         and m.kind = f.kind and m.form_kind is null and m.archived_at is null
                       order by m.created_at desc, m.id desc limit 1) sid
      from public.stocktakes f
     where f.company_id = public.auth_company_id() and f.form_kind = 'missed'
       and f.archived_at is null and f.kind <> 'assets'
       and f.cycle_id in (select s.cycle_id from public.stocktakes s
                           where s.id = any (p_ids) and s.company_id = public.auth_company_id()
                             and s.form_kind is null)
  ), en as (              -- lines; mf: of a missed form, no shelf to be closed
    select e.stocktake_id sid, e.product_id pid, e.location_id lid, e.quantity q, false mf
      from public.stocktake_entries e where e.stocktake_id in (select id from ids)
    union all
    select par.sid, e.product_id, e.location_id, e.quantity, true
      from public.stocktake_entries e join par on par.fid = e.stocktake_id
     where par.sid in (select id from ids)
  ), rf as (              -- the re-check forms of the same cycles, newest last
    select f.id fid, f.created_at at,
           (select m.id from public.stocktakes m
             where m.company_id = f.company_id and m.cycle_id = f.cycle_id
               and m.kind = f.kind and m.form_kind is null and m.archived_at is null
             order by m.created_at desc, m.id desc limit 1) sid
      from public.stocktakes f
     where f.company_id = public.auth_company_id() and f.form_kind = 'review'
       and f.archived_at is null and f.kind <> 'assets'
       and f.cycle_id in (select s.cycle_id from public.stocktakes s
                           where s.id = any (p_ids) and s.company_id = public.auth_company_id()
                             and s.form_kind is null)
  ), rl as (              -- re-counted: one form, one product
    select rf.sid, rf.fid, rf.at, e.product_id pid, sum(e.quantity) q,
           array_agg(distinct e.location_id) locs
      from rf join public.stocktake_entries e on e.stocktake_id = rf.fid
     where rf.sid in (select id from ids) and e.product_id is not null
     group by 1, 2, 3, 4
  ), fs as (              -- the shelves of the count before it
    select en.sid, en.pid, array_agg(distinct en.lid) locs, count(distinct en.lid) n
      from en where en.pid is not null and en.lid is not null group by 1, 2
  ), rv as (              -- the last complete re-count is the product's count
    select distinct on (rl.sid, rl.pid) rl.sid, rl.pid, rl.q
      from rl left join fs on fs.sid = rl.sid and fs.pid = rl.pid
     where coalesce(fs.n, 0) < 2 or fs.locs <@ rl.locs
     order by rl.sid, rl.pid, rl.at desc, rl.fid desc
  ), dz as (
    select z.stocktake_id sid, z.location_id lid from public.stocktake_zones z
     where z.stocktake_id in (select id from ids) and z.status = 'done'
  ), b as (
    select b.stocktake_id sid, b.product_id pid, b.location_id lid, b.book_qty q, b.unit_cost c
      from public.stocktake_book b join ids i on i.id = b.stocktake_id
  ), price as (
    select sid, pid, max(c) c from b group by 1, 2
  ), bt as (   -- the product's whole balance
    select sid, pid, sum(q) q from b group by 1, 2
  ), bdone as ( -- products with a balance line on a closed shelf
    select distinct b.sid, b.pid from b join dz on dz.sid = b.sid and dz.lid = b.lid
  ), ed1 as (
    select en.sid, en.pid, sum(en.q) q
      from en join ids i on i.id = en.sid
     where i.fin or en.mf
        or exists (select 1 from dz where dz.sid = en.sid and dz.lid = en.lid)
     group by 1, 2
  ), ed as (              -- the re-count instead of the first one
    select coalesce(rv.sid, ed1.sid) sid, coalesce(rv.pid, ed1.pid) pid, coalesce(rv.q, ed1.q) q
      from ed1 full join rv on rv.sid = ed1.sid and rv.pid = ed1.pid
  ), um as (   -- compared now (whole balance) or still remaining
    select bt.sid, bt.pid, bt.q,
           (i.fin or ed.pid is not null or bdone.pid is not null) engaged
      from bt join ids i on i.id = bt.sid
      left join ed on ed.sid = bt.sid and ed.pid = bt.pid
      left join bdone on bdone.sid = bt.sid and bdone.pid = bt.pid
  ), d as (
    select coalesce(um.sid, ed.sid) sid,
           coalesce(ed.q, 0) - coalesce(case when um.engaged then um.q end, 0) diff, p.c
      from um full join ed on ed.sid = um.sid and ed.pid = um.pid
      left join price p on p.sid = coalesce(um.sid, ed.sid) and p.pid = coalesce(um.pid, ed.pid)
     where um.pid is null or um.engaged or ed.pid is not null
  ), dd as (
    select sid,
           sum(diff) filter (where diff > 0) pq, sum(diff * coalesce(c, 0)) filter (where diff > 0) ps,
           count(*) filter (where diff > 0 and coalesce(c, 0) = 0) pn,
           -sum(diff) filter (where diff < 0) mq, -sum(diff * coalesce(c, 0)) filter (where diff < 0) ms
      from d group by sid
  ), lft as (
    select b.sid, sum(b.q) q, sum(b.q * coalesce(p.c, 0)) s,
           count(distinct b.lid) n, count(distinct b.pid) k
      from b join um on um.sid = b.sid and um.pid = b.pid and not um.engaged
      left join price p on p.sid = b.sid and p.pid = b.pid
     where b.sid in (select id from ids where not fin)
     group by 1
  ), e as (
    select coalesce(rv.sid, x.sid) sid, coalesce(rv.pid, x.pid) pid, coalesce(rv.q, x.q) q
      from (select sid, pid, sum(q) q from en group by 1, 2) x
      full join rv on rv.sid = x.sid and rv.pid = x.pid
  ), ee as (
    select sid, count(*) filter (where q <> 0) skus, sum(q) qty from e group by sid
  ), z as (
    select z.stocktake_id sid, count(*) n, count(*) filter (where z.status = 'done') done
      from public.stocktake_zones z where z.stocktake_id in (select id from ids) group by 1
  )
  select s.id, coalesce(z.n, 0)::int, coalesce(z.done, 0)::int,
         coalesce(ee.skus, 0)::int, coalesce(ee.qty, 0),
         coalesce(dd.pq, 0), coalesce(dd.ps, 0), coalesce(dd.pn, 0)::int,
         coalesce(dd.mq, 0), coalesce(dd.ms, 0),
         coalesce(lft.q, 0), coalesce(lft.s, 0), coalesce(lft.n, 0)::int, coalesce(lft.k, 0)::int
    from ids s
    left join z on z.sid = s.id
    left join ee on ee.sid = s.id
    left join dd on dd.sid = s.id
    left join lft on lft.sid = s.id;
$$;
