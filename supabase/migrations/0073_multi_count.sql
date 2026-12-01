-- 0073: one shelf counted more than once (Giorgi, 1.12.2026).
--
-- A) Second count inside the same stocktake. The shelf's first counter keeps
--    it as before (stocktake_zones / stocktake_entries untouched). Another
--    counter may count the same shelf again as a "second count": own session
--    (stocktake_second_zones) and own lines (stocktake_second_entries), blind
--    to the first. Nothing that sums stocktake_entries changes, so stats,
--    acts and checks of existing stocktakes stay exactly as they are.
--
-- B) The final lists (pool_lines) compare instead of adding up:
--    * a second count that differs from the first on any product of that
--      shelf (22 vs 24; one of them 0) sends the product to re-check
--      ('review'), whatever the balance says — first or second, no matter;
--    * ordinary stocktakes of one cycle that counted the same shelf are
--      compared too (were added up = counted double); agreeing → once;
--    * a re-check form (form 'review') still replaces the product;
--      missed-item forms are still added. Shelves counted once: same result
--      as before (checked on all 4 cycles of Inverse: 0 differing lines).
--
-- C) pool_marks: per product, times counted, counts differ, who re-checked —
--    for the small superscript in the act and lists.
--
-- Isolation: new tables have RLS on company_id = auth_company_id(); writes
-- only by the counter themself, only while the stocktake is open and they may
-- count in it (auth_can_count). Functions read only the caller's company.

-- A) -------------------------------------------------------------------------
create table if not exists public.stocktake_second_zones (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null default public.auth_company_id()
                 references public.companies (id) on delete cascade,
  stocktake_id uuid not null references public.stocktakes (id) on delete cascade,
  location_id  uuid not null references public.locations (id) on delete cascade,
  counter_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  status       text not null default 'counting' check (status in ('counting', 'done')),
  started_at   timestamptz not null default now(),
  done_at      timestamptz,
  unique (stocktake_id, location_id, counter_id)
);
alter table public.stocktake_second_zones enable row level security;

create policy stocktake_second_zones_select on public.stocktake_second_zones
  for select to authenticated using (company_id = public.auth_company_id());
create policy stocktake_second_zones_insert on public.stocktake_second_zones
  for insert to authenticated
  with check (company_id = public.auth_company_id() and counter_id = auth.uid()
              and public.auth_can_write() and public.auth_can_count(stocktake_id)
              and exists (select 1 from public.stocktakes s
                           where s.id = stocktake_id and s.company_id = public.auth_company_id()
                             and s.status = 'open'));
create policy stocktake_second_zones_update on public.stocktake_second_zones
  for update to authenticated
  using (company_id = public.auth_company_id() and public.auth_can_write()
         and (counter_id = auth.uid() or public.auth_role() in ('owner', 'admin')))
  with check (company_id = public.auth_company_id());
revoke all on public.stocktake_second_zones from anon;

create table if not exists public.stocktake_second_entries (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null default public.auth_company_id()
                  references public.companies (id) on delete cascade,
  stocktake_id  uuid not null references public.stocktakes (id) on delete cascade,
  location_id   uuid not null references public.locations (id) on delete cascade,
  product_id    uuid references public.products (id) on delete cascade,
  unknown_label text,
  quantity      numeric not null check (quantity >= 0),
  boxes         integer,
  per_box       numeric,
  expiry_date   date,
  photo_path    text,
  counter_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (product_id is not null or unknown_label is not null)
);
create index if not exists stocktake_second_entries_shelf
  on public.stocktake_second_entries (stocktake_id, location_id, counter_id);
alter table public.stocktake_second_entries enable row level security;

-- Written only by the counter of a second session still open.
create or replace function public.my_second_open(p_stocktake uuid, p_location uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.stocktake_second_zones z join public.stocktakes s on s.id = z.stocktake_id
     where z.stocktake_id = p_stocktake and z.location_id = p_location
       and z.counter_id = auth.uid() and z.status = 'counting'
       and z.company_id = public.auth_company_id() and s.status = 'open');
$$;
revoke all on function public.my_second_open(uuid, uuid) from public, anon;
grant execute on function public.my_second_open(uuid, uuid) to authenticated;

create policy stocktake_second_entries_select on public.stocktake_second_entries
  for select to authenticated using (company_id = public.auth_company_id());
create policy stocktake_second_entries_insert on public.stocktake_second_entries
  for insert to authenticated
  with check (company_id = public.auth_company_id() and counter_id = auth.uid()
              and public.auth_can_write() and public.my_second_open(stocktake_id, location_id));
create policy stocktake_second_entries_update on public.stocktake_second_entries
  for update to authenticated
  using (company_id = public.auth_company_id() and counter_id = auth.uid()
         and public.my_second_open(stocktake_id, location_id))
  with check (company_id = public.auth_company_id() and counter_id = auth.uid());
create policy stocktake_second_entries_delete on public.stocktake_second_entries
  for delete to authenticated
  using (company_id = public.auth_company_id() and counter_id = auth.uid()
         and public.my_second_open(stocktake_id, location_id));
revoke all on public.stocktake_second_entries from anon;

-- B) -------------------------------------------------------------------------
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

-- C) Superscripts: times counted, counts differ, who re-checked.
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
  ), pe as (            -- first counts: stocktake, shelf, product
    select sid, loc, pid, sum(q) q from e where fk is null group by 1, 2, 3
  ), zn as (
    select z.stocktake_id sid, z.location_id loc, z.status = 'done' done
      from public.stocktake_zones z join ids on ids.id = z.stocktake_id
     where ids.form_kind is null
  ), grp as (           -- finished first counts of a shelf (same rule as pool_lines)
    select distinct pe.sid, pe.loc from pe
     where coalesce((select zn.done from zn where zn.sid = pe.sid and zn.loc = pe.loc), true)
    union
    select sid, loc from zn where done
  ), sec as (           -- finished second counts
    select sz.id zid, sz.stocktake_id sid, sz.location_id loc, sz.counter_id who
      from public.stocktake_second_zones sz join ids on ids.id = sz.stocktake_id
     where ids.form_kind is null and sz.status = 'done'
  ), sq as (
    select z.zid, z.sid, z.loc, se.product_id pid, sum(se.quantity) q
      from sec z join public.stocktake_second_entries se
        on se.stocktake_id = z.sid and se.location_id = z.loc and se.counter_id = z.who
     where se.product_id is not null
     group by 1, 2, 3, 4
  ), cells as (         -- every count of a shelf × every product seen there
    select x.loc, x.pid, c.q from (
      select loc, pid from pe union select loc, pid from sq
    ) x
    cross join lateral (
      select coalesce((select pe.q from pe where pe.sid = g.sid and pe.loc = g.loc and pe.pid = x.pid), 0) q
        from grp g where g.loc = x.loc
      union all
      select coalesce((select sq.q from sq where sq.zid = z.zid and sq.pid = x.pid), 0)
        from sec z where z.loc = x.loc
    ) c
  ), per_loc as (
    select loc, pid, count(*)::int n, min(q) <> max(q) dis from cells group by 1, 2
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
