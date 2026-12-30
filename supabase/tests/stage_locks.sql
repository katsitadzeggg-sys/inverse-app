-- 0113 and 0116 on an empty local database: stage_stub.sql, the migrations, this file.
\set ON_ERROR_STOP on
create function pg_temp.refused(q text, want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm not like '%'||want||'%' then raise exception 'other error for %: %', q, sqlerrm; end if;
    return;
  end;
  raise exception 'was allowed: %', q;
end $$;
do $$
declare co uuid; co2 uuid; cy uuid := gen_random_uuid(); u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
 a uuid; b uuid; l uuid; l2 uuid; m uuid; f1 uuid; r1 uuid; r2 uuid; r0 uuid; m2 uuid; f2 uuid; x record; y record; e uuid; n int; z uuid;
begin
 insert into companies(name) values('A') returning id into co; insert into companies(name) values('B') returning id into co2;
 insert into user_profiles values(u,co,'owner'),(u2,co2,'owner');
 insert into products(company_id,name) values(co,'a') returning id into a; insert into products(company_id,name) values(co,'b') returning id into b;
 insert into locations(company_id,code) values(co,'S1') returning id into l; insert into locations(company_id,code) values(co,'S2') returning id into l2;
 perform set_config('request.jwt.claim.sub',u::text,false);
 insert into stocktakes(company_id,number,cycle_id) values(co,'1',cy) returning id into m;
 insert into stocktake_book(company_id,stocktake_id,product_id,book_qty,unit_cost) values(co,m,a,10,2),(co,m,b,5,3);
 insert into stocktake_zones(company_id,stocktake_id,location_id) values(co,m,l);
 insert into stocktake_zones(company_id,stocktake_id,location_id) values(co,m,l2) returning id into z;
 insert into stocktake_entries(company_id,stocktake_id,location_id,product_id,quantity) values(co,m,l,a,7) returning id into e;
 update stocktake_entries set quantity=8 where id=e;
 update stocktake_zones set status='done' where stocktake_id=m and location_id=l;
 update stocktake_zones set status='counting' where stocktake_id=m and location_id=l;
 update stocktake_zones set status='done' where stocktake_id=m and location_id=l;
 -- Missed form made: the shelves are locked, the open one can still be closed.
 insert into stocktakes(company_id,number,cycle_id,form_kind) values(co,'2',cy,'missed') returning id into f1;
 perform pg_temp.refused(format('update stocktake_entries set quantity=9 where id=%L',e),'stage is closed');
 perform pg_temp.refused(format('delete from stocktake_entries where id=%L',e),'stage is closed');
 perform pg_temp.refused(format('insert into stocktake_entries(company_id,stocktake_id,location_id,product_id,quantity) values(%L,%L,%L,%L,1)',co,m,l,b),'stage is closed');
 perform pg_temp.refused(format('insert into stocktake_second_entries(company_id,stocktake_id,location_id,product_id,quantity) values(%L,%L,%L,%L,1)',co,m,l,b),'stage is closed');
 perform pg_temp.refused(format('update stocktake_zones set status=''counting'' where stocktake_id=%L and location_id=%L',m,l),'stage is closed');
 perform pg_temp.refused(format('insert into stocktake_second_zones(company_id,stocktake_id,location_id) values(%L,%L,%L)',co,m,l),'stage is closed');
 update stocktake_entries set photo_path='p' where id=e;
 update stocktake_zones set note='n' where stocktake_id=m;
 update stocktake_zones set status='done' where id=z;
 -- An unused form archived: unlocked again.
 update stocktakes set archived_at=now(), status='closed' where id=f1;
 update stocktake_entries set quantity=7 where id=e;
 update stocktakes set archived_at=null, status='open' where id=f1;
 insert into stocktake_entries(company_id,stocktake_id,location_id,product_id,quantity) values(co,f1,l,b,4);
 perform pg_temp.refused(format('update stocktakes set archived_at=now(), status=''closed'' where id=%L',f1),'archived with its count');
 update stocktakes set status='closed' where id=f1; update stocktakes set status='open' where id=f1;
 -- First re-check: the missed form is locked.
 insert into stocktakes(company_id,number,cycle_id,form_kind) values(co,'3',cy,'review') returning id into r1;
 insert into stocktake_book(company_id,stocktake_id,product_id,book_qty,unit_cost) values(co,r1,a,10,2),(co,r1,b,5,3);
 perform pg_temp.refused(format('update stocktake_entries set quantity=1 where stocktake_id=%L',f1),'stage is closed');
 update stocktakes set status='closed' where id=f1;
 perform pg_temp.refused(format('update stocktakes set status=''open'' where id=%L',f1),'stage is closed');
 insert into stocktake_entries(company_id,stocktake_id,location_id,product_id,quantity) values(co,r1,l,a,9),(co,r1,l,b,5);
 -- One re-check closed: nothing ends, it may be opened again.
 update stocktakes set status='closed' where id=r1;
 select * into x from stocktakes where id=m; if x.status<>'open' or x.final_at is not null then raise exception 'ended after one'; end if;
 update stocktakes set status='open' where id=r1; update stocktakes set status='closed' where id=r1;
 -- Second re-check: closed empty, it ends nothing; with a line, everything.
 insert into stocktakes(company_id,number,cycle_id,form_kind) values(co,'4',cy,'review') returning id into r2;
 insert into stocktake_book(company_id,stocktake_id,product_id,book_qty,unit_cost) values(co,r2,a,10,2);
 perform pg_temp.refused(format('update stocktakes set status=''open'' where id=%L',r1),'stage is closed');
 update stocktakes set status='closed' where id=r2;
 if (select final_at from stocktakes where id=m) is not null then raise exception 'empty one ended it'; end if;
 update stocktakes set status='open' where id=r2;
 insert into stocktake_entries(company_id,stocktake_id,location_id,product_id,quantity) values(co,r2,l,a,11);
 select * into x from stocktake_stage(r2); if not x.ends_count or x.locked or x.final or x.archive_alone then raise exception 'stage r2 %',x; end if;
 update stocktakes set status='closed', closed_at=now() where id=r2;
 if (select count(*) from stocktakes where cycle_id=cy and status='closed' and final_at is not null and closed_at is not null)<>4 then raise exception 'not ended'; end if;
 for y in select id from stocktakes where cycle_id=cy loop
  perform pg_temp.refused(format('update stocktakes set status=''open'' where id=%L',y.id),'final');
 end loop;
 update stocktakes set final_at=null where id=m; if (select final_at from stocktakes where id=m) is null then raise exception 'final taken off'; end if;
 perform pg_temp.refused(format('insert into stocktakes(company_id,number,cycle_id,form_kind) values(%L,''5'',%L,''review'')',co,cy),'final');
 -- Archive: the same figures (11 of 10, 5 of 5), and back.
 select * into x from stocktake_stats4(array[m]); if x.plus_qty<>1 or x.minus_qty<>0 or x.plus_sum<>2 then raise exception 'stats %',x; end if;
 update stocktakes set archived_at=now(), status='closed' where id=m;
 if (select count(*) from stocktakes where cycle_id=cy and archived_at is not null)<>4 then raise exception 'forms left behind'; end if;
 select * into y from stocktake_stats4(array[m]); if x is distinct from y then raise exception 'archive % %',x,y; end if;
 if (select count(*) from stocktake_family(m))<>4 or (select count(*) from stocktake_family(r1))<>4 then raise exception 'family'; end if;
 -- A new count of the same warehouse and cycle: its own forms, its own lists.
 insert into stocktakes(company_id,number,cycle_id) values(co,'6',cy) returning id into m2;
 insert into stocktake_book(company_id,stocktake_id,product_id,book_qty,unit_cost) values(co,m2,a,3,2),(co,m2,b,1,3);
 insert into stocktake_entries(company_id,stocktake_id,location_id,product_id,quantity) values(co,m2,l,a,3);
 insert into stocktakes(company_id,number,cycle_id,form_kind) values(co,'7',cy,'missed') returning id into f2;
 if jsonb_array_length(missed_list(f2))<>1 then raise exception 'missed list %',missed_list(f2); end if;
 if (select missed_left from count_stages(array[m2]))<>1 then raise exception 'stages'; end if;
 select * into y from stocktake_stats4(array[m]); if x is distinct from y then raise exception 'archive 2'; end if;
 if (select count(*) from stocktake_family(m2))<>2 or (select count(*) from stocktake_family(m))<>4 then raise exception 'family 2'; end if;
 update stocktakes set archived_at=now() where id=m2;
 if (select archived_at from stocktakes where id=f2) is null then raise exception 'f2'; end if;
 update stocktakes set archived_at=null where id=m;
 if (select count(*) from stocktakes where cycle_id=cy and archived_at is null)<>4 then raise exception 'back'; end if;
 select * into y from stocktake_stats4(array[m]); if x is distinct from y then raise exception 'back stats'; end if;
 -- Two re-checks, the second open with lines: the archive ends nothing, and all comes back as it was (0116).
 cy := gen_random_uuid(); insert into count_cycles(id) values(cy);
 insert into stocktakes(company_id,number,cycle_id) values(co,'8',cy) returning id into m;
 insert into stocktakes(company_id,number,cycle_id,form_kind) values(co,'9',cy,'review') returning id into r1;
 update stocktakes set status='closed', closed_at='2026-01-02' where id=r1;
 insert into stocktakes(company_id,number,cycle_id,form_kind) values(co,'10',cy,'review') returning id into r2;
 insert into stocktake_entries(company_id,stocktake_id,location_id,product_id,quantity) values(co,r2,l,a,1);
 update stocktakes set status='closed', closed_at='2026-01-03' where id=m;
 for n in 1..2 loop
  update stocktakes set archived_at=clock_timestamp(), status='closed', closed_at=clock_timestamp() where id=m;
  if (select count(*) from stocktakes where cycle_id=cy and final_at is null and archived_at is not null and status='closed')<>3 then raise exception 'archive ended it'; end if;
  if (select closed_at from stocktakes where id=m)<>'2026-01-03' then raise exception 'closing date lost'; end if;
  update stocktakes set archived_at=null where id=m;
  if (select string_agg(status||coalesce(' '||closed_at::date,''),',' order by created_at) from stocktakes where cycle_id=cy and archived_at is null)<>'closed 2026-01-03,closed 2026-01-02,open' then
   raise exception 'back: %',(select string_agg(status||coalesce(' '||closed_at::date,''),',' order by created_at) from stocktakes where cycle_id=cy); end if;
 end loop;
 -- An open count comes back open; from a finished cycle, closed.
 update stocktakes set status='open', closed_at=null where id=m;
 update stocktakes set archived_at=clock_timestamp(), status='closed', closed_at=clock_timestamp() where id=m;
 insert into act_signatures(company_id,stocktake_id) values(co,m);
 update stocktakes set archived_at=null where id=m;
 if (select count(*) from stocktakes where cycle_id=cy and status='open')<>2 then raise exception 'open again'; end if;
 if (select voided_at from act_signatures where stocktake_id=m) is null then raise exception 'signature stands'; end if;
 update stocktakes set archived_at=clock_timestamp(), status='closed', closed_at=clock_timestamp() where id=m;
 update count_cycles set closed_at=now() where id=cy;
 update stocktakes set archived_at=null where id=m;
 if (select count(*) from stocktakes where cycle_id=cy and status='closed' and archived_at is null and final_at is null)<>3 then raise exception 'finished cycle'; end if;
 -- Closing the last re-check still ends the count, and the archive keeps that.
 update count_cycles set closed_at=null where id=cy;
 update stocktakes set status='open', closed_at=null where id=r2;
 update stocktakes set status='closed', closed_at=now() where id=r2;
 update stocktakes set archived_at=clock_timestamp(), status='closed', closed_at=clock_timestamp() where id=m;
 update stocktakes set archived_at=null where id=m;
 if (select count(*) from stocktakes where cycle_id=cy and status='closed' and final_at is not null and archived_at is null)<>3 then raise exception 'final lost'; end if;
 cy := gen_random_uuid();
 insert into stocktakes(company_id,number,cycle_id) values(co,'11',cy) returning id into m;
 insert into stocktakes(company_id,number,cycle_id,form_kind) values(co,'12',cy,'review') returning id into r1;
 insert into stocktakes(company_id,number,cycle_id,form_kind) values(co,'13',cy,'review') returning id into r2;
 insert into stocktake_entries(company_id,stocktake_id,location_id,product_id,quantity) values(co,r2,l,a,1);
 update stocktakes set status='closed', closed_at=now() where cycle_id=cy;
 if (select count(*) from stocktakes where cycle_id=cy and final_at is not null)<>3 then raise exception 'cycle end'; end if;
 -- Another company sees nothing.
 perform set_config('request.jwt.claim.sub',u2::text,false);
 if exists(select 1 from stocktake_stage(m)) or exists(select 1 from stocktake_family(m)) or exists(select 1 from stocktake_stats4(array[m])) then raise exception 'leak'; end if;
 -- Deleting a whole count, or a company, still works.
 delete from stocktakes where id=r2; delete from companies where id=co;
 if exists(select 1 from stocktake_entries) then raise exception 'delete'; end if;
 raise notice 'ALL OK';
end $$;
select p.proname, has_function_privilege('anon',p.oid,'execute') anon, has_function_privilege('authenticated',p.oid,'execute') auth from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname in ('form_parent','stage_locked','ends_count','stocktake_stage','stocktake_family','stocktake_stats4','review_list','missed_list','count_stages') order by 1;
