-- 0118 — Invoices by themselves, sent by mail, paid by card; a monthly limit on
-- photo recognition (Giorgi, 31.12). Prepared, applied only after his "კი".
--
-- What it changes:
--  1. company_billing: since when billing is on; the month's recognition limit.
--  2. billing_job: one row with the two switches (issue / mail) and the hash of
--     the server's key. The nightly job has no signed-in user, so it proves
--     itself with that key (CRON_SECRET, known to the server only).
--  3. invoices: when and where they were mailed.
--  4. invoice_payments: card payments through the bank. No card data here.
--  5. ai_quota(): how much of the month's limit the caller's company has used.
--
-- Tenants stay apart: reads by auth_company_id() (or a platform admin); writes
-- only through the functions, each checking the caller or the key.

-- 1 ---------------------------------------------------------------------------
alter table public.company_billing
  add column active_since date,
  add column ai_monthly_limit integer default 100 check (ai_monthly_limit >= 0);
update public.company_billing set active_since = current_date where active;
-- Companies already here keep recognition without a limit; new ones get 100 a month.
update public.company_billing set ai_monthly_limit = null;
insert into public.company_billing (company_id, ai_monthly_limit)
  select id, null from public.companies on conflict (company_id) do nothing;

create or replace function public.billing_active_since()
returns trigger language plpgsql set search_path = public, pg_temp
as $$
begin
  if new.active and (tg_op = 'INSERT' or not old.active) then
    new.active_since := (now() at time zone 'Asia/Tbilisi')::date;
  elsif not new.active then
    new.active_since := null;
  end if;
  return new;
end;
$$;
revoke all on function public.billing_active_since() from public, anon, authenticated;
create trigger company_billing_active_since before insert or update on public.company_billing
  for each row execute function public.billing_active_since();

create function public.platform_set_ai_limit(p_company uuid, p_limit integer)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.company_billing (company_id, ai_monthly_limit) values (p_company, p_limit)
  on conflict (company_id) do update set ai_monthly_limit = excluded.ai_monthly_limit, updated_at = now();
end;
$$;
revoke all on function public.platform_set_ai_limit(uuid, integer) from public, anon;
grant execute on function public.platform_set_ai_limit(uuid, integer) to authenticated;

-- 2 ---------------------------------------------------------------------------
create table public.billing_job (
  id           boolean primary key default true check (id),
  auto_issue   boolean not null default false,
  auto_mail    boolean not null default false,
  key_hash     text,
  last_run_at  timestamptz,
  last_issued  integer
);
insert into public.billing_job default values;
alter table public.billing_job enable row level security;
alter table public.billing_job force row level security;
revoke all on public.billing_job from anon, authenticated;
-- No policies: read and written only through the functions below.

-- The server's key: true only for the one whose hash was stored by an admin.
create function public.server_key_ok(p_key text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select length(coalesce(p_key, '')) >= 24 and exists (
    select 1 from public.billing_job
    where key_hash is not null
      and key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex'));
$$;
revoke all on function public.server_key_ok(text) from public, anon, authenticated;

create function public.platform_billing_job()
returns table (auto_issue boolean, auto_mail boolean, key_hash text, last_run_at timestamptz, last_issued integer)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query select j.auto_issue, j.auto_mail, j.key_hash, j.last_run_at, j.last_issued
    from public.billing_job j;
end;
$$;
revoke all on function public.platform_billing_job() from public, anon;
grant execute on function public.platform_billing_job() to authenticated;

create function public.platform_set_billing_job(p_issue boolean, p_mail boolean, p_key_hash text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_key_hash is not null and p_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'bad key hash' using errcode = '22023';
  end if;
  update public.billing_job set auto_issue = p_issue, auto_mail = p_mail,
    key_hash = coalesce(p_key_hash, key_hash) where id;
end;
$$;
revoke all on function public.platform_set_billing_job(boolean, boolean, text) from public, anon;
grant execute on function public.platform_set_billing_job(boolean, boolean, text) to authenticated;

-- 3 ---------------------------------------------------------------------------
alter table public.invoices
  add column mailed_at timestamptz,
  add column mailed_to text,
  add column mail_claimed_at timestamptz,
  add column mail_attempts integer not null default 0;

-- The body of issue_invoice (0094) without the question of who asks.
create function public.issue_invoice_for(p_company uuid, p_period date, p_by uuid)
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
  -- Two at once for one client: the second waits here and finds the first's invoice.
  select * into b from public.company_billing where company_id = p_company for update;
  if not found or not b.active then
    raise exception 'billing is not on for this company' using errcode = '22023';
  end if;
  select * into inv from public.invoices
    where company_id = p_company and period = v_period and status <> 'cancelled';
  if found then return inv; end if;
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
    b.buyer_name, b.buyer_tax_id, b.buyer_address, p_by,
    (v_period + interval '9 days')::date
  ) returning * into inv;
  return inv;
end;
$$;
revoke all on function public.issue_invoice_for(uuid, date, uuid) from public, anon, authenticated;

create or replace function public.issue_invoice(p_company uuid, p_period date)
returns public.invoices language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return public.issue_invoice_for(p_company, p_period, auth.uid());
end;
$$;

-- Every night: this month's invoice for each client whose billing was on when
-- the month began and whose buyer details are filled in. A month that already
-- has an invoice, a cancelled one too, is left to a person.
create function public.billing_job_issue(p_key text)
returns integer language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_period date := date_trunc('month', now() at time zone 'Asia/Tbilisi')::date;
  v_company uuid;
  n integer := 0;
begin
  if not public.server_key_ok(p_key) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if (select auto_issue from public.billing_job) then
    for v_company in
      select b.company_id from public.company_billing b
      where b.active and b.active_since <= v_period
        and b.buyer_name is not null and b.buyer_tax_id is not null
        and not exists (select 1 from public.invoices i
                        where i.company_id = b.company_id and i.period = v_period)
      order by b.company_id
    loop
      perform public.issue_invoice_for(v_company, v_period, null);
      n := n + 1;
    end loop;
  end if;
  update public.billing_job set last_run_at = now(), last_issued = n where id;
  return n;
end;
$$;

-- Unpaid invoices of this month not mailed yet, up to three tries each. Taking
-- them marks them, so two runs at once do not send one invoice twice.
create function public.billing_job_mail(p_key text)
returns table (invoice jsonb, email text)
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.server_key_ok(p_key) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not (select auto_mail from public.billing_job) then return; end if;
  return query
    with due as (
      select i.id from public.invoices i
        join public.company_billing b on b.company_id = i.company_id
       where i.status = 'issued' and i.mailed_at is null and i.mail_attempts < 3
         and (i.mail_claimed_at is null or i.mail_claimed_at < now() - interval '1 hour')
         and i.period = date_trunc('month', now() at time zone 'Asia/Tbilisi')::date
         and b.buyer_email is not null
       order by i.issued_at limit 20 for update of i skip locked
    ), took as (
      update public.invoices i set mail_claimed_at = now(), mail_attempts = i.mail_attempts + 1
        from due where i.id = due.id returning i.*
    )
    select to_jsonb(t), b.buyer_email from took t
      join public.company_billing b on b.company_id = t.company_id;
end;
$$;

create function public.billing_job_mailed(p_key text, p_invoice uuid, p_to text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.server_key_ok(p_key) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.invoices set mailed_at = now(), mailed_to = p_to where id = p_invoice;
end;
$$;

-- The same mark when Inverse sends one by the button.
create function public.platform_invoice_mailed(p_invoice uuid, p_to text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.invoices set mailed_at = now(), mailed_to = p_to where id = p_invoice;
end;
$$;
revoke all on function public.platform_invoice_mailed(uuid, text) from public, anon;
grant execute on function public.platform_invoice_mailed(uuid, text) to authenticated;

-- 4 ---------------------------------------------------------------------------
create table public.invoice_payments (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies (id) on delete restrict,
  invoice_id  uuid not null references public.invoices (id) on delete restrict,
  order_id    text not null unique,
  amount      numeric(10, 2) not null,
  status      text not null default 'created'
              check (status in ('created', 'completed', 'rejected', 'refunded', 'mismatch')),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index invoice_payments_invoice on public.invoice_payments (invoice_id, created_at desc);
create index invoice_payments_company on public.invoice_payments (company_id);
alter table public.invoice_payments enable row level security;
alter table public.invoice_payments force row level security;
revoke all on public.invoice_payments from anon;
create policy invoice_payments_select on public.invoice_payments
  for select to authenticated
  using (
    (company_id = (select public.auth_company_id())
      and (select public.auth_role()) in ('owner', 'admin'))
    or (select public.is_platform_admin())
  );
-- No insert / update / delete policies: written only through the functions.

-- The client opened the bank's page for its own unpaid invoice. The server's
-- key is needed too: only the server knows the order the bank really made.
create function public.payment_started(p_key text, p_invoice uuid, p_order text)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
declare inv public.invoices;
begin
  if not public.server_key_ok(p_key) or auth.uid() is null
     or coalesce(public.auth_role()::text, '') not in ('owner', 'admin') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into inv from public.invoices
    where id = p_invoice and company_id = public.auth_company_id() and status = 'issued';
  if not found then raise exception 'no unpaid invoice' using errcode = '22023'; end if;
  insert into public.invoice_payments (company_id, invoice_id, order_id, amount, created_by)
  values (inv.company_id, inv.id, p_order, inv.total, auth.uid());
end;
$$;

-- What the bank answered about an order. The invoice becomes paid only when
-- the order is ours, for this invoice, in GEL and for the whole sum.
create function public.payment_result(
  p_key text, p_order text, p_status text, p_invoice text, p_amount numeric, p_currency text
)
returns text language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  p public.invoice_payments;
  v_status text;
begin
  if not public.server_key_ok(p_key) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into p from public.invoice_payments where order_id = p_order for update;
  if not found then return 'unknown'; end if;
  v_status := case
    when p_status = 'completed' then
      case when p_invoice = p.invoice_id::text and p_currency = 'GEL' and p_amount = p.amount
           then 'completed' else 'mismatch' end
    when p_status = 'rejected' then 'rejected'
    when p_status in ('refunded', 'refunded_partially') then 'refunded'
    else p.status end;
  update public.invoice_payments set status = v_status, updated_at = now() where id = p.id;
  if v_status = 'completed' then
    update public.invoices set status = 'paid', paid_at = coalesce(paid_at, now())
      where id = p.invoice_id and status = 'issued';
  end if;
  return v_status;
end;
$$;

-- Orders the bank has not answered about: asked again by the nightly job.
create function public.payments_open(p_key text)
returns setof text language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.server_key_ok(p_key) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query select order_id from public.invoice_payments
    where status = 'created' and created_at > now() - interval '7 days'
    order by created_at limit 50;
end;
$$;

revoke all on function public.billing_job_issue(text), public.billing_job_mail(text),
  public.billing_job_mailed(text, uuid, text), public.payment_started(text, uuid, text),
  public.payment_result(text, text, text, text, numeric, text), public.payments_open(text)
  from public;
-- The nightly job and the bank's callback come without a signed-in user (anon):
-- the key is what lets them in.
grant execute on function public.billing_job_issue(text), public.billing_job_mail(text),
  public.billing_job_mailed(text, uuid, text),
  public.payment_result(text, text, text, text, numeric, text), public.payments_open(text)
  to anon, authenticated;
revoke all on function public.payment_started(text, uuid, text) from anon;
grant execute on function public.payment_started(text, uuid, text) to authenticated;

-- 5 ---------------------------------------------------------------------------
-- Shelf checks and photo recognitions of the caller's company this month
-- (Tbilisi); the assistant's text answers are not counted. A null limit: none.
create function public.ai_quota()
returns table (used integer, monthly_limit integer)
language sql stable security definer set search_path = public, pg_temp
as $$
  with me as (select public.auth_company_id() c),
  m as (select date_trunc('month', now() at time zone 'Asia/Tbilisi') at time zone 'Asia/Tbilisi' t)
  select
    ((select count(*) from public.shelf_ai_checks k, me, m
       where k.company_id = me.c and k.created_at >= m.t)
     + (select count(*) from public.ai_usage u, me, m
         where u.company_id = me.c and u.kind = 'identify' and u.created_at >= m.t))::integer,
    case when b.company_id is null then 100 else b.ai_monthly_limit end
  from me left join public.company_billing b on b.company_id = me.c
  where me.c is not null;
$$;
revoke all on function public.ai_quota() from public, anon;
grant execute on function public.ai_quota() to authenticated;
create index shelf_ai_checks_company_created on public.shelf_ai_checks (company_id, created_at desc);

-- Inverse's console: each client's limit and use.
create function public.platform_ai_limits()
returns table (company_id uuid, monthly_limit integer, buyer_email text)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query select b.company_id, b.ai_monthly_limit, b.buyer_email from public.company_billing b;
end;
$$;
revoke all on function public.platform_ai_limits() from public, anon;
grant execute on function public.platform_ai_limits() to authenticated;
