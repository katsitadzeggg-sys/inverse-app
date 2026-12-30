import type { SupabaseClient } from '@supabase/supabase-js';

export type BookVersion = {
  id: string;
  loaded_at: string;
  who: string | null;
  file_name: string | null;
  note: string | null;
  lines: number;
  units: number;
  value: number;
  status: 'active' | 'replaced' | 'cancelled';
};

/**
 * Every book loaded into a stocktake, newest first. Read as the user: row-level
 * security gives only his own company's (0071), and the function checks it too.
 */
export async function loadBookVersions(
  supabase: SupabaseClient,
  id: string,
): Promise<BookVersion[]> {
  // A book from before versions existed gets its version on first view.
  await supabase.rpc('book_active_version', { p_stocktake: id });
  const { data: rows } = await supabase
    .from('stocktake_book_versions')
    .select('id, loaded_at, loaded_by, file_name, note, lines, units, value, status')
    .eq('stocktake_id', id)
    .order('loaded_at', { ascending: false })
    .returns<(Omit<BookVersion, 'who'> & { loaded_by: string | null })[]>();
  const whoIds = [...new Set((rows ?? []).map((v) => v.loaded_by).filter(Boolean))] as string[];
  const { data: people } = whoIds.length
    ? await supabase
        .from('user_profiles')
        .select('id, full_name, email')
        .in('id', whoIds)
        .returns<{ id: string; full_name: string | null; email: string }[]>()
    : { data: [] };
  const nameOf = new Map((people ?? []).map((p) => [p.id, p.full_name || p.email]));
  return (rows ?? []).map(({ loaded_by, ...v }) => ({
    ...v,
    who: loaded_by ? (nameOf.get(loaded_by) ?? null) : null,
  }));
}
