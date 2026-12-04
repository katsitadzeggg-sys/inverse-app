-- Which warehouses (sites) a counter may count in (Giorgi, 04.12). Empty =
-- every warehouse of the company, as before. Only a manager may change it.

alter table public.user_profiles add column if not exists sites uuid[] not null default '{}';

-- The guard: sites join role / modules / rights as manager-only fields.
create or replace function public.guard_profile_update()
 returns trigger
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
declare
  r text := coalesce(public.auth_role()::text, '');
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.id is distinct from old.id or new.company_id is distinct from old.company_id then
    raise exception 'not allowed';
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
$function$;

-- Counting: the module, the warehouse (when the counter has a list), and the
-- stocktake's own assignment.
create or replace function public.can_count_in(p_stocktake uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select public.auth_role() in ('owner', 'admin')
      or (
        exists (
          select 1 from public.stocktakes s, public.user_profiles p
           where s.id = p_stocktake and p.id = auth.uid() and p.disabled_at is null
             and s.company_id = p.company_id
             and s.kind = any (p.modules)
             and (cardinality(p.sites) = 0
                  or exists (select 1 from public.sites si
                              where si.id = any (p.sites)
                                and si.company_id = s.company_id
                                and si.name = s.branch))
        )
        and (
          not exists (select 1 from public.stocktake_members m where m.stocktake_id = p_stocktake)
          or exists (select 1 from public.stocktake_members m where m.stocktake_id = p_stocktake and m.user_id = auth.uid())
        )
      );
$function$;
