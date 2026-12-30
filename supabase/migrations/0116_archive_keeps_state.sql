-- 0116 — The archive only puts a count away; it does not end it (Giorgi, 30.12).
--
-- Before (0113): a count archived while its second re-check was open was closed for
-- good, so brought back it could not be gone on with. Now:
-- 1. Archived, a count and its forms are closed for as long as they are there; the
--    final mark is set only by closing the last re-check, as before.
-- 2. Brought back, what was open is open again and what was closed stays closed,
--    with its own closing date. What the archive closed is known by its closing
--    time: the very moment of archiving. A count closed for good, a locked form and
--    a count of a finished cycle stay closed.
--
-- One function is replaced and one trigger made wider; no column, policy or row changes. Its reach is the same:
-- forms are matched to their count by company_id. Fixed assets are not affected.
-- Back: stocktake_stage_guard from 0113.

create or replace function public.stocktake_stage_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  forms uuid[];
  going boolean;
begin
  if new.kind = 'assets' then return new; end if;
  if tg_op = 'INSERT' then
    new.final_at := null;
    if new.form_kind is not null and new.cycle_id is not null and (
         select m.final_at is not null from public.stocktakes m
          where m.company_id = new.company_id and m.cycle_id = new.cycle_id
            and m.kind = new.kind and m.form_kind is null and m.archived_at is null
          order by m.created_at desc, m.id desc limit 1) then
      raise exception 'the count is final';
    end if;
    return new;
  end if;

  if pg_trigger_depth() = 1 then
    new.final_at := old.final_at;
    if (new.archived_at is null) <> (old.archived_at is null) then
      if new.form_kind is not null
         and exists (select 1 from public.stocktake_entries e where e.stocktake_id = new.id)
         and public.form_parent(new.id) is not null then
        raise exception 'a form with lines is archived with its count';
      end if;
      if new.archived_at is not null then
        -- Closed by the archive: at its very moment. Closed before: its own date stays.
        if new.status = 'closed' then
          new.closed_at := case when old.status = 'open' then new.archived_at else old.closed_at end;
        end if;
      elsif new.status = 'closed' and old.status = 'closed' and old.final_at is null
            and old.closed_at = old.archived_at
            and not (new.form_kind is not null and public.stage_locked(new.id))
            and not exists (select 1 from public.count_cycles c
                             where c.id = new.cycle_id and c.closed_at is not null) then
        new.status := 'open';
        new.closed_at := null;
      end if;
    end if;
  end if;
  if new.status = 'open' and old.status <> 'open' then
    if old.final_at is not null then raise exception 'the count is final'; end if;
    if new.form_kind is not null and public.stage_locked(new.id) then
      raise exception 'this stage is closed';
    end if;
  end if;

  -- A count goes to the archive, and comes back, with its forms.
  going := new.archived_at is not null;
  if new.form_kind is null and new.cycle_id is not null and going <> (old.archived_at is not null) then
    select array_agg(f.id) into forms from public.stocktakes f
     where f.company_id = new.company_id and f.cycle_id = new.cycle_id and f.kind = new.kind
       and f.form_kind is not null and public.form_parent(f.id) = new.id
       and (going or f.archived_at = old.archived_at);
    if going then
      update public.stocktakes
         set archived_at = new.archived_at, status = 'closed',
             closed_at = case when status = 'open' then new.archived_at else closed_at end
       where id = any (forms);
    else
      -- Open again only what the archive closed.
      update public.stocktakes f
         set archived_at = null, status = 'open', closed_at = null
       where f.id = any (forms) and f.status = 'closed' and f.final_at is null
         and f.closed_at = f.archived_at and not public.stage_locked(f.id)
         and not exists (select 1 from public.count_cycles c
                          where c.id = f.cycle_id and c.closed_at is not null);
      update public.stocktakes set archived_at = null
       where id = any (forms) and archived_at is not null;
    end if;
  end if;
  return new;
end;
$$;

-- Signatures are void when a closed count is open again: also when the trigger above
-- opens it, and not only when the app's own update names the status.
drop trigger if exists act_signatures_void_on_reopen on public.stocktakes;
create trigger act_signatures_void_on_reopen after update on public.stocktakes
  for each row when (old.status is distinct from new.status)
  execute function public.act_signatures_void_on_reopen();
