import type { SupabaseClient } from '@supabase/supabase-js';
import type { Stocktake } from '@/types/database';
import { inTurns } from './pool-stats.ts';
import { readAll } from './read-all.ts';
import { finalRecount } from './recheck.ts';
import { stocktakeFamily } from './stage.ts';
import { shelfName } from './shelf-name.ts';

/**
 * The full count as one list (Giorgi, 30.12): first what differs, then what
 * was re-checked and proved right, then what was right from the start.
 */
export type FullGroup = 'none' | 'diff' | 'again' | 'ok';
export type FullRow = {
  pid: string;
  /** The balance the count is compared with. */
  book: number;
  /** The final count: the last re-check, else the first one; null = not counted (yet). */
  fact: number | null;
  diff: number | null;
  cost: number | null;
  shelves: string[];
  /** Where it was last seen; never found: where it was last looked for (Giorgi, 30.12). */
  shelf: string | null;
  at: string | null;
  /** Counted a second time / came in with a missed form. */
  again: boolean;
  missed: boolean;
  group: FullGroup;
  /** Agreed when it was counted; the balance has changed since. */
  moved: boolean;
};
export type FullCount = { pid: string; qty: number; shelf: string | null; at: string };
type Book = Map<string, { qty: number; cost: number | null }>;

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const byPid = (rows: FullCount[]) => {
  const m = new Map<string, FullCount[]>();
  for (const r of rows) {
    const l = m.get(r.pid);
    if (l) l.push(r);
    else m.set(r.pid, [r]);
  }
  return m;
};
const total = (l: FullCount[]) => r3(l.reduce((t, x) => t + x.qty, 0));
const shelvesOf = (l: FullCount[]) =>
  [...new Set(l.flatMap((x) => (x.shelf ? [x.shelf] : [])))].sort();
/** The newest line with a shelf, of those that found something if there are any. */
const seenOn = (l: FullCount[]) => {
  const on = l.filter((x) => x.shelf);
  const found = on.filter((x) => x.qty > 0);
  return (
    (found.length ? found : on).reduce<FullCount | null>(
      (a, x) => (!a || x.at > a.at ? x : a),
      null,
    )?.shelf ?? null
  );
};
const last = (l: FullCount[]) => l.reduce((a, x) => (x.at > a ? x.at : a), '') || null;

/**
 * `past`: the balances round the moment a product was counted. A product that
 * is not in the newest re-check had been cleared by then, so when its count
 * equals one of them, only sales and receipts moved it afterwards.
 */
export function fullRows(d: {
  book: Book;
  main: FullCount[];
  missed: FullCount[];
  reviews: { id: string; at: string; book: Book; lines: FullCount[] }[];
  past?: (pid: string, at: string) => number[];
}): FullRow[] {
  const main = byPid(d.main);
  const missed = byPid(d.missed);
  const reviews = [...d.reviews]
    .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
    .map((r) => ({ ...r, by: byPid(r.lines) }));
  const pids = new Set([...d.book.keys(), ...main.keys(), ...missed.keys()]);
  for (const r of reviews) for (const p of [...r.book.keys(), ...r.by.keys()]) pids.add(p);
  const out: FullRow[] = [];
  for (const pid of pids) {
    const extra = missed.get(pid) ?? [];
    const first = [...(main.get(pid) ?? []), ...extra];
    const re = finalRecount(
      shelvesOf(first),
      reviews.flatMap((r) => {
        const l = r.by.get(pid);
        return l ? [{ form: r.id, at: r.at, qty: total(l), shelves: shelvesOf(l) }] : [];
      }),
    );
    const form = reviews.find((r) => r.book.has(pid));
    const now = d.book.get(pid);
    let book = r3((form ? form.book.get(pid)! : now)?.qty ?? 0);
    const cost = (form && form.book.get(pid)!.cost) ?? now?.cost ?? null;
    const lines = re ? reviews.find((r) => r.id === re.form)!.by.get(pid)! : first;
    // In a re-check, but not (wholly) counted there yet: no result to show.
    const waits = !!form && re?.form !== form.id;
    const fact = !lines.length || waits ? null : re ? re.qty : total(first);
    if (fact === null && book === 0) continue;
    const at = last(lines);
    if (fact !== null && fact !== book && (!form || form !== reviews[0])) {
      const then = [r3(now?.qty ?? 0), ...(at ? (d.past?.(pid, at) ?? []) : [])];
      if (then.some((q) => r3(q) === fact)) book = fact;
    }
    const diff = fact === null ? null : r3(fact - book);
    out.push({
      pid,
      book,
      fact,
      diff,
      cost,
      shelves: shelvesOf(lines),
      shelf: seenOn([...first, ...reviews.flatMap((r) => r.by.get(pid) ?? [])]),
      at,
      again: !!re,
      missed: extra.length > 0,
      group: diff === null ? 'none' : diff !== 0 ? 'diff' : re ? 'again' : 'ok',
      moved: diff === 0 && book !== r3(now?.qty ?? 0),
    });
  }
  return out;
}

/** The balances before and after a moment, out of the loaded versions. */
export function pastOf(
  versions: { id: string; loaded_at: string; lines: number | null }[],
  log: { version_id: string; product_id: string; qty: number }[],
) {
  // A load repeated in the same second: only the whole one counts.
  const whole = new Map<string, (typeof versions)[number]>();
  for (const v of versions) {
    const k = whole.get(v.loaded_at);
    if (!k || (v.lines ?? 0) > (k.lines ?? 0)) whole.set(v.loaded_at, v);
  }
  const vs = [...whole.values()]
    .map((v) => ({ id: v.id, t: Date.parse(v.loaded_at) }))
    .sort((a, b) => a.t - b.t);
  const qty = new Map<string, number>();
  for (const l of log) {
    const k = `${l.version_id} ${l.product_id}`;
    qty.set(k, (qty.get(k) ?? 0) + Number(l.qty));
  }
  return (pid: string, at: string) => {
    const t = Date.parse(at);
    return [vs.findLast((v) => v.t <= t), vs.find((v) => v.t > t)].flatMap((v) =>
      v ? [qty.get(`${v.id} ${pid}`) ?? 0] : [],
    );
  };
}

export type FullLine = FullRow & { code: string; name: string; unit: string };

const ORDER: Record<FullGroup, number> = { none: 0, diff: 1, again: 2, ok: 3 };

/** Read with the caller's rights: row-level security keeps it inside the company. */
export async function loadFullAct(
  supabase: SupabaseClient,
  st: Pick<Stocktake, 'id' | 'branch'>,
  unitWord: (u: string | null) => string,
): Promise<FullLine[]> {
  const family = await stocktakeFamily(supabase, st.id);
  const root = family.find((s) => !s.form_kind);
  if (!root) throw new Error('მთავარი აღწერა ვერ მოიძებნა');
  const ids = (kind: string) => family.filter((s) => s.form_kind === kind).map((s) => s.id);
  const counts = async (of: string[]): Promise<FullCount[]> =>
    of.length
      ? (
          await readAll<{
            product_id: string;
            quantity: number;
            created_at: string;
            locations: { code: string } | null;
          }>((a, b) =>
            supabase
              .from('stocktake_entries')
              .select('product_id, quantity, created_at, locations (code)')
              .in('stocktake_id', of)
              .not('product_id', 'is', null)
              .order('id')
              .range(a, b)
              .returns<never[]>(),
          )
        ).map((e) => ({
          pid: e.product_id,
          qty: Number(e.quantity),
          at: e.created_at,
          shelf: e.locations?.code ? shelfName(st.branch, e.locations.code) : null,
        }))
      : [];
  const bookOf = async (id: string) => {
    const m: Book = new Map();
    const rows = await readAll<{ product_id: string; book_qty: number; unit_cost: number | null }>(
      (a, b) =>
        supabase
          .from('stocktake_book')
          .select('product_id, book_qty, unit_cost')
          .eq('stocktake_id', id)
          .order('id')
          .range(a, b),
    );
    for (const r of rows) {
      const v = m.get(r.product_id);
      m.set(r.product_id, {
        qty: (v?.qty ?? 0) + Number(r.book_qty),
        cost: r.unit_cost == null ? (v?.cost ?? null) : Number(r.unit_cost),
      });
    }
    return m;
  };
  const [book, main, missed, reviews] = await Promise.all([
    bookOf(root.id),
    counts([root.id]),
    counts(ids('missed')),
    Promise.all(
      family
        .filter((s) => s.form_kind === 'review')
        .map(async (s) => {
          const [b, lines] = await Promise.all([bookOf(s.id), counts([s.id])]);
          return { id: s.id, at: s.created_at, book: b, lines };
        }),
    ),
  ]);
  const parts = (v: string[], n: number) =>
    Array.from({ length: Math.ceil(v.length / n) }, (_, i) => v.slice(i * n, (i + 1) * n));
  const d = { book, main, missed, reviews };
  let rows = fullRows(d);
  // Differences outside the newest re-check: what did the balance say then?
  const newest = [...reviews].sort((a, b) => b.at.localeCompare(a.at))[0];
  const ask = rows.filter((r) => r.group === 'diff' && !newest?.book.has(r.pid)).map((r) => r.pid);
  if (ask.length) {
    const { data: versions, error } = await supabase
      .from('stocktake_book_versions')
      .select('id, loaded_at, lines')
      .eq('stocktake_id', root.id)
      .eq('status', 'replaced');
    if (error) throw new Error(error.message);
    const log = (
      await inTurns(parts(ask, 100), 4, (p) =>
        readAll<{ version_id: string; product_id: string; qty: number }>((a, b) =>
          supabase
            .from('stocktake_book_log')
            .select('version_id, product_id, qty')
            .eq('stocktake_id', root.id)
            .in('product_id', p)
            .order('id')
            .range(a, b),
        ),
      )
    ).flat();
    rows = fullRows({ ...d, past: pastOf(versions ?? [], log) });
  }
  const info = new Map<string, { code: string; name: string; unit: string }>();
  await inTurns(
    parts(
      rows.map((r) => r.pid),
      300,
    ),
    4,
    async (p) => {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, barcode, sku, unit')
        .in('id', p);
      if (error) throw new Error(error.message);
      for (const x of data ?? [])
        info.set(x.id, {
          code: x.barcode ?? x.sku ?? '',
          name: x.name,
          unit: unitWord(x.unit),
        });
    },
  );
  return rows
    .map((r) => ({ ...r, ...(info.get(r.pid) ?? { code: '', name: '—', unit: '' }) }))
    .sort((a, b) => ORDER[a.group] - ORDER[b.group] || a.name.localeCompare(b.name, 'ka'));
}

export type ActFigures = {
  /** Products with a result, and those of them found on the shelves. */
  checked: number;
  found: number;
  /** Stood in the balance and was not found at all; the rest of `checked` was nought in both. */
  missing: number;
  /** Counted quantity by unit: pieces and kilograms are not added up. */
  units: [string, number][];
  value: number;
  noCost: number;
  plus: { n: number; sum: number };
  minus: { n: number; sum: number };
};

/** The figures of the act's text; products not counted yet are left out. */
export function actFigures(rows: Pick<FullLine, 'fact' | 'diff' | 'cost' | 'unit'>[]): ActFigures {
  const done = rows.filter((r) => r.fact !== null);
  const units = new Map<string, number>();
  for (const r of done) if (r.fact) units.set(r.unit, r3((units.get(r.unit) ?? 0) + r.fact));
  const side = (sign: 1 | -1) => {
    const l = done.filter((r) => r.diff! * sign > 0);
    return { n: l.length, sum: l.reduce((t, r) => t + r.diff! * (r.cost ?? 0), 0) };
  };
  return {
    checked: done.length,
    found: done.filter((r) => r.fact! > 0).length,
    missing: done.filter((r) => !r.fact && r.diff! < 0).length,
    units: [...units].sort((a, b) => b[1] - a[1]),
    value: done.reduce((t, r) => t + r.fact! * (r.cost ?? 0), 0),
    noCost: done.filter((r) => !r.cost && (r.fact || r.diff)).length,
    plus: side(1),
    minus: side(-1),
  };
}
