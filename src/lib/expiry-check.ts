/**
 * The forecast and the shelf, both ways:
 *  - forecast → on-site check: the products whose stock may be out of date, about
 *    to run out, or of unknown date become the book of an expiry check (⏳) the
 *    branch counts in the app — one book line per expected batch;
 *  - on-site check → forecast: what the counters found (product, expiry, qty)
 *    comes back as checked expiry dates, which override the books from that day.
 */
import type { Band, Batch, Receipt } from './expiry-forecast.ts';
import { fifoAlerts } from './expiry-fifo.ts';

/** Why a product is on the list, in the order they matter. */
export type CheckReason = 'expired' | 'urgent' | 'soon' | 'fifo' | 'unknown' | 'conflict';

export const CHECK_REASON_LABEL: Record<CheckReason, string> = {
  expired: 'ვადაგასული',
  urgent: 'სასწრაფო',
  soon: 'ახლო ვადა',
  fifo: 'FIFO — ძველი და ახალი პარტია ადგილს გაუცვალე',
  unknown: 'ვადა უცნობია',
  conflict: 'ერთგან ვადა, მეორეგან უვადო',
};

const REASON_OF: Partial<Record<Band, CheckReason>> = {
  expired: 'expired',
  urgent: 'urgent',
  soon: 'soon',
  unknown: 'unknown',
};

/** A line of the check's book (the fields the app's book import takes). */
export type CheckLine = {
  barcode: string;
  name: string;
  /** Expected quantity of this batch. */
  qty: number;
  /** Expected expiry (YYYY-MM-DD); null when unknown or none. */
  expiry: string | null;
  cost: number | null;
  group: string;
  reason: CheckReason;
};

/**
 * The products of one location to check on site: any of its batches expired,
 * urgent or soon (per the forecast's thresholds), of unknown date, or flagged as
 * a conflict. All batches of such a product go on the list, so the counter sees
 * what the books expect. Expired-goods stores are not checked here.
 */
export function checkLines(batches: Batch[], location: string): CheckLine[] {
  const mine = batches.filter((b) => b.location === location && !b.expiredStore);
  const why = new Map<string, CheckReason>();
  const order: CheckReason[] = ['expired', 'urgent', 'soon', 'fifo', 'unknown', 'conflict'];
  for (const b of mine) {
    const r = b.conflict ? 'conflict' : REASON_OF[b.band];
    if (!r) continue;
    const had = why.get(b.barcode);
    if (!had || order.indexOf(r) < order.indexOf(had)) why.set(b.barcode, r);
  }
  // Two batches on the shelf that expire out of arrival order (FIFO).
  for (const f of fifoAlerts(mine)) {
    const had = why.get(f.barcode);
    if (!had || order.indexOf('fifo') < order.indexOf(had)) why.set(f.barcode, 'fifo');
  }
  const out: CheckLine[] = [];
  for (const b of mine) {
    const reason = why.get(b.barcode);
    if (!reason) continue;
    out.push({
      barcode: b.barcode,
      name: b.name,
      qty: b.qty,
      expiry: b.band === 'none' ? null : b.expiry,
      cost: b.unitCost,
      group: b.category,
      reason,
    });
  }
  // Most urgent first, then by name; a product's batches stay together.
  const rank = (l: CheckLine) => order.indexOf(why.get(l.barcode)!);
  return out.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      a.name.localeCompare(b.name, 'ka') ||
      (a.expiry ?? '9').localeCompare(b.expiry ?? '9'),
  );
}

/** A counted line of an on-site expiry check. */
export type CheckedCount = {
  barcode: string;
  /** YYYY-MM-DD; null when the counter left it empty. */
  expiry: string | null;
  /** True when the counter marked it as having no expiry. */
  noExpiry?: boolean;
  qty: number;
};

/**
 * Counts of an on-site check → checked expiry dates for the forecast at
 * `location` on `date`. Lines with neither a date nor "no expiry" are left out:
 * nothing was checked there. Quantities of the same product and date add up.
 */
export function verifiedFromCheck(
  counts: CheckedCount[],
  location: string,
  date: string,
): Receipt[] {
  const sum = new Map<string, Receipt>();
  for (const c of counts) {
    const barcode = c.barcode.trim();
    if (!barcode || !(c.qty > 0) || (!c.expiry && !c.noExpiry)) continue;
    const k = `${barcode}\u0000${c.noExpiry ? '-' : c.expiry}`;
    const had = sum.get(k);
    if (had) had.qty += c.qty;
    else
      sum.set(k, {
        location,
        barcode,
        qty: c.qty,
        expiry: c.noExpiry ? null : c.expiry,
        noExpiry: !!c.noExpiry,
        received: date,
        verified: true,
      });
  }
  return [...sum.values()];
}
