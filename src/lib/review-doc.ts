import type { SupabaseClient } from '@supabase/supabase-js';
import type { Stocktake } from '@/types/database';
import { readAll } from './read-all';
import { shelfName } from './shelf-name';
import { unitWord } from './stock-act';
import { reviewLines, type ReviewCount, type ReviewLine } from './review-lines';

type Entry = {
  product_id: string;
  quantity: number;
  created_at: string;
  photo_path: string | null;
  locations: { code: string } | null;
  user_profiles: { full_name: string | null; email: string } | null;
};
const CHUNK = 200;

/**
 * The re-check form as a document of its own (Giorgi, 24.12: "ყველაზე
 * მნიშვნელოვანი დოკუმენტი"): its products with the balance frozen when it was
 * made, the counts before it and the re-count. Read with the caller's rights;
 * row-level security keeps it inside the company.
 */
export async function loadReview(
  supabase: SupabaseClient,
  st: Pick<Stocktake, 'id' | 'cycle_id' | 'kind' | 'branch'>,
  /** names: false — only the figures are wanted (the stocktakes list). */
  { photos = false, names = true }: { photos?: boolean; names?: boolean } = {},
): Promise<ReviewLine[]> {
  const { data: sibs } = st.cycle_id
    ? await supabase
        .from('stocktakes')
        .select('id, form_kind')
        .eq('cycle_id', st.cycle_id)
        .eq('kind', st.kind)
        .returns<{ id: string; form_kind: string | null }[]>()
    : { data: [] };
  const before = (sibs ?? []).filter((s) => s.form_kind !== 'review').map((s) => s.id);
  const entries = (ids: string[]) =>
    ids.length
      ? readAll<Entry>((a, b) =>
          supabase
            .from('stocktake_entries')
            .select(
              'product_id, quantity, created_at, photo_path, locations (code), user_profiles (full_name, email)',
            )
            .in('stocktake_id', ids)
            .not('product_id', 'is', null)
            .order('id')
            .range(a, b)
            .returns<Entry[]>(),
        )
      : Promise.resolve([]);
  const [book, one, two] = await Promise.all([
    readAll<{ product_id: string; book_qty: number; unit_cost: number | null }>((a, b) =>
      supabase
        .from('stocktake_book')
        .select('product_id, book_qty, unit_cost')
        .eq('stocktake_id', st.id)
        .order('id')
        .range(a, b),
    ),
    entries(before),
    entries([st.id]),
  ]);
  const pids = names ? [...new Set(book.map((b) => b.product_id))] : [];
  const parts = Array.from({ length: Math.ceil(pids.length / CHUNK) }, (_, i) =>
    pids.slice(i * CHUNK, (i + 1) * CHUNK),
  );
  const products = new Map(
    (
      await Promise.all(
        parts.map(async (ids) => {
          const { data, error } = await supabase
            .from('products')
            .select('id, name, barcode, sku, unit')
            .in('id', ids);
          if (error) throw new Error(error.message);
          return data ?? [];
        }),
      )
    )
      .flat()
      .map((p) => [
        p.id as string,
        {
          id: p.id as string,
          name: p.name as string,
          code: (p.barcode as string | null) ?? (p.sku as string) ?? '',
          unit: unitWord(p.unit as string | null),
        },
      ]),
  );
  const count = (e: Entry): ReviewCount => ({
    pid: e.product_id,
    qty: Number(e.quantity),
    shelf: e.locations?.code ? shelfName(st.branch, e.locations.code) : null,
    who: e.user_profiles?.full_name ?? e.user_profiles?.email ?? null,
    at: e.created_at,
    photo: e.photo_path,
  });
  const lines = reviewLines(
    book.map((b) => ({
      pid: b.product_id,
      qty: Number(b.book_qty),
      cost: b.unit_cost == null ? null : Number(b.unit_cost),
    })),
    products,
    one.map(count),
    two.map(count),
  );
  // Paths become links that work for an hour, or nothing.
  const url = new Map<string, string>();
  const paths = photos ? lines.flatMap((l) => (l.photo ? [l.photo] : [])) : [];
  for (let i = 0; i < paths.length; i += 100) {
    const { data } = await supabase.storage
      .from('stocktake-media')
      .createSignedUrls(paths.slice(i, i + 100), 60 * 60);
    for (const u of data ?? []) if (u.path && u.signedUrl) url.set(u.path, u.signedUrl);
  }
  return lines.map((l) => ({ ...l, photo: (l.photo && url.get(l.photo)) ?? null }));
}
