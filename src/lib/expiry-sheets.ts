/**
 * Reads the sheets of uploaded workbooks for the expiry forecast and sorts
 * them by what they hold, from their header row:
 *  - receipts: barcode + quantity + expiry date (one sheet per location,
 *    or a location column);
 *  - stock: barcode + quantities, no expiry — either a location column and a
 *    quantity column, or one quantity column per location;
 *  - prices: barcode (or name) + a price column.
 */
import { parseDate } from './expiry.ts';
import type { Receipt, StockLine } from './expiry-forecast.ts';

export type Cell = string | number | boolean | Date | null | undefined;
export type Sheet = { name: string; rows: Cell[][] };

const low = (v: Cell) =>
  String(v ?? '')
    .trim()
    .toLowerCase();

const RX = {
  barcode: /შტრიხ|barcode|ean|gtin|არტიკ/,
  name: /ნომენკლ|დასახელ|სახელ|name|product/,
  category: /კატეგორ|ჯგუფ|category|group/,
  supplier: /მომწოდ|მერჩანტ|supplier|vendor/,
  qty: /რაოდ|qty|quantity|ნაშთ/,
  expiryStrong: /გასვლ|ვარგის|expir|best before|exp\b/,
  expiryWeak: /(^|[\s(])ვადა($|[\s)])/,
  made: /გამოშვ|წარმო|production|manufact/,
  received: /მიღებ|receiv|შემოსვლ/,
  location: /ფილიალ|ლოკაც|location|ობიექტ|მაღაზი|branch|store/,
  price: /ფასი|ღირებ|price|cost/,
  total: /^სულ$|^total$|^ჯამი$/,
};

function find(head: string[], rx: RegExp, not?: RegExp) {
  return head.findIndex((h) => rx.test(h) && !(not && not.test(h)));
}

export type Kind = 'receipts' | 'stock' | 'prices' | 'other';

export type Classified = {
  sheet: string;
  kind: Kind;
  rows: number;
  /** Stock sheets in wide form: the headers of the per-location columns. */
  locations: string[];
};

type Cols = {
  barcode: number;
  name: number;
  category: number;
  supplier: number;
  qty: number;
  expiry: number;
  received: number;
  location: number;
  price: number;
};

function columns(head: string[]): Cols {
  let expiry = find(head, RX.expiryStrong, RX.made);
  if (expiry < 0) expiry = find(head, RX.expiryWeak, RX.made);
  return {
    barcode: find(head, RX.barcode),
    name: find(head, RX.name),
    category: find(head, RX.category),
    supplier: find(head, RX.supplier),
    qty: find(head, RX.qty),
    expiry,
    received: find(head, RX.received),
    location: find(head, RX.location),
    price: find(head, RX.price),
  };
}

/** Columns of a wide stock sheet that hold one location each. */
function locationCols(head: string[], c: Cols): number[] {
  const known = new Set(
    [c.barcode, c.name, c.category, c.supplier, c.price, c.received].filter((i) => i >= 0),
  );
  return head
    .map((h, i) => i)
    .filter((i) => !known.has(i) && head[i] !== '' && !RX.total.test(head[i]));
}

export function classify(s: Sheet): Classified {
  const head = (s.rows[0] ?? []).map(low);
  const c = columns(head);
  const n = Math.max(0, s.rows.length - 1);
  const base = { sheet: s.name, rows: n, locations: [] as string[] };
  if (c.barcode < 0 && c.name < 0) return { ...base, kind: 'other' };
  if (c.barcode >= 0 && c.qty >= 0 && c.expiry >= 0) return { ...base, kind: 'receipts' };
  if (c.barcode >= 0 && c.expiry < 0) {
    if (c.location >= 0 && c.qty >= 0) return { ...base, kind: 'stock' };
    const locs = locationCols(head, c).filter((i) =>
      s.rows.slice(1, 50).some((r) => typeof r[i] === 'number'),
    );
    if (locs.length) {
      const raw = (s.rows[0] ?? []).map((v) => String(v ?? '').trim());
      return { ...base, kind: 'stock', locations: locs.map((i) => raw[i]) };
    }
  }
  if (c.price >= 0 && (c.barcode >= 0 || c.name >= 0)) return { ...base, kind: 'prices' };
  return { ...base, kind: 'other' };
}

const num = (v: Cell) => {
  if (typeof v === 'number') return v;
  const n = Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  );
  return Number.isFinite(n) ? n : 0;
};
const str = (v: Cell) => String(v ?? '').trim();
const code = (v: Cell) => (typeof v === 'number' ? String(Math.round(v)) : str(v));
const NO_EXPIRY = /უვადო|no expiry|n\/a/i;

/** Receipts of a sheet; the location is the column's value or else the sheet name. */
export function readReceipts(s: Sheet): Receipt[] {
  const c = columns((s.rows[0] ?? []).map(low));
  const out: Receipt[] = [];
  for (const r of s.rows.slice(1)) {
    const barcode = code(r[c.barcode]);
    const qty = num(r[c.qty]);
    if (!barcode || !(qty > 0)) continue;
    const ex = r[c.expiry];
    out.push({
      location: c.location >= 0 ? str(r[c.location]) || s.name : s.name,
      barcode,
      qty,
      expiry: parseDate(ex),
      noExpiry: NO_EXPIRY.test(str(ex)),
      received: c.received >= 0 ? parseDate(r[c.received]) : null,
    });
  }
  return out;
}

/** Stock lines of a sheet, long form (location column) or wide form. */
export function readStock(s: Sheet): StockLine[] {
  const head = (s.rows[0] ?? []).map(low);
  const raw = (s.rows[0] ?? []).map((v) => str(v));
  const c = columns(head);
  const out: StockLine[] = [];
  const info = (r: Cell[]) => ({
    barcode: code(r[c.barcode]),
    name: c.name >= 0 ? str(r[c.name]) : '',
    category: c.category >= 0 ? str(r[c.category]) : '',
    supplier: c.supplier >= 0 ? str(r[c.supplier]) : '',
    unitCost: c.price >= 0 && num(r[c.price]) > 0 ? num(r[c.price]) : null,
  });
  if (c.location >= 0 && c.qty >= 0) {
    for (const r of s.rows.slice(1)) {
      const i = info(r);
      const qty = num(r[c.qty]);
      if (i.barcode && qty > 0) out.push({ ...i, location: str(r[c.location]), qty });
    }
    return out;
  }
  const locs = locationCols(head, c);
  for (const r of s.rows.slice(1)) {
    const i = info(r);
    if (!i.barcode) continue;
    for (const l of locs) {
      const qty = num(r[l]);
      if (qty > 0) out.push({ ...i, location: raw[l], qty });
    }
  }
  return out;
}

/** Unit cost by barcode and by name (first price wins, as in a lookup). */
export function readPrices(s: Sheet): Map<string, number> {
  const c = columns((s.rows[0] ?? []).map(low));
  const m = new Map<string, number>();
  for (const r of s.rows.slice(1)) {
    const p = num(r[c.price]);
    if (!(p > 0)) continue;
    for (const k of [c.barcode >= 0 ? code(r[c.barcode]) : '', c.name >= 0 ? str(r[c.name]) : ''])
      if (k && !m.has(k)) m.set(k, p);
  }
  return m;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/პ/g, 'p')
    .replace(/[^a-z0-9ა-ჿ]+/g, ' ')
    .trim();

/**
 * Guesses which stock location a receipts location is: a word of one (its
 * stem, without the last letter) found in the other. "მელიქიშვილი" ↔
 * "1.მელიქიშვილის #17-19", "1პ ვადები" ↔ "ახალი საწყობი 1P".
 */
export function guessLocation(receiptLoc: string, stockLocs: string[]): string | null {
  const words = norm(receiptLoc)
    .split(' ')
    .filter((w) => w.length >= 2 && !/^(ვადები|ვადა|მიღება|შემოსვლა)$/.test(w));
  for (const w of words) {
    const stem = w.length > 3 ? w.slice(0, -1) : w;
    const hit = stockLocs.find((l) =>
      norm(l)
        .split(' ')
        .some((x) => x.startsWith(stem)),
    );
    if (hit) return hit;
  }
  return null;
}
