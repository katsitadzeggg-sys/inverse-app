-- 0113 — A finished stage of a stock count is not changed any more, by a manager
-- either (Giorgi, 30.12), and the archive keeps a count's final result.
--
-- 1. Stages. Once a "missed" (or "review") form is made, the shelves of the count
--    are locked; once a "review" is made, the missed form is; once a newer review
--    is made, the older one is. Locked: no line is added, changed or deleted, no
--    shelf opened again. A shelf left open can still be closed. An unused form
--    (nothing written in it) can be archived: its lock goes with it.
-- 2. The end. When the second (or later) review, with something written in it, is
--    closed, the count and all its forms are closed for good (final_at): not
--    opened again and no new form. With one review nothing closes by itself.
-- 3. Archive. Archived with its forms and brought back with them, a count keeps
--    the missed and re-counted figures; before, they were lost there (Vera's
--    difference read -22 277 instead of -354 GEL). A form with lines is not
--    archived alone. Archived counts of the same cycle no longer hide products
--    from the missed and re-check lists of a new one.
--
-- One new column (stocktakes.final_at), triggers and functions; no policy changes
-- and no existing row is touched. Everything stays inside one company: forms and
-- their count are matched by company_id, and the functions open to the app check
-- auth_company_id(). Fixed assets have no forms and are not affected.
-- Back: drop the triggers *_stage below; the functions from 0104, 0106, 0112.

alter table public.stocktakes add column if not exists final_at timestamptz;
comment on column public.stocktakes.final_at is
  'Closed for good after its second re-check (0113); set by a trigger only.';

-- The ordinary stocktake a form belongs to: the newest one of its cycle, among the
-- archived ones for an archived form. An archived form of an active count: none.
create or replace function public.form_parent(p_form uuid)
returns uuid language sql stable security definer set search_path = public, pg_temp
as $$
  select m.id
    from public.stocktakes f
    join public.stocktakes m on m.company_id = f.company_id and m.cycle_id = f.cycle_id
     and m.kind = f.kind and m.form_kind is null
   where f.id = p_form and f.form_kind is not null and f.kind <> 'assets'
     and (f.archived_at is null or m.archived_at is not null)
   order by ((m.archived_at is null) = (f.archived_at is null)) desc,
            (f.archived_at is not null and m.created_at > f.created_at),
            m.created_at desc, m.id desc
   limit 1;
$$;
revoke all on function public.form_parent(uuid) from public, anon, authenticated;

create or replace function public.stage_locked(p_stocktake uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  with me as (
    select s.*, coalesce(public.form_parent(s.id), s.id) main,
           case s.form_kind when 'missed' then 1 when 'review' then 2 else 0 end rank
      from public.stocktakes s where s.id = p_stocktake and s.kind <> 'assets'
  )
  select exists (
    select 1 from me join public.stocktakes f
      on f.company_id = me.company_id and f.cycle_id = me.cycle_id and f.kind = me.kind
     and f.form_kind is not null and f.id <> me.id
     and (f.created_at, f.id) > (me.created_at, me.id)
     and (f.form_kind = 'review' or me.rank = 0)
   where public.form_parent(f.id) = me.main);
$$;
revoke all on function public.stage_locked(uuid) from public, anon, authenticated;

-- The newest of two or more re-checks, with something written in it.
create or replace function public.ends_count(p_form uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((
    select f.form_kind = 'review' and f.final_at is null and f.archived_at is null
           and exists (select 1 from public.stocktake_entries e where e.stocktake_id = f.id)
           and (select count(*) > 1 and (array_agg(r.id order by r.created_at desc, r.id desc))[1] = f.id
                  from public.stocktakes r
                 where r.company_id = f.company_id and r.cycle_id = f.cycle_id
                   and r.form_kind = 'review' and r.archived_at is null
                   and public.form_parent(r.id) = public.form_parent(f.id))
      from public.stocktakes f where f.id = p_form), false);
$$;
revoke all on function public.ends_count(uuid) from public, anon, authenticated;

-- What the app shows: may the shelves be changed, is it closed for good, will
-- closing this form end the count, may it be archived by itself.
create or replace function public.stocktake_stage(p_stocktake uuid)
returns table (locked boolean, final boolean, ends_count boolean, archive_alone boolean)
language sql stable security definer set search_path = public, pg_temp
as $$
  select public.stage_locked(s.id), s.final_at is not null, public.ends_count(s.id),
         s.form_kind is null
           or not exists (select 1 from public.stocktake_entries e where e.stocktake_id = s.id)
    from public.stocktakes s
   where s.id = p_stocktake and s.company_id = public.auth_company_id();
$$;
revoke all on function public.stocktake_stage(uuid) from public, anon;
grant execute on function public.stocktake_stage(uuid) to authenticated;

-- A count and its forms, asked for by any one of them.
create or replace function public.stocktake_family(p_stocktake uuid)
returns table (id uuid, number text, status text, form_kind text, created_at timestamptz)
language sql stable security definer set search_path = public, pg_temp
as $$
  with me as (
    select s.company_id, s.cycle_id, coalesce(public.form_parent(s.id), s.id) main
      from public.stocktakes s
     where s.id = p_stocktake and s.company_id = public.auth_company_id()
  )
  select s.id, s.number, s.status::text, s.form_kind, s.created_at
    from me join public.stocktakes s on s.company_id = me.company_id
     and (s.id = me.main or (s.cycle_id = me.cycle_id and s.form_kind is not null
                             and public.form_parent(s.id) = me.main))
   order by s.created_at desc, s.id desc;
$$;
revoke all on function public.stocktake_family(uuid) from public, anon;
grant execute on function public.stocktake_family(uuid) to authenticated;

-- Lines: first and second counts.
create or replace function public.stocktake_line_stage()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare r record;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  -- Only what is counted; a photo added later is not a change of the count.
  if tg_op = 'UPDATE' and (new.stocktake_id, new.location_id, new.product_id, new.quantity)
       is not distinct from (old.stocktake_id, old.location_id, old.product_id, old.quantity) then
    return new;
  end if;
  if (public.stage_locked(r.stocktake_id)
      or (tg_op = 'UPDATE' and public.stage_locked(old.stocktake_id)))
     and exists (select 1 from public.companies c where c.id = r.company_id) then
    raise exception 'this stage is closed';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger stocktake_entries_stage before insert or update or delete on public.stocktake_entries
  for each row execute function public.stocktake_line_stage();
create trigger stocktake_second_entries_stage before insert or update or delete on public.stocktake_second_entries
  for each row execute function public.stocktake_line_stage();

-- Shelves: none is opened, or opened again.
create or replace function public.stocktake_zone_stage()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if (tg_op = 'INSERT' or (new.status = 'counting' and old.status <> 'counting'))
     and public.stage_locked(new.stocktake_id) then
    raise exception 'this stage is closed';
  end if;
  return new;
end;
$$;
create trigger stocktake_zones_stage before insert or update on public.stocktake_zones
  for each row execute function public.stocktake_zone_stage();
create trigger stocktake_second_zones_stage before insert or update on public.stocktake_second_zones
  for each row execute function public.stocktake_zone_stage();

-- The stocktake itself. Trigger depth 1: a change asked for from outside; deeper:
-- made by these triggers.
create or replace function public.stocktake_stage_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  forms uuid[];
begin
  if new.kind = 'assets' then return new; end if;
  if tg_op = 'INSERT' then
    new.final_at := null;
    if new.form_kind is not null and new.cycle_id is not null and (
         select m.final_at is not null from public.stocktakes m
          where m.company_id = new.company_id and m.cycle_id = new.cycle_id
            and m.kind = new.kind and m.form_kind is null and m.archived_at is null
          order by m.created_at desc, m.id desc limit 1) then
      raise exception 'the count is final';
    end if;
    return new;
  end if;

  if pg_trigger_depth() = 1 then
    new.final_at := old.final_at;
    if new.form_kind is not null
       and (new.archived_at is null) <> (old.archived_at is null)
       and exists (select 1 from public.stocktake_entries e where e.stocktake_id = new.id)
       and public.form_parent(new.id) is not null then
      raise exception 'a form with lines is archived with its count';
    end if;
  end if;
  if new.status = 'open' and old.status <> 'open' then
    if old.final_at is not null then raise exception 'the count is final'; end if;
    if new.form_kind is not null and public.stage_locked(new.id) then
      raise exception 'this stage is closed';
    end if;
  end if;

  -- A count goes to the archive, and comes back, with its forms.
  if new.form_kind is null and new.cycle_id is not null
     and (new.archived_at is null) <> (old.archived_at is null) then
    select array_agg(f.id) into forms from public.stocktakes f
     where f.company_id = new.company_id and f.cycle_id = new.cycle_id and f.kind = new.kind
       and f.form_kind is not null and public.form_parent(f.id) = new.id
       and (new.archived_at is not null or f.archived_at = old.archived_at);
    if new.archived_at is not null then
      -- Its last re-check ends with it, as when it is closed.
      if exists (select 1 from unnest(forms) x where public.ends_count(x)) then
        new.final_at := coalesce(new.final_at, now());
      end if;
      update public.stocktakes
         set archived_at = new.archived_at, status = 'closed',
             closed_at = coalesce(closed_at, now()), final_at = new.final_at
       where id = any (forms);
    else
      update public.stocktakes set archived_at = null where id = any (forms);
    end if;
  end if;
  return new;
end;
$$;
create trigger stocktakes_stage before insert or update on public.stocktakes
  for each row execute function public.stocktake_stage_guard();

-- The second re-check is closed: the count and its forms are closed for good.
create or replace function public.stocktake_stage_end()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  main uuid;
begin
  if public.ends_count(new.id) then
    main := public.form_parent(new.id);
    update public.stocktakes s
       set status = 'closed', closed_at = coalesce(s.closed_at, now()), final_at = now()
     where s.company_id = new.company_id and s.final_at is null
       and (s.id = main or (s.cycle_id = new.cycle_id and s.form_kind is not null
                            and s.archived_at is null and public.form_parent(s.id) = main));
  end if;
  return null;
end;
$$;
create trigger stocktakes_stage_end after update of status on public.stocktakes
  for each row when (new.form_kind = 'review' and old.status = 'open' and new.status = 'closed'
                     and new.archived_at is null)
  execute function public.stocktake_stage_end();

-- 0106, with the archive's forms.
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
    select f.id fid, public.form_parent(f.id) sid
      from public.stocktakes f
     where f.company_id = public.auth_company_id() and f.form_kind = 'missed'
       and f.kind <> 'assets'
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
    select f.id fid, f.created_at at, public.form_parent(f.id) sid
      from public.stocktakes f
     where f.company_id = public.auth_company_id() and f.form_kind = 'review'
       and f.kind <> 'assets'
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
revoke all on function public.stocktake_stats4(uuid[]) from public, anon;
grant execute on function public.stocktake_stats4(uuid[]) to authenticated;

-- 0104, without the archived counts of the cycle.
create or replace function public.review_list(p_stocktake uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  st public.stocktakes;
  src uuid;
  vis boolean := public.book_visible(p_stocktake);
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
         and s.kind = st.kind and s.form_kind is distinct from 'review' and s.archived_at is null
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
       where s.company_id = st.company_id and s.cycle_id = st.cycle_id and s.archived_at is null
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
             'book', case when vis then bk.q end,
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

create or replace function public.missed_list(p_stocktake uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  st public.stocktakes;
  src uuid;
  vis boolean := public.book_visible(p_stocktake);
begin
  if not public.missed_form_ok(p_stocktake) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into st from public.stocktakes where id = p_stocktake;
  select b.stocktake_id into src
    from public.stocktake_book b join public.stocktakes s on s.id = b.stocktake_id
   where s.company_id = st.company_id and s.cycle_id = st.cycle_id
     and s.form_kind is null and s.kind = st.kind and s.archived_at is null
   group by b.stocktake_id order by max(b.created_at) desc limit 1;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'code', coalesce(p.barcode, p.sku), 'name', p.name,
             'unit', p.unit, 'brand', p.brand, 'group', c.name, 'found', f.product_id is not null,
             'book', case when vis then b.q end)
           order by p.name)
      from (select product_id, sum(book_qty) q from public.stocktake_book
             where stocktake_id = src group by product_id having sum(book_qty) > 0) b
      join public.products p on p.id = b.product_id and p.company_id = st.company_id
      left join public.categories c on c.id = p.category_id
      left join (select distinct product_id from public.stocktake_entries
                  where stocktake_id = st.id) f on f.product_id = p.id
     where not exists (
       select 1 from public.stocktake_entries e join public.stocktakes s on s.id = e.stocktake_id
        where e.product_id = p.id and s.company_id = st.company_id
          and s.cycle_id = st.cycle_id and s.id <> st.id and s.archived_at is null)
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.missed_list(uuid) from public, anon;
grant execute on function public.missed_list(uuid) to authenticated;

-- 0112, the same.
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
       and s.archived_at is null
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
       and s.form_kind is distinct from 'review' and s.archived_at is null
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
