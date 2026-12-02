/**
 * Expiry forecast from the books, without walking the shelves.
 *
 * Inputs: purchases with expiry dates (per location), transfers between
 * locations (no dates of their own), expiry dates the branches checked by
 * hand, and the stock on hand now.
 *
 * Rules (the expiry-control process this was built from):
 *  - Goods leave first in, first out, so what is on a shelf now comes from
 *    the latest arrivals: stock is laid over them from the newest back.
 *  - A transfer is an arrival at the receiving location on its date. It
 *    carries the expiry of the batch at the sending location that runs out
 *    soonest (that is what gets sent on, to the outlet or to the expired
 *    goods store).
 *  - An expiry a branch checked overrides the books: from its date the
 *    location's stock has that expiry; only arrivals after it come on top.
 *  - Stock nothing explains is "unknown"; a product with an expiry in one
 *    place and "no expiry" in another is flagged for checking.
 */

export type Receipt = {
  location: string;
  barcode: string;
  /** Infinity for a checked expiry given without a quantity (covers all stock). */
  qty: number;
  /** YYYY-MM-DD; null when the item has no expiry ("უვადო") or none was given. */
  expiry: string | null;
  /** True when the receipt says the item has no expiry date at all. */
  noExpiry?: boolean;
  /** YYYY-MM-DD; receipts without it count as the oldest. */
  received: string | null;
  /** An expiry checked at the branch (red in the workbook). */
  verified?: boolean;
};

export type Transfer = {
  from: string;
  to: string;
  barcode: string;
  qty: number;
  /** YYYY-MM-DD */
  date: string | null;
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

export type Source = 'purchase' | 'transfer' | 'verified' | 'none';

export const SOURCE_LABEL: Record<Source, string> = {
  purchase: 'შესყიდვა',
  transfer: 'გადაადგილება',
  verified: 'შემოწმებული',
  none: '—',
};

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
  /** Where the expiry came from. */
  source: Source;
  /** For a transfer: the sending location. */
  from: string | null;
  /** Expiry here, "no expiry" elsewhere (or the other way): check it. */
  conflict: boolean;
  /** A store for expired goods (write-off or return to the supplier). */
  expiredStore: boolean;
};

/** A location that keeps expired goods: its name says so. */
export const isExpiredStore = (location: string) =>
  /ვადაგას|გასანადგურ|ჩამოსაწერ|expired|write.?off/i.test(location);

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

/** An arrival at a location, with what is still left of it after transfers out. */
type Lot = Receipt & { left: number; source: Source; from: string | null };

const newestFirst = (a: Lot, b: Lot) => (b.received ?? '').localeCompare(a.received ?? '');
/** Soonest expiry first; no expiry and unknown last. */
const soonestFirst = (a: Lot, b: Lot) =>
  (a.noExpiry ? '9' : (a.expiry ?? '8')).localeCompare(b.noExpiry ? '9' : (b.expiry ?? '8'));

/**
 * Lays each stock line over its arrivals (newest first) and returns the
 * batches: one per arrival it covers, plus one "unknown" batch for stock
 * nothing explains.
 */
export function forecast(
  receipts: Receipt[],
  stock: StockLine[],
  on: string,
  t: Thresholds = DEFAULT_THRESHOLDS,
  transfers: Transfer[] = [],
): Batch[] {
  const lots = new Map<string, Lot[]>();
  const add = (l: Lot) => {
    const k = key(l.location, l.barcode);
    const list = lots.get(k);
    if (list) list.push(l);
    else lots.set(k, [l]);
  };
  for (const r of receipts) {
    if (!r.barcode || !(r.qty > 0)) continue;
    add({
      ...r,
      barcode: r.barcode.trim(),
      left: r.qty,
      source: r.verified ? 'verified' : 'purchase',
      from: null,
    });
  }
  // A checked expiry replaces the books before its date at that location.
  for (const [k, list] of lots) {
    const checked = list.filter((l) => l.verified).map((l) => l.received ?? '');
    if (!checked.length) continue;
    const last = checked.sort().at(-1)!;
    lots.set(
      k,
      list.filter((l) => (l.verified ? (l.received ?? '') === last : (l.received ?? '') > last)),
    );
  }

  // One line per product and location (a stock file may repeat a barcode).
  const lines = new Map<string, StockLine>();
  for (const s of stock) {
    if (!s.barcode || !(s.qty > 0)) continue;
    const k = key(s.location, s.barcode);
    const had = lines.get(k);
    if (had) had.qty += s.qty;
    else lines.set(k, { ...s, barcode: s.barcode.trim() });
  }

  // Transfers, oldest first, so goods can move on again later.
  const moves = transfers
    .filter((m) => m.barcode && m.qty > 0 && m.from && m.to && m.from !== m.to)
    .map((m) => ({ ...m, barcode: m.barcode.trim() }))
    .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  moves.forEach((m, i) => {
    const date = m.date ?? '';
    // What the sender had on that day: its stock now plus what it sent from
    // that day on, laid over its arrivals up to that day, newest first.
    const later = moves
      .slice(i)
      .filter((x) => x.from === m.from && x.barcode === m.barcode)
      .reduce((s, x) => s + x.qty, 0);
    let had = (lines.get(key(m.from, m.barcode))?.qty ?? 0) + later;
    const present: Lot[] = [];
    for (const l of (lots.get(key(m.from, m.barcode)) ?? [])
      .filter((l) => l.left > 0 && (l.received ?? '') <= date)
      .sort(newestFirst)) {
      if (had <= 0) break;
      present.push(l);
      had -= l.left;
    }
    let need = m.qty;
    // Goods already out of date go to the expired-goods store, not to another
    // shop: a move between shops takes the soonest batch still in date, and
    // only falls back to expired ones when nothing else is there.
    const expiredOn = (l: Lot) => !l.noExpiry && !!l.expiry && !!date && l.expiry < date;
    const order = isExpiredStore(m.to)
      ? present.sort(soonestFirst)
      : [
          ...present.filter((l) => !expiredOn(l)).sort(soonestFirst),
          ...present.filter(expiredOn).sort(soonestFirst),
        ];
    for (const l of order) {
      if (need <= 0) break;
      const q = Math.min(l.left, need);
      l.left -= q;
      need -= q;
      add({
        location: m.to,
        barcode: m.barcode,
        qty: q,
        left: q,
        expiry: l.expiry,
        noExpiry: l.noExpiry,
        received: m.date,
        source: 'transfer',
        from: m.from,
      });
    }
    if (need > 0)
      add({
        location: m.to,
        barcode: m.barcode,
        qty: need,
        left: need,
        expiry: null,
        received: m.date,
        source: 'transfer',
        from: m.from,
      });
  });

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
      conflict: false,
      expiredStore: isExpiredStore(s.location),
    };
    const value = (q: number) => (s.unitCost == null ? null : round2(q * s.unitCost));
    let left = s.qty;
    for (const l of (lots.get(k) ?? []).filter((l) => l.left > 0).sort(newestFirst)) {
      if (left <= 0) break;
      const q = Math.min(l.left, left);
      left -= q;
      out.push({
        ...base,
        qty: q,
        expiry: l.expiry,
        received: l.received,
        ...band(l.expiry, on, t, l.noExpiry),
        value: value(q),
        source: l.source,
        from: l.from,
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
        source: 'none',
        from: null,
      });
  }

  // Expiry in one place, "no expiry" in another: check both.
  const dated = new Set<string>();
  const undated = new Set<string>();
  for (const b of out) {
    if (b.band === 'none') undated.add(b.barcode);
    else if (b.expiry) dated.add(b.barcode);
  }
  for (const b of out)
    if (dated.has(b.barcode) && undated.has(b.barcode) && (b.band === 'none' || b.expiry))
      b.conflict = true;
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

export type WideLot = { qty: number; expiry: string | null; band: Band; source: Source };
export type WideCell = { stock: number; lots: WideLot[]; unknown: number };
export type WideRow = {
  barcode: string;
  name: string;
  category: string;
  supplier: string;
  unitCost: number | null;
  cells: Record<string, WideCell>;
};

/**
 * The batches as the workbook's "final" sheet: one row per product, and per
 * location its stock, then quantity and expiry of each batch, newest first.
 * Stock nothing explains goes to "unknown". `lots` = batch columns per
 * location (the widest product decides, at most `max`); a product with more
 * batches has the oldest ones summed into its last column.
 */
export function pivot(
  batches: Batch[],
  locations: string[],
  max = 6,
): { rows: WideRow[]; lots: number } {
  const rows = new Map<string, WideRow>();
  for (const b of batches) {
    if (!locations.includes(b.location)) continue;
    let r = rows.get(b.barcode);
    if (!r) {
      r = {
        barcode: b.barcode,
        name: b.name,
        category: b.category,
        supplier: b.supplier,
        unitCost: b.unitCost,
        cells: {},
      };
      rows.set(b.barcode, r);
    }
    r.unitCost ??= b.unitCost;
    const c = (r.cells[b.location] ??= { stock: b.stock, lots: [], unknown: 0 });
    if (b.band === 'unknown') c.unknown += b.qty;
    else c.lots.push({ qty: b.qty, expiry: b.expiry, band: b.band, source: b.source });
  }
  let lots = 1;
  for (const r of rows.values())
    for (const c of Object.values(r.cells)) lots = Math.max(lots, c.lots.length);
  lots = Math.min(lots, max);
  for (const r of rows.values())
    for (const c of Object.values(r.cells))
      if (c.lots.length > lots) {
        const extra = c.lots.splice(lots - 1);
        c.lots.push({ ...extra[0], qty: extra.reduce((s, x) => s + x.qty, 0) });
      }
  return {
    rows: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, 'ka')),
    lots,
  };
}
