/** One stock count's figures from the database (0112). */
export type StageRow = {
  stocktake_id: string;
  book: number;
  counted: number;
  missed_open: boolean | null;
  missed_left: number | null;
  review_open: boolean | null;
  review_total: number | null;
  review_left: number | null;
};

/**
 * Per cent of the book's products counted, the missed form's finds included;
 * rounded down. Null without a book.
 */
export function countedPct(r: StageRow): number | null {
  if (!r.book) return null;
  const done = r.missed_left == null ? r.counted : r.book - r.missed_left;
  return Math.floor((done / r.book) * 100);
}

export type Stage = { step: 1 | 2 | 3 | 4; label: string };

export const CLOSED_STAGE: Stage = { step: 4, label: 'დასრულებულია' };

/**
 * Which stage a stock count is at (Giorgi, 30.12): 1 counting, 2 looking for
 * the missed, 3 re-check, 4 finished. The re-check still going on comes first;
 * a new re-check form brings a finished one back to 3.
 */
export function stageOf(r: StageRow): Stage {
  if (r.review_open && r.review_left)
    return { step: 3, label: `გადასამოწმებელი · დარჩა ${r.review_left} / ${r.review_total}` };
  if (r.missed_open && r.missed_left)
    return { step: 2, label: `გამორჩენილების ძებნა · დარჩა ${r.missed_left}` };
  if (r.review_open !== null) return CLOSED_STAGE;
  if (r.missed_open !== null) return { step: 2, label: 'გამორჩენილების ძებნა დასრულდა' };
  if (!r.book) return { step: 1, label: 'მიმდინარეობს დათვლა' };
  if (!r.counted) return { step: 1, label: 'დათვლილია 0%' };
  // Rounded down: 100% only when nothing is left.
  const pct = Math.floor((r.counted / r.book) * 100);
  return { step: 1, label: pct ? `დათვლილია ${pct}%` : 'დათვლილია 1%-ზე ნაკლები' };
}
