'use server';

import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { readAll } from '@/lib/read-all';
import { guessShelves, type Guess, type Known, type Wanted } from '@/lib/shelf-guess';

export type MissedItem = Wanted & {
  unit: string | null;
  found: boolean;
  /** Written in this form: how many and on which shelves. */
  qty?: number;
  at?: string[];
};

/** The missed products of this form's warehouse; never the book's quantities (0098). */
export async function missedItems(stocktakeId: string): Promise<MissedItem[] | null> {
  await requireSession();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('missed_list', { p_stocktake: stocktakeId });
  if (error) {
    console.error('missed_list', error.message);
    return null;
  }
  const items = (data ?? []) as MissedItem[];
  // What was written stays on the list with its quantity and shelf (Giorgi, 23.12).
  const lines = await readAll<{
    product_id: string;
    quantity: number;
    locations: { code: string } | null;
  }>((a, b) =>
    supabase
      .from('stocktake_entries')
      .select('product_id, quantity, locations (code)')
      .eq('stocktake_id', stocktakeId)
      .not('product_id', 'is', null)
      .order('id')
      .range(a, b)
      .returns<{ product_id: string; quantity: number; locations: { code: string } | null }[]>(),
  );
  const by = new Map(items.map((i) => [i.id, i]));
  for (const l of lines) {
    const i = by.get(l.product_id);
    if (!i) continue;
    i.found = true;
    i.qty = (i.qty ?? 0) + Number(l.quantity);
    const code = l.locations?.code;
    if (code && !i.at?.includes(code)) i.at = [...(i.at ?? []), code];
  }
  return items;
}

/** Product → the shelves where products like it were counted. */
export async function missedGuesses(stocktakeId: string): Promise<Record<string, Guess> | null> {
  await requireSession();
  const supabase = await createClient();
  const [items, known] = await Promise.all([
    supabase.rpc('missed_list', { p_stocktake: stocktakeId }),
    supabase.rpc('missed_hint_source', { p_stocktake: stocktakeId }),
  ]);
  if (items.error || known.error) {
    console.error('missed guesses', items.error?.message ?? known.error?.message);
    return null;
  }
  return Object.fromEntries(
    guessShelves((known.data ?? []) as Known[], (items.data ?? []) as Wanted[]),
  );
}
