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
import type { Receipt, StockLine, Transfer } from './expiry-forecast.ts';

export type Cell = string | number | boolean | Date | null | undefined;
export type Sheet = { name: string; rows: Cell[][] };

const low = (v: Cell) =>
  String(v ?? '')
    .trim()
    .toLowerCase();

const RX = {
  barcode: /შტრიხ|barcode|ean|gtin/,
  article: /არტიკ|article|sku/,
  transfer: /გადაადგილ|transfer/,
  name: /ნომენკლ|დასახელ|სახელ|name|product/,
  category: /კატეგორ|ჯგუფ|category|group/,
  supplier: /მომწოდ|მერჩანტ|supplier|vendor/,
  qty: /რაოდ|qty|quantity|ნაშთ/,
  expiryStrong: /გასვლ|ვარგის|expir|best before|exp\b/,
  expiryWeak: /(^|[\s(])ვადა($|[\s)])/,
  made: /გამოშვ|გამოსვლ|წარმო|production|manufact/,
  received: /მიღებ|receiv|შემოსვლ/,
  location: /ფილიალ|ლოკაც|location|ობიექტ|მაღაზი|branch|store/,
  price: /ფასი|ღირებ|price|cost/,
  from: /გამგზავ|საიდან|გამცემ|^from\b|source/,
  to: /მიმღებ|სად$|^სად |^to\b|destination/,
  date: /თარიღ|date|შემოწმ/,
  checked: /შემოწმ|გასწორ|verified|checked/,
  total: /^სულ$|^total$|^ჯამი$/,
};

function find(head: string[], rx: RegExp, not?: RegExp) {
  return head.findIndex((h) => rx.test(h) && !(not && not.test(h)));
}

export type Kind = 'receipts' | 'transfers' | 'verified' | 'stock' | 'prices' | 'other';

export const KIND_LABEL: Record<Kind, string> = {
  receipts: 'შესყიდვები (ვადებით)',
  transfers: 'გადაადგილებები',
  verified: 'შემოწმებული ვადები',
  stock: 'ნაშთი',
  prices: 'ფასები',
  other: 'არ გამოიყენება',
};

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
  from: number;
  to: number;
  date: number;
};

function columns(head: string[]): Cols {
  let expiry = find(head, RX.expiryStrong, RX.made);
  if (expiry < 0) expiry = find(head, RX.expiryWeak, RX.made);
  return {
    barcode: find(head, RX.barcode) >= 0 ? find(head, RX.barcode) : find(head, RX.article),
    name:
      [find(head, /^ნომენკლატურა$|^დასახელება$|^name$/), find(head, RX.name)].find((i) => i >= 0) ??
      -1,
    category:
      [find(head, /^კატეგორია|^category/), find(head, RX.category)].find((i) => i >= 0) ?? -1,
    supplier: find(head, RX.supplier),
    qty: find(head, RX.qty),
    expiry,
    received: find(head, RX.received),
    location: find(head, RX.location),
    // A price column; else a column with no header after the quantities
    // (a value added by hand to the program's report).
    price:
      find(head, RX.price) >= 0
        ? find(head, RX.price)
        : head.findIndex((h, i) => h === '' && i > 0 && head[i - 1] !== ''),
    from: find(head, RX.from),
    to: find(head, RX.to),
    date: find(head, RX.date),
  };
}

/** Columns of a wide stock sheet that hold one location each. */
/** Per-location quantity columns: named, not a known field, numbers in the first rows. */
function stockCols(s: Sheet, head: string[], c: Cols): number[] {
  return locationCols(head, c).filter((i) => s.rows.slice(1).some((r) => typeof r[i] === 'number'));
}

function locationCols(head: string[], c: Cols): number[] {
  const known = new Set(
    [
      c.barcode,
      c.name,
      c.category,
      c.supplier,
      c.price,
      c.received,
      c.qty,
      find(head, RX.article),
    ].filter((i) => i >= 0),
  );
  return head
    .map((h, i) => i)
    .filter(
      (i) =>
        !known.has(i) &&
        head[i] !== '' &&
        !RX.total.test(head[i]) &&
        !/^(n|№|#|ერთ\.?|რეზერვი)$/.test(head[i]) &&
        !/კოდი|თარო|sku|^id\b|ერთეული/.test(head[i]),
    );
}

/**
 * A program's export may have a few title lines (document number, date,
 * warehouses) above the table: the header is the first of the first 15 rows
 * that names a barcode, article or product column.
 */
function headerAt(s: Sheet): number {
  for (let i = 0; i < Math.min(15, s.rows.length); i++) {
    const h = (s.rows[i] ?? []).map(low);
    if (
      h.some((x) => RX.barcode.test(x) || RX.article.test(x)) &&
      h.some((x) => RX.qty.test(x) || RX.price.test(x) || RX.name.test(x))
    )
      return i;
  }
  return 0;
}

/**
 * The sheet from its header row on: header first. A program's report may
 * split its header over two rows (a date or "სულ" above, "რაოდენობა" /
 * "გასვლა" below): a second row with words and no numbers is joined into it.
 */
function table(s: Sheet): Sheet {
  const i = headerAt(s);
  const head = s.rows[i] ?? [];
  const sub = s.rows[i + 1] ?? [];
  const filled = sub.filter((v) => v != null && String(v).trim() !== '');
  const headerWord = (v: Cell) =>
    typeof v === 'string' &&
    [RX.qty, RX.expiryStrong, RX.expiryWeak, RX.made, RX.received, RX.price, RX.date].some((rx) =>
      rx.test(low(v)),
    );
  if (filled.length >= 2 && filled.length < sub.length && filled.every(headerWord)) {
    const n = Math.max(head.length, sub.length);
    const joined = Array.from({ length: n }, (_, k) =>
      [head[k], sub[k]]
        .map((v) => (v instanceof Date ? (parseDate(v) ?? '') : String(v ?? '').trim()))
        .filter(Boolean)
        .join(' '),
    );
    return { name: s.name, rows: [joined, ...s.rows.slice(i + 2)] };
  }
  return i ? { name: s.name, rows: s.rows.slice(i) } : s;
}

/** A date written in the header row (a report's date): the receipts' date when no column has one. */
function headerDate(s: Sheet): string | null {
  for (const v of s.rows[0] ?? []) {
    const d = v instanceof Date ? parseDate(v) : parseDate(String(v ?? '').split(' ')[0]);
    if (d) return d;
  }
  return null;
}

export function classify(sheet: Sheet): Classified {
  const s = table(sheet);
  const head = (s.rows[0] ?? []).map(low);
  const c = columns(head);
  const n = Math.max(0, s.rows.length - 1);
  const base = { sheet: s.name, rows: n, locations: [] as string[] };
  if (c.barcode < 0 && c.name < 0) return { ...base, kind: 'other' };
  if (
    c.barcode >= 0 &&
    c.qty >= 0 &&
    ((c.from >= 0 && c.to >= 0) ||
      RX.transfer.test(low(sheet.name)) ||
      head.some((h) => RX.transfer.test(h) || h === 'რეზერვი') ||
      sheet.rows.slice(0, headerAt(sheet)).some((r) => r.some((v) => RX.transfer.test(low(v)))))
  )
    return { ...base, kind: 'transfers' };
  if (
    c.barcode >= 0 &&
    c.expiry >= 0 &&
    (RX.checked.test(low(s.name)) || head.some((h) => RX.checked.test(h)))
  )
    return { ...base, kind: 'verified' };
  if (c.barcode >= 0 && c.qty >= 0 && c.expiry >= 0) return { ...base, kind: 'receipts' };
  if (c.barcode >= 0 && c.expiry < 0) {
    if (c.location >= 0 && c.qty >= 0) return { ...base, kind: 'stock' };
    const locs = stockCols(s, head, c);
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
/** The product's key: its barcode, or "#name" when the row has none. */
const product = (r: Cell[], c: Cols) =>
  code(r[c.barcode]) || (c.name >= 0 && str(r[c.name]) ? `#${str(r[c.name])}` : '');
/**
 * No fixed expiry date: "უვადო" (also misspelt "უადო"), or a shelf life after
 * opening ("open 12", "გახსნიდან 12 თვე") — a sealed item has no date to count down.
 */
const NO_EXPIRY = /უვადო|უადო|no expiry|n\/a|\bopen\s*\d|გახსნიდან/i;

/** Receipts of a sheet; the location is the column's value or else the sheet name. */
export function readReceipts(sheet: Sheet): Receipt[] {
  const s = table(sheet);
  const c = columns((s.rows[0] ?? []).map(low));
  const out: Receipt[] = [];
  const reportDate = c.received >= 0 ? null : headerDate(s);
  for (const r of s.rows.slice(1)) {
    const barcode = product(r, c);
    const qty = num(r[c.qty]);
    if (!barcode || !(qty > 0) || RX.total.test(low(r[0]))) continue;
    const ex = r[c.expiry];
    out.push({
      location: c.location >= 0 ? str(r[c.location]) || s.name : s.name,
      barcode,
      qty,
      expiry: parseDate(ex),
      noExpiry: NO_EXPIRY.test(str(ex)),
      received: c.received >= 0 ? parseDate(r[c.received]) : reportDate,
    });
  }
  return out;
}

/**
 * Expiry dates a branch checked: barcode, expiry, location (column or sheet
 * name), the date checked (column, else `fallbackDate`) and, if given, the
 * quantity; without one the checked date covers all of the location's stock.
 */
export function readVerified(sheet: Sheet, fallbackDate: string): Receipt[] {
  const s = table(sheet);
  const c = columns((s.rows[0] ?? []).map(low));
  const out: Receipt[] = [];
  for (const r of s.rows.slice(1)) {
    const barcode = product(r, c);
    const ex = r[c.expiry];
    const noExpiry = NO_EXPIRY.test(str(ex));
    const expiry = parseDate(ex);
    if (!barcode || (!expiry && !noExpiry)) continue;
    const qty = c.qty >= 0 ? num(r[c.qty]) : 0;
    const d =
      c.date >= 0 ? parseDate(r[c.date]) : c.received >= 0 ? parseDate(r[c.received]) : null;
    out.push({
      location: c.location >= 0 ? str(r[c.location]) || s.name : s.name,
      barcode,
      qty: qty > 0 ? qty : Infinity,
      expiry,
      noExpiry,
      received: d ?? fallbackDate,
      verified: true,
    });
  }
  return out;
}

/** Transfers between locations: barcode, quantity, from, to, date. */
export type TransferDefaults = { from?: string; to?: string; date?: string | null };

/**
 * Transfers: barcode, quantity, and from/to/date from columns or, for a
 * program's transfer document (one document per file), from `doc`.
 */
export function readTransfers(sheet: Sheet, doc: TransferDefaults = {}): Transfer[] {
  const s = table(sheet);
  const c = columns((s.rows[0] ?? []).map(low));
  const out: Transfer[] = [];
  for (const r of s.rows.slice(1)) {
    const barcode = product(r, c);
    const qty = num(r[c.qty]);
    const from = (c.from >= 0 && str(r[c.from])) || doc.from || '';
    const to = (c.to >= 0 && str(r[c.to])) || doc.to || '';
    if (!barcode || !(qty > 0) || !from || !to) continue;
    const date = (c.date >= 0 && parseDate(r[c.date])) || doc.date || null;
    out.push({ barcode, qty, from, to, date });
  }
  return out;
}

/** Stock lines of a sheet, long form (location column) or wide form. */
export function readStock(sheet: Sheet): StockLine[] {
  const s = table(sheet);
  const head = (s.rows[0] ?? []).map(low);
  const raw = (s.rows[0] ?? []).map((v) => str(v));
  const c = columns(head);
  const out: StockLine[] = [];
  const info = (r: Cell[]) => ({
    barcode: product(r, c),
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
  const locs = stockCols(s, head, c);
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
export function readPrices(sheet: Sheet): Map<string, number> {
  const s = table(sheet);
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

/** True when a transfers sheet has no from/to columns: the page asks for them. */
export function needsDirection(sheet: Sheet): boolean {
  const c = columns((table(sheet).rows[0] ?? []).map(low));
  return c.from < 0 || c.to < 0;
}
