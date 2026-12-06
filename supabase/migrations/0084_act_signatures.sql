-- Digital signatures on the act (Giorgi, 07.12, part 1 item 1).
--
-- Two signatures per stocktake, drawn with a finger on the phone screen:
-- the count employee ("აღწერის თანამშრომელი") and the client's
-- representative, each with a typed full name. The drawing is kept as a
-- small PNG data URL (a few KB). Only a closed stocktake can be signed.
-- Once both have signed the act is locked: the stocktake can no longer be
-- reopened, so nothing in it changes (a closed stocktake already refuses
-- counts and book uploads). Signatures are never edited or deleted.
--
-- Tenancy: every row carries company_id = auth_company_id(); select and
-- insert are limited to the user's own company and to its own stocktakes.

create table if not exists public.act_signatures (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null default public.auth_company_id()
    references public.companies (id) on delete cascade,
  stocktake_id uuid not null references public.stocktakes (id) on delete cascade,
  role text not null check (role in ('counter', 'client')),
  full_name text not null check (length(trim(full_name)) between 3 and 120),
  -- data:image/png;base64,… — capped so a page cannot store a large file here.
  image text not null check (image like 'data:image/png;base64,%' and length(image) < 400000),
  signed_by uuid not null default auth.uid(),
  signed_at timestamptz not null default now(),
  unique (stocktake_id, role)
);

create index if not exists act_signatures_stocktake on public.act_signatures (stocktake_id);

alter table public.stocktakes add column if not exists act_locked_at timestamptz;

alter table public.act_signatures enable row level security;

drop policy if exists act_signatures_select on public.act_signatures;
create policy act_signatures_select on public.act_signatures
  for select using (company_id = (select public.auth_company_id()));

drop policy if exists act_signatures_insert on public.act_signatures;
create policy act_signatures_insert on public.act_signatures
  for insert with check (
    company_id = (select public.auth_company_id())
    and signed_by = (select auth.uid())
    and exists (
      select 1 from public.stocktakes s
      where s.id = stocktake_id
        and s.company_id = (select public.auth_company_id())
        and s.status = 'closed'
        and s.act_locked_at is null
    )
  );
-- No update or delete policy: a signature stays as it was given.

-- Both signed → lock the act.
create or replace function public.act_signatures_lock()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(distinct role) from public.act_signatures
      where stocktake_id = new.stocktake_id) = 2 then
    update public.stocktakes set act_locked_at = now()
      where id = new.stocktake_id and act_locked_at is null
        and company_id = new.company_id;
  end if;
  return new;
end $$;

drop trigger if exists act_signatures_lock on public.act_signatures;
create trigger act_signatures_lock after insert on public.act_signatures
  for each row execute function public.act_signatures_lock();

-- A locked act: the stocktake stays closed and the lock stays.
create or replace function public.stocktakes_keep_signed()
returns trigger language plpgsql as $$
begin
  if old.act_locked_at is not null then
    if new.status <> 'closed' then
      raise exception 'act is signed';
    end if;
    new.act_locked_at := old.act_locked_at;
  end if;
  return new;
end $$;

drop trigger if exists stocktakes_keep_signed on public.stocktakes;
create trigger stocktakes_keep_signed before update on public.stocktakes
  for each row execute function public.stocktakes_keep_signed();
