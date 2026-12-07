'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';

export type SignRole = 'counter' | 'client';

/**
 * Saves one signature on a closed act. Row-level security checks the
 * company and that the stocktake is closed; one live signature per role.
 * Nothing is locked: reopening the stocktake voids the signatures.
 */
export async function signAct(
  stocktakeId: string,
  role: SignRole,
  fullName: string,
  image: string,
): Promise<{ error?: string }> {
  await requireSession();
  const name = fullName.trim().slice(0, 120);
  if (name.length < 3) return { error: 'ჩაწერეთ სახელი და გვარი' };
  if (role !== 'counter' && role !== 'client') return { error: 'უცნობი როლი' };
  if (!image.startsWith('data:image/png;base64,') || image.length >= 400000)
    return { error: 'ხელმოწერა ვერ წაიკითხა — სცადეთ ხელახლა' };
  const supabase = await createClient();
  const { error } = await supabase
    .from('act_signatures')
    .insert({ stocktake_id: stocktakeId, role, full_name: name, image });
  if (error) {
    if (error.code === '23505') return { error: 'ამ მხარეს უკვე მოწერილი აქვს' };
    return { error: 'ვერ შეინახა: აქტი დახურული უნდა იყოს' };
  }
  revalidatePath(`/manage/${stocktakeId}/act`);
  return {};
}
