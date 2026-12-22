-- 📊 Shelf fill (Giorgi, 23.12): how full a shelf is, 0–100 %, so the receiver
-- sees free room and the 3D map colours shelves (green room, yellow little,
-- red full).
--
-- One line per reading: at putaway the app estimates it from the shelf photo
-- (source 'photo'), or the receiver taps it (source 'manual'). The latest line
-- per shelf is the shelf's fill. Readings are never changed or deleted.
--
-- Per company (RLS on auth_company_id()): everyone in the company reads;
-- anyone who may write (not a viewer) adds readings as themselves.
-- It never touches a stocktake's book (ნაშთი) or counts.

create table if not exists public.shelf_fill (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  site_id uuid not null references public.sites (id) on delete cascade,
  shelf text not null check (length(btrim(shelf)) between 1 and 40),
  location_id uuid references public.locations (id) on delete set null,
  fill_pct smallint not null check (fill_pct between 0 and 100),
  source text not null check (source in ('photo', 'manual')),
  putaway_id uuid references public.putaways (id) on delete set null,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists shelf_fill_latest
  on public.shelf_fill (company_id, site_id, shelf, created_at desc);

-- The site, shelf and putaway must be this company's own.
create or replace function public.shelf_fill_same_company()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.sites s where s.id = new.site_id and s.company_id = new.company_id
  ) then
    raise exception 'shelf_fill: site of another company';
  end if;
  if new.location_id is not null and not exists (
    select 1 from public.locations l where l.id = new.location_id and l.company_id = new.company_id
  ) then
    raise exception 'shelf_fill: shelf of another company';
  end if;
  if new.putaway_id is not null and not exists (
    select 1 from public.putaways p where p.id = new.putaway_id and p.company_id = new.company_id
  ) then
    raise exception 'shelf_fill: putaway of another company';
  end if;
  return new;
end;
$$;

drop trigger if exists shelf_fill_same_company on public.shelf_fill;
create trigger shelf_fill_same_company
  before insert on public.shelf_fill
  for each row execute function public.shelf_fill_same_company();

alter table public.shelf_fill enable row level security;
alter table public.shelf_fill force row level security;

create policy shelf_fill_select on public.shelf_fill
  for select to authenticated
  using (company_id = (select public.auth_company_id()));

create policy shelf_fill_insert on public.shelf_fill
  for insert to authenticated
  with check (
    company_id = (select public.auth_company_id())
    and (select public.auth_can_write())
    and created_by = (select auth.uid())
  );

-- No update or delete policy: a reading stays as it was taken.
