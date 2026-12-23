import type { SupabaseClient } from '@supabase/supabase-js';

export type PoolLine = {
  product_id: string;
  cur_qty: number;
  ref_qty: number | null;
  counted_qty: number | null;
  price: number;
  status: string;
  zeroed: boolean;
  moved: boolean;
};

/**
 * Every line of pool_lines for a warehouse's stocktakes. The API hands out at
 * most 1 000 rows per call, and a balance has thousands of products: read it
 * in pages, or the missed / shortage figures stop at the first 1 000.
 */
export async function allPoolLines(supabase: SupabaseClient, ids: string[]): Promise<PoolLine[]> {
  // All rows in one call (0092); in pages below while the function is not there.
  const { data: whole, error: noWhole } = await supabase.rpc('pool_lines_all', { p_ids: ids });
  if (!noWhole && Array.isArray(whole)) return whole as PoolLine[];
  const out: PoolLine[] = [];
  const PAGE = 1000;
  for (let from = 0; from < 200_000; from += PAGE) {
    const { data, error } = await supabase
      .rpc('pool_lines', { p_ids: ids })
      .order('product_id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as PoolLine[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export type PoolMark = {
  product_id: string;
  times: number;
  differ: boolean;
  checked_by: string | null;
};

/**
 * Per product of a warehouse's stocktakes (0073): how many times it was
 * counted, whether the counts differ, and who re-checked it. Read in pages
 * like pool_lines. Empty if the function is not there yet.
 */
export async function allPoolMarks(
  supabase: SupabaseClient,
  ids: string[],
): Promise<Map<string, PoolMark>> {
  const out = new Map<string, PoolMark>();
  if (!ids.length) return out;
  const { data: whole, error: noWhole } = await supabase.rpc('pool_marks_all', { p_ids: ids });
  if (!noWhole && Array.isArray(whole)) {
    for (const r of whole as PoolMark[]) out.set(r.product_id, r);
    return out;
  }
  // In pages only while the function is not there: after a timeout the same
  // work again would just double the wait.
  if (noWhole && noWhole.code !== 'PGRST202') return out;
  const PAGE = 1000;
  for (let from = 0; from < 200_000; from += PAGE) {
    const { data, error } = await supabase
      .rpc('pool_marks', { p_ids: ids })
      .order('product_id')
      .range(from, from + PAGE - 1);
    if (error) return out;
    const rows = (data ?? []) as PoolMark[];
    for (const r of rows) out.set(r.product_id, r);
    if (rows.length < PAGE) break;
  }
  return out;
}

/** "Giorgi Katsitadze" → "GK" (Georgian names too). */
export const initials = (name: string | null | undefined) =>
  (name ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .join('');
