import type { SupabaseClient } from '@supabase/supabase-js';
import { readAll } from './read-all.ts';

/** One product's lines in one re-check form, added up. */
export type Recount = { form: string; at: string; qty: number; shelves: string[] };

/**
 * The second count is the final one (Giorgi, 25.12): what a product's re-count
 * says instead of the first count, or null when it does not replace it. The
 * newest form wins; a product counted on several shelves needs every one of
 * them re-counted (the re-check document's own rule). Same rule: 0106.
 */
export function finalRecount(firstShelves: string[], recounts: Recount[]): Recount | null {
  const first = [...new Set(firstShelves)];
  return (
    [...recounts]
      .sort((a, b) => b.at.localeCompare(a.at) || b.form.localeCompare(a.form))
      .find((r) => first.length < 2 || first.every((s) => r.shelves.includes(s))) ?? null
  );
}

export type RecheckLine = {
  product_id: string;
  quantity: number;
  location_id: string | null;
  updated_at: string | null;
  locations: { code: string } | null;
  user_profiles: { full_name: string | null; email: string } | null;
};

/**
 * The lines of the re-check forms that belong to this stocktake: the newest
 * ordinary one of its cycle, as with missed forms. RLS: own company only.
 */
export async function recheckLines(
  supabase: SupabaseClient,
  id: string,
): Promise<{ form: string; at: string; lines: RecheckLine[] }[]> {
  const { data: st } = await supabase
    .from('stocktakes')
    .select('cycle_id, kind, form_kind')
    .eq('id', id)
    .maybeSingle<{ cycle_id: string | null; kind: string; form_kind: string | null }>();
  if (!st?.cycle_id || st.form_kind || st.kind === 'assets') return [];
  const { data } = await supabase
    .from('stocktakes')
    .select('id, form_kind, created_at')
    .eq('cycle_id', st.cycle_id)
    .eq('kind', st.kind)
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .returns<{ id: string; form_kind: string | null; created_at: string }[]>();
  if ((data ?? []).find((s) => !s.form_kind)?.id !== id) return [];
  return Promise.all(
    (data ?? [])
      .filter((s) => s.form_kind === 'review')
      .map(async (f) => ({
        form: f.id,
        at: f.created_at,
        lines: await readAll<RecheckLine>((a, b) =>
          supabase
            .from('stocktake_entries')
            .select(
              'product_id, quantity, location_id, updated_at, locations (code), user_profiles (full_name, email)',
            )
            .eq('stocktake_id', f.id)
            .not('product_id', 'is', null)
            .order('id')
            .range(a, b)
            .returns<RecheckLine[]>(),
        ),
      })),
  );
}
