-- 0109 — „ქონება“: the register of fixed assets (Giorgi, 26.12; tender NAT260027992).
--
-- What it adds: a company's movable and immovable assets, their economic
-- events (received / gone), leases and depreciation by order №289 (straight
-- line, whole months). Five new tables and their functions.
--
-- What it does not touch: stock, counts, the fixed-asset count itself.
-- property_import_count only READS a finished asset count.
--
-- Tenants: every table has company_id with RLS on auth_company_id(), forced;
-- only owner/admin read and write; composite foreign keys keep an event, a
-- lease or an accrual line in its asset's own company. Nothing is deleted:
-- events, leases and accruals are cancelled and stay in the history.
-- The section shows only where companies.property_on is true (off for all).
--
-- Back: drop the functions and tables below and the column property_on.

alter table public.companies add column if not exists property_on boolean not null default false;

create or replace function public.property_manager()
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(public.auth_role() in ('owner', 'admin'), false)
     and coalesce((select c.property_on from public.companies c
                    where c.id = public.auth_company_id()), false);
$$;
revoke all on function public.property_manager() from public, anon;
grant execute on function public.property_manager() to authenticated;

create table public.property_assets (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies (id) on delete cascade,
  inv_no        text not null check (length(btrim(inv_no)) between 1 and 80),
  name          text not null check (length(btrim(name)) between 1 and 300),
  kind          text not null check (kind in ('movable', 'immovable')),
  category      text not null default 'other' check (length(category) <= 40),
  group_name    text check (length(group_name) <= 200),
  condition     text not null default 'good' check (condition in ('good', 'damaged', 'writeoff')),
  place         text check (length(place) <= 300),
  responsible   text check (length(responsible) <= 200),
  serial        text check (length(serial) <= 200),
  cadastral     text check (length(cadastral) <= 60),
  area          numeric(12, 2) check (area >= 0),
  lat           double precision check (lat between -90 and 90),
  lng           double precision check (lng between -180 and 180),
  note          text check (length(note) <= 1000),
  photos        text[] not null default '{}',
  -- Value and depreciation. For an asset valued now: its value, the valuation
  -- date and the life that is left; for a new one: cost, first day of use, norm.
  value         numeric(14, 2) check (value >= 0),
  residual      numeric(14, 2) not null default 0 check (residual >= 0),
  start_on      date,
  life_months   integer check (life_months between 1 and 2400),
  depreciable   boolean not null default true,
  -- The day it left the company (sale, write-off …), set by its event.
  out_on        date,
  source_check  uuid references public.asset_checks (id) on delete set null,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (company_id, inv_no),
  unique (id, company_id),
  check (value is null or residual <= value)
);

create table public.property_events (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies (id) on delete cascade,
  asset_id      uuid not null,
  direction     text not null check (direction in ('in', 'out')),
  kind          text not null,
  happened_on   date not null,
  amount        numeric(14, 2) check (amount >= 0),
  document_no   text check (length(document_no) <= 120),
  note          text check (length(note) <= 1000),
  -- Out: the asset itself left (not only a part of its value).
  leaves        boolean not null default false,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  cancelled_at  timestamptz,
  cancelled_by  uuid references auth.users (id) on delete set null,
  foreign key (asset_id, company_id) references public.property_assets (id, company_id) on delete cascade,
  check (
    (direction = 'in' and not leaves and kind in (
      'purchase_advance', 'purchase_current', 'barter', 'non_operating', 'grant',
      'other_income', 'own_capital', 'shortage_restored', 'opening', 'other'))
    or (direction = 'out' and kind in (
      'sale', 'barter', 'non_operating', 'shares', 'wages', 'subsidy', 'grant',
      'social_aid', 'shortage', 'other_expense', 'own_capital', 'capital_use',
      'goods_services', 'other'))
  )
);
create index property_events_asset on public.property_events (asset_id, happened_on);
create index property_events_company on public.property_events (company_id, happened_on desc);

create table public.property_leases (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies (id) on delete cascade,
  asset_id      uuid not null,
  lessee        text not null check (length(btrim(lessee)) between 1 and 200),
  lessee_code   text check (length(lessee_code) <= 40),
  contract_no   text check (length(contract_no) <= 120),
  starts_on     date not null,
  ends_on       date not null,
  monthly_rent  numeric(14, 2) not null check (monthly_rent >= 0),
  -- Returned before the contract's end.
  returned_on   date,
  note          text check (length(note) <= 1000),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  cancelled_at  timestamptz,
  foreign key (asset_id, company_id) references public.property_assets (id, company_id) on delete cascade,
  check (ends_on >= starts_on),
  check (returned_on is null or returned_on >= starts_on)
);
create index property_leases_company on public.property_leases (company_id, ends_on);
create index property_leases_asset on public.property_leases (asset_id);

create table public.property_accruals (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies (id) on delete cascade,
  period_to     date not null,
  total         numeric(16, 2) not null default 0,
  assets        integer not null default 0,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  cancelled_at  timestamptz,
  cancelled_by  uuid references auth.users (id) on delete set null,
  unique (id, company_id)
);
create unique index property_accruals_period
  on public.property_accruals (company_id, period_to) where cancelled_at is null;

create table public.property_accrual_lines (
  accrual_id    uuid not null,
  company_id    uuid not null references public.companies (id) on delete cascade,
  asset_id      uuid not null,
  period_from   date not null,
  period_to     date not null,
  months        integer not null,
  amount        numeric(14, 2) not null check (amount >= 0),
  primary key (accrual_id, asset_id),
  foreign key (accrual_id, company_id) references public.property_accruals (id, company_id) on delete cascade,
  foreign key (asset_id, company_id) references public.property_assets (id, company_id) on delete cascade
);
create index property_accrual_lines_asset on public.property_accrual_lines (asset_id);

create trigger property_assets_touch before update on public.property_assets
  for each row execute function public.touch_updated_at();

do $$
declare t text;
begin
  foreach t in array array['property_assets', 'property_events', 'property_leases',
                           'property_accruals', 'property_accrual_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated
      using (company_id = (select public.auth_company_id()) and (select public.property_manager()))',
      t || '_select', t);
  end loop;
end $$;

-- Assets are added and edited directly; when it left is set by its event only.
grant insert (company_id, inv_no, name, kind, category, group_name, condition, place, responsible,
  serial, cadastral, area, lat, lng, note, photos, value, residual, start_on, life_months, depreciable)
  on public.property_assets to authenticated;
grant update (inv_no, name, kind, category, group_name, condition, place, responsible,
  serial, cadastral, area, lat, lng, note, photos, value, residual, start_on, life_months, depreciable)
  on public.property_assets to authenticated;
create policy property_assets_insert on public.property_assets for insert to authenticated
  with check (company_id = (select public.auth_company_id()) and (select public.property_manager()));
create policy property_assets_update on public.property_assets for update to authenticated
  using (company_id = (select public.auth_company_id()) and (select public.property_manager()))
  with check (company_id = (select public.auth_company_id()) and (select public.property_manager()));

-- The caller's asset, or an error.
create or replace function public.property_own(p_asset uuid)
returns public.property_assets language plpgsql security definer set search_path = public, pg_temp
as $$
declare a public.property_assets;
begin
  if not public.property_manager() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into a from public.property_assets
   where id = p_asset and company_id = public.auth_company_id() for update;
  if a.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  return a;
end;
$$;
revoke all on function public.property_own(uuid) from public, anon, authenticated;

create or replace function public.property_event_add(
  p_asset uuid, p_direction text, p_kind text, p_on date,
  p_amount numeric default null, p_document text default null, p_note text default null,
  p_leaves boolean default false)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare a public.property_assets := public.property_own(p_asset); r uuid;
begin
  if a.out_on is not null then raise exception 'already out' using errcode = 'P0001'; end if;
  if p_leaves and exists (
    select 1 from public.property_accrual_lines l join public.property_accruals b on b.id = l.accrual_id
     where l.asset_id = a.id and b.cancelled_at is null and l.period_to > p_on) then
    raise exception 'depreciated later' using errcode = 'P0001';
  end if;
  insert into public.property_events
    (company_id, asset_id, direction, kind, happened_on, amount, document_no, note, leaves)
  values (a.company_id, a.id, p_direction, p_kind, p_on, p_amount,
          nullif(btrim(p_document), ''), nullif(btrim(p_note), ''),
          p_leaves and p_direction = 'out')
  returning id into r;
  if p_leaves and p_direction = 'out' then
    update public.property_assets set out_on = p_on where id = a.id;
  end if;
  return r;
end;
$$;

create or replace function public.property_event_cancel(p_event uuid)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare e public.property_events;
begin
  select * into e from public.property_events
   where id = p_event and company_id = public.auth_company_id();
  if e.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  perform public.property_own(e.asset_id);
  update public.property_events set cancelled_at = now(), cancelled_by = auth.uid()
   where id = e.id and cancelled_at is null;
  if found and e.leaves then
    update public.property_assets set out_on = null where id = e.asset_id;
  end if;
end;
$$;

create or replace function public.property_lease_add(
  p_asset uuid, p_lessee text, p_code text, p_contract text,
  p_from date, p_to date, p_rent numeric, p_note text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare a public.property_assets := public.property_own(p_asset); r uuid;
begin
  if a.out_on is not null then raise exception 'already out' using errcode = 'P0001'; end if;
  if exists (select 1 from public.property_leases l
              where l.asset_id = a.id and l.cancelled_at is null
                and l.starts_on <= p_to and coalesce(l.returned_on, l.ends_on) >= p_from) then
    raise exception 'already leased' using errcode = 'P0001';
  end if;
  insert into public.property_leases
    (company_id, asset_id, lessee, lessee_code, contract_no, starts_on, ends_on, monthly_rent, note)
  values (a.company_id, a.id, p_lessee, nullif(btrim(p_code), ''), nullif(btrim(p_contract), ''),
          p_from, p_to, p_rent, nullif(btrim(p_note), ''))
  returning id into r;
  return r;
end;
$$;

-- Returned early (p_returned), or entered by mistake (p_returned null: cancelled).
create or replace function public.property_lease_end(p_lease uuid, p_returned date default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare l public.property_leases;
begin
  select * into l from public.property_leases
   where id = p_lease and company_id = public.auth_company_id() and cancelled_at is null;
  if l.id is null then raise exception 'not found' using errcode = 'P0002'; end if;
  perform public.property_own(l.asset_id);
  if p_returned is null then
    update public.property_leases set cancelled_at = now() where id = l.id;
  else
    update public.property_leases set returned_on = p_returned where id = l.id;
  end if;
end;
$$;

-- Whole months from a to b, both days included; a part of a month is rounded
-- (half a month or more counts), as order №289 art. 4 lets it.
create or replace function public.property_months(a date, b date)
returns integer language sql immutable set search_path = public, pg_temp
as $$
  select case
    when a is null or b is null or b < a then 0
    when date_trunc('month', a) = date_trunc('month', b) then
      round((b - a + 1)::numeric / extract(day from date_trunc('month', a) + interval '1 month - 1 day'))::int
    else
      ((extract(year from b) - extract(year from a)) * 12 + extract(month from b) - extract(month from a) - 1)::int
      + round((extract(day from date_trunc('month', a) + interval '1 month - 1 day') - extract(day from a) + 1)
              / extract(day from date_trunc('month', a) + interval '1 month - 1 day'))::int
      + round(extract(day from b) / extract(day from date_trunc('month', b) + interval '1 month - 1 day'))::int
  end;
$$;

-- What would be accrued up to p_to: straight line over the life that is left,
-- so a later change of value or life works on the coming periods only (art. 7).
create or replace function public.property_accrual_preview(p_to date)
returns table (asset_id uuid, period_from date, period_to date, months integer, amount numeric)
language sql stable security definer set search_path = public, pg_temp
as $$
  with a as (
    select p.*, x.last_to, coalesce(x.done, 0) done, least(p_to, coalesce(p.out_on, p_to)) until
      from public.property_assets p
      left join lateral (
        select max(l.period_to) last_to, sum(l.amount) done
          from public.property_accrual_lines l
          join public.property_accruals b on b.id = l.accrual_id and b.cancelled_at is null
         where l.asset_id = p.id
      ) x on true
     where public.property_manager() and p.company_id = public.auth_company_id()
       and p.depreciable and p.value > 0 and p.life_months > 0 and p.start_on <= p_to
  ), m as (
    select a.*, public.property_months(a.start_on, a.last_to) used,
           public.property_months(a.start_on, a.until) upto
      from a where a.until >= coalesce(a.last_to + 1, a.start_on)
  ), r as (
    select m.id, coalesce(m.last_to + 1, m.start_on) f, m.until,
           greatest(least(m.upto, m.life_months) - m.used, 0) mm,
           m.life_months - m.used rest, m.value - m.residual - m.done base
      from m
  )
  select r.id, r.f, r.until, r.mm,
         case when r.rest <= 0 then r.base else round(r.base * r.mm / r.rest, 2) end
    from r
   where r.base > 0 and (r.rest <= 0 or r.mm > 0);
$$;

create or replace function public.property_accrue(p_to date)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare c uuid := public.auth_company_id(); r uuid;
begin
  if not public.property_manager() then raise exception 'not allowed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('property_accrue' || c::text));
  if p_to > current_date + 31 then raise exception 'too far ahead' using errcode = 'P0001'; end if;
  if exists (select 1 from public.property_accruals
              where company_id = c and cancelled_at is null and period_to >= p_to) then
    raise exception 'already accrued' using errcode = 'P0001';
  end if;
  insert into public.property_accruals (company_id, period_to) values (c, p_to) returning id into r;
  insert into public.property_accrual_lines
    (accrual_id, company_id, asset_id, period_from, period_to, months, amount)
  select r, c, v.asset_id, v.period_from, v.period_to, v.months, v.amount
    from public.property_accrual_preview(p_to) v;
  update public.property_accruals b set total = coalesce(s.t, 0), assets = s.n
    from (select sum(amount) t, count(*) n from public.property_accrual_lines where accrual_id = r) s
   where b.id = r;
  if (select assets from public.property_accruals where id = r) = 0 then
    raise exception 'nothing to accrue' using errcode = 'P0001';
  end if;
  return r;
end;
$$;

-- Only the latest accrual can be cancelled: later ones stand on earlier ones.
create or replace function public.property_accrual_cancel(p_accrual uuid)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare c uuid := public.auth_company_id(); d date;
begin
  if not public.property_manager() then raise exception 'not allowed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('property_accrue' || c::text));
  select period_to into d from public.property_accruals
   where id = p_accrual and company_id = c and cancelled_at is null;
  if d is null then raise exception 'not found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.property_accruals
              where company_id = c and cancelled_at is null and period_to > d) then
    raise exception 'not the latest' using errcode = 'P0001';
  end if;
  update public.property_accruals set cancelled_at = now(), cancelled_by = auth.uid()
   where id = p_accrual;
end;
$$;

-- Per asset: depreciation so far (one row each, for the register's columns).
create or replace function public.property_depreciated()
returns table (asset_id uuid, amount numeric, last_to date)
language sql stable security definer set search_path = public, pg_temp
as $$
  select l.asset_id, sum(l.amount), max(l.period_to)
    from public.property_accrual_lines l
    join public.property_accruals b on b.id = l.accrual_id and b.cancelled_at is null
   where l.company_id = public.auth_company_id() and public.property_manager()
   group by l.asset_id;
$$;

-- Assets found in a fixed-asset count go to the register; the count is only read.
-- An inventory number already in the register is left as it is.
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
    select c, ins.id, 'in', 'opening', current_date, ins.value,
           (select s.number from public.stocktakes s where s.id = p_stocktake)
      from ins returning 1
  )
  select count(*) into n from ev;
  return n;
end;
$$;

-- A category (and its life) for a whole group; only assets of the caller.
create or replace function public.property_group_category(
  p_group text, p_category text, p_life integer, p_depreciable boolean)
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare n integer;
begin
  if not public.property_manager() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.property_assets
     set category = p_category, depreciable = p_depreciable,
         life_months = case when p_depreciable then coalesce(p_life, life_months) end
   where company_id = public.auth_company_id() and out_on is null
     and coalesce(group_name, '') = coalesce(p_group, '');
  get diagnostics n = row_count;
  return n;
end;
$$;

-- The valuer's list: [{inv_no, value, residual, life_months, start_on}]. Returns
-- the numbers that are not in the register.
create or replace function public.property_set_values(p_rows jsonb)
returns text[] language plpgsql security definer set search_path = public, pg_temp
as $$
declare miss text[];
begin
  if not public.property_manager() then raise exception 'not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 20000 then
    raise exception 'bad list' using errcode = 'P0001';
  end if;
  with x as (
    select distinct on (btrim(r.inv_no)) btrim(r.inv_no) inv_no, r.value, r.residual, r.life_months, r.start_on
      from jsonb_to_recordset(p_rows) r(inv_no text, value numeric, residual numeric, life_months int, start_on date)
     where btrim(r.inv_no) <> ''
  ), up as (
    update public.property_assets a
       set value = coalesce(x.value, a.value), residual = coalesce(x.residual, a.residual),
           life_months = coalesce(x.life_months, a.life_months), start_on = coalesce(x.start_on, a.start_on)
      from x where a.company_id = public.auth_company_id() and a.inv_no = x.inv_no
    returning a.inv_no
  )
  select coalesce(array_agg(x.inv_no), '{}') into miss
    from x where not exists (select 1 from up where up.inv_no = x.inv_no);
  return miss;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'property_event_add(uuid, text, text, date, numeric, text, text, boolean)',
    'property_event_cancel(uuid)',
    'property_lease_add(uuid, text, text, text, date, date, numeric, text)',
    'property_lease_end(uuid, date)', 'property_months(date, date)',
    'property_accrual_preview(date)', 'property_accrue(date)', 'property_accrual_cancel(uuid)',
    'property_depreciated()', 'property_import_count(uuid)',
    'property_group_category(text, text, integer, boolean)', 'property_set_values(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
