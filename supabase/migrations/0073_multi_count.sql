-- 0073: a shelf may be counted more than once in a cycle (Giorgi, 1.12.2026).
--
-- Until now the stocktakes of one warehouse in a cycle were simply added up
-- (pool_lines.cnt = sum of every count). That was right while each shelf was
-- counted once, but a shelf counted twice was counted double.
--
-- Now, among the ordinary stocktakes of the cycle (form_kind is null), every
-- count of the same shelf is compared product by product (a count that
-- closed the shelf without the product = 0 there):
--   * all counts agree        → that quantity, once (not added up);
--   * they differ (22 vs 24)  → the product goes to re-check ('review'),
--                               whatever the balance says. Order does not
--                               matter: first and second count are equal.
--   * a re-check (form 'review') still replaces the product as before;
--   * missed-item forms ('missed') are still added, as before.
-- Shelves counted once give exactly the old result.
--
-- pool_marks: per product, how many times it was counted (the most counts of
-- one of its shelves), whether the counts differ, and who re-checked it —
-- for the small superscript in lists and acts.
--
-- Isolation: both functions read only the caller's company
-- (stocktakes.company_id = auth_company_id(), every other table joined
-- through those stocktakes). Return type of pool_lines is unchanged, so
-- stocktake_pool_stats and the pages keep working.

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
  ), chg as (
    select s.d, s.nd, p.pid
      from span s cross join (select distinct pid from dq) p
      left join dq a on a.d = s.d and a.pid = p.pid
      left join dq b on b.d = s.nd and b.pid = p.pid
     where s.nd is not null and coalesce(a.q, 0) <> coalesce(b.q, 0)
  ), mv as (
    select distinct u.pid from used u join chg c on c.pid = u.pid and u.d >= c.d and u.d < c.nd
  ), all_p as (
    select pid from cur union select pid from cnt union select pid from ever
  )
  select a.pid, coalesce(cur.q, 0), ref.q, cnt.q, coalesce(price.c, 0),
         case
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
    left join dis on dis.pid = a.pid;
$function$;

-- Superscripts: times counted, counts differ, who re-checked.
create or replace function public.pool_marks(p_ids uuid[])
 returns table(product_id uuid, times integer, differ boolean, checked_by text)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  with ids as (
    select id, created_at, form_kind from public.stocktakes
     where id = any (p_ids) and company_id = public.auth_company_id() and kind <> 'assets'
  ), e as (
    select e.stocktake_id sid, e.product_id pid, e.quantity q, e.counter_id who,
           coalesce(e.location_id, '00000000-0000-0000-0000-000000000000'::uuid) loc,
           ids.form_kind fk, ids.created_at sat
      from public.stocktake_entries e join ids on ids.id = e.stocktake_id
     where e.product_id is not null
  ), pe as (
    select sid, loc, pid, sum(q) q from e where fk is null group by 1, 2, 3
  ), zn as (
    select z.stocktake_id sid, z.location_id loc, z.status = 'done' done
      from public.stocktake_zones z join ids on ids.id = z.stocktake_id
     where ids.form_kind is null
  ), grp as (           -- finished counts of a shelf (same rule as pool_lines)
    select distinct pe.sid, pe.loc from pe
     where coalesce((select zn.done from zn where zn.sid = pe.sid and zn.loc = pe.loc), true)
    union
    select sid, loc from zn where done
  ), per_loc as (
    select p.loc, p.pid, count(*)::int n, min(coalesce(pe.q, 0)) <> max(coalesce(pe.q, 0)) dis
      from (select distinct loc, pid from pe) p
      join grp g on g.loc = p.loc
      left join pe on pe.sid = g.sid and pe.loc = g.loc and pe.pid = p.pid
     group by 1, 2
  ), last_rv as (
    select distinct on (pid) pid, sid from e where fk = 'review' order by pid, sat desc
  ), rv_who as (
    select r.pid, string_agg(distinct coalesce(nullif(trim(u.full_name), ''), u.email), ', ') who
      from last_rv r join e on e.pid = r.pid and e.sid = r.sid
      join public.user_profiles u on u.id = e.who
     group by r.pid
  ), all_p as (
    select pid from per_loc union select pid from rv_who
  )
  select a.pid, coalesce(max(p.n), 1)::int, coalesce(bool_or(p.dis), false), max(w.who)
    from all_p a
    left join per_loc p on p.pid = a.pid
    left join rv_who w on w.pid = a.pid
   group by a.pid;
$function$;
revoke all on function public.pool_marks(uuid[]) from public, anon;
grant execute on function public.pool_marks(uuid[]) to authenticated;
