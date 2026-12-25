/** One product's difference in one warehouse (the act's figure: re-check included). */
export type WarehouseDiff = {
  productId: string;
  name: string;
  code: string;
  diff: number;
  cost: number | null;
};

export type BetweenRow = {
  id: string;
  name: string;
  code: string;
  /** Warehouse (stocktake id) → difference; none where it matched. */
  diffs: Record<string, number>;
  /** How much of the surplus covers the shortage elsewhere. */
  covered: number;
  price: number;
  sum: number;
};

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Products that are a surplus in one warehouse and a shortage in another
 * (Giorgi, 25.12): likely written off or moved in the wrong place. The dearest first.
 */
export function betweenWarehouses(list: { id: string; lines: WarehouseDiff[] }[]): BetweenRow[] {
  const all = new Map<string, BetweenRow>();
  for (const w of list)
    for (const l of w.lines) {
      if (!l.diff) continue;
      const row = all.get(l.productId) ?? {
        id: l.productId,
        name: l.name,
        code: l.code,
        diffs: {},
        covered: 0,
        price: 0,
        sum: 0,
      };
      row.diffs[w.id] = r3((row.diffs[w.id] ?? 0) + l.diff);
      row.price ||= l.cost ?? 0;
      all.set(l.productId, row);
    }
  return [...all.values()]
    .map((row) => {
      const v = Object.values(row.diffs);
      const plus = v.filter((x) => x > 0).reduce((a, x) => a + x, 0);
      const minus = v.filter((x) => x < 0).reduce((a, x) => a - x, 0);
      const covered = r3(Math.min(plus, minus));
      return { ...row, covered, sum: Math.round(covered * row.price * 100) / 100 };
    })
    .filter((row) => row.covered > 0)
    .sort((a, b) => b.sum - a.sum || a.name.localeCompare(b.name, 'ka'));
}
