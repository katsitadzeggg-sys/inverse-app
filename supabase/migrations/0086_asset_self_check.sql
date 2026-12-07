-- „ჩემთანაა“ — owner self-verification of fixed assets (Giorgi, 07.12, part 2 item 6).
--
-- The manager makes a link for one responsible person of a fixed-asset
-- stocktake. That person opens it on the phone without signing in, sees the
-- assets the register puts on them, and answers each one: „ჩემთანაა“ (with
-- an optional photo) or „ჩემთან არ არის“ (with a note).
--
-- This does NOT change the count: answers are kept apart in
-- asset_self_checks and shown to the manager next to the count result. The
-- count employee's scan stays what decides found / missing / moved.
--
-- Tenancy:
--  * asset_self_links / asset_self_checks carry company_id; managers (owner,
--    admin) of that company read and manage them through RLS with
--    auth_company_id().
--  * The person with the link has no account. Two security definer functions
--    take the link's token (64 random hex characters) and reach only that
--    link's stocktake and that responsible person's register lines — nothing
--    from another company, stocktake or person.
--  * A revoked link, or a link of a closed stocktake, returns nothing.

create table if not exists public.asset_self_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null default public.auth_company_id()
    references public.companies (id) on delete cascade,
  stocktake_id uuid not null references public.stocktakes (id) on delete cascade,
  responsible text not null check (length(trim(responsible)) between 1 and 200),
  token text not null unique
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index if not exists asset_self_links_live
  on public.asset_self_links (stocktake_id, lower(trim(responsible))) where revoked_at is null;

create table if not exists public.asset_self_checks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  stocktake_id uuid not null references public.stocktakes (id) on delete cascade,
  link_id uuid not null references public.asset_self_links (id) on delete cascade,
  register_id uuid not null references public.asset_register (id) on delete cascade,
  answer text not null check (answer in ('here', 'not_here')),
  note text check (note is null or length(note) <= 500),
  -- data:image/jpeg;base64,… made small on the phone; capped.
  photo text check (photo is null or (photo like 'data:image/jpeg;base64,%' and length(photo) < 400000)),
  answered_at timestamptz not null default now(),
  unique (link_id, register_id)
);
create index if not exists asset_self_checks_stocktake on public.asset_self_checks (stocktake_id);

alter table public.asset_self_links enable row level security;
alter table public.asset_self_links force row level security;
alter table public.asset_self_checks enable row level security;
alter table public.asset_self_checks force row level security;

drop policy if exists asset_self_links_manage on public.asset_self_links;
create policy asset_self_links_manage on public.asset_self_links
  for all to authenticated
  using (company_id = (select public.auth_company_id()) and public.auth_role() in ('owner', 'admin'))
  with check (
    company_id = (select public.auth_company_id()) and public.auth_role() in ('owner', 'admin')
    and exists (select 1 from public.stocktakes s
                where s.id = stocktake_id and s.company_id = (select public.auth_company_id())
                  and s.kind = 'assets')
  );

drop policy if exists asset_self_checks_select on public.asset_self_checks;
create policy asset_self_checks_select on public.asset_self_checks
  for select to authenticated
  using (company_id = (select public.auth_company_id()) and public.auth_role() in ('owner', 'admin'));
-- No insert/update/delete policy: answers come only through self_check_answer().

grant select, insert, update on public.asset_self_links to authenticated;
grant select on public.asset_self_checks to authenticated;

-- What the link shows: the company, the stocktake and this person's assets
-- with the answers given so far.
create or replace function public.self_check_items(p_token text)
returns table (
  company text, stocktake text, responsible text,
  register_id uuid, inv_no text, name text, room text, serial text, model text,
  answer text, note text, has_photo boolean
)
language sql stable security definer set search_path = public, pg_temp
as $$
  select c.name, coalesce(s.client_name, s.name), l.responsible,
         r.id, r.inv_no, r.name, r.room, r.serial, r.model,
         a.answer, a.note, a.photo is not null
  from public.asset_self_links l
  join public.stocktakes s on s.id = l.stocktake_id and s.company_id = l.company_id
  join public.companies c on c.id = l.company_id
  join public.asset_register r on r.stocktake_id = l.stocktake_id and r.company_id = l.company_id
    and lower(trim(r.responsible)) = lower(trim(l.responsible))
  left join public.asset_self_checks a on a.link_id = l.id and a.register_id = r.id
  where length(p_token) = 64 and l.token = p_token
    and l.revoked_at is null and s.status <> 'closed'
  order by r.room nulls last, r.inv_no;
$$;

-- One answer for one asset of the link; answering again replaces it.
create or replace function public.self_check_answer(
  p_token text, p_register uuid, p_answer text, p_note text, p_photo text
) returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare l public.asset_self_links;
begin
  if length(p_token) <> 64 or p_answer not in ('here', 'not_here') then return false; end if;
  select * into l from public.asset_self_links
    where token = p_token and revoked_at is null;
  if not found then return false; end if;
  if not exists (
    select 1 from public.stocktakes s
    where s.id = l.stocktake_id and s.company_id = l.company_id and s.status <> 'closed'
  ) or not exists (
    select 1 from public.asset_register r
    where r.id = p_register and r.stocktake_id = l.stocktake_id and r.company_id = l.company_id
      and lower(trim(r.responsible)) = lower(trim(l.responsible))
  ) then return false; end if;
  insert into public.asset_self_checks
    (company_id, stocktake_id, link_id, register_id, answer, note, photo)
  values (l.company_id, l.stocktake_id, l.id, p_register, p_answer,
          nullif(left(trim(coalesce(p_note, '')), 500), ''), p_photo)
  on conflict (link_id, register_id) do update
    set answer = excluded.answer, note = excluded.note,
        photo = coalesce(excluded.photo, public.asset_self_checks.photo),
        answered_at = now();
  return true;
end;
$$;

revoke all on function public.self_check_items(text) from public;
revoke all on function public.self_check_answer(text, uuid, text, text, text) from public;
grant execute on function public.self_check_items(text) to anon, authenticated;
grant execute on function public.self_check_answer(text, uuid, text, text, text) to anon, authenticated;
