-- 0114 on an empty local database: stage_stub.sql, the migration, this file.
\set ON_ERROR_STOP on
grant select on public.stocktakes, public.user_profiles to authenticated;
insert into companies(id,name) values('00000000-0000-0000-0000-00000000000a','A'),('00000000-0000-0000-0000-00000000000b','B');
insert into user_profiles values
 ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000000a','admin'),
 ('00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-00000000000a','member'),
 ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000000b','owner');
insert into stocktakes(id,company_id) values
 ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-00000000000a'),
 ('00000000-0000-0000-0000-0000000000bb','00000000-0000-0000-0000-00000000000b');
create function pg_temp.refused(q text) returns void language plpgsql as $$
begin
  begin execute q; exception when insufficient_privilege or check_violation then return; end;
  raise exception 'was allowed: %', q;
end $$;
set role authenticated;
do $$ declare n int; begin
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false);
 insert into act_people(stocktake_id,org,names) values('00000000-0000-0000-0000-0000000000aa','A','{x,y}');
 update act_people set names='{x,z}'; get diagnostics n=row_count; assert n=1;
 -- another company's stocktake, or another company's name on the row
 perform pg_temp.refused($q$insert into act_people(stocktake_id) values('00000000-0000-0000-0000-0000000000bb')$q$);
 perform pg_temp.refused($q$insert into act_people(stocktake_id,company_id) values('00000000-0000-0000-0000-0000000000bb','00000000-0000-0000-0000-00000000000b')$q$);
 perform pg_temp.refused($q$update act_people set company_id='00000000-0000-0000-0000-00000000000b'$q$);
 perform pg_temp.refused($q$update act_people set stocktake_id='00000000-0000-0000-0000-0000000000bb'$q$);
 perform pg_temp.refused($q$update act_people set names='{1,2,3,4,5,6}'$q$);
 perform pg_temp.refused($q$delete from act_people$q$);
 -- a counter reads, but does not write
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a2',false);
 select count(*) into n from act_people; assert n=1;
 update act_people set org='q'; get diagnostics n=row_count; assert n=0;
 -- company B sees and changes nothing of A
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false);
 select count(*) into n from act_people; assert n=0;
 update act_people set org='q'; get diagnostics n=row_count; assert n=0;
 raise notice 'ALL OK';
end $$;
reset role; set role anon;
select pg_temp.refused('select * from public.act_people');
