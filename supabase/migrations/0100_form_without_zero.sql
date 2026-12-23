-- 0100: a "missed" form holds only products that are in today's balance
-- (Giorgi, 23.12). Products whose balance is 0 by now are no longer written
-- into it (this changes 0069, point 2). A "to re-check" form is as before.
--   1) open_pool_form: zeroed products are skipped. Rights (owner / admin) and
--      the company check are unchanged.
--   2) Open "missed" forms already made: their 0 lines go, unless the product
--      was counted in that form. No count and no other balance is touched.
create or replace function public.open_pool_form(p_ids uuid[], p_kind text)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  co uuid := public.auth_company_id();
  ids uuid[];
  src public.stocktakes;
  found uuid;
  new_id uuid;
begin
  if coalesce(public.auth_role()::text, '') not in ('owner', 'admin') then
    raise exception 'not allowed';
  end if;
  if p_kind not in ('missed', 'review') then raise exception 'kind'; end if;
  select array_agg(id) into ids from public.stocktakes
   where id = any (p_ids) and company_id = co and kind <> 'assets';
  if ids is null then raise exception 'not found'; end if;
  select id into found from public.stocktakes
   where id = any (ids) and form_kind = p_kind and status = 'open'
   order by created_at desc limit 1;
  if found is not null then return found; end if;
  select s.* into src from public.stocktakes s
    join public.stocktake_book b on b.stocktake_id = s.id
   where s.id = any (ids) and s.form_kind is null
   group by s.id order by max(b.created_at) desc limit 1;
  if src.id is null then raise exception 'no book'; end if;
  insert into public.stocktakes
    (company_id, name, client_name, branch, address, lat, lng, kind, created_by, form_kind)
  values
    (co, src.name, src.client_name, src.branch, src.address, src.lat, src.lng, 'stock',
     auth.uid(), p_kind)
  returning id into new_id;
  insert into public.stocktake_book
    (company_id, stocktake_id, product_id, location_id, book_qty, unit_cost, expiry_date)
  select co, new_id, b.product_id, b.location_id, b.book_qty, b.unit_cost, b.expiry_date
    from public.stocktake_book b
   where b.stocktake_id = src.id
     and b.product_id in (select l.product_id from public.pool_lines(ids) l
                           where l.status = p_kind and not (p_kind = 'missed' and l.zeroed));
  insert into public.stocktake_book (company_id, stocktake_id, product_id, location_id, book_qty, unit_cost)
  select co, new_id, p.product_id, null, 0, nullif(p.price, 0)
    from public.pool_lines(ids) p
   where p.status = p_kind and not (p_kind = 'missed' and p.zeroed)
     and not exists (select 1 from public.stocktake_book b
                      where b.stocktake_id = new_id and b.product_id = p.product_id);
  return new_id;
end;
$function$;

delete from public.stocktake_book b
 using public.stocktakes s
 where s.id = b.stocktake_id and s.form_kind = 'missed' and s.status = 'open'
   and b.book_qty = 0
   and not exists (select 1 from public.stocktake_entries e
                    where e.stocktake_id = b.stocktake_id and e.product_id = b.product_id);
