import type { SupabaseClient } from '@supabase/supabase-js';
import { allPoolMarks } from './pool-lines';
import { inTurns } from './pool-stats';

/**
 * The stock count act in the shape of a Balance (1C) "ინვენტარიზაცია"
 * document: one line per product — article, name, main barcode, unit,
 * book quantity, counted quantity, difference, price, comment (shelves).
 * Used by the act page and its Excel download.
 */
export type ActLine = {
  /** The product (none for an unknown label). */
  productId?: string;
  n: number;
  sku: string;
  name: string;
  barcode: string;
  unit: string;
  book: number;
  counted: number;
  diff: number;
  cost: number | null;
  comment: string;
  /** The product's group (category). */
  group: string;
  /** Shelves it was counted on; media = the shelf's own photos/videos. */
  shelves: { id: string; code: string; media: number; photos: number; videos: number }[];
  /** Link to the photo taken of this product in this stocktake (new products), if any. */
  photo: string | null;
  /** In the cycle (0073): times counted, counts differ, who re-checked it. */
  times?: number;
  differ?: boolean;
  checkedBy?: string | null;
  /** When it was last counted (its latest line, ISO), shown in the act (Giorgi, 08.12). */
  countedAt?: string | null;
  /** The book has this product without a shelf: its book is the whole warehouse's. */
  wholeWarehouse?: boolean;
  /**
   * The photo check of its shelves (last check of each shelf, summed): how
   * many the photos show and whether that agrees with the count.
   */
  photoCheck?: { detected: number; status: 'match' | 'mismatch' | 'partial' | 'unknown' };
};

export type ActData = {
  lines: ActLine[];
  hasCost: boolean;
  totals: {
    book: number;
    counted: number;
    diff: number;
    plus: number;
    minus: number;
    bookSum: number;
    countedSum: number;
    plusSum: number;
    minusSum: number;
  };
  team: string[];
  /**
   * Open stocktake: only closed shelves are compared; the book on shelves
   * not closed yet is "remaining". Closed stocktake: everything (left = 0).
   */
  left: { qty: number; sum: number; shelves: number; skus: number };
  final: boolean;
};

type Book = {
  product_id: string;
  book_qty: number;
  unit_cost: number | null;
  location_id: string | null;
};
type Entry = {
  product_id: string | null;
  photo_path: string | null;
  unknown_label: string | null;
  quantity: number;
  location_id: string;
  updated_at?: string | null;
};

/** Balance shows units in full words. */
export const unitWord = (u?: string | null) =>
  !u || u === 'pcs' || u === 'ც' ? 'ცალი' : u === 'kg' ? 'კგ' : u === 'l' ? 'ლ' : u;

async function pages<T>(
  make: (from: number, to: number) => PromiseLike<{ data: T[] | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 200000; from += 1000) {
    const { data } = await make(from, from + 999);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function stockActData(
  supabase: SupabaseClient,
  id: string,
  /** false: without "counted twice / re-checked by" (slow, and the dashboard does not show them). */
  { marks: withMarks = true }: { marks?: boolean } = {},
): Promise<ActData> {
  const [book, entries, { data: zones }] = await Promise.all([
    pages<Book>((a, b) =>
      supabase
        .from('stocktake_book')
        .select('product_id, book_qty, unit_cost, location_id')
        .eq('stocktake_id', id)
        .range(a, b),
    ),
    pages<Entry>((a, b) =>
      supabase
        .from('stocktake_entries')
        .select('product_id, unknown_label, quantity, location_id, photo_path, updated_at')
        .eq('stocktake_id', id)
        .range(a, b),
    ),
    supabase
      .from('stocktake_zones')
      .select('location_id, status, locations (code), user_profiles (full_name, email)')
      .eq('stocktake_id', id)
      .returns<
        {
          location_id: string;
          status: string;
          locations: { code: string } | null;
          user_profiles: { full_name: string | null; email: string } | null;
        }[]
      >(),
  ]);
  const shelfCode = new Map((zones ?? []).map((z) => [z.location_id, z.locations?.code ?? '']));
  // A balance shelf never opened in the count (a provisional code from the
  // file; the real shelves got QR codes on site) counts as no shelf: compared
  // product by product over the whole warehouse (same rule as stocktake_stats4).
  for (const b of book) if (b.location_id && !shelfCode.has(b.location_id)) b.location_id = null;
  const { data: stRow } = await supabase
    .from('stocktakes')
    .select('status')
    .eq('id', id)
    .maybeSingle<{ status: string }>();
  const final = stRow?.status === 'closed';
  const doneShelves = new Set(
    (zones ?? []).filter((z) => z.status === 'done').map((z) => z.location_id),
  );
  const onClosed = (lid: string | null) => final || (!!lid && doneShelves.has(lid));
  // The difference comes from the product's whole balance (every shelf): it
  // is compared as soon as the product is counted on a closed shelf, or one
  // of its balance shelves is closed (not found there = shortage), or the
  // stocktake is closed. Until then it is "remaining". Booked on X, counted on
  // Y, 3 and 3 = no difference. (Same rule as stocktake_stats4, 0062.)
  const total = new Map<string, number>();
  const bookDone = new Set<string>();
  // Products whose book lines carry no shelf: shown as "მთელ საწყობში".
  const shelved = new Set(book.filter((b) => b.location_id).map((b) => b.product_id));
  const wholeWarehouse = new Set(
    book.filter((b) => !b.location_id && !shelved.has(b.product_id)).map((b) => b.product_id),
  );
  for (const b of book) {
    total.set(b.product_id, (total.get(b.product_id) ?? 0) + Number(b.book_qty));
    if (b.location_id && onClosed(b.location_id)) bookDone.add(b.product_id);
  }
  const countedDone = new Set<string>();
  for (const e of entries)
    if (e.product_id && onClosed(e.location_id)) countedDone.add(e.product_id);
  const engaged = (pid: string) => final || countedDone.has(pid) || bookDone.has(pid);
  const matched = new Map<string, number>();
  for (const [pid, q] of total) matched.set(pid, engaged(pid) ? q : 0);
  const left = { qty: 0, sum: 0, shelves: 0, skus: 0 };
  {
    const leftShelves = new Set<string>();
    const leftSkus = new Set<string>();
    const cost = new Map<string, number>();
    for (const b of book) if (b.unit_cost != null) cost.set(b.product_id, Number(b.unit_cost));
    if (!final)
      for (const b of book) {
        if (engaged(b.product_id)) continue;
        const q = Number(b.book_qty);
        if (!q) continue;
        left.qty += q;
        left.sum += q * (cost.get(b.product_id) ?? 0);
        leftSkus.add(b.product_id);
        if (b.location_id) leftShelves.add(b.location_id);
      }
    left.shelves = leftShelves.size;
    left.skus = leftSkus.size;
  }
  const { data: media } = await supabase
    .from('stocktake_media')
    .select('location_id, path, kind')
    .eq('stocktake_id', id)
    .returns<{ location_id: string; path: string; kind: string }[]>();
  const mediaCount = new Map<string, { photos: number; videos: number }>();
  // Photos of single lines (new products) are not the shelf's photos.
  for (const m of (media ?? []).filter((x) => !/\/product-[^/]+$/.test(x.path))) {
    const c = mediaCount.get(m.location_id) ?? { photos: 0, videos: 0 };
    if (m.kind === 'video') c.videos += 1;
    else c.photos += 1;
    mediaCount.set(m.location_id, c);
  }
  // The last photo check of every shelf (Giorgi, 10.12: checked photos go
  // into the act). Managers read all checks of their own company (RLS).
  const { data: checks } = await supabase
    .from('shelf_ai_checks')
    .select('location_id, result, created_at')
    .eq('stocktake_id', id)
    .order('created_at', { ascending: false })
    .returns<
      {
        location_id: string;
        result: { items?: { product_id?: string; detected?: number; status?: string }[] } | null;
        created_at: string;
      }[]
    >();
  const rank = { match: 0, partial: 1, unknown: 2, mismatch: 3 } as const;
  type Pc = NonNullable<ActLine['photoCheck']>;
  const photoCheckOf = new Map<string, Pc>();
  const checkedShelves = new Set<string>();
  for (const c of checks ?? []) {
    if (checkedShelves.has(c.location_id)) continue; // older check of the same shelf
    checkedShelves.add(c.location_id);
    for (const it of c.result?.items ?? []) {
      if (!it.product_id) continue;
      const st = (it.status ?? 'unknown') as Pc['status'];
      const prev = photoCheckOf.get(it.product_id);
      photoCheckOf.set(it.product_id, {
        detected: (prev?.detected ?? 0) + Number(it.detected ?? 0),
        status:
          prev && rank[prev.status] > (rank[st] ?? 2) ? prev.status : st in rank ? st : 'unknown',
      });
    }
  }
  const shelfList = (ids: Set<string>) =>
    [...ids]
      .map((lid) => {
        const c = mediaCount.get(lid) ?? { photos: 0, videos: 0 };
        return { id: lid, code: shelfCode.get(lid) ?? '', media: c.photos + c.videos, ...c };
      })
      .sort((a, b) => a.code.localeCompare(b.code, 'ka', { numeric: true }));

  const rows = new Map<
    string,
    { book: number; counted: number; cost: number | null; shelves: Set<string>; at: string | null }
  >();
  const row = (pid: string) => {
    let r = rows.get(pid);
    if (!r) rows.set(pid, (r = { book: 0, counted: 0, cost: null, shelves: new Set(), at: null }));
    return r;
  };
  // A price from any book line (a surplus found on a closed shelf may be
  // booked on a shelf still open).
  const price = new Map<string, number>();
  for (const b of book) if (b.unit_cost != null) price.set(b.product_id, Number(b.unit_cost));
  for (const [pid, q] of matched) {
    if (!q) continue;
    const r = row(pid);
    r.book += q;
    r.cost = r.cost ?? price.get(pid) ?? null;
  }
  const unknown = new Map<string, { qty: number; shelves: Set<string> }>();
  for (const e of entries) {
    // Lines of a shelf still being counted wait until the shelf is closed.
    if (!onClosed(e.location_id)) continue;
    const code = e.location_id;
    if (!e.product_id) {
      const k = e.unknown_label ?? '?';
      const u = unknown.get(k) ?? { qty: 0, shelves: new Set<string>() };
      u.qty += Number(e.quantity);
      if (code) u.shelves.add(code);
      unknown.set(k, u);
      continue;
    }
    const r = row(e.product_id);
    r.cost = r.cost ?? price.get(e.product_id) ?? null;
    r.counted += Number(e.quantity);
    if (code) r.shelves.add(code);
    if (e.updated_at && (!r.at || e.updated_at > r.at)) r.at = e.updated_at;
  }

  const ids = [...rows.keys()];
  const info = new Map<
    string,
    {
      name: string;
      sku: string;
      barcode: string | null;
      unit: string;
      category_id: string | null;
      image_url: string | null;
    }
  >();
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 300) chunks.push(ids.slice(i, i + 300));
  await inTurns(chunks, 3, async (part) => {
    const { data } = await supabase
      .from('products')
      .select('id, name, sku, barcode, unit, category_id, image_url')
      .in('id', part);
    for (const p of data ?? []) info.set(p.id, p);
  });
  // Product photos of counted products, as links that work for a week.
  const photoOf = new Map<string, string>();
  {
    // Only a photo taken in this very stocktake (a new product's line), not
    // the product's picture from some earlier count.
    const taken = new Map<string, string>();
    for (const e of entries)
      if (e.product_id && e.photo_path && onClosed(e.location_id))
        taken.set(e.product_id, e.photo_path);
    const want = [...taken.entries()].filter(([pid]) => rows.get(pid)?.counted);
    const stored = want.filter(([, path]) => !/^https?:\/\//.test(path));
    for (const [pid, path] of want) if (/^https?:\/\//.test(path)) photoOf.set(pid, path);
    for (let i = 0; i < stored.length; i += 100) {
      const part = stored.slice(i, i + 100);
      const { data } = await supabase.storage.from('stocktake-media').createSignedUrls(
        part.map(([, path]) => path),
        60 * 60 * 24 * 7,
      );
      (data ?? []).forEach((d, j) => d.signedUrl && photoOf.set(part[j][0], d.signedUrl));
    }
  }
  const { data: cats } = await supabase.from('categories').select('id, name');
  const catName = new Map((cats ?? []).map((c) => [c.id as string, c.name as string]));

  const lines: ActLine[] = [...rows.entries()]
    .map(([pid, r]) => {
      const p = info.get(pid);
      return {
        productId: pid,
        n: 0,
        sku: p?.sku ?? '',
        name: p?.name ?? '',
        barcode: p?.barcode ?? p?.sku ?? '',
        unit: unitWord(p?.unit),
        book: r.book,
        counted: r.counted,
        diff: r.counted - r.book,
        cost: r.cost,
        comment: '',
        group: p?.category_id ? (catName.get(p.category_id) ?? '') : '',
        shelves: shelfList(r.shelves),
        countedAt: r.at,
        photo: photoOf.get(pid) ?? null,
        wholeWarehouse: wholeWarehouse.has(pid) || undefined,
        photoCheck: photoCheckOf.get(pid),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ka'));
  for (const [label, u] of unknown)
    lines.push({
      n: 0,
      sku: '',
      name: `❓ ${label}`,
      barcode: '',
      unit: 'ცალი',
      book: 0,
      counted: u.qty,
      diff: u.qty,
      cost: null,
      comment: 'უცნობი პროდუქტი',
      group: '',
      shelves: shelfList(u.shelves),
      photo: null,
    });
  lines.forEach((l, i) => (l.n = i + 1));

  const totals = {
    book: 0,
    counted: 0,
    diff: 0,
    plus: 0,
    minus: 0,
    bookSum: 0,
    countedSum: 0,
    plusSum: 0,
    minusSum: 0,
  };
  for (const l of lines) {
    const c = l.cost ?? 0;
    totals.book += l.book;
    totals.counted += l.counted;
    totals.diff += l.diff;
    totals.bookSum += l.book * c;
    totals.countedSum += l.counted * c;
    if (l.diff > 0) {
      totals.plus += l.diff;
      totals.plusSum += l.diff * c;
    }
    if (l.diff < 0) {
      totals.minus -= l.diff;
      totals.minusSum -= l.diff * c;
    }
  }
  const team = [
    ...new Set(
      (zones ?? [])
        .map((z) => z.user_profiles?.full_name ?? z.user_profiles?.email)
        .filter(Boolean),
    ),
  ] as string[];
  // Small marks from the whole cycle: counted more than once, re-checked by.
  if (withMarks) {
    const { data: me } = await supabase
      .from('stocktakes')
      .select('cycle_id')
      .eq('id', id)
      .maybeSingle<{ cycle_id: string | null }>();
    let cycleIds = [id];
    if (me?.cycle_id) {
      const { data: sibs } = await supabase
        .from('stocktakes')
        .select('id')
        .eq('cycle_id', me.cycle_id)
        .returns<{ id: string }[]>();
      cycleIds = (sibs ?? []).map((x) => x.id);
    }
    const marks = await allPoolMarks(supabase, cycleIds);
    for (const l of lines) {
      const m = l.productId ? marks.get(l.productId) : undefined;
      if (!m) continue;
      l.times = m.times;
      l.differ = m.differ;
      l.checkedBy = m.checked_by;
      const note = [
        m.times > 1 ? `${m.times}-ჯერ დათვლილი${m.differ ? ', განსხვავებით' : ''}` : '',
        m.checked_by ? `გადაამოწმა: ${m.checked_by}` : '',
      ].filter(Boolean);
      if (note.length) l.comment = [l.comment, ...note].filter(Boolean).join('; ');
    }
  }
  return { lines, hasCost: lines.some((l) => l.cost != null), totals, team, left, final };
}
