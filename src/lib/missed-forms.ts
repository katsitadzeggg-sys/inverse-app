import type { SupabaseClient } from '@supabase/supabase-js';

export type MissedForm = { id: string; number: string; status: string };

/**
 * The missed forms that belong to this stocktake: a missed product is counted
 * like any other, only written in a document of its own (Giorgi, 24.12). They
 * go to the newest ordinary stocktake of the cycle, as on the stocktakes page;
 * any other stocktake, and a form itself, gets none. Same rule: 0105.
 */
export async function missedFormsOf(supabase: SupabaseClient, id: string): Promise<MissedForm[]> {
  const { data: st } = await supabase
    .from('stocktakes')
    .select('cycle_id, kind, form_kind')
    .eq('id', id)
    .maybeSingle<{ cycle_id: string | null; kind: string; form_kind: string | null }>();
  if (!st?.cycle_id || st.form_kind || st.kind === 'assets') return [];
  const { data } = await supabase
    .from('stocktakes')
    .select('id, number, status, form_kind')
    .eq('cycle_id', st.cycle_id)
    .eq('kind', st.kind)
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .returns<(MissedForm & { form_kind: string | null })[]>();
  const newest = (data ?? []).find((s) => !s.form_kind);
  if (newest?.id !== id) return [];
  return (data ?? [])
    .filter((s) => s.form_kind === 'missed')
    .map(({ id, number, status }) => ({ id, number, status }));
}
