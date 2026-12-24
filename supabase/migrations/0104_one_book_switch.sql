-- 0104 — One switch for "the counter sees the balance" (Giorgi, 24.12).
--
-- The switch on a warehouse's stocktake now covers its first count, the missed
-- form and the re-check form together; before, a form had a switch of its own,
-- on by default, and the missed form showed no balance at all. On top of it,
-- as before, the employee's own right (user_profiles.can_see_book).
--
-- Functions only: no table, policy, data or counting rule changes. Each one
-- checks the caller itself: own company, allowed to count in this stocktake.

-- May the caller see the balance in this stocktake? A form asks its
-- warehouse's stocktake: the newest ordinary one of the same cycle.
create or replace function public.book_visible(p_stocktake uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((
    select case
             when s.form_kind is null or s.cycle_id is null then s.show_book
             else coalesce((select m.show_book from public.stocktakes m
                             where m.company_id = s.company_id and m.cycle_id = s.cycle_id
                               and m.kind = s.kind and m.form_kind is null
                               and m.archived_at is null
                             order by m.created_at desc limit 1), s.show_book)
           end
      from public.stocktakes s
     where s.id = p_stocktake and s.company_id = public.auth_company_id()
  ), false)
  and coalesce((select p.can_see_book from public.user_profiles p
                 where p.id = auth.uid() and p.disabled_at is null), false)
  and coalesce(public.can_count_in(p_stocktake), false);
$$;
revoke all on function public.book_visible(uuid) from public, anon, authenticated;

-- The balance for the counter of one shelf. "shelf": what the balance puts on
-- it; "whole": products the balance gives no shelf at all (Extra's file), with
-- the whole warehouse's quantity.
create or replace function public.count_book(p_stocktake uuid, p_location uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.book_visible(p_stocktake) then
    return jsonb_build_object('shelf', '{}'::jsonb, 'whole', '{}'::jsonb);
  end if;
  return (
    with b as (
      select product_id pid, sum(book_qty) q,
             sum(book_qty) filter (where location_id = p_location) here,
             bool_and(location_id is null) nowhere
        from public.stocktake_book where stocktake_id = p_stocktake group by product_id
    )
    select jsonb_build_object(
      'shelf', coalesce(jsonb_object_agg(pid, here) filter (where here is not null), '{}'),
      'whole', coalesce(jsonb_object_agg(pid, q) filter (where nowhere), '{}'))
      from b
  );
end;
$$;
revoke all on function public.count_book(uuid, uuid) from public, anon;
grant execute on function public.count_book(uuid, uuid) to authenticated;

-- 0103 with the common switch in place of the form's own.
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

-- 0098 with the balance's quantity, while it is shown.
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
          and s.cycle_id = st.cycle_id and s.id <> st.id)
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.missed_list(uuid) from public, anon;
grant execute on function public.missed_list(uuid) to authenticated;
