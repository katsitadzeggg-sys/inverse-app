/** One count of one product: when, in which warehouse, how many, the difference. */
export type HistoryRow = {
  id: string;
  number: string;
  warehouse: string;
  /** count: the stocktake (missed forms included); review: re-check; second: blind second count. */
  what: 'count' | 'review' | 'second';
  at: string;
  shelves: string[];
  who: string[];
  book: number;
  counted: number;
  diff: number;
  /** The difference in money; null without a price. */
  sum: number | null;
  archived: boolean;
  /** Part of `counted` that came from missed forms. */
  missed: number;
};
export type HistoryStocktake = {
  id: string;
  number: string;
  branch: string;
  cycle_id: string | null;
  kind: string;
  form_kind: string | null;
  created_at: string;
  archived_at: string | null;
};
export type HistoryEntry = {
  stocktake_id: string;
  quantity: number;
  at: string;
  shelf: string | null;
  who: string | null;
  second?: boolean;
};
export type HistoryBook = { stocktake_id: string; qty: number; cost: number | null };

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const uniq = (v: (string | null)[]) => [...new Set(v.filter((x): x is string => !!x))].sort();

/**
 * Every count of one product, newest first. A missed form is part of its
 * warehouse's stocktake, as in the act; a re-check has a balance of its own,
 * frozen when it was made. `waiting`: in the balance, not counted yet.
 */
export function productHistory(
  stocktakes: HistoryStocktake[],
  entries: HistoryEntry[],
  book: HistoryBook[],
): { rows: HistoryRow[]; waiting: { id: string; warehouse: string; book: number }[] } {
  const newestFirst = [...stocktakes].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const byId = new Map(stocktakes.map((s) => [s.id, s]));
  const home = (s: HistoryStocktake) =>
    s.form_kind === 'missed' && s.cycle_id
      ? (newestFirst.find(
          (x) =>
            !x.form_kind &&
            !x.archived_at === !s.archived_at &&
            (!s.archived_at || x.created_at <= s.created_at) &&
            x.cycle_id === s.cycle_id &&
            x.kind === s.kind,
        ) ?? s)
      : s;
  const groups = new Map<string, { st: HistoryStocktake; second: boolean; list: HistoryEntry[] }>();
  for (const e of entries) {
    const own = byId.get(e.stocktake_id);
    if (!own) continue;
    const st = home(own);
    const key = `${st.id}${e.second ? ':2' : ''}`;
    const g = groups.get(key) ?? { st, second: !!e.second, list: [] };
    g.list.push(e);
    groups.set(key, g);
  }
  const books = new Map<string, { qty: number; cost: number | null }>();
  for (const b of book) {
    const v = books.get(b.stocktake_id);
    books.set(b.stocktake_id, { qty: (v?.qty ?? 0) + b.qty, cost: b.cost ?? v?.cost ?? null });
  }
  const rows = [...groups.values()].map(({ st, second, list }): HistoryRow => {
    const b = books.get(st.id);
    const counted = r3(list.reduce((t, e) => t + e.quantity, 0));
    const diff = r3(counted - (b?.qty ?? 0));
    return {
      id: st.id,
      number: st.number,
      warehouse: st.branch,
      what: second ? 'second' : st.form_kind === 'review' ? 'review' : 'count',
      at: list.reduce((t, e) => (e.at > t ? e.at : t), list[0]!.at),
      shelves: uniq(list.map((e) => e.shelf)),
      who: uniq(list.map((e) => e.who)),
      book: r3(b?.qty ?? 0),
      counted,
      diff,
      sum: b?.cost == null ? null : diff * b.cost,
      archived: !!st.archived_at,
      missed: r3(list.filter((e) => e.stocktake_id !== st.id).reduce((t, e) => t + e.quantity, 0)),
    };
  });
  rows.sort((a, b) => b.at.localeCompare(a.at));
  const waiting = newestFirst
    .filter((s) => !s.form_kind && !s.archived_at && !groups.has(s.id))
    .flatMap((s) => {
      const q = r3(books.get(s.id)?.qty ?? 0);
      return q ? [{ id: s.id, warehouse: s.branch, book: q }] : [];
    });
  return { rows, waiting };
}
