'use server';

import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { guessShelves, type Guess, type Known, type Wanted } from '@/lib/shelf-guess';

export type MissedItem = Wanted & { unit: string | null; found: boolean };

/** The missed products of this form's warehouse; never the book's quantities (0098). */
export async function missedItems(stocktakeId: string): Promise<MissedItem[] | null> {
  await requireSession();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('missed_list', { p_stocktake: stocktakeId });
  if (error) {
    console.error('missed_list', error.message);
    return null;
  }
  return (data ?? []) as MissedItem[];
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
