-- 0098 — The list of a warehouse's missed products on the counter's phone
-- (Giorgi, 23.12), for a "missed" form only.
--
-- Read only, two functions. The book is closed to counters, so the functions
-- run with the owner's rights and check the caller themselves: own company,
-- allowed to count in this very stocktake, a "missed" form. No quantity and no
-- price of the book is ever returned — the count stays blind.
--
-- The list is live: the newest book of the warehouse's open cycle, minus what
-- any stocktake of the cycle has counted. A new balance changes it at once.
-- Both return one json value, so the 1000-row limit does not cut them.

create or replace function public.missed_form_ok(p_stocktake uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.stocktakes s
     where s.id = p_stocktake and s.company_id = public.auth_company_id()
       and s.form_kind = 'missed' and s.cycle_id is not null
  ) and coalesce(public.can_count_in(p_stocktake), false);
$$;
revoke all on function public.missed_form_ok(uuid) from public, anon, authenticated;

create or replace function public.missed_list(p_stocktake uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  st public.stocktakes;
  src uuid;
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
             'unit', p.unit, 'brand', p.brand, 'group', c.name, 'found', f.product_id is not null)
           order by p.name)
      from (select product_id from public.stocktake_book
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

-- Where the warehouse's products were counted in this cycle: from it the app
-- guesses the shelf of a missed one (a similar product stands there).
create or replace function public.missed_hint_source(p_stocktake uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare st public.stocktakes;
begin
  if not public.missed_form_ok(p_stocktake) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into st from public.stocktakes where id = p_stocktake;
  return coalesce((
    select jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name, 'brand', x.brand,
                                        'group', x.grp, 'shelves', x.shelves))
      from (
        select coalesce(p.barcode, p.sku) code, p.name, p.brand, c.name grp,
               jsonb_agg(distinct l.code) shelves
          from public.stocktake_entries e
          join public.stocktakes s on s.id = e.stocktake_id
          join public.products p on p.id = e.product_id
          join public.locations l on l.id = e.location_id
          left join public.categories c on c.id = p.category_id
         where s.company_id = st.company_id and s.cycle_id = st.cycle_id and e.quantity > 0
         group by p.id, c.name
      ) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.missed_list(uuid) from public, anon;
revoke all on function public.missed_hint_source(uuid) from public, anon;
grant execute on function public.missed_list(uuid) to authenticated;
grant execute on function public.missed_hint_source(uuid) to authenticated;
