/** One product of a re-check document: the balance, the first count, the second. */
export type ReviewLine = {
  id: string;
  code: string;
  name: string;
  unit: string;
  book: number;
  first: number;
  second: number | null;
  /** Second count − balance; null until it is re-counted. */
  diff: number | null;
  cost: number | null;
  /** ok: agrees with the balance; diff: a confirmed difference; todo: not re-counted (yet). */
  status: 'ok' | 'diff' | 'todo';
  /** Stands on several shelves and not all of them were re-counted. */
  partly: boolean;
  shelves1: string[];
  shelves2: string[];
  by1: string[];
  by2: string[];
  at1: string | null;
  at2: string | null;
  /** Every photo of the re-count, in the order taken. */
  photos: string[];
  /** Counted by photo: what the photos showed beside what was written (0117). */
  byPhoto?: { seen: number; wrote: number }[];
  /** It came in with a missed form. */
  missed?: boolean;
};

export type ReviewCount = {
  pid: string;
  qty: number;
  shelf: string | null;
  who: string | null;
  at: string;
  photos?: string[];
  photoQty?: number | null;
  missed?: boolean;
};
type Product = { id: string; code: string; name: string; unit: string };

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const uniq = (v: (string | null)[]) => [...new Set(v.filter((x): x is string => !!x))].sort();
const lastAt = (v: ReviewCount[]) =>
  v.length ? v.reduce((a, x) => (x.at > a ? x.at : a), v[0].at) : null;

/** Same rule as the counter's list (0103): two shelves are done when both were re-counted. */
export function reviewLines(
  book: { pid: string; qty: number; cost: number | null }[],
  products: Map<string, Product>,
  first: ReviewCount[],
  second: ReviewCount[],
): ReviewLine[] {
  const of = (rows: ReviewCount[]) => {
    const m = new Map<string, ReviewCount[]>();
    for (const r of rows) {
      const l = m.get(r.pid);
      if (l) l.push(r);
      else m.set(r.pid, [r]);
    }
    return m;
  };
  const one = of(first);
  const two = of(second);
  const books = new Map<string, { qty: number; cost: number | null }>();
  for (const b of book) {
    const v = books.get(b.pid);
    books.set(b.pid, { qty: (v?.qty ?? 0) + b.qty, cost: b.cost ?? v?.cost ?? null });
  }
  return [...books]
    .map(([pid, b]): ReviewLine => {
      const p = products.get(pid);
      const a = one.get(pid) ?? [];
      const c = two.get(pid) ?? [];
      const shelves1 = uniq(a.map((x) => x.shelf));
      const shelves2 = uniq(c.map((x) => x.shelf));
      const second = c.length ? r3(c.reduce((t, x) => t + x.qty, 0)) : null;
      const partly =
        second !== null && shelves1.length > 1 && !shelves1.every((s) => shelves2.includes(s));
      const diff = second === null ? null : r3(second - b.qty);
      return {
        id: pid,
        code: p?.code ?? '',
        name: p?.name ?? '—',
        unit: p?.unit ?? '',
        book: r3(b.qty),
        first: r3(a.reduce((t, x) => t + x.qty, 0)),
        second,
        diff,
        cost: b.cost,
        status: diff === null || partly ? 'todo' : diff === 0 ? 'ok' : 'diff',
        partly,
        shelves1,
        shelves2,
        by1: uniq(a.map((x) => x.who)),
        by2: uniq(c.map((x) => x.who)),
        at1: lastAt(a),
        at2: lastAt(c),
        photos: c.flatMap((x) => x.photos ?? []),
        ...(c.some((x) => x.photoQty != null)
          ? {
              byPhoto: c.flatMap((x) =>
                x.photoQty == null ? [] : [{ seen: x.photoQty, wrote: x.qty }],
              ),
            }
          : {}),
        ...(a.some((x) => x.missed) ? { missed: true } : {}),
      };
    })
    .sort((x, y) => x.name.localeCompare(y.name, 'ka'));
}

export type ReviewTotals = {
  all: number;
  ok: number;
  diff: number;
  todo: number;
  plusQty: number;
  plusSum: number;
  minusQty: number;
  minusSum: number;
  /** Differences without a price: not in the money. */
  noCost: number;
};

/** Only confirmed differences are added up: what is not re-counted is not one yet. */
/** The shelves a line's „თარო“ shows: of the re-count, else of the first one. */
export const shownShelves = (r: Pick<ReviewLine, 'shelves1' | 'shelves2'>) =>
  r.shelves2.length ? r.shelves2 : r.shelves1;

/** The columns without numbers are counted (Giorgi, 30.12); a shelf or person once. */
export function reviewCounts(rows: ReviewLine[]) {
  const distinct = (of: (r: ReviewLine) => string[]) => new Set(rows.flatMap(of)).size;
  return {
    ok: rows.filter((r) => r.status === 'ok').length,
    diff: rows.filter((r) => r.status === 'diff').length,
    todo: rows.filter((r) => r.status === 'todo').length,
    codes: rows.filter((r) => r.code).length,
    shelves: distinct(shownShelves),
    who: distinct((r) => r.by2),
    who1: distinct((r) => r.by1),
    photos: rows.reduce((t, r) => t + r.photos.length, 0),
  };
}

/** The totals under the re-check table, of the lines shown in it (Giorgi, 30.12). */
export function reviewSums(rows: ReviewLine[]) {
  const add = (list: ReviewLine[], of: (r: ReviewLine) => number | null | undefined) =>
    r3(list.reduce((t, r) => t + (of(r) ?? 0), 0));
  const gel = (list: ReviewLine[]) =>
    Math.round(list.reduce((t, r) => t + (r.diff ?? 0) * (r.cost ?? 0), 0) * 100) / 100;
  // Confirmed differences only, as in the figures above the table.
  const known = rows.filter((r) => r.status === 'diff');
  /** Every column with numbers in it (Giorgi, 30.12). */
  const of = (list: ReviewLine[], differing: ReviewLine[]) => ({
    n: list.length,
    counts: reviewCounts(list),
    book: add(list, (r) => r.book),
    first: add(list, (r) => r.first),
    second: add(list, (r) => r.second),
    diff: add(differing, (r) => r.diff),
    sum: gel(differing),
  });
  const plus = known.filter((r) => (r.diff ?? 0) > 0);
  const minus = known.filter((r) => (r.diff ?? 0) < 0);
  return { plus: of(plus, plus), minus: of(minus, minus), all: of(rows, known) };
}

export function reviewTotals(lines: ReviewLine[]): ReviewTotals {
  const t: ReviewTotals = {
    all: lines.length,
    ok: 0,
    diff: 0,
    todo: 0,
    plusQty: 0,
    plusSum: 0,
    minusQty: 0,
    minusSum: 0,
    noCost: 0,
  };
  for (const l of lines) {
    t[l.status] += 1;
    if (l.status !== 'diff' || !l.diff) continue;
    const sum = Math.abs(l.diff) * (l.cost ?? 0);
    if (!l.cost) t.noCost += 1;
    if (l.diff > 0) {
      t.plusQty = r3(t.plusQty + l.diff);
      t.plusSum += sum;
    } else {
      t.minusQty = r3(t.minusQty - l.diff);
      t.minusSum += sum;
    }
  }
  return t;
}
