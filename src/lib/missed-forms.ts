import type { SupabaseClient } from '@supabase/supabase-js';
import { stocktakeFamily } from './stage.ts';

export type MissedForm = { id: string; number: string; status: string };

/**
 * The missed forms that belong to this stocktake: a missed product is counted
 * like any other, only written in a document of its own (Giorgi, 24.12). They
 * go to the newest ordinary stocktake of the cycle, and stay with it in the
 * archive (0113); any other stocktake, and a form itself, gets none.
 */
export async function missedFormsOf(supabase: SupabaseClient, id: string): Promise<MissedForm[]> {
  const family = await stocktakeFamily(supabase, id);
  if (family.find((s) => s.id === id)?.form_kind) return [];
  return family
    .filter((s) => s.form_kind === 'missed')
    .map(({ id, number, status }) => ({ id, number, status }));
}
