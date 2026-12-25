-- Tests of 0109 (invented data): run after supabase/tests/property_stub.sql and the migration, on an empty local Postgres.
\set ON_ERROR_STOP 1
insert into auth.users values('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c');
insert into companies(id,name,property_on) values('10000000-0000-0000-0000-000000000000','A',true),('20000000-0000-0000-0000-000000000000','B',true);
insert into user_profiles values('00000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-000000000000','owner'),('00000000-0000-0000-0000-00000000000b','20000000-0000-0000-0000-000000000000','owner'),('00000000-0000-0000-0000-00000000000c','10000000-0000-0000-0000-000000000000','member');
insert into stocktakes values('30000000-0000-0000-0000-000000000000','10000000-0000-0000-0000-000000000000','assets','T-1');
insert into locations values('40000000-0000-0000-0000-000000000000','10000000-0000-0000-0000-000000000000','101');
insert into asset_checks(company_id,stocktake_id,location_id,inv_no,name,condition,group_name) values('10000000-0000-0000-0000-000000000000','30000000-0000-0000-0000-000000000000','40000000-0000-0000-0000-000000000000','S1','Desk','good','furn');
create function chk(ok boolean, t text) returns void language plpgsql as $$begin if ok is not true then raise exception 'FAILED %',t; end if; raise notice 'ok %',t; end$$;
create function fails(q text, t text) returns void language plpgsql as $$begin execute q; raise exception 'NOFAIL'; exception when others then if sqlerrm='NOFAIL' then raise exception 'FAILED (went through) %',t; end if; raise notice 'ok refused % (%)',t,sqlerrm; end$$;
grant execute on all functions in schema public to authenticated; revoke execute on function property_own(uuid) from authenticated;
select chk(property_months('2026-01-01','2026-12-31')=12,'12m'), chk(property_months('2026-01-20','2026-12-31')=11,'late start'), chk(property_months('2026-01-10','2026-01-31')=1,'same month'), chk(property_months('2026-01-01','2026-02-10')=1,'part end');
set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000a';
insert into property_assets(company_id,inv_no,name,kind,value,start_on,life_months) values('10000000-0000-0000-0000-000000000000','A1','PC','movable',1000,'2026-01-01',36);
insert into property_assets(company_id,inv_no,name,kind,value,start_on,life_months,depreciable) values('10000000-0000-0000-0000-000000000000','L1','Land','immovable',9000,'2026-01-01',null,false);
select fails($$insert into property_assets(company_id,inv_no,name,kind) values('20000000-0000-0000-0000-000000000000','X','x','movable')$$,'insert to B');
select fails($$update property_assets set out_on=now()$$,'direct out_on');
select fails($$delete from property_assets$$,'delete');
select fails($$insert into property_events(company_id,asset_id,direction,kind,happened_on) select company_id,id,'in','grant',now() from property_assets limit 1$$,'direct event');
select property_accrue('2026-06-30');
select chk((select amount from property_accrual_lines)=166.67,'6 months of 36');
select fails($$select property_accrue('2026-06-30')$$,'twice');
update property_assets set life_months=24, value=1200 where inv_no='A1';
select property_accrue('2026-12-31');
select chk((select sum(amount) from property_accrual_lines)=166.67+round((1200-166.67)*6/18,2),'prospective change');
select fails($$select property_accrual_cancel((select id from property_accruals where period_to='2026-06-30'))$$,'cancel not latest');
select property_accrual_cancel((select id from property_accruals where period_to='2026-12-31'));
select chk((select amount from property_depreciated())=166.67,'after cancel');
select property_event_add((select id from property_assets where inv_no='A1'),'in','grant','2026-01-01',1000);
select fails($$select property_event_add((select id from property_assets where inv_no='A1'),'out','nonsense','2026-07-01')$$,'bad kind');
select fails($$select property_event_add((select id from property_assets where inv_no='A1'),'out','sale','2026-05-01',1,null,null,true)$$,'out before depreciation');
select property_event_add((select id from property_assets where inv_no='A1'),'out','sale','2026-09-30',500,'N1',null,true);
select chk((select months from property_accrual_preview('2026-12-31'))=3,'stops at exit');
select fails($$select property_lease_add((select id from property_assets where inv_no='A1'),'X','','','2026-10-01','2027-01-01',10)$$,'lease of gone');
select property_event_cancel((select id from property_events where leaves));
select chk((select out_on is null from property_assets where inv_no='A1'),'exit cancelled');
select property_lease_add((select id from property_assets where inv_no='L1'),'X','','','2026-10-01','2027-01-01',10);
select fails($$select property_lease_add((select id from property_assets where inv_no='L1'),'Y','','','2026-12-01','2027-03-01',10)$$,'double lease');
select chk(property_import_count('30000000-0000-0000-0000-000000000000')=1,'import'), chk(property_import_count('30000000-0000-0000-0000-000000000000')=0,'import again');
select chk(property_group_category('furn','furniture',120,true)=1,'group');
select chk(property_set_values('[{"inv_no":"S1","value":50,"start_on":"2026-01-01"},{"inv_no":"ZZ","value":1}]')=array['ZZ'],'values');
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000b';
select chk((select count(*) from property_assets)+(select count(*) from property_events)+(select count(*) from property_leases)+(select count(*) from property_accruals)+(select count(*) from property_accrual_lines)=0,'B sees nothing'), chk((select count(*) from property_depreciated())+(select count(*) from property_accrual_preview('2027-01-01'))=0,'B functions empty');
select fails($$select property_import_count('30000000-0000-0000-0000-000000000000')$$,'B import of A');
select chk(property_set_values('[{"inv_no":"S1","value":1}]')=array['S1'],'B cannot set A');
reset role; select id a1 from property_assets where inv_no='A1' \gset
select id e1 from property_events limit 1 \gset
select id l1 from property_leases limit 1 \gset
select id c1 from property_accruals where cancelled_at is null limit 1 \gset
set role authenticated;
select fails(format('select property_event_add(%L,''in'',''grant'',''2026-01-01'')',:'a1'),'B event on A'), fails(format('select property_event_cancel(%L)',:'e1'),'B cancels A event'), fails(format('select property_lease_end(%L)',:'l1'),'B ends A lease'), fails(format('select property_accrual_cancel(%L)',:'c1'),'B cancels A accrual');
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000c';
select chk((select count(*) from property_assets)=0,'counter sees nothing'); select fails($$select property_accrue('2027-01-01')$$,'counter accrues');
set role anon;
do $$ begin perform 1 from property_assets; raise exception 'FAILED anon read'; exception when insufficient_privilege then raise notice 'ok anon'; end $$;
