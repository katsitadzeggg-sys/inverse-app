-- 0120 on an empty local database: billing_stub.sql, this stub, 0120, the checks.
create function public.auth_can_write() returns boolean language sql stable security definer as $$select coalesce(public.auth_role()::text in ('owner','admin','member'), false)$$;
create table public.products(id uuid primary key, company_id uuid);
create table public.stocktake_entries(company_id uuid, product_id uuid, photo_path text, more_photos text[]);
create table public.stocktake_second_entries(company_id uuid, product_id uuid, photo_path text);
create table public.putaways(company_id uuid, product_id uuid, photo_path text, voided_at timestamptz);
\ir ../migrations/0120_product_photos.sql
insert into auth.users select ('00000000-0000-0000-0000-00000000000'||i)::uuid from generate_series(1,4) i;
insert into companies(id,name) values ('aaaaaaaa-0000-0000-0000-000000000000','A'),('bbbbbbbb-0000-0000-0000-000000000000','B');
insert into user_profiles values
 ('00000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000000','admin'),
 ('00000000-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000000','member'),
 ('00000000-0000-0000-0000-000000000003','bbbbbbbb-0000-0000-0000-000000000000','admin'),
 ('00000000-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-000000000000','viewer');
insert into products values ('a1111111-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000'),('b1111111-0000-0000-0000-000000000000','bbbbbbbb-0000-0000-0000-000000000000');
insert into stocktake_entries values ('aaaaaaaa-0000-0000-0000-000000000000','a1111111-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000/1.jpg',array['aaaaaaaa-0000-0000-0000-000000000000/2.jpg']);
alter table stocktake_entries enable row level security; create policy s on stocktake_entries for select using (company_id=auth_company_id());
alter table products enable row level security; create policy s on products for select using (company_id=auth_company_id());

create function pg_temp.fails(q text) returns boolean language plpgsql as $$begin execute q; return false; exception when others then return true; end$$;
create function pg_temp.ok(what text, b boolean) returns void language plpgsql as $$begin if b is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end$$;
\set A '''aaaaaaaa-0000-0000-0000-000000000000'''
\set P '''a1111111-0000-0000-0000-000000000000'''
set role authenticated;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select pg_temp.ok('counter sees 2 photos', product_photo_count(:P)=2);
insert into product_photos(company_id,product_id,path) values (:A,:P,'aaaaaaaa-0000-0000-0000-000000000000/3.jpg');
select pg_temp.ok('counter adds a third', product_photo_count(:P)=3);
select pg_temp.ok('counter cannot add a bad mark', pg_temp.fails($q$insert into product_photos(company_id,product_id,path,bad) values ('aaaaaaaa-0000-0000-0000-000000000000','a1111111-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000/1.jpg',true)$q$));
update product_photos set bad=true;
select pg_temp.ok('counter cannot mark', not exists(select 1 from product_photos where bad));
select pg_temp.ok('no photo from another folder', pg_temp.fails($q$insert into product_photos(company_id,product_id,path) values ('aaaaaaaa-0000-0000-0000-000000000000','a1111111-0000-0000-0000-000000000000','bbbbbbbb-0000-0000-0000-000000000000/1.jpg')$q$));
select pg_temp.ok('no product of another company', pg_temp.fails($q$insert into product_photos(company_id,product_id,path) values ('aaaaaaaa-0000-0000-0000-000000000000','b1111111-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000/9.jpg')$q$));
select pg_temp.ok('nothing is deleted', pg_temp.fails('delete from product_photos'));
select pg_temp.ok('path is not rewritten', pg_temp.fails($q$update product_photos set path='x'$q$));
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000004';
select pg_temp.ok('viewer cannot add', pg_temp.fails($q$insert into product_photos(company_id,product_id,path) values ('aaaaaaaa-0000-0000-0000-000000000000','a1111111-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000/8.jpg')$q$));
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
select pg_temp.ok('other company sees none', (select count(*) from product_photos)=0 and product_photo_count(:P)=0);
select pg_temp.ok('other company cannot write here', pg_temp.fails($q$insert into product_photos(company_id,product_id,path) values ('aaaaaaaa-0000-0000-0000-000000000000','a1111111-0000-0000-0000-000000000000','aaaaaaaa-0000-0000-0000-000000000000/7.jpg')$q$));
update product_photos set bad=true;
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
select pg_temp.ok('nor mark', not exists(select 1 from product_photos where bad));
insert into product_photos(company_id,product_id,path,bad) values (:A,:P,'aaaaaaaa-0000-0000-0000-000000000000/1.jpg',true) on conflict (product_id,path) do update set bad=excluded.bad;
select pg_temp.ok('manager marks one bad', product_photo_count(:P)=2);
insert into product_photos(company_id,product_id,path,bad) values (:A,:P,'aaaaaaaa-0000-0000-0000-000000000000/1.jpg',false) on conflict (product_id,path) do update set bad=excluded.bad;
select pg_temp.ok('and takes it back', product_photo_count(:P)=3);
reset role; set role anon;
select pg_temp.ok('anon reads nothing', pg_temp.fails('select 1 from product_photos'));
select pg_temp.ok('anon counts nothing', pg_temp.fails($q$select product_photo_count('a1111111-0000-0000-0000-000000000000')$q$));
