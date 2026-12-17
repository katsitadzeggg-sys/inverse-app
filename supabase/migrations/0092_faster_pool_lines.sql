-- 0092: the warehouse figures faster (Giorgi, 18.12.2026).
--
-- A) pool_lines: only the "balance changed between two loads" step (chg) is
--    written differently. The old join compared every product of every load
--    with every other; on a bad plan 160 million comparisons, so the dashboard
--    ran into the 8 s limit. Same result: checked read-only on the 4 open
--    warehouses of 18.12 (4 488 rows, 0 differences).
-- B) pool_lines_all / pool_marks_all: the same rows as one JSON value. The API
--    returns at most 1 000 rows per call, so a warehouse of 5 000 products was
--    computed again for every page.
--
-- No table and no data changes. Isolation: pool_lines / pool_marks keep their
-- auth_company_id() filter; the two new functions run with the caller's own
-- rights and only call them.

create or replace function public.pool_lines(p_ids uuid[])
 returns table(product_id uuid, cur_qty numeric, ref_qty numeric, counted_qty numeric, price numeric, status text, zeroed boolean, moved boolean)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  with ids as (
    select id, created_at, form_kind from public.stocktakes
     where id = any (p_ids) and company_id = public.auth_company_id() and kind <> 'assets'
  ), bk as (
    select b.stocktake_id sid, b.product_id pid, sum(b.book_qty) q, max(b.unit_cost) c,
           max(b.created_at) at
      from public.stocktake_book b join ids on ids.id = b.stocktake_id
     group by 1, 2
  ), cur_sid as (
    select bk.sid from bk join ids on ids.id = bk.sid
     where ids.form_kind is null
     group by bk.sid order by max(bk.at) desc limit 1
  ), cur as (
    select pid, q from bk where sid = (select sid from cur_sid)
  ), ever as (
    select pid from bk where q > 0
    union
    select l.product_id from public.stocktake_book_log l join ids on ids.id = l.stocktake_id
      left join public.stocktake_book_versions v on v.id = l.version_id
     where l.qty > 0 and v.status is distinct from 'cancelled'
  ), price as (
    select pid, max(c) c from bk group by pid
  ), e as (
    select e.stocktake_id sid, e.product_id pid, e.quantity q,
           coalesce(e.location_id, '00000000-0000-0000-0000-000000000000'::uuid) loc,
           (e.created_at at time zone 'Asia/Tbilisi')::date d,
           coalesce(ids.form_kind = 'review', false) rv, ids.form_kind fk, ids.created_at sat
      from public.stocktake_entries e join ids on ids.id = e.stocktake_id
     where e.product_id is not null
  ), last_rv as (
    select distinct on (pid) pid, sid from e where rv order by pid, sat desc
  ), used as (
    select e.* from e left join last_rv r on r.pid = e.pid
     where (r.sid is null and not e.rv) or e.sid = r.sid
  ), pe as (            -- ordinary counts: one stocktake, one shelf, one product
    select e.sid, e.loc, e.pid, sum(e.q) q, max(e.sat) sat from e
     where e.fk is null and not exists (select 1 from last_rv r where r.pid = e.pid)
     group by 1, 2, 3
  ), zn as (
    select z.stocktake_id sid, z.location_id loc, z.status = 'done' done
      from public.stocktake_zones z join ids on ids.id = z.stocktake_id
     where ids.form_kind is null
  ), grp as (           -- every count of a shelf (closed with nothing = a count of 0);
                        -- fin: finished (shelf closed, or counted without a shelf session)
    select sid, loc, max(sat) sat, bool_or(fin) fin from (
      select distinct pe.sid, pe.loc, pe.sat,
             coalesce((select zn.done from zn where zn.sid = pe.sid and zn.loc = pe.loc), true) fin
        from pe
      union all
      select zn.sid, zn.loc, ids.created_at, true from zn join ids on ids.id = zn.sid where zn.done
    ) x group by sid, loc
  ), cell as (
    select g.sid, g.loc, g.sat, g.fin, p.pid, coalesce(pe.q, 0) q
      from (select distinct loc, pid from pe) p
      join grp g on g.loc = p.loc
      left join pe on pe.sid = g.sid and pe.loc = g.loc and pe.pid = p.pid
  ), per_loc as (       -- only finished counts are compared; a shelf still being
                        -- counted gives its quantity so far, as before
    select loc, pid,
           count(*) filter (where fin) n,
           coalesce(min(q) filter (where fin) <> max(q) filter (where fin), false) dis,
           (array_agg(q order by sat desc))[1] q
      from cell group by 1, 2
  ), dis as (
    select pid from per_loc group by pid having bool_or(dis)
  ), sec as (           -- finished second counts, on shelves whose first count is closed
    select sz.id zid, sz.stocktake_id sid, sz.location_id loc, sz.counter_id who
      from public.stocktake_second_zones sz join ids on ids.id = sz.stocktake_id
     where ids.form_kind is null and sz.status = 'done'
       and exists (select 1 from public.stocktake_zones z
                    where z.stocktake_id = sz.stocktake_id and z.location_id = sz.location_id
                      and z.status = 'done')
  ), sq as (
    select z.zid, se.product_id pid, sum(se.quantity) q
      from sec z join public.stocktake_second_entries se
        on se.stocktake_id = z.sid and se.location_id = z.loc and se.counter_id = z.who
     where se.product_id is not null
     group by 1, 2
  ), oq as (
    select sid, loc, pid, sum(q) q from e where fk is null group by 1, 2, 3
  ), pairs as (
    select z.zid, z.sid, z.loc, o.pid from sec z join oq o on o.sid = z.sid and o.loc = z.loc
    union
    select z.zid, z.sid, z.loc, s.pid from sec z join sq s on s.zid = z.zid
  ), dis2 as (          -- first and second count differ (one may be 0)
    select distinct p.pid from pairs p
      left join oq o on o.sid = p.sid and o.loc = p.loc and o.pid = p.pid
      left join sq s on s.zid = p.zid and s.pid = p.pid
     where coalesce(o.q, 0) <> coalesce(s.q, 0)
       and not exists (select 1 from last_rv r where r.pid = p.pid)
  ), cnt as (
    select pid, sum(q) q from (
      select pid, q from per_loc
      union all
      select e.pid, e.q from e                       -- missed-item forms: added
       where not e.rv and e.fk is not null
         and not exists (select 1 from last_rv r where r.pid = e.pid)
      union all
      select e.pid, e.q from e join last_rv r on r.pid = e.pid and r.sid = e.sid
    ) x group by pid
  ), ref_sid as (
    select distinct on (pid) pid, sid from used order by pid, sat desc
  ), ref as (
    select r.pid, coalesce(bk.q, 0) q from ref_sid r left join bk on bk.sid = r.sid and bk.pid = r.pid
  ), snaps as (
    select l.stocktake_id sid, l.loaded_at ts, l.product_id pid, l.qty q
      from public.stocktake_book_log l join ids on ids.id = l.stocktake_id
      left join public.stocktake_book_versions v on v.id = l.version_id
     where v.status is distinct from 'cancelled'
    union all
    select b.stocktake_id, min(b.created_at) over (partition by b.stocktake_id), b.product_id, b.book_qty
      from public.stocktake_book b join ids on ids.id = b.stocktake_id
     where ids.form_kind is null
  ), sp as (
    select sid, ts, pid, sum(q) q from snaps group by 1, 2, 3
  ), pick as (
    select distinct on (d) d, sid, ts
      from (select distinct (ts at time zone 'Asia/Tbilisi')::date d, sid, ts from sp) x
     order by d, ts desc
  ), dq as (
    select pk.d, sp.pid, sp.q from pick pk join sp on sp.sid = pk.sid and sp.ts = pk.ts
  ), span as (
    select d, lead(d) over (order by d) nd from pick
  ), chg as (           -- balance changed between two loads; grouped, not joined
                        -- to every product (that could take 160 million rows)
    select x.d, x.nd, x.pid from (
      select s.d, s.nd, q.pid, coalesce(q.q, 0) a, 0::numeric b
        from span s join dq q on q.d = s.d where s.nd is not null
      union all
      select s.d, s.nd, q.pid, 0::numeric, coalesce(q.q, 0)
        from span s join dq q on q.d = s.nd
    ) x group by 1, 2, 3 having sum(x.a) <> sum(x.b)
  ), mv as (
    select distinct u.pid from used u join chg c on c.pid = u.pid and u.d >= c.d and u.d < c.nd
  ), all_p as (
    select pid from cur union select pid from cnt union select pid from ever
    union select pid from dis2
  )
  select a.pid, coalesce(cur.q, 0), ref.q, cnt.q, coalesce(price.c, 0),
         case
           when dis2.pid is not null then 'review'
           when cnt.pid is null and coalesce(cur.q, 0) > 0 then 'missed'
           when cnt.pid is null and ever.pid is not null then 'missed'
           when cnt.pid is not null and dis.pid is not null then 'review'
           when cnt.pid is not null and (cnt.q <> coalesce(ref.q, 0) or mv.pid is not null) then 'review'
           else 'ok'
         end,
         cnt.pid is null and coalesce(cur.q, 0) <= 0 and ever.pid is not null,
         mv.pid is not null
    from all_p a
    left join cur on cur.pid = a.pid
    left join cnt on cnt.pid = a.pid
    left join ref on ref.pid = a.pid
    left join ever on ever.pid = a.pid
    left join price on price.pid = a.pid
    left join mv on mv.pid = a.pid
    left join dis on dis.pid = a.pid
    left join dis2 on dis2.pid = a.pid;
$function$;

create or replace function public.pool_lines_all(p_ids uuid[])
 returns jsonb
 language sql
 stable security invoker
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(to_jsonb(l) order by l.product_id), '[]'::jsonb)
    from public.pool_lines(p_ids) l;
$function$;
revoke all on function public.pool_lines_all(uuid[]) from public, anon;
grant execute on function public.pool_lines_all(uuid[]) to authenticated;

create or replace function public.pool_marks_all(p_ids uuid[])
 returns jsonb
 language sql
 stable security invoker
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(to_jsonb(m) order by m.product_id), '[]'::jsonb)
    from public.pool_marks(p_ids) m;
$function$;
revoke all on function public.pool_marks_all(uuid[]) from public, anon;
grant execute on function public.pool_marks_all(uuid[]) to authenticated;
