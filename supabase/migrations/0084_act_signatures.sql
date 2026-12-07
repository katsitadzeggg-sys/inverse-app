-- Digital signatures on the act (Giorgi, 07.12, part 1 item 1).
--
-- Signatures are drawn with a finger on the phone screen, each with a typed
-- full name. There are two roles: the count employee ("აღწერის თანამშრომელი")
-- and the client's representative. The drawing is kept as a small PNG data
-- URL of a few KB. Only a closed stocktake can be signed.
--
-- Nothing is locked (Giorgi: "ისე არა რო ცვლილების უფლება ჩაიკეტოს"). The
-- stocktake can still be reopened and changed. When it is reopened, its
-- signatures are voided (voided_at is set, the rows are kept as history),
-- and the act asks to be signed again after the next close.
--
-- Tenancy: every row carries company_id = auth_company_id(). Select and
-- insert are limited to the user's own company and to that company's own
-- stocktakes. There is no update or delete policy for users.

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
  voided_at timestamptz
);

-- One live signature per role; voided ones stay as history.
create unique index if not exists act_signatures_live
  on public.act_signatures (stocktake_id, role) where voided_at is null;
create index if not exists act_signatures_stocktake on public.act_signatures (stocktake_id);

alter table public.act_signatures enable row level security;

drop policy if exists act_signatures_select on public.act_signatures;
create policy act_signatures_select on public.act_signatures
  for select using (company_id = (select public.auth_company_id()));

drop policy if exists act_signatures_insert on public.act_signatures;
create policy act_signatures_insert on public.act_signatures
  for insert with check (
    company_id = (select public.auth_company_id())
    and signed_by = (select auth.uid())
    and voided_at is null
    and exists (
      select 1 from public.stocktakes s
      where s.id = stocktake_id
        and s.company_id = (select public.auth_company_id())
        and s.status = 'closed'
    )
  );

-- Reopened → the signatures given to the closed act no longer hold.
create or replace function public.act_signatures_void_on_reopen()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'closed' and new.status <> 'closed' then
    update public.act_signatures set voided_at = now()
      where stocktake_id = new.id and company_id = new.company_id and voided_at is null;
  end if;
  return new;
end $$;

revoke all on function public.act_signatures_void_on_reopen() from public, anon, authenticated;

drop trigger if exists act_signatures_void_on_reopen on public.stocktakes;
create trigger act_signatures_void_on_reopen after update of status on public.stocktakes
  for each row execute function public.act_signatures_void_on_reopen();
