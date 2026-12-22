'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';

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
  revalidatePath('/manage/platform/billing');
  return { notice: 'შენახულია.' };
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
