-- 0101: a photo taken while counting becomes the product's picture in the
-- catalogue, when the product has none (Giorgi, 23.12).
--
-- Only managers may change products, so this one step is a function. It takes
-- no address from the caller: it copies the photo of the caller's own counted
-- line, in the caller's own company, and never replaces a picture that is
-- there already.
create or replace function public.keep_product_photo(p_stocktake uuid, p_product uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  co uuid := public.auth_company_id();
  path text;
begin
  if co is null or not coalesce(public.auth_can_write(), false) then return false; end if;
  select e.photo_path into path from public.stocktake_entries e
   where e.stocktake_id = p_stocktake and e.product_id = p_product
     and e.company_id = co and e.counter_id = auth.uid()
     and e.photo_path like co::text || '/%'
   order by e.created_at desc limit 1;
  if path is null then return false; end if;
  update public.products set image_url = path
   where id = p_product and company_id = co and coalesce(image_url, '') = '';
  return found;
end;
$$;
revoke all on function public.keep_product_photo(uuid, uuid) from public, anon;
grant execute on function public.keep_product_photo(uuid, uuid) to authenticated;
