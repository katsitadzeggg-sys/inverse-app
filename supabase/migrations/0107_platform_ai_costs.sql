-- 0107 — What automatic recognition costs per client and month (Giorgi, 25.12:
-- "ფოტოს ხარჯი აუცილებლად დასათვლელია"). Tokens only; the price is applied in the
-- app (src/lib/ai-usage.ts). Two sources: shelf photo checks (shelf_ai_checks)
-- and the assistant / product recognition (ai_usage).
--
-- One read-only function for Inverse's own console: platform admins only, as
-- platform_billing (0094). A client can neither call it nor see others' costs.
-- Back: drop function public.platform_ai_costs(date).

create or replace function public.platform_ai_costs(p_from date)
returns table (
  company_id uuid, month date, source text, model text,
  calls int, products int, input_tokens bigint, output_tokens bigint
)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select k.company_id, date_trunc('month', k.created_at at time zone 'Asia/Tbilisi')::date,
           'check'::text, k.model, count(*)::int,
           coalesce(sum(case when jsonb_typeof(k.result -> 'items') = 'array'
                             then jsonb_array_length(k.result -> 'items') end), 0)::int,
           coalesce(sum(k.input_tokens), 0)::bigint, coalesce(sum(k.output_tokens), 0)::bigint
      from public.shelf_ai_checks k
     where (k.created_at at time zone 'Asia/Tbilisi')::date >= p_from
     group by 1, 2, 3, 4
    union all
    select u.company_id, date_trunc('month', u.created_at at time zone 'Asia/Tbilisi')::date,
           u.kind, u.model, count(*)::int, 0,
           coalesce(sum(u.input_tokens), 0)::bigint, coalesce(sum(u.output_tokens), 0)::bigint
      from public.ai_usage u
     where (u.created_at at time zone 'Asia/Tbilisi')::date >= p_from
     group by 1, 2, 3, 4;
end;
$$;
revoke all on function public.platform_ai_costs(date) from public, anon;
grant execute on function public.platform_ai_costs(date) to authenticated;
