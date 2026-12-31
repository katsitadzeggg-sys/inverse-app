-- Checks of 0118. Run on an empty local database after billing_stub.sql, 0094, 0096 and 0118:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/billing_auto.sql
begin;
create function pg_temp.act(p text) returns void language sql as $$select set_config('request.jwt.claim.sub', p, true)$$;
create function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;
create function pg_temp.ok(c boolean, what text) returns void language plpgsql as $$
begin if c is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

insert into auth.users select ('00000000-0000-0000-0000-00000000000'||n)::uuid from generate_series(1,5) n;
insert into companies values ('a0000000-0000-0000-0000-000000000000','A'),('b0000000-0000-0000-0000-000000000000','B'),
  ('c0000000-0000-0000-0000-000000000000','C');
insert into user_profiles values
 ('00000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000000','owner'),
 ('00000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000000','member'),
 ('00000000-0000-0000-0000-000000000003','b0000000-0000-0000-0000-000000000000','owner'),
 ('00000000-0000-0000-0000-000000000004','c0000000-0000-0000-0000-000000000000','owner');
insert into platform_admins values ('00000000-0000-0000-0000-000000000004');
\set key '''0123456789abcdef0123456789abcdef'''

set local role authenticated;
select pg_temp.act('00000000-0000-0000-0000-000000000001');
select pg_temp.ok(pg_temp.fails($q$select platform_set_billing_job(true,true,null)$q$), 'a client cannot switch the job on');
select pg_temp.ok(pg_temp.fails($q$select * from platform_billing_job()$q$), 'a client cannot read the job');
select pg_temp.ok(pg_temp.fails($q$select platform_set_ai_limit('a0000000-0000-0000-0000-000000000000',null)$q$), 'a client cannot lift its limit');
select pg_temp.ok(pg_temp.fails($q$select issue_invoice_for('a0000000-0000-0000-0000-000000000000',current_date,null)$q$), 'the inner issue is closed');
select pg_temp.ok(pg_temp.fails($q$select server_key_ok('x')$q$), 'the key check is closed');
select pg_temp.ok(pg_temp.fails($q$select * from billing_job$q$), 'the job row is closed');
select set_billing_details('A','123456789','addr','a@example.com');
select pg_temp.act('00000000-0000-0000-0000-000000000003');
select set_billing_details('B','987654321','addr','b@example.com');

select pg_temp.act('00000000-0000-0000-0000-000000000004');
select platform_set_billing('a0000000-0000-0000-0000-000000000000',true,99,39,1);
select platform_set_billing('b0000000-0000-0000-0000-000000000000',true,99,39,1);
select platform_set_billing('c0000000-0000-0000-0000-000000000000',true,99,39,1);
select platform_set_billing_job(true,true,encode(sha256(convert_to(:key,'UTF8')),'hex'));
reset role;
-- A since before this month, B only from today (unless today is the first), C without buyer details.
update company_billing set active_since = date_trunc('month', now() at time zone 'Asia/Tbilisi')::date - 1 where company_id::text like 'a%';
update company_billing set active_since = date_trunc('month', now() at time zone 'Asia/Tbilisi')::date + 1 where company_id::text like 'b%';
update company_billing set active_since = date '2020-01-01' where company_id::text like 'c%';

set local role anon;
select pg_temp.act('');
select pg_temp.ok(pg_temp.fails($q$select billing_job_issue('wrong key wrong key wrong key')$q$), 'a wrong key is refused');
select pg_temp.ok(pg_temp.fails($q$select * from billing_job_mail(null)$q$), 'no key is refused');
select pg_temp.ok(pg_temp.fails($q$select payment_result('wrong key wrong key wrong key','o','completed','x',1,'GEL')$q$), 'payment without the key is refused');
select pg_temp.ok(billing_job_issue(:key) = 1, 'one invoice: A only');
select pg_temp.ok(billing_job_issue(:key) = 0, 'not issued twice');
select pg_temp.ok((select count(*)=1 and min(email)='a@example.com' and min(invoice->>'total')='138.00' from billing_job_mail(:key)), 'one mail, 99 + 39');
select pg_temp.ok((select count(*)=0 from billing_job_mail(:key)), 'a taken mail is not taken again');
reset role;
select id as inv from invoices \gset
set local role anon;
select billing_job_mailed(:key, :'inv', 'a@example.com');

set local role authenticated;
select pg_temp.act('00000000-0000-0000-0000-000000000003');
select pg_temp.ok((select count(*)=0 from invoices), 'B does not see A''s invoice');
select pg_temp.ok(pg_temp.fails(format('select payment_started(%L,%L,%L)', :key, :'inv', 'o1')), 'B cannot start a payment for A''s invoice');
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.ok(pg_temp.fails(format('select payment_started(%L,%L,%L)', :key, :'inv', 'o1')), 'a counter cannot pay');
select pg_temp.act('00000000-0000-0000-0000-000000000001');
select pg_temp.ok(pg_temp.fails(format('select payment_started(%L,%L,%L)', 'not the key not the key 1234', :'inv', 'o1')), 'not without the server');
select payment_started(:key, :'inv', 'o1');
select payment_started(:key, :'inv', 'o2');
select pg_temp.ok(pg_temp.fails($q$insert into invoice_payments(company_id,invoice_id,order_id,amount) select company_id,invoice_id,'z',1 from invoice_payments limit 1$q$), 'no direct write');
with u as (update invoice_payments set status='completed' returning 1) select pg_temp.ok((select count(*)=0 from u), 'no direct change');
with u as (update invoices set status='paid' returning 1) select pg_temp.ok((select count(*)=0 from u), 'an invoice cannot be marked paid by the client');
select pg_temp.act('00000000-0000-0000-0000-000000000003');
select pg_temp.ok((select count(*)=0 from invoice_payments), 'B does not see A''s payments');

set local role anon;
select pg_temp.act('');
select pg_temp.ok((select count(*)=2 from payments_open(:key)), 'two orders wait for the bank');
select pg_temp.ok(payment_result(:key,'nope','completed',:'inv',138,'GEL')='unknown', 'an unknown order changes nothing');
select pg_temp.ok(payment_result(:key,'o1','completed',:'inv',1,'GEL')='mismatch', 'a smaller sum does not pay');
reset role;
select pg_temp.ok((select status='issued' from invoices), 'still unpaid');
set local role anon;
select pg_temp.ok(payment_result(:key,'o2','processing',:'inv',0,'GEL')='created', 'still in progress');
select pg_temp.ok(payment_result(:key,'o2','completed',:'inv',138,'GEL')='completed', 'the whole sum pays');
reset role;
select pg_temp.ok((select status='paid' and mailed_to='a@example.com' from invoices), 'paid, and the mail is marked');
-- A cancelled month is not issued again by itself.
update invoices set status='cancelled';
set local role anon;
select pg_temp.ok(billing_job_issue(:key)=0, 'a cancelled month is left to a person');
reset role;
insert into shelf_ai_checks(company_id) values ('a0000000-0000-0000-0000-000000000000');
insert into ai_usage(company_id,kind) values ('a0000000-0000-0000-0000-000000000000','identify'),('a0000000-0000-0000-0000-000000000000','assistant'),('b0000000-0000-0000-0000-000000000000','identify');
insert into shelf_ai_checks(company_id,created_at) values ('a0000000-0000-0000-0000-000000000000', now()-interval '40 days');
set local role authenticated;
select pg_temp.act('00000000-0000-0000-0000-000000000002');
select pg_temp.ok((select used=2 and monthly_limit=100 from ai_quota()), 'A: 2 of 100 this month, only its own');
set local role anon;
select pg_temp.ok(pg_temp.fails('select * from ai_quota()'), 'anon has no quota');
rollback;
