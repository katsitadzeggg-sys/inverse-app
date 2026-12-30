-- 0115 — The act's address and its date, written beside the company and the people
-- (Giorgi, 30.12).
--
-- Two new columns in act_people (0114); its row-level security already covers them:
-- read inside the company, written by its owner or admin. Rows saved before keep
-- '' and null: the act then shows the stocktake's own address and the automatic
-- date (the day it was closed, until then today), as now.
-- Back: alter table public.act_people drop column address, drop column act_date.

alter table public.act_people
  add column if not exists address text not null default '' check (length(address) <= 200),
  add column if not exists act_date date check (act_date between '2000-01-01' and '2100-01-01');
