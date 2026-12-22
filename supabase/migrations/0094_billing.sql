-- 0094 — Subscription and invoices (Giorgi, 22.12).
--
-- The app costs 99 ₾ a month with one user (the manager included) and 39 ₾
-- for each further counter, VAT included (inverse.ge, terms v1.1). Every
-- client company can see its own plan and its own invoices; only Inverse
-- (platform admins) turns billing on for a client, sets its price, issues
-- invoices and marks them paid. Invoice numbers run without gaps per year
-- across all clients: INV-2026-0001, INV-2026-0002, …
--
-- Tenants stay apart: every read is limited to auth_company_id() (or a
-- platform admin); nothing is written directly — only through the functions
-- below, each of which checks who calls it.

-- ---------------------------------------------------------------------------
-- company_billing — one row per billed client: price and buyer details.
-- ---------------------------------------------------------------------------
create table public.company_billing (
  company_id      uuid primary key references public.companies (id) on delete cascade,
  active          boolean not null default false,
  base_price      numeric(10, 2) not null default 99,
  per_user_price  numeric(10, 2) not null default 39,
  included_users  integer not null default 1 check (included_users >= 0),
  buyer_name      text,
  buyer_tax_id    text,
  buyer_address   text,
  buyer_email     text,
  updated_at      timestamptz not null default now()
);
alter table public.company_billing enable row level security;
alter table public.company_billing force row level security;

create policy company_billing_select on public.company_billing
  for select to authenticated
  using (
    (company_id = (select public.auth_company_id())
      and (select public.auth_role()) in ('owner', 'admin'))
    or (select public.is_platform_admin())
  );
-- No insert / update / delete policies: written only through the functions.

-- ---------------------------------------------------------------------------
-- invoices
-- ---------------------------------------------------------------------------
create table public.invoices (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies (id) on delete restrict,
  year            integer not null,
  seq             integer not null,
  number          text generated always as ('INV-' || year || '-' || lpad(seq::text, 4, '0')) stored,
  period          date not null check (period = date_trunc('month', period)::date),
  users           integer not null check (users >= 0),
  included_users  integer not null,
  base_price      numeric(10, 2) not null,
  per_user_price  numeric(10, 2) not null,
  extra_users     integer not null check (extra_users >= 0),
  total           numeric(10, 2) not null check (total >= 0),
  currency        text not null default 'GEL',
  buyer_name      text,
  buyer_tax_id    text,
  buyer_address   text,
  status          text not null default 'issued' check (status in ('issued', 'paid', 'cancelled')),
  issued_at       timestamptz not null default now(),
  issued_by       uuid references auth.users (id) on delete set null,
  due_date        date not null,
  paid_at         timestamptz,
  cancelled_at    timestamptz,
  unique (year, seq)
);
-- One live invoice per client per month; a cancelled one may be issued again.
create unique index invoices_one_per_month on public.invoices (company_id, period)
  where status <> 'cancelled';
create index invoices_company on public.invoices (company_id, period desc);

alter table public.invoices enable row level security;
alter table public.invoices force row level security;

create policy invoices_select on public.invoices
  for select to authenticated
  using (
    (company_id = (select public.auth_company_id())
      and (select public.auth_role()) in ('owner', 'admin'))
    or (select public.is_platform_admin())
  );
-- No insert / update / delete policies: written only through the functions.

-- Gap-free numbering: one counter row per year, taken under a row lock.
create table public.invoice_counters (
  year integer primary key,
  last integer not null default 0
);
alter table public.invoice_counters enable row level security;
alter table public.invoice_counters force row level security;
-- No policies: used only inside issue_invoice.

-- ---------------------------------------------------------------------------
-- Who is billed: active people of the company, viewers not counted.
-- ---------------------------------------------------------------------------
create or replace function public.billable_users(p_company uuid)
returns integer language sql stable security definer set search_path = public, pg_temp
as $$
  select count(*)::integer from public.user_profiles
  where company_id = p_company and disabled_at is null and role <> 'viewer';
$$;
revoke all on function public.billable_users(uuid) from public;

-- The calling company's plan right now (owner/admin), for the billing page.
create or replace function public.my_billing()
returns table (
  active boolean, base_price numeric, per_user_price numeric, included_users integer,
  users integer, extra_users integer, monthly_total numeric,
  buyer_name text, buyer_tax_id text, buyer_address text, buyer_email text
)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_company uuid := public.auth_company_id();
  v_users integer;
  b public.company_billing;
begin
  if v_company is null or public.auth_role() not in ('owner', 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into b from public.company_billing where company_id = v_company;
  v_users := public.billable_users(v_company);
  return query select
    coalesce(b.active, false),
    coalesce(b.base_price, 99::numeric),
    coalesce(b.per_user_price, 39::numeric),
    coalesce(b.included_users, 1),
    v_users,
    greatest(0, v_users - coalesce(b.included_users, 1)),
    coalesce(b.base_price, 99::numeric)
      + greatest(0, v_users - coalesce(b.included_users, 1)) * coalesce(b.per_user_price, 39::numeric),
    b.buyer_name, b.buyer_tax_id, b.buyer_address, b.buyer_email;
end;
$$;
revoke all on function public.my_billing() from public;
grant execute on function public.my_billing() to authenticated;

-- The client's own buyer details (name, tax id, address, email): owner/admin.
create or replace function public.set_billing_details(
  p_name text, p_tax_id text, p_address text, p_email text
)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_company uuid := public.auth_company_id();
begin
  if v_company is null or public.auth_role() not in ('owner', 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.company_billing (company_id, buyer_name, buyer_tax_id, buyer_address, buyer_email)
  values (v_company, nullif(trim(p_name), ''), nullif(trim(p_tax_id), ''),
          nullif(trim(p_address), ''), nullif(trim(p_email), ''))
  on conflict (company_id) do update set
    buyer_name = excluded.buyer_name, buyer_tax_id = excluded.buyer_tax_id,
    buyer_address = excluded.buyer_address, buyer_email = excluded.buyer_email,
    updated_at = now();
end;
$$;
revoke all on function public.set_billing_details(text, text, text, text) from public;
grant execute on function public.set_billing_details(text, text, text, text) to authenticated;

-- Inverse only: turn billing on/off for a client and set its price.
create or replace function public.platform_set_billing(
  p_company uuid, p_active boolean, p_base numeric, p_per_user numeric, p_included integer
)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_base < 0 or p_per_user < 0 or p_included < 0 then
    raise exception 'bad price' using errcode = '22023';
  end if;
  insert into public.company_billing (company_id, active, base_price, per_user_price, included_users)
  values (p_company, p_active, p_base, p_per_user, p_included)
  on conflict (company_id) do update set
    active = excluded.active, base_price = excluded.base_price,
    per_user_price = excluded.per_user_price, included_users = excluded.included_users,
    updated_at = now();
end;
$$;
revoke all on function public.platform_set_billing(uuid, boolean, numeric, numeric, integer) from public;
grant execute on function public.platform_set_billing(uuid, boolean, numeric, numeric, integer) to authenticated;

-- Inverse only: issue one client's invoice for a month (first day of month).
-- Returns the existing live invoice if that month is already issued.
create or replace function public.issue_invoice(p_company uuid, p_period date)
returns public.invoices language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_period date := date_trunc('month', p_period)::date;
  v_year integer := extract(year from v_period)::integer;
  v_seq integer;
  v_users integer;
  b public.company_billing;
  inv public.invoices;
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into inv from public.invoices
    where company_id = p_company and period = v_period and status <> 'cancelled';
  if found then return inv; end if;

  select * into b from public.company_billing where company_id = p_company;
  if not found or not b.active then
    raise exception 'billing is not on for this company' using errcode = '22023';
  end if;
  v_users := public.billable_users(p_company);

  insert into public.invoice_counters (year, last) values (v_year, 0)
    on conflict (year) do nothing;
  update public.invoice_counters set last = last + 1
    where year = v_year returning last into v_seq;

  insert into public.invoices (
    company_id, year, seq, period, users, included_users, base_price, per_user_price,
    extra_users, total, buyer_name, buyer_tax_id, buyer_address, issued_by, due_date
  ) values (
    p_company, v_year, v_seq, v_period, v_users, b.included_users, b.base_price, b.per_user_price,
    greatest(0, v_users - b.included_users),
    b.base_price + greatest(0, v_users - b.included_users) * b.per_user_price,
    b.buyer_name, b.buyer_tax_id, b.buyer_address, auth.uid(),
    (v_period + interval '9 days')::date
  ) returning * into inv;
  return inv;
end;
$$;
revoke all on function public.issue_invoice(uuid, date) from public;
grant execute on function public.issue_invoice(uuid, date) to authenticated;

-- Inverse only: mark paid or cancel (never deleted; the number stays used).
create or replace function public.set_invoice_status(p_invoice uuid, p_status text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status not in ('issued', 'paid', 'cancelled') then
    raise exception 'bad status' using errcode = '22023';
  end if;
  update public.invoices set
    status = p_status,
    paid_at = case when p_status = 'paid' then coalesce(paid_at, now()) else null end,
    cancelled_at = case when p_status = 'cancelled' then coalesce(cancelled_at, now()) else null end
  where id = p_invoice;
end;
$$;
revoke all on function public.set_invoice_status(uuid, text) from public;
grant execute on function public.set_invoice_status(uuid, text) to authenticated;

-- Inverse only: every client with its billing row and user count, for the console.
create or replace function public.platform_billing()
returns table (
  company_id uuid, name text, active boolean, base_price numeric, per_user_price numeric,
  included_users integer, users integer, monthly_total numeric, buyer_name text, buyer_tax_id text
)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select c.id, c.name, coalesce(b.active, false),
      coalesce(b.base_price, 99::numeric), coalesce(b.per_user_price, 39::numeric),
      coalesce(b.included_users, 1), public.billable_users(c.id),
      coalesce(b.base_price, 99::numeric)
        + greatest(0, public.billable_users(c.id) - coalesce(b.included_users, 1))
          * coalesce(b.per_user_price, 39::numeric),
      b.buyer_name, b.buyer_tax_id
    from public.companies c
    left join public.company_billing b on b.company_id = c.id
    order by c.name;
end;
$$;
revoke all on function public.platform_billing() from public;
grant execute on function public.platform_billing() to authenticated;

revoke all on public.company_billing, public.invoices, public.invoice_counters from anon;
