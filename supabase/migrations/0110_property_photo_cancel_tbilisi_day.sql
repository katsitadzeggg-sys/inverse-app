-- 0110 — two corrections found while testing „ქონება“ (Giorgi, 26.12).
--
-- 1. A wrong photo can be cancelled. The photo and its path stay (nothing is
--    deleted); the card only stops showing it. Photos taken in the count are
--    cancelled the same way: the count itself is not touched.
-- 2. „Today“ is the day in Tbilisi. The database's own day is UTC, so between
--    00:00 and 04:00 a count and an import were dated yesterday.
--
-- What it does not touch: quantities, count rows, existing dates.
-- Tenants: the new column is under the row-level security property_assets
-- already has (company_id = auth_company_id() and property_manager()).
--
-- Back: alter table public.property_assets drop column photos_off;
--       alter table public.stocktakes alter column count_date set default current_date;
--       and property_import_count from 0109.

alter table public.property_assets add column photos_off text[] not null default '{}';
grant update (photos_off) on public.property_assets to authenticated;

alter table public.stocktakes
  alter column count_date set default ((now() at time zone 'Asia/Tbilisi')::date);

create or replace function public.property_import_count(p_stocktake uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare c uuid := public.auth_company_id(); n integer;
begin
  if not public.property_manager() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.stocktakes
                  where id = p_stocktake and company_id = c and kind = 'assets') then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  with ins as (
    insert into public.property_assets
      (company_id, inv_no, name, kind, group_name, condition, place, responsible, serial,
       lat, lng, note, value, source_check)
    select c, btrim(k.inv_no), left(btrim(k.name), 300), 'movable', left(k.group_name, 200), k.condition,
           left(l.code, 300), left(k.responsible, 200), left(k.serial, 200),
           k.lat, k.lng, k.note, r.value, k.id
      from public.asset_checks k
      join public.locations l on l.id = k.location_id
      left join public.asset_register r on r.id = k.register_id
     where k.stocktake_id = p_stocktake and k.company_id = c
       and length(btrim(k.inv_no)) between 1 and 80 and length(btrim(k.name)) > 0
    on conflict (company_id, inv_no) do nothing
    returning id, value, created_at
  ), ev as (
    insert into public.property_events (company_id, asset_id, direction, kind, happened_on, amount, document_no)
    select c, ins.id, 'in', 'opening', (now() at time zone 'Asia/Tbilisi')::date, ins.value,
           (select s.number from public.stocktakes s where s.id = p_stocktake)
      from ins returning 1
  )
  select count(*) into n from ev;
  return n;
end;
$$;
