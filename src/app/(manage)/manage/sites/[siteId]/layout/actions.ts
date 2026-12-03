'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { cleanLayout } from '@/lib/rack-layout';

/** Saves (or, with null, clears) where the warehouse's racks stand. Owners/admins only. */
export async function saveLayout(
  siteId: string,
  raw: unknown,
): Promise<{ error?: string; notice?: string }> {
  const { company, profile } = await requireSession();
  if (profile.role !== 'owner' && profile.role !== 'admin')
    return { error: 'მხოლოდ მენეჯერს შეუძლია.' };
  const layout = raw === null ? null : cleanLayout(raw);
  if (raw !== null && !layout) return { error: 'გეგმა ვერ წავიკითხე: ზომები შეამოწმე.' };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('sites')
    .update({ layout })
    .eq('id', siteId)
    .eq('company_id', company.id)
    .select('id');
  if (error)
    return {
      error: /layout/.test(error.message)
        ? 'გეგმის შესანახად ბაზას ერთი განახლება სჭირდება (მიგრაცია 0078) — ჯერ არ არის გაშვებული.'
        : error.message,
    };
  if (!data?.length) return { error: 'ობიექტი ვერ მოიძებნა.' };
  revalidatePath('/manage/sites');
  return { notice: layout ? '✓ გეგმა შეინახა' : '✓ გეგმა მოიხსნა: სტელაჟები ისევ თავისით ლაგდება' };
}
