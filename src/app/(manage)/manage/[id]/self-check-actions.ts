'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';

/** A „ჩემთანაა“ link for one responsible person (managers; RLS checks it). */
export async function createSelfLink(stocktakeId: string, responsible: string) {
  await requireSession();
  const supabase = await createClient();
  await supabase
    .from('asset_self_links')
    .insert({ stocktake_id: stocktakeId, responsible: responsible.trim() });
  revalidatePath(`/manage/${stocktakeId}`);
}

/** Stops a link: the person can no longer open it; answers given stay. */
export async function revokeSelfLink(stocktakeId: string, linkId: string) {
  await requireSession();
  const supabase = await createClient();
  await supabase
    .from('asset_self_links')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', linkId);
  revalidatePath(`/manage/${stocktakeId}`);
}
