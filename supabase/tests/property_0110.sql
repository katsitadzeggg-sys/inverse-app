-- Tests of 0110 (invented data): run after property_stub.sql (stocktakes with count_date), 0109, 0110 and property.sql.
\set ON_ERROR_STOP 1
reset role;
select chk((select count(*) = 1 and bool_and(happened_on = (now() at time zone 'Asia/Tbilisi')::date) from property_events where kind = 'opening'), 'import dated in Tbilisi');
insert into stocktakes(company_id, kind) values ('10000000-0000-0000-0000-000000000000', 'assets');
select chk((select count_date = (now() at time zone 'Asia/Tbilisi')::date from stocktakes where number is null), 'count dated in Tbilisi');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update property_assets set photos = '{a.jpg,b.jpg}' where inv_no = 'A1';
update property_assets set photos_off = '{a.jpg}' where inv_no = 'A1';
select chk((select photos = '{a.jpg,b.jpg}' and photos_off = '{a.jpg}' from property_assets where inv_no = 'A1'), 'cancelled photo stays');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
update property_assets set photos_off = '{}' where inv_no = 'A1';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
update property_assets set photos_off = '{}' where inv_no = 'A1';
reset role;
select chk((select photos_off = '{a.jpg}' from property_assets where inv_no = 'A1'), 'B and a counter change nothing');
set role anon;
select fails($$update property_assets set photos_off = '{}'$$, 'anon');
reset role;
