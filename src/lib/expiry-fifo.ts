import type { Batch } from './expiry-forecast.ts';

/**
 * FIFO on the shelf (Giorgi, 17.12). When a product's stock at a branch is
 * spread over two arrivals (purchase or transfer), the two can expire in a
 * different order than they came:
 *  - rotate  — the newer one lasts longer (the usual case): the older one must
 *              stand in front and go first, or it expires behind the new one;
 *  - shorter — the newer one expires sooner than the older one: selling
 *              oldest-first would let the new one expire; it goes in front.
 * The forecast already lays the stock over the latest arrivals, so both
 * batches here are ones the books say are still on the shelf.
 */
export type FifoKind = 'rotate' | 'shorter';
export type FifoAlert = {
  location: string;
  barcode: string;
  name: string;
  kind: FifoKind;
  older: { expiry: string; qty: number; received: string | null };
  newer: { expiry: string; qty: number; received: string | null };
  /** Days between the two expiry dates. */
  gap: number;
};

export const FIFO_LABEL: Record<FifoKind, string> = {
  rotate: 'ძველი წინ — ახალს უფრო გრძელი ვადა აქვს',
  shorter: 'ახალი წინ — ახალს უფრო მოკლე ვადა აქვს',
};

const day = (d: string) => Math.round(Date.parse(d) / 86400000);

export function fifoAlerts(batches: Batch[]): FifoAlert[] {
  const by = new Map<string, Batch[]>();
  for (const b of batches) {
    if (b.expiredStore || !b.expiry || b.band === 'none' || !(b.qty > 0)) continue;
    const k = `${b.location}\u0000${b.barcode}`;
    (by.get(k) ?? by.set(k, []).get(k)!).push(b);
  }
  const out: FifoAlert[] = [];
  for (const list of by.values()) {
    if (list.length < 2) continue;
    // Oldest arrival first; batches without an arrival date count as oldest.
    const s = [...list].sort(
      (a, b) =>
        (a.received ?? '').localeCompare(b.received ?? '') || a.expiry!.localeCompare(b.expiry!),
    );
    for (let i = 1; i < s.length; i++) {
      const o = s[i - 1];
      const n = s[i];
      if ((o.received ?? '') === (n.received ?? '') || o.expiry === n.expiry) continue;
      out.push({
        location: n.location,
        barcode: n.barcode,
        name: n.name,
        kind: n.expiry! > o.expiry! ? 'rotate' : 'shorter',
        older: { expiry: o.expiry!, qty: o.qty, received: o.received },
        newer: { expiry: n.expiry!, qty: n.qty, received: n.received },
        gap: Math.abs(day(n.expiry!) - day(o.expiry!)),
      });
    }
  }
  // The older batch that runs out first matters most.
  return out.sort(
    (a, b) =>
      a.location.localeCompare(b.location, 'ka') ||
      (a.kind === 'rotate' ? a.older.expiry : a.newer.expiry).localeCompare(
        b.kind === 'rotate' ? b.older.expiry : b.newer.expiry,
      ),
  );
}
