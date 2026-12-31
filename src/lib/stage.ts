import type { SupabaseClient } from '@supabase/supabase-js';

/** What may still be done with a stocktake (0113). */
export type StageState = {
  /** A later form exists: its shelves are not changed any more. */
  locked: boolean;
  /** Closed for good after the second re-check: never opened again. */
  final: boolean;
  /** Closing this form closes the whole count for good. */
  ends_count: boolean;
  /** A form with lines goes to the archive only with its count. */
  archive_alone: boolean;
};

export const LOCKED_NOTE =
  'ეს ეტაპი დახურულია: შემდეგი ფორმა უკვე გახსნილია, ამიტომ თაროები აღარ იცვლება.';

export async function stageState(supabase: SupabaseClient, id: string): Promise<StageState> {
  const { data } = await supabase.rpc('stocktake_stage', { p_stocktake: id });
  // Without an answer the buttons stay; the database refuses by itself.
  return (
    (data as StageState[] | null)?.[0] ?? {
      locked: false,
      final: false,
      ends_count: false,
      archive_alone: true,
    }
  );
}

export type FamilyRow = {
  id: string;
  number: string;
  status: string;
  form_kind: string | null;
  created_at: string;
};

/** A stock count and its forms, newest first, asked for by any one of them. */
export async function stocktakeFamily(supabase: SupabaseClient, id: string): Promise<FamilyRow[]> {
  const { data, error } = await supabase.rpc('stocktake_family', { p_stocktake: id });
  // Never a result without its forms: that reads as a wrong difference.
  if (error) throw new Error(error.message);
  return (data ?? []) as FamilyRow[];
}

/**
 * The stage to close before this one: first the count itself, then its missed
 * form, then the re-checks in turn (Giorgi, 31.12). Null: this one may be closed.
 */
export function closeFirst(family: FamilyRow[], id: string): FamilyRow | null {
  const me = family.find((f) => f.id === id);
  if (!me?.form_kind) return null;
  const rank = (f: FamilyRow) => (f.form_kind === null ? 0 : f.form_kind === 'missed' ? 1 : 2);
  const before = (a: FamilyRow, b: FamilyRow) =>
    rank(a) - rank(b) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
  return family.filter((f) => f.status === 'open' && before(f, me) < 0).sort(before)[0] ?? null;
}

export const stageName = (f: { form_kind: string | null }): string =>
  f.form_kind === null
    ? 'ძირითადი აღწერა'
    : f.form_kind === 'missed'
      ? 'გამორჩენილი'
      : 'წინა გადასამოწმებელი';
