-- 📥 Putaway (Giorgi, 19.12): goods that arrive at a warehouse are put on a
-- shelf, and the app records what, how many, which expiry, on which shelf,
-- with a photo, by whom and when.
--
-- A module of its own: it never changes a stocktake's book (ნაშთი) or its
-- counts. The stocktake screens may only read it, as a hint ("10 put on this
-- shelf on 22.12") beside a difference.
--
-- Nothing is deleted: a wrong line is cancelled (voided_at / voided_by) and
-- stays in the history.
--
-- Per company (RLS on auth_company_id()): everyone in the company reads;
-- anyone who may write (not a viewer) adds lines as themselves; a line is
-- cancelled by the person who added it or by an owner/admin.

create table if not exists public.putaways (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  site_id uuid references public.sites (id) on delete set null,
  site_name text not null check (length(btrim(site_name)) between 1 and 120),
  product_id uuid references public.products (id) on delete set null,
  barcode text not null check (length(btrim(barcode)) between 1 and 64),
  product_name text check (product_name is null or length(product_name) <= 300),
  qty numeric(14, 3) not null check (qty > 0),
  expiry date,
  location_id uuid references public.locations (id) on delete set null,
  shelf text not null check (length(btrim(shelf)) between 1 and 40),
  photo_path text check (photo_path is null or length(photo_path) <= 300),
  note text check (note is null or length(note) <= 500),
  created_by uuid not null default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references auth.users (id) on delete set null
);

create index if not exists putaways_company_time on public.putaways (company_id, created_at desc);
create index if not exists putaways_company_shelf on public.putaways (company_id, shelf, product_id);

-- The site, product and shelf must be this company's own.
create or replace function public.putaways_same_company()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.site_id is not null and not exists (
    select 1 from public.sites s where s.id = new.site_id and s.company_id = new.company_id
  ) then
    raise exception 'putaway: site of another company';
  end if;
  if new.product_id is not null and not exists (
    select 1 from public.products p where p.id = new.product_id and p.company_id = new.company_id
  ) then
    raise exception 'putaway: product of another company';
  end if;
  if new.location_id is not null and not exists (
    select 1 from public.locations l where l.id = new.location_id and l.company_id = new.company_id
  ) then
    raise exception 'putaway: shelf of another company';
  end if;
  -- Only the cancel fields may change on an existing line.
  if tg_op = 'UPDATE' and (
    new.company_id, new.site_id, new.site_name, new.product_id, new.barcode, new.product_name,
    new.qty, new.expiry, new.location_id, new.shelf, new.photo_path, new.note,
    new.created_by, new.created_at
  ) is distinct from (
    old.company_id, old.site_id, old.site_name, old.product_id, old.barcode, old.product_name,
    old.qty, old.expiry, old.location_id, old.shelf, old.photo_path, old.note,
    old.created_by, old.created_at
  ) then
    raise exception 'putaway: a saved line is not changed, only cancelled';
  end if;
  return new;
end;
$$;

drop trigger if exists putaways_same_company on public.putaways;
create trigger putaways_same_company
  before insert or update on public.putaways
  for each row execute function public.putaways_same_company();

alter table public.putaways enable row level security;
alter table public.putaways force row level security;

create policy putaways_select on public.putaways
  for select to authenticated
  using (company_id = (select public.auth_company_id()));

create policy putaways_insert on public.putaways
  for insert to authenticated
  with check (
    company_id = (select public.auth_company_id())
    and (select public.auth_can_write())
    and created_by = (select auth.uid())
    and voided_at is null
  );

create policy putaways_cancel on public.putaways
  for update to authenticated
  using (
    company_id = (select public.auth_company_id())
    and (
      created_by = (select auth.uid())
      or coalesce((select public.auth_role())::text, '') in ('owner', 'admin')
    )
  )
  with check (company_id = (select public.auth_company_id()));

-- No delete policy: lines are cancelled, never deleted.
grant select, insert, update on public.putaways to authenticated;
grant all on public.putaways to service_role;
