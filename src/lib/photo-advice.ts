/** What the model reports about photos of one product. */
export type PhotoCount = {
  count: number;
  /** The photos show the product that was scanned. */
  same_product: boolean;
  /** Units are likely behind, under or inside what is seen. */
  hidden: boolean;
  /** 0–1: how sure it is of the number. */
  confidence: number;
};
export type PhotoAdvice = {
  /** A number the counter may take; null: count by hand. */
  qty: number | null;
  tone: 'ok' | 'warn';
  text: string;
};

/** Below this the number is not proposed at all. */
const SURE_MIN = 0.5;

/**
 * Pieces only: a photo cannot weigh or measure. `unit` as in the catalogue
 * ('#…' came with a balance file and means pieces).
 */
export const countableUnit = (unit?: string | null) =>
  !unit ||
  unit.startsWith('#') ||
  /^(ც|ცალი|pcs|pc|შეკვრა|ყუთი|კოლოფი|ბოთლი|ქილა)\.?$/i.test(unit.trim());

/** The model's report in the counter's words. It proposes; the counter decides. */
export function photoAdvice(c: PhotoCount): PhotoAdvice {
  const by = 'დათვალე ხელით.';
  if (!c.same_product)
    return { qty: null, tone: 'warn', text: `ფოტოზე სხვა პროდუქტი ჩანს. შეამოწმე და ${by}` };
  const n = Math.round(c.count);
  if (!Number.isFinite(n) || n <= 0 || c.confidence < SURE_MIN)
    return { qty: null, tone: 'warn', text: `ფოტოდან ვერ დავთვალე — ${by}` };
  if (c.hidden)
    return {
      qty: n,
      tone: 'warn',
      text: `ვხედავ ${n} ცალს, მაგრამ უკან ან შიგნით შეიძლება კიდევ იყოს — შეამოწმე.`,
    };
  return { qty: n, tone: 'ok', text: `ვხედავ ${n} ცალს.` };
}
