'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import type { Invoice } from '@/lib/billing';
import { mailInvoice } from '@/lib/invoice-mail';
import { mailReady } from '@/lib/mail';
import { requireSession } from '@/lib/session';
import { keyHash, serverKey } from '@/lib/server-key';

export type ActState = { error?: string; notice?: string };

async function admin() {
  await requireSession();
  const supabase = await createClient();
  const { data } = await supabase.rpc('is_platform_admin');
  return data ? supabase : null;
}

/** Turn billing on/off for a client and set its price (Inverse only). */
export async function setBilling(_p: ActState, form: FormData): Promise<ActState> {
  const supabase = await admin();
  if (!supabase) return { error: 'მხოლოდ Inverse-ს.' };
  const num = (k: string) => Number(String(form.get(k) ?? '').replace(',', '.'));
  const base = num('base');
  const perUser = num('per_user');
  const included = Math.round(num('included'));
  if (![base, perUser, included].every((v) => Number.isFinite(v) && v >= 0))
    return { error: 'ფასი არასწორია.' };
  const { error } = await supabase.rpc('platform_set_billing', {
    p_company: String(form.get('company')),
    p_active: form.get('active') === 'on',
    p_base: base,
    p_per_user: perUser,
    p_included: included,
  });
  if (error) return { error: 'ვერ შეინახა.' };
  // Empty: no limit. The field is not drawn before migration 0118.
  const limit = form.get('ai_limit');
  if (limit !== null) {
    const v = String(limit).trim();
    if (v && !/^\d{1,6}$/.test(v)) return { error: 'ლიმიტი მთელი რიცხვია.' };
    const { error: e } = await supabase.rpc('platform_set_ai_limit', {
      p_company: String(form.get('company')),
      p_limit: v ? Number(v) : null,
    });
    if (e) return { error: 'ფასი შეინახა, ლიმიტი ვერა.' };
  }
  revalidatePath('/manage/platform/billing');
  return { notice: 'შენახულია.' };
}

/** The two switches of the nightly job; saving also teaches the database the server's key. */
export async function setJob(_p: ActState, form: FormData): Promise<ActState> {
  const supabase = await admin();
  if (!supabase) return { error: 'მხოლოდ Inverse-ს.' };
  const issue = form.get('issue') === 'on';
  const mail = form.get('mail') === 'on';
  const key = serverKey();
  if ((issue || mail) && !key) return { error: 'Vercel-ში CRON_SECRET ჯერ არ არის ჩაწერილი.' };
  if (mail && !mailReady()) return { error: 'მეილის პაროლი Vercel-ში არ არის.' };
  const { error } = await supabase.rpc('platform_set_billing_job', {
    p_issue: issue,
    p_mail: mail,
    p_key_hash: key ? keyHash(key) : null,
  });
  if (error) return { error: 'ვერ შეინახა.' };
  revalidatePath('/manage/platform/billing');
  return { notice: 'შენახულია.' };
}

/** One invoice to its client's address now (Inverse only). */
export async function mailNow(_p: ActState, form: FormData): Promise<ActState> {
  const supabase = await admin();
  if (!supabase) return { error: 'მხოლოდ Inverse-ს.' };
  const id = String(form.get('invoice') ?? '');
  const { data: inv } = await supabase
    .from('invoices')
    .select('*')
    .eq('id', id)
    .neq('status', 'cancelled')
    .maybeSingle<Invoice>();
  if (!inv) return { error: 'ინვოისი ვერ მოიძებნა.' };
  const { data: b } = await supabase
    .from('company_billing')
    .select('buyer_email')
    .eq('company_id', inv.company_id)
    .maybeSingle<{ buyer_email: string | null }>();
  if (!b?.buyer_email) return { error: 'კლიენტს მეილი არ აქვს ჩაწერილი.' };
  if (!(await mailInvoice(inv, b.buyer_email))) return { error: 'ვერ გაიგზავნა.' };
  await supabase.rpc('platform_invoice_mailed', { p_invoice: inv.id, p_to: b.buyer_email });
  revalidatePath('/manage/platform/billing');
  return { notice: 'გაიგზავნა.' };
}

/** Issue this month's invoice for every client with billing on (Inverse only). */
export async function issueMonth(_p: ActState, form: FormData): Promise<ActState> {
  const supabase = await admin();
  if (!supabase) return { error: 'მხოლოდ Inverse-ს.' };
  const period = String(form.get('period') ?? '');
  if (!/^\d{4}-\d{2}-01$/.test(period)) return { error: 'თვე აირჩიე.' };
  const { data: list } = await supabase.rpc('platform_billing');
  const active = ((list ?? []) as { company_id: string; active: boolean }[]).filter(
    (c) => c.active,
  );
  let done = 0;
  const failed: string[] = [];
  for (const c of active) {
    const { error } = await supabase.rpc('issue_invoice', {
      p_company: c.company_id,
      p_period: period,
    });
    if (error) failed.push(c.company_id);
    else done += 1;
  }
  revalidatePath('/manage/platform/billing');
  if (!active.length) return { error: 'გამოწერა არცერთ კლიენტზე არ არის ჩართული.' };
  return failed.length
    ? { error: `გამოიწერა ${done}, ვერ გამოიწერა ${failed.length}.` }
    : { notice: `მზადაა: ${done} ინვოისი (უკვე არსებული არ განმეორდება).` };
}

/** Mark paid / cancel / back to issued (Inverse only). Never deleted. */
export async function setStatus(form: FormData): Promise<void> {
  const supabase = await admin();
  if (!supabase) return;
  const status = String(form.get('status'));
  if (!['issued', 'paid', 'cancelled'].includes(status)) return;
  await supabase.rpc('set_invoice_status', {
    p_invoice: String(form.get('invoice')),
    p_status: status,
  });
  revalidatePath('/manage/platform/billing');
}
