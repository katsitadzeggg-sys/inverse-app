'use server';

import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { readAll } from '@/lib/read-all';
import { tidyShelf } from '@/lib/shelf-code';
import { addEntry, matchShelf } from './actions';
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

/** The pictures of these products: product → address that opens now. */
export async function missedPhotos(
  stocktakeId: string,
  ids: string[],
): Promise<Record<string, string>> {
  await requireSession();
  const supabase = await createClient();
  const out: Record<string, string> = {};
  const own: [string, string][] = [];
  for (let i = 0; i < Math.min(ids.length, 3000); i += 300) {
    const { data } = await supabase
      .from('products')
      .select('id, image_url')
      .in('id', ids.slice(i, i + 300))
      .not('image_url', 'is', null)
      .returns<{ id: string; image_url: string }[]>();
    for (const p of data ?? [])
      if (/^https?:\/\//.test(p.image_url)) out[p.id] = p.image_url;
      else if (p.image_url) own.push([p.id, p.image_url]);
  }
  // No picture of its own: the one taken when it was found.
  const { data: taken } = await supabase
    .from('stocktake_entries')
    .select('product_id, photo_path')
    .eq('stocktake_id', stocktakeId)
    .not('photo_path', 'is', null)
    .not('product_id', 'is', null)
    .limit(1000)
    .returns<{ product_id: string; photo_path: string }[]>();
  const has = new Set([...Object.keys(out), ...own.map(([id]) => id)]);
  for (const e of taken ?? [])
    if (!has.has(e.product_id)) {
      has.add(e.product_id);
      own.push([e.product_id, e.photo_path]);
    }
  if (own.length) {
    const { data } = await supabase.storage.from('stocktake-media').createSignedUrls(
      own.map(([, path]) => path),
      60 * 60 * 12,
    );
    data?.forEach((d, i) => {
      if (d.signedUrl) out[own[i]![0]] = d.signedUrl;
    });
  }
  return out;
}

/**
 * One found product, written straight from the list (Giorgi, 23.12): no shelf
 * to open and close. The shelf where it stands is still kept with the line.
 * The same product on the same shelf again replaces what was written there;
 * `move` replaces what was written on another shelf (the shelf was wrong).
 */
export async function writeMissed(
  stocktakeId: string,
  line: {
    productId: string;
    quantity: number;
    shelf: string;
    create?: boolean;
    move?: boolean;
    clientKey?: string;
    /** The photo taken before saving (stocktake-media, the company's own folder). */
    photo?: string;
  },
): Promise<{ error?: string; unknownShelf?: string; shelf?: string }> {
  const session = await requireSession();
  if (!Number.isFinite(line.quantity) || line.quantity <= 0)
    return { error: 'რაოდენობა არასწორია.' };
  if (line.photo && !line.photo.startsWith(`${session.company.id}/`))
    return { error: 'ფოტოს მისამართი არასწორია.' };
  const supabase = await createClient();
  const { data: form } = await supabase
    .from('stocktakes')
    .select('id')
    .eq('id', stocktakeId)
    .eq('company_id', session.company.id)
    .eq('form_kind', 'missed')
    .eq('status', 'open')
    .maybeSingle();
  if (!form) return { error: 'ეს ფორმა დახურულია.' };

  let shelf = await matchShelf(line.shelf);
  if (!shelf) {
    const code = tidyShelf(line.shelf);
    if (!code) return { error: 'ჩაწერე თარო.' };
    if (!line.create) return { unknownShelf: code };
    const { data: made, error } = await supabase
      .from('locations')
      .insert({ company_id: session.company.id, code, name: code, kind: 'shelf' })
      .select('id, code, name')
      .single<{ id: string; code: string; name: string }>();
    if (error) return { error: error.message };
    shelf = made;
  }

  const { data: before } = await supabase
    .from('stocktake_entries')
    .select('id, location_id')
    .eq('stocktake_id', stocktakeId)
    .eq('product_id', line.productId)
    .order('created_at')
    .returns<{ id: string; location_id: string }[]>();
  const old = (before ?? []).filter((e) => line.move || e.location_id === shelf.id);
  if (old.length) {
    const { data: done, error } = await supabase
      .from('stocktake_entries')
      .update({
        quantity: line.quantity,
        location_id: shelf.id,
        boxes: null,
        per_box: null,
        ...(line.photo ? { photo_path: line.photo } : {}),
      })
      .eq('id', old[0]!.id)
      .select('id');
    if (error) return { error: error.message };
    if (!done?.length) return { error: 'ეს სხვა თანამშრომელმა ჩაწერა — შეცვლა მენეჯერს შეუძლია.' };
    if (old.length > 1)
      await supabase
        .from('stocktake_entries')
        .delete()
        .in(
          'id',
          old.slice(1).map((e) => e.id),
        );
  } else {
    const r = await addEntry(stocktakeId, shelf.id, {
      productId: line.productId,
      unknownLabel: null,
      quantity: line.quantity,
      boxes: null,
      perBox: null,
      clientKey: line.clientKey,
      newPhoto: line.photo ?? null,
    });
    if (r.error) return { error: r.error };
  }
  // The shelf shows in the manager's list of shelves; there is nothing to close.
  await supabase.from('stocktake_zones').upsert(
    {
      company_id: session.company.id,
      stocktake_id: stocktakeId,
      location_id: shelf.id,
      counter_id: session.userId,
      status: 'done',
      done_at: new Date().toISOString(),
    },
    { onConflict: 'stocktake_id,location_id', ignoreDuplicates: true },
  );
  return { shelf: shelf.code };
}
