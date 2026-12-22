-- 0097 — Counting that cannot lose, double or quietly change a line, and an
-- owner nobody can switch off (code review, Giorgi's "კი აუცილებლად", 23.12).
--
-- 1. Every counted line carries the phone's own key: the same line sent twice
--    (a lost answer, the offline queue) is written once, and two equal lines
--    that are really two are both kept.
-- 2. A closed stocktake's lines cannot be deleted or moved away.
-- 3. An owner cannot be disabled or changed by a manager; people are not
--    inserted or deleted directly, only through the checked functions.
-- 4. A counter deletes only the photos they took themselves.
-- 5. Totals per shelf and per day are added up in the database: the API hands
--    out at most 1000 rows, so adding them up in the page came out short.
-- 6. Subscription invoices are SUB-2027-0001: INV- is the stocktakes' number.
--
-- Safe with the code that is live now: every column added may be empty.

-- 1 ------------------------------------------------------------------------
alter table public.stocktake_entries add column client_key uuid;
alter table public.stocktake_second_entries add column client_key uuid;
create unique index stocktake_entries_client_key
  on public.stocktake_entries (company_id, client_key) where client_key is not null;
create unique index stocktake_second_entries_client_key
  on public.stocktake_second_entries (company_id, client_key) where client_key is not null;

-- 2 ------------------------------------------------------------------------
create or replace function public.stocktake_entry_closed_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  -- Deleting the whole stocktake or the whole company still works: by then its
  -- own row is gone.
  if exists (select 1 from public.stocktakes s
             where s.id = old.stocktake_id and s.status <> 'open')
     and exists (select 1 from public.companies c where c.id = old.company_id) then
    raise exception 'stocktake is closed';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function public.stocktake_entry_closed_guard() from public, anon, authenticated;

create trigger stocktake_entries_closed
  before update or delete on public.stocktake_entries
  for each row execute function public.stocktake_entry_closed_guard();
create trigger stocktake_second_entries_closed
  before update or delete on public.stocktake_second_entries
  for each row execute function public.stocktake_entry_closed_guard();

-- 3 ------------------------------------------------------------------------
create or replace function public.guard_profile_update()
returns trigger language plpgsql set search_path = public, pg_temp
as $$
declare
  r text := coalesce(public.auth_role()::text, '');
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.id is distinct from old.id or new.company_id is distinct from old.company_id then
    raise exception 'not allowed';
  end if;
  -- Someone else's owner row is not a manager's to touch, not even the name.
  if old.role = 'owner' and old.id <> auth.uid() and r <> 'owner' then
    raise exception 'owner is protected';
  end if;
  if new.disabled_at is distinct from old.disabled_at then
    if old.role = 'owner' then raise exception 'owner is protected'; end if;
    if old.id = auth.uid() then raise exception 'own access'; end if;
    if r = 'admin' and old.role = 'admin' then raise exception 'admin role'; end if;
  end if;
  if new.role is distinct from old.role
     or new.modules is distinct from old.modules
     or new.sites is distinct from old.sites
     or new.can_open is distinct from old.can_open
     or new.can_see_book is distinct from old.can_see_book
     or new.disabled_at is distinct from old.disabled_at then
    if r not in ('owner', 'admin') then
      raise exception 'not allowed';
    end if;
    if new.role is distinct from old.role then
      if old.id = auth.uid() then raise exception 'own role'; end if;
      if old.role = 'owner' or new.role = 'owner' then raise exception 'owner role'; end if;
      if r = 'admin' and (old.role = 'admin' or new.role = 'admin') then
        raise exception 'admin role';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Was "for all": it also let a manager insert and delete people directly.
drop policy user_profiles_admin_write on public.user_profiles;
create policy user_profiles_admin_update on public.user_profiles
  for update to authenticated
  using (company_id = (select public.auth_company_id())
    and (select public.auth_role()) in ('owner', 'admin'))
  with check (company_id = (select public.auth_company_id())
    and (select public.auth_role()) in ('owner', 'admin'));

-- 4 ------------------------------------------------------------------------
drop policy stocktake_media_objects_delete on storage.objects;
create policy stocktake_media_objects_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'stocktake-media'
    and (storage.foldername(name))[1] = (select public.auth_company_id())::text
    and (select public.auth_can_write())
    and (owner_id = (select auth.uid())::text
      or (select public.auth_role()) in ('owner', 'admin'))
  );

-- 5 ------------------------------------------------------------------------
-- All "security invoker": row-level security of the caller applies.
create or replace function public.count_activity(p_since timestamptz)
returns table (counter_id uuid, day date, lines bigint, first_at timestamptz, last_at timestamptz)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select e.counter_id, (e.created_at at time zone 'Asia/Tbilisi')::date,
         count(*), min(e.created_at), max(e.created_at)
  from public.stocktake_entries e
  where e.company_id = (select public.auth_company_id()) and e.created_at >= p_since
  group by 1, 2
  order by 2, 1;
$$;

create or replace function public.stocktake_shelf_tally(p_stocktake uuid)
returns table (location_id uuid, entries bigint, qty numeric, diffs bigint, shots bigint)
language sql stable security invoker set search_path = public, pg_temp
as $$
  with e as (
    select x.location_id, count(*) n, sum(x.quantity) q from public.stocktake_entries x
    where x.stocktake_id = p_stocktake group by 1
  ), c as (
    select x.location_id, count(*) n from public.stocktake_checks x
    where x.stocktake_id = p_stocktake and x.status <> 'ok' group by 1
  ), m as (
    select x.location_id, count(*) n from public.stocktake_media x
    where x.stocktake_id = p_stocktake group by 1
  )
  select l.id, coalesce(e.n, 0), coalesce(e.q, 0), coalesce(c.n, 0), coalesce(m.n, 0)
  from (select location_id id from e union select location_id from c
        union select location_id from m) l
  left join e on e.location_id = l.id
  left join c on c.location_id = l.id
  left join m on m.location_id = l.id
  where l.id is not null
  order by l.id;
$$;

create or replace function public.book_shelf_codes(p_ids uuid[])
returns table (location_id uuid, code text)
language sql stable security invoker set search_path = public, pg_temp
as $$
  select l.id, l.code from public.locations l
  where l.id in (select b.location_id from public.stocktake_book b
                 where b.stocktake_id = any (p_ids) and b.location_id is not null)
  order by l.id;
$$;

revoke all on function public.count_activity(timestamptz) from public, anon;
revoke all on function public.stocktake_shelf_tally(uuid) from public, anon;
revoke all on function public.book_shelf_codes(uuid[]) from public, anon;
grant execute on function public.count_activity(timestamptz) to authenticated;
grant execute on function public.stocktake_shelf_tally(uuid) to authenticated;
grant execute on function public.book_shelf_codes(uuid[]) to authenticated;

-- 6 ------------------------------------------------------------------------
-- No invoice has been issued yet, so no number changes for anyone.
alter table public.invoices
  alter column number set expression as ('SUB-' || year || '-' || lpad(seq::text, 4, '0'));
