-- 0096 — Billing functions: who may call them (found 23.12 by the Supabase
-- security check after 0094).
--
-- "revoke ... from public" in 0094 did not remove Supabase's own grants to the
-- anon and authenticated roles. Every function checks the caller itself, so
-- none of them could change anything — except billable_users(company), which
-- has no check: anyone could learn how many people another company has.
-- It is used only inside the other functions, so no one needs to call it.

revoke execute on function public.billable_users(uuid) from anon, authenticated;

-- The rest: signed-in users only (each one still checks role / platform admin).
revoke execute on function public.my_billing() from anon;
revoke execute on function public.set_billing_details(text, text, text, text) from anon;
revoke execute on function public.platform_set_billing(uuid, boolean, numeric, numeric, integer) from anon;
revoke execute on function public.issue_invoice(uuid, date) from anon;
revoke execute on function public.set_invoice_status(uuid, text) from anon;
revoke execute on function public.platform_billing() from anon;
