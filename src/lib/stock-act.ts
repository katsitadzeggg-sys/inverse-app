import type { SupabaseClient } from '@supabase/supabase-js';
import { allPoolMarks } from './pool-lines';
import { missedFormsOf } from './missed-forms';
import { finalRecount, recheckLines, type Recount } from './recheck.ts';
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
  shelves: {
    id: string;
    code: string;
    media: number;
    photos: number;
    videos: number;
    /** Written on this shelf only in a missed form, not in the shelf's own count. */
    form?: boolean;
  }[];
  /** Counted in missed forms: quantity by form. Part of `counted`. */
  missed?: Record<string, number>;
  /** Re-checked: `counted` is the second count; this was the first. */
  first?: number;
  /** Link to the photo taken of this product in this stocktake (new products), if any. */
  photo: string | null;
  /** Its further photos (0117). */
  morePhotos?: string[];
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

/** A missed form as one document of the stocktake: several shelves, several counters. */
export type ActForm = {
  id: string;
  number: string;
  done: boolean;
  counters: string[];
  products: number;
  shelves: number;
  qty: number;
  photos: number;
  /** The last line written, ISO. */
  at: string | null;
};

export type ActData = {
  /** Missed forms counted into this stocktake (empty for most). */
  forms: ActForm[];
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
  more_photos: string[] | null;
  unknown_label: string | null;
  quantity: number;
  location_id: string;
  updated_at?: string | null;
  /** Its missed form; a line of the stocktake itself has none. */
  form?: string;
};
type FormEntry = Entry & {
  locations: { code: string } | null;
  user_profiles: { full_name: string | null; email: string } | null;
};

/** Balance shows units in full words. */
export const unitWord = (u?: string | null) =>
  // '#ERROR_undefined' came with a balance file: packed goods without a unit.
  !u || u === 'pcs' || u === 'ც' || u.startsWith('#')
    ? 'ცალი'
    : u === 'kg'
      ? 'კგ'
      : u === 'l'
        ? 'ლ'
        : u;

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
  const [book, entries, { data: zones }, forms, rechecks] = await Promise.all([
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
        .select(
          'product_id, unknown_label, quantity, location_id, photo_path, more_photos, updated_at',
        )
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
    missedFormsOf(supabase, id),
    recheckLines(supabase, id),
  ]);
  const shelfCode = new Map((zones ?? []).map((z) => [z.location_id, z.locations?.code ?? '']));
  // A balance shelf never opened in the count (a provisional code from the
  // file; the real shelves got QR codes on site) counts as no shelf: compared
  // product by product over the whole warehouse (same rule as stocktake_stats4).
  for (const b of book) if (b.location_id && !shelfCode.has(b.location_id)) b.location_id = null;
  // The missed forms' lines: counted like the rest. They have no shelf session
  // to close, so each line counts as soon as it is written.
  const formInfo: ActForm[] = [];
  for (const f of forms) {
    const lines = await pages<FormEntry>((a, b) =>
      supabase
        .from('stocktake_entries')
        .select(
          'product_id, unknown_label, quantity, location_id, photo_path, more_photos, updated_at, locations (code), user_profiles (full_name, email)',
        )
        .eq('stocktake_id', f.id)
        .order('id')
        .range(a, b)
        .returns<FormEntry[]>(),
    );
    const who = lines.map((l) => l.user_profiles?.full_name || l.user_profiles?.email || '');
    formInfo.push({
      id: f.id,
      number: f.number,
      done: f.status === 'closed',
      counters: [...new Set(who.filter(Boolean))],
      products: new Set(lines.map((l) => l.product_id ?? l.unknown_label)).size,
      shelves: new Set(lines.map((l) => l.location_id).filter(Boolean)).size,
      qty: lines.reduce((t, l) => t + Number(l.quantity), 0),
      photos: lines.filter((l) => l.photo_path).length,
      at: lines.reduce<string | null>(
        (t, l) => (l.updated_at && (!t || l.updated_at > t) ? l.updated_at : t),
        null,
      ),
    });
    for (const l of lines) {
      if (l.location_id && !shelfCode.has(l.location_id))
        shelfCode.set(l.location_id, l.locations?.code ?? '');
      entries.push({ ...l, form: f.id });
    }
  }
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
  const counts = (e: Entry) => !!e.form || onClosed(e.location_id);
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
  for (const e of entries) if (e.product_id && counts(e)) countedDone.add(e.product_id);
  // Re-checked products: the second count stands instead of the first one.
  const recount = new Map<string, Recount & { last: string | null }>();
  const recounters = new Set<string>();
  {
    const before = new Map<string, string[]>();
    for (const e of entries)
      if (e.product_id && e.location_id) {
        const l = before.get(e.product_id);
        if (l) l.push(e.location_id);
        else before.set(e.product_id, [e.location_id]);
      }
    const all = new Map<string, (Recount & { last: string | null })[]>();
    for (const f of rechecks) {
      const sums = new Map<string, Recount & { last: string | null }>();
      for (const l of f.lines) {
        const v = sums.get(l.product_id) ?? {
          form: f.form,
          at: f.at,
          qty: 0,
          shelves: [] as string[],
          last: null,
        };
        v.qty += Number(l.quantity);
        if (l.location_id) {
          if (!v.shelves.includes(l.location_id)) v.shelves.push(l.location_id);
          if (!shelfCode.has(l.location_id)) shelfCode.set(l.location_id, l.locations?.code ?? '');
        }
        if (l.updated_at && (!v.last || l.updated_at > v.last)) v.last = l.updated_at;
        sums.set(l.product_id, v);
        const who = l.user_profiles?.full_name || l.user_profiles?.email;
        if (who) recounters.add(who);
      }
      for (const [pid, v] of sums) all.set(pid, [...(all.get(pid) ?? []), v]);
    }
    for (const [pid, list] of all) {
      const v = finalRecount(before.get(pid) ?? [], list) as (typeof list)[number] | null;
      if (v) recount.set(pid, v);
      if (v) countedDone.add(pid);
    }
  }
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
  const shelfList = (ids: Set<string>, own?: Set<string>) =>
    [...ids]
      .map((lid) => {
        const c = mediaCount.get(lid) ?? { photos: 0, videos: 0 };
        return {
          id: lid,
          code: shelfCode.get(lid) ?? '',
          media: c.photos + c.videos,
          ...c,
          ...(own && !own.has(lid) ? { form: true } : {}),
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code, 'ka', { numeric: true }));

  const rows = new Map<
    string,
    {
      book: number;
      counted: number;
      cost: number | null;
      shelves: Set<string>;
      /** Shelves of the stocktake's own count (the rest come from missed forms). */
      own: Set<string>;
      missed: Record<string, number>;
      at: string | null;
    }
  >();
  const row = (pid: string) => {
    let r = rows.get(pid);
    if (!r)
      rows.set(
        pid,
        (r = {
          book: 0,
          counted: 0,
          cost: null,
          shelves: new Set(),
          own: new Set(),
          missed: {},
          at: null,
        }),
      );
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
    if (!counts(e)) continue;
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
    if (e.form) r.missed[e.form] = (r.missed[e.form] ?? 0) + Number(e.quantity);
    else if (code) r.own.add(code);
    if (e.updated_at && (!r.at || e.updated_at > r.at)) r.at = e.updated_at;
  }

  const firstCount = new Map<string, number>();
  for (const [pid, v] of recount) {
    const r = row(pid);
    r.cost = r.cost ?? price.get(pid) ?? null;
    firstCount.set(pid, r.counted);
    r.counted = v.qty;
    // Where it was found the second time; the first shelves stay listed too.
    for (const s of v.shelves) {
      r.shelves.add(s);
      r.own.add(s);
    }
    if (v.last && (!r.at || v.last > r.at)) r.at = v.last;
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
  const photoOf = new Map<string, string[]>();
  {
    // Only a photo taken in this very stocktake (a new product's line), not
    // the product's picture from some earlier count.
    const taken = new Map<string, string[]>();
    for (const e of entries)
      if (e.product_id && e.photo_path && counts(e))
        taken.set(e.product_id, [e.photo_path, ...(e.more_photos ?? [])]);
    const want = [...taken.entries()].filter(([pid]) => rows.get(pid)?.counted);
    const open = new Map<string, string>();
    const stored = want.flatMap(([, paths]) => paths).filter((p) => !/^https?:\/\//.test(p));
    for (let i = 0; i < stored.length; i += 100) {
      const { data } = await supabase.storage
        .from('stocktake-media')
        .createSignedUrls(stored.slice(i, i + 100), 60 * 60 * 24 * 7);
      for (const d of data ?? []) if (d.path && d.signedUrl) open.set(d.path, d.signedUrl);
    }
    for (const [pid, paths] of want) {
      const urls = paths.flatMap((p) => (/^https?:\/\//.test(p) ? p : (open.get(p) ?? [])));
      if (urls.length) photoOf.set(pid, urls);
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
        // The first count is not lost: it is in the comment when it was another.
        comment:
          firstCount.has(pid) && firstCount.get(pid) !== r.counted
            ? `I დათვლა: ${Math.round(firstCount.get(pid)! * 1000) / 1000}`
            : '',
        group: p?.category_id ? (catName.get(p.category_id) ?? '') : '',
        shelves: shelfList(r.shelves, r.own),
        missed: Object.keys(r.missed).length ? r.missed : undefined,
        first: firstCount.get(pid),
        countedAt: r.at,
        photo: photoOf.get(pid)?.[0] ?? null,
        ...(photoOf.get(pid)?.[1] ? { morePhotos: photoOf.get(pid)!.slice(1) } : {}),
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
      [
        ...(zones ?? []).map((z) => z.user_profiles?.full_name ?? z.user_profiles?.email),
        ...formInfo.flatMap((f) => f.counters),
        ...recounters,
      ].filter(Boolean),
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
  return {
    forms: formInfo,
    lines,
    hasCost: lines.some((l) => l.cost != null),
    totals,
    team,
    left,
    final,
  };
}
