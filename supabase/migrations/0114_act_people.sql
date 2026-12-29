-- 0114 — The company and the people of an act (Giorgi, 30.12): written once
-- with a button, shown in the act's text and at its signatures.
--
-- One new table, one row for a stocktake. Nothing existing is changed.
-- Tenants: a row belongs to one company; it is read only inside that company,
-- and written only by its owner or admin, for a stocktake of the same company.
-- Back: drop table public.act_people.

create table if not exists public.act_people (
  stocktake_id uuid primary key references public.stocktakes (id) on delete cascade,
  company_id uuid not null default public.auth_company_id()
    references public.companies (id) on delete cascade,
  -- The company as the act names it, e.g. with its legal form.
  org text not null default '' check (length(org) <= 160),
  -- The warehouse, the count specialist, three members of the commission.
  names text[] not null default '{}'
    check (cardinality(names) <= 5 and length(array_to_string(names, '', '')) <= 600),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
create index if not exists act_people_company on public.act_people (company_id, updated_at desc);

alter table public.act_people enable row level security;
revoke all on public.act_people from anon, authenticated;
grant select, insert, update on public.act_people to authenticated;

drop policy if exists act_people_select on public.act_people;
create policy act_people_select on public.act_people
  for select to authenticated using (company_id = (select public.auth_company_id()));

drop policy if exists act_people_insert on public.act_people;
create policy act_people_insert on public.act_people
  for insert to authenticated with check (
    company_id = (select public.auth_company_id())
    and (select public.auth_role()) = any (array['owner', 'admin']::public.user_role[])
    and exists (select 1 from public.stocktakes s
                 where s.id = stocktake_id and s.company_id = (select public.auth_company_id()))
  );

drop policy if exists act_people_update on public.act_people;
create policy act_people_update on public.act_people
  for update to authenticated
  using (
    company_id = (select public.auth_company_id())
    and (select public.auth_role()) = any (array['owner', 'admin']::public.user_role[])
  )
  with check (
    company_id = (select public.auth_company_id())
    and exists (select 1 from public.stocktakes s
                 where s.id = stocktake_id and s.company_id = (select public.auth_company_id()))
  );
