-- Retention for the platform console (Giorgi, 07.12): per client company,
-- which of the last 8 weeks had any work (a stocktake opened, a shelf or
-- room counted, a line entered, an asset checked), the last sign-in of any
-- of its users and how many signed in within 7 days. Platform admins only,
-- like platform_analytics (0029): a client never sees another company.

create or replace function public.platform_retention()
returns table (
  company_id uuid, weeks smallint[], weeks_active int,
  last_login timestamptz, users_7d bigint
)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
  with ev as (
    select st.company_id as co, st.created_at as t from public.stocktakes st
    union all select sz.company_id, coalesce(sz.done_at, sz.started_at) from public.stocktake_zones sz
    union all select se.company_id, se.created_at from public.stocktake_entries se
    union all select ac.company_id, ac.checked_at from public.asset_checks ac
  ),
  wk as (
    -- 0 = this week … 7 = seven weeks ago
    select distinct ev.co,
      ((date_trunc('week', now())::date - date_trunc('week', ev.t)::date) / 7)::smallint as w
    from ev where ev.t >= date_trunc('week', now()) - interval '7 weeks'
  )
  select c.id,
    coalesce((select array_agg(wk.w order by wk.w) from wk where wk.co = c.id), '{}'),
    (select count(*)::int from wk where wk.co = c.id),
    (select max(u.last_sign_in_at) from public.user_profiles p join auth.users u on u.id = p.id
      where p.company_id = c.id),
    (select count(*) from public.user_profiles p join auth.users u on u.id = p.id
      where p.company_id = c.id and u.last_sign_in_at > now() - interval '7 days')
  from public.companies c;
end;
$$;
revoke all on function public.platform_retention() from public, anon;
grant execute on function public.platform_retention() to authenticated;
