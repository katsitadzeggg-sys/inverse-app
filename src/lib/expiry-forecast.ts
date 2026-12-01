/**
 * Expiry forecast from the books, without walking the shelves.
 *
 * Input: the receipts of each location (barcode, quantity, expiry date, date
 * received) and the stock on hand now. Goods are assumed to leave first in,
 * first out, so what is left on the shelf comes from the latest receipts: the
 * stock is laid over the receipts from the newest back until it is used up.
 * Each receipt it covers becomes a batch with its expiry date. Stock the
 * receipts cannot explain is "uncovered" (expiry unknown).
 *
 * The same rule as Giorgi's workbook ("final" sheet), which took up to three
 * receipts per location; here every receipt counts.
 */

export type Receipt = {
  location: string;
  barcode: string;
  qty: number;
  /** YYYY-MM-DD; null when the item has no expiry ("უვადო") or none was given. */
  expiry: string | null;
  /** True when the receipt says the item has no expiry date at all. */
  noExpiry?: boolean;
  /** YYYY-MM-DD; receipts without it count as the oldest. */
  received: string | null;
};

export type StockLine = {
  location: string;
  barcode: string;
  qty: number;
  name?: string;
  category?: string;
  supplier?: string;
  /** Cost of one unit, for the value at risk. */
  unitCost?: number | null;
};

export type Band = 'expired' | 'urgent' | 'soon' | 'watch' | 'ok' | 'none' | 'unknown';

export const BAND_LABEL: Record<Band, string> = {
  expired: 'ვადაგასული',
  urgent: 'სასწრაფო',
  soon: 'ახლო ვადა',
  watch: 'საყურადღებო',
  ok: 'ვადაში',
  none: 'უვადო',
  unknown: 'ვადა უცნობია',
};

/** Days to expiry that end each band: urgent ≤ urgent, soon ≤ soon, watch ≤ watch. */
export type Thresholds = { urgent: number; soon: number; watch: number };

/** The workbook's colours: 3, 90 and 180 days. */
export const DEFAULT_THRESHOLDS: Thresholds = { urgent: 3, soon: 90, watch: 180 };

export type Batch = {
  location: string;
  barcode: string;
  name: string;
  category: string;
  supplier: string;
  /** Stock on hand of this product at this location. */
  stock: number;
  qty: number;
  expiry: string | null;
  received: string | null;
  /** Days from the forecast date to expiry; null when unknown. */
  days: number | null;
  band: Band;
  unitCost: number | null;
  value: number | null;
};

const dayNum = (d: string) => Math.round(Date.parse(d.slice(0, 10)) / 86400000);

export function band(
  expiry: string | null,
  on: string,
  t: Thresholds = DEFAULT_THRESHOLDS,
  noExpiry = false,
): { band: Band; days: number | null } {
  if (noExpiry) return { band: 'none', days: null };
  if (!expiry) return { band: 'unknown', days: null };
  const days = dayNum(expiry) - dayNum(on);
  if (days < 0) return { band: 'expired', days };
  if (days <= t.urgent) return { band: 'urgent', days };
  if (days <= t.soon) return { band: 'soon', days };
  if (days <= t.watch) return { band: 'watch', days };
  return { band: 'ok', days };
}

const key = (location: string, barcode: string) => `${location}\u0000${barcode.trim()}`;

/**
 * Lays each stock line over its receipts (newest first) and returns the
 * batches: one per receipt it covers, plus one "unknown" batch for stock
 * the receipts do not explain.
 */
export function forecast(
  receipts: Receipt[],
  stock: StockLine[],
  on: string,
  t: Thresholds = DEFAULT_THRESHOLDS,
): Batch[] {
  const byKey = new Map<string, Receipt[]>();
  for (const r of receipts) {
    if (!r.barcode || !(r.qty > 0)) continue;
    const k = key(r.location, r.barcode);
    const list = byKey.get(k);
    if (list) list.push(r);
    else byKey.set(k, [r]);
  }
  // Newest first; same day: keep file order (stable sort).
  for (const list of byKey.values())
    list.sort((a, b) => (b.received ?? '').localeCompare(a.received ?? ''));

  // One line per product and location (a stock file may repeat a barcode).
  const lines = new Map<string, StockLine>();
  for (const s of stock) {
    if (!s.barcode || !(s.qty > 0)) continue;
    const k = key(s.location, s.barcode);
    const had = lines.get(k);
    if (had) had.qty += s.qty;
    else lines.set(k, { ...s, barcode: s.barcode.trim() });
  }

  const out: Batch[] = [];
  for (const [k, s] of lines) {
    const base = {
      location: s.location,
      barcode: s.barcode,
      name: s.name ?? '',
      category: s.category ?? '',
      supplier: s.supplier ?? '',
      stock: s.qty,
      unitCost: s.unitCost ?? null,
    };
    const value = (q: number) => (s.unitCost == null ? null : round2(q * s.unitCost));
    let left = s.qty;
    for (const r of byKey.get(k) ?? []) {
      if (left <= 0) break;
      const q = Math.min(r.qty, left);
      left -= q;
      const b = band(r.expiry, on, t, r.noExpiry);
      out.push({
        ...base,
        qty: q,
        expiry: r.expiry,
        received: r.received,
        ...b,
        value: value(q),
      });
    }
    if (left > 0)
      out.push({
        ...base,
        qty: left,
        expiry: null,
        received: null,
        band: 'unknown',
        days: null,
        value: value(left),
      });
  }
  return out;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export type BandTotal = { band: Band; qty: number; value: number; lines: number };

/** Quantity, value and number of batches per band, in band order. */
export function totals(batches: Batch[]): BandTotal[] {
  const order: Band[] = ['expired', 'urgent', 'soon', 'watch', 'ok', 'none', 'unknown'];
  const m = new Map<Band, BandTotal>(
    order.map((b) => [b, { band: b, qty: 0, value: 0, lines: 0 }]),
  );
  for (const b of batches) {
    const t = m.get(b.band)!;
    t.qty += b.qty;
    t.value = round2(t.value + (b.value ?? 0));
    t.lines += 1;
  }
  return order.map((b) => m.get(b)!);
}
