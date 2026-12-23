-- 0099: pool_marks without a lookup per product (Giorgi, 23.12: "ძალიან ნელა შედის").
-- The old version searched the whole count again for every product on every
-- shelf; at ~4 000 counted products that passed the 8 s limit, so a
-- warehouse's page waited ~16 s and then showed no marks at all. Same result,
-- grouped once. Rights and the company check are unchanged.
create or replace function public.pool_marks(p_ids uuid[])
returns table (product_id uuid, times integer, differ boolean, checked_by text)
language sql
stable
security definer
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
    select sid, loc, pid, coalesce(sum(q), 0) q from e where fk is null group by 1, 2, 3
  ), zn as (
    select z.stocktake_id sid, z.location_id loc, bool_or(z.status = 'done') done
      from public.stocktake_zones z join ids on ids.id = z.stocktake_id
     where ids.form_kind is null
     group by 1, 2
  ), grp as (            -- finished first counts of a shelf
    select pe.sid, pe.loc from (select distinct sid, loc from pe) pe
      left join zn on zn.sid = pe.sid and zn.loc = pe.loc
     where coalesce(zn.done, true)
    union
    select sid, loc from zn where done
  ), sec as (            -- finished second counts
    select sz.id zid, sz.stocktake_id sid, sz.location_id loc, sz.counter_id who
      from public.stocktake_second_zones sz join ids on ids.id = sz.stocktake_id
     where ids.form_kind is null and sz.status = 'done'
  ), sq as (
    select z.zid, z.loc, se.product_id pid, coalesce(sum(se.quantity), 0) q
      from sec z join public.stocktake_second_entries se
        on se.stocktake_id = z.sid and se.location_id = z.loc and se.counter_id = z.who
     where se.product_id is not null
     group by 1, 2, 3
  ), times as (          -- how many finished counts each shelf had
    select loc, count(*)::int n from (
      select loc from grp union all select loc from sec
    ) x group by loc
  ), val as (            -- what those counts wrote
    select pe.loc, pe.pid, pe.q from pe join grp g on g.sid = pe.sid and g.loc = pe.loc
    union all
    select loc, pid, q from sq
  ), per_loc as (        -- a count that did not write the product counts as 0
    select v.loc, v.pid, t.n,
           case when count(*) < t.n
                then least(min(v.q), 0) <> greatest(max(v.q), 0)
                else min(v.q) <> max(v.q) end dis
      from val v join times t on t.loc = v.loc
     group by v.loc, v.pid, t.n
  ), unseen as (         -- written only in a count still open, on a shelf counted before
    select pe.loc, pe.pid, t.n, false dis from pe join times t on t.loc = pe.loc
    except
    select loc, pid, n, false from per_loc
  ), all_loc as (
    select * from per_loc union all select * from unseen
  ), last_rv as (
    select distinct on (pid) pid, sid from e where fk = 'review' order by pid, sat desc
  ), rv_who as (
    select r.pid, string_agg(distinct coalesce(nullif(trim(u.full_name), ''), u.email), ', ') who
      from last_rv r join e on e.pid = r.pid and e.sid = r.sid
      join public.user_profiles u on u.id = e.who
     group by r.pid
  ), all_p as (
    select pid from all_loc union select pid from rv_who
  )
  select a.pid, coalesce(max(p.n), 1)::int, coalesce(bool_or(p.dis), false), max(w.who)
    from all_p a
    left join all_loc p on p.pid = a.pid
    left join rv_who w on w.pid = a.pid
   group by a.pid;
$function$;
