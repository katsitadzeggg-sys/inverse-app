-- The least of the schema 0094, 0096 and 0118 need, for an empty local database. No real data.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth, public to anon, authenticated;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create type public.user_role as enum('owner','admin','member','viewer');
create table public.companies(id uuid primary key default gen_random_uuid(), name text);
create table public.user_profiles(id uuid primary key, company_id uuid, role public.user_role, disabled_at timestamptz);
create table public.platform_admins(user_id uuid primary key);
create function public.auth_company_id() returns uuid language sql stable security definer as $$select company_id from public.user_profiles where id=auth.uid() and disabled_at is null$$;
create function public.auth_role() returns public.user_role language sql stable security definer as $$select role from public.user_profiles where id=auth.uid() and disabled_at is null$$;
create function public.is_platform_admin() returns boolean language sql stable security definer as $$select exists(select 1 from public.platform_admins where user_id=auth.uid())$$;
create table public.shelf_ai_checks(id uuid primary key default gen_random_uuid(), company_id uuid, created_at timestamptz default now());
create table public.ai_usage(id uuid primary key default gen_random_uuid(), company_id uuid, kind text, created_at timestamptz default now());
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
