-- 0072: fixed assets — the fields of Giorgi's register template (29.11) and a
-- "new" condition.
--   register (what the company filled in) and checks (what the counter found)
--   both get: brand, model, quantity (1 for a labelled asset; more only for a
--   group counted without labels, e.g. 20 chairs), and a note.
--   register only: the company's own internal number, the old code and old
--   responsible person (carried over from an earlier system), the legal
--   entity (filled automatically from the client unless the file says
--   otherwise), the purchase date.
--   condition: new | good | damaged | writeoff (was good | damaged | writeoff).
-- Isolation: the same two tables, already under row-level security on
-- company_id = auth_company_id(); no new table, no new function, no policy
-- change. Existing rows keep their values (quantity 1).

alter table public.asset_register
  add column if not exists brand text,
  add column if not exists model text,
  add column if not exists qty numeric(12, 3) not null default 1 check (qty > 0),
  add column if not exists internal_no text,
  add column if not exists old_code text,
  add column if not exists old_responsible text,
  add column if not exists legal_entity text,
  add column if not exists acquired_on date,
  add column if not exists note text check (note is null or length(note) <= 1000);

alter table public.asset_checks
  add column if not exists brand text,
  add column if not exists model text,
  add column if not exists qty numeric(12, 3) not null default 1 check (qty > 0);

alter table public.asset_checks drop constraint if exists asset_checks_condition_check;
alter table public.asset_checks
  add constraint asset_checks_condition_check
  check (condition in ('new', 'good', 'damaged', 'writeoff'));
