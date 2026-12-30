'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { ACT_ROLES, type ActPeople } from '@/lib/act-people';

/** Saves an act's company and people. Row-level security: own company, owner or admin (0114). */
export async function saveActPeople(
  stocktakeId: string,
  form: ActPeople,
): Promise<{ error?: string }> {
  await requireSession();
  const clean = (v: unknown, max: number) =>
    String(v ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);
  const supabase = await createClient();
  const { error } = await supabase.from('act_people').upsert({
    stocktake_id: stocktakeId,
    org: clean(form.org, 160),
    address: clean(form.address, 200),
    names: ACT_ROLES.map((_, i) => clean(form.names[i], 110)),
    act_date: /^\d{4}-\d{2}-\d{2}$/.test(form.act_date ?? '') ? form.act_date : null,
    updated_at: new Date().toISOString(),
  });
  if (error) return { error: 'ვერ შეინახა. სცადეთ ხელახლა.' };
  revalidatePath(`/manage/${stocktakeId}/act`);
  return {};
}
