/** One balance file loaded into a stocktake, and how many of the product it held. */
export type BookState = { stocktake: string; warehouse: string; at: string; qty: number };
export type Move = {
  at: string;
  warehouse: string;
  /** null: the first balance known, nothing to compare it with. */
  from: number | null;
  to: number;
};

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * How the balance of one product changed from one loaded file to the next, by
 * warehouse, newest first. A file that changed nothing makes no row; a product
 * missing from a file stands at nought there.
 */
export function bookMoves(states: BookState[]): Move[] {
  const by = new Map<string, BookState[]>();
  for (const s of states) by.set(s.stocktake, [...(by.get(s.stocktake) ?? []), s]);
  const out: Move[] = [];
  for (const list of by.values()) {
    let prev: number | null = null;
    for (const s of list.sort((a, b) => a.at.localeCompare(b.at))) {
      const to = r3(s.qty);
      // Not in the first files: its history begins where it first appears.
      if (prev === null && !to) continue;
      if (to !== prev) out.push({ at: s.at, warehouse: s.warehouse, from: prev, to });
      prev = to;
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export type Batch = {
  expiry: string;
  where: string;
  shelf: string | null;
  qty: number;
  from: 'book' | 'count' | 'putaway' | 'receipt';
  at: string;
};
export type ExpiryRow = Batch & { days: number };

/**
 * Batches by expiry date, soonest first; the same date, place and source are
 * added up and the latest day kept. `today`: YYYY-MM-DD.
 */
export function byExpiry(batches: Batch[], today: string): ExpiryRow[] {
  const rows = new Map<string, Batch>();
  for (const b of batches) {
    const key = [b.expiry, b.where, b.shelf, b.from].join('|');
    const had = rows.get(key);
    rows.set(
      key,
      had
        ? { ...had, qty: r3(had.qty + b.qty), at: had.at > b.at ? had.at : b.at }
        : { ...b, qty: r3(b.qty) },
    );
  }
  const day = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86_400_000;
  return [...rows.values()]
    .map((b) => ({ ...b, days: day(b.expiry) - day(today) }))
    .sort((a, b) => a.days - b.days || a.where.localeCompare(b.where, 'ka'));
}

/**
 * Whether a photo of a shelf can show a product counted on it. Counters
 * photograph as they go, so a photo taken after others were counted but before
 * this product was reached shows another part of the shelf. A photo taken
 * before any count shows the shelf whole.
 */
export function mayShow(photoAt: string, countedAt: string[], shelfFrom: string): boolean {
  const at = Date.parse(photoAt);
  return at < Date.parse(shelfFrom) || countedAt.some((t) => Date.parse(t) <= at);
}
