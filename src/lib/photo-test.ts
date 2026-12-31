export type PhotoTestLine = { id: string; name: string; qty: number; url: string | null };
export type PhotoTestResult = { seen: number | null; hidden: boolean; usd: number };

/** Small, middle and large quantities: the same number of each. */
export const BANDS: [number, number][] = [
  [2, 5],
  [6, 15],
  [16, 40],
];
export const PER_BAND = 8;

/** Which of the lines go into the test: PER_BAND from each band, one line per product. */
export function pickLines<T extends { product_id: string; quantity: number }>(rows: T[]): T[] {
  const used = new Set<string>();
  return BANDS.flatMap(([from, to]) => {
    const out: T[] = [];
    for (const r of rows) {
      const q = Number(r.quantity);
      if (out.length === PER_BAND) break;
      if (used.has(r.product_id) || !Number.isInteger(q) || q < from || q > to) continue;
      used.add(r.product_id);
      out.push(r);
    }
    return out;
  });
}

/** How the photo's numbers agree with what was counted by hand. */
export function score(rows: { qty: number; seen: number | null }[]) {
  const got = rows.filter((r): r is { qty: number; seen: number } => r.seen !== null);
  const off = (r: { qty: number; seen: number }) => Math.abs(r.seen - r.qty);
  return {
    all: rows.length,
    none: rows.length - got.length,
    exact: got.filter((r) => off(r) === 0).length,
    /** Within one piece or a tenth of the quantity. */
    near: got.filter((r) => off(r) > 0 && off(r) <= Math.max(1, r.qty * 0.1)).length,
    less: got.filter((r) => r.seen < r.qty).length,
    more: got.filter((r) => r.seen > r.qty).length,
  };
}
