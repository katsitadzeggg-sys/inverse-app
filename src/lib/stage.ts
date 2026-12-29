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
