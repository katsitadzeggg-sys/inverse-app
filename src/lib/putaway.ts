/**
 * 📥 Putaway (Giorgi, 19.12): what was put on a shelf. A module of its own —
 * it never changes a stocktake's book or counts.
 */

export type PutawayLine = {
  id: string;
  site_name: string;
  barcode: string;
  product_name: string | null;
  qty: number;
  expiry: string | null; // YYYY-MM-DD
  shelf: string;
  photo_path: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
  voided_at: string | null;
};

/** An earlier line of the same product on the same shelf, as the FIFO check needs it. */
export type ShelfBatch = { expiry: string | null; qty: number; created_at: string };

export type FifoHint =
  | { kind: 'older-in-front'; older: string } // the new batch lasts longer: old one to the front
  | { kind: 'new-in-front'; later: string } // the new batch runs out first: it goes to the front
  | null;

/**
 * FIFO at putaway: compares the new batch's expiry with the batches already
 * put on this shelf (not cancelled). Without dates on either side, no hint.
 */
export function fifoHint(newExpiry: string | null, onShelf: ShelfBatch[]): FifoHint {
  if (!newExpiry) return null;
  const dates = onShelf
    .map((b) => b.expiry)
    .filter((d): d is string => !!d)
    .sort();
  if (!dates.length) return null;
  const soonest = dates[0]!;
  const latest = dates[dates.length - 1]!;
  if (soonest < newExpiry) return { kind: 'older-in-front', older: soonest };
  if (newExpiry < latest) return { kind: 'new-in-front', later: latest };
  return null;
}

export function fifoText(h: FifoHint): string | null {
  if (!h) return null;
  if (h.kind === 'older-in-front')
    return `FIFO: თაროზე უფრო მოკლე ვადისაა (${ddmmyyyy(h.older)}) — ძველი წინ დადე, ახალი უკან.`;
  return `FIFO: ახალს უფრო მოკლე ვადა აქვს, ვიდრე თაროზე არსებულს (${ddmmyyyy(h.later)}) — ახალი წინ დადე.`;
}

/** "2027-03-05" → "05.03.2027". */
export function ddmmyyyy(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return y && m && d ? `${d}.${m}.${y}` : iso;
}

/**
 * Expiry as typed on a phone: "05.03.2027", "5/3/27", "2027-03-05", "050327".
 * Returns YYYY-MM-DD, or null when it is not a real date.
 */
export function parseExpiry(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  let y: number, m: number, d: number;
  let hit = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (hit) {
    y = +hit[1]!;
    m = +hit[2]!;
    d = +hit[3]!;
  } else if ((hit = /^(\d{1,2})[./\-\s](\d{1,2})[./\-\s](\d{2}|\d{4})$/.exec(t))) {
    d = +hit[1]!;
    m = +hit[2]!;
    y = +hit[3]!;
  } else if ((hit = /^(\d{2})(\d{2})(\d{2}|\d{4})$/.exec(t))) {
    d = +hit[1]!;
    m = +hit[2]!;
    y = +hit[3]!;
  } else return null;
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (y < 2000 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Where this product was seen before in the same warehouse. */
export type ShelfSeen = { shelf: string; at: string; from: 'putaway' | 'count'; qty: number };
export type ShelfTip = { shelf: string; last: string; from: 'putaway' | 'count'; qty: number };

/**
 * Suggested shelves at putaway (Giorgi, 22.12): the shelves the product was
 * last put on or counted on in this warehouse, most recent first, up to `max`.
 */
export function suggestShelves(seen: ShelfSeen[], max = 3): ShelfTip[] {
  const best = new Map<string, ShelfTip>();
  for (const s of seen) {
    const key = s.shelf.trim().toUpperCase();
    if (!key || !(s.qty > 0)) continue;
    const day = s.at.slice(0, 10);
    const had = best.get(key);
    if (!had || day > had.last) best.set(key, { shelf: key, last: day, from: s.from, qty: s.qty });
    else if (day === had.last) had.qty += s.qty;
  }
  // Latest day first; on the same day, the shelf that held more.
  return [...best.values()]
    .sort((a, b) => (a.last === b.last ? b.qty - a.qty : a.last < b.last ? 1 : -1))
    .slice(0, max);
}

/**
 * Does the product carry an expiry date? 'dated' when any earlier record had
 * one (counts, putaways, purchase files); 'none' when the records say „უვადო“
 * only; null when nothing is known.
 */
export function expiryKind(marks: { dated: boolean }[]): 'dated' | 'none' | null {
  if (!marks.length) return null;
  return marks.some((m) => m.dated) ? 'dated' : 'none';
}
