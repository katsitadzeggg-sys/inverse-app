/**
 * Turns what the manager types or uploads into label data: shelf ranges
 * ("AA1-AA25, AB1-AB23"), Excel rows of shelves, products and fixed assets.
 * Pure functions (no browser, no database) so they are tested on their own.
 */
import type { LabelData } from './zebra';

/** The most labels one range text may produce (a typo like AA1-AA99999). */
export const MAX_RANGE_LABELS = 5000;

export type RangeResult = {
  codes: string[];
  errors: string[];
  /** A name written before a range ("მაცივარი DA1-DG4") → for each of its codes. */
  names: Record<string, string>;
};

/** "AA" → "AZ": every letter code of that length in between (AA, AB … AZ). */
function letterRange(a: string, b: string): string[] | null {
  if (!/^[A-Z]+$/.test(a) || !/^[A-Z]+$/.test(b) || a.length !== b.length || a > b) return null;
  const toN = (s: string) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 65, 0);
  const toS = (n: number) => {
    let out = '';
    for (let i = 0; i < a.length; i++) {
      out = String.fromCharCode(65 + (n % 26)) + out;
      n = Math.floor(n / 26);
    }
    return out;
  };
  const out: string[] = [];
  for (let n = toN(a); n <= toN(b); n++) out.push(toS(n));
  return out;
}

/**
 * "AA1-AA25, AB1-AB23, C-01-C-12, D5" → every code, in order.
 * A range keeps the letters and the zero-padding of its first code
 * (A-01…A-12 stays two-digit). Separators: comma, semicolon, new line.
 * Two-letter blocks (Giorgi, 1.12): "AA1-AZ5" = AA1…AA5, AB1…AB5 … AZ1…AZ5
 * (letters, then floors). A name may go first: "მაცივარი DA1-DG4".
 */
export function parseRanges(text: string): RangeResult {
  const codes: string[] = [];
  const errors: string[] = [];
  const names: Record<string, string> = {};
  const seen = new Set<string>();
  let name = '';
  const add = (c: string) => {
    if (!seen.has(c)) {
      seen.add(c);
      codes.push(c);
    }
    if (name) names[c] = name;
  };
  for (const raw of text.split(/[,;\n]+/)) {
    let part = raw.trim();
    if (!part) continue;
    // A name before the codes: words up to the first Latin letter or digit run.
    const named = part.match(/^([^A-Za-z0-9]*[^\sA-Za-z0-9][^A-Za-z0-9]*?)\s+([A-Za-z0-9].*)$/);
    name = named ? named[1].trim() : '';
    if (named) part = named[2];
    part = part.toUpperCase();
    // PREFIX + number, then "-", "–" or "..", then (optional same PREFIX) + number.
    const m = part.match(/^(.*?)(\d+)\s*(?:\.\.|[-–]|\s+[-–]\s+)\s*(.*?)(\d+)$/);
    const prefix = m?.[1] ?? '';
    const prefix2 = m?.[3] ?? '';
    const letters = m && prefix2 && prefix2 !== prefix ? letterRange(prefix, prefix2) : null;
    if (m && (prefix2 === '' || prefix2 === prefix || letters)) {
      const from = Number(m[2]);
      const to = Number(m[4]);
      if (to < from) {
        errors.push(`${raw.trim()}: „მდე“ ნაკლებია „დან“-ზე`);
        continue;
      }
      const blocks = letters ?? [prefix];
      if (blocks.length * (to - from + 1) + codes.length > MAX_RANGE_LABELS) {
        errors.push(`${raw.trim()}: ზედმეტად ბევრია (მაქს. ${MAX_RANGE_LABELS})`);
        continue;
      }
      // Zero-padded when the first number was written with a leading zero.
      const width = m[2].length > 1 && m[2].startsWith('0') ? m[2].length : 0;
      for (const p of blocks)
        for (let n = from; n <= to; n++) add(`${p}${String(n).padStart(width, '0')}`);
    } else {
      add(part);
    }
  }
  return { codes, errors, names };
}

const norm = (s: unknown) =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Index of the first header cell matching any of the words, or -1. */
function col(header: string[], words: string[]): number {
  return header.findIndex((h) => words.some((w) => h.includes(w)));
}

/** First row that looks like a header (has one of the words), else -1. */
function headerRow(rows: string[][], words: string[]): number {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const h = rows[i].map(norm);
    if (h.some((c) => words.some((w) => c.includes(w)))) return i;
  }
  return -1;
}

const clean = (v: unknown) => String(v ?? '').trim();

/** A number cell as a whole count of labels (≥ 0), or null when not a number. */
function qty(v: unknown): number | null {
  const s = clean(v).replace(/\s/g, '').replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.max(0, Math.ceil(n)) : null;
}

const SHELF_CODE = ['თარო', 'კოდი', 'code', 'shelf', 'ადგილ', 'მისამართ'];
const SHELF_NAME = ['ფილიალ', 'საწყობ', 'branch', 'warehouse', 'დასახელ', 'სახელ', 'name', 'აღწერ'];
const SHELF_COMPANY = ['კომპანი', 'company', 'ორგანიზაცი', 'კლიენტ'];

/**
 * Excel rows of shelves — the template is კომპანია | ფილიალი | თარო; a plain
 * list works too (code, name; without a header column A, B). Each label gets
 * the shelf code, the branch beside it and the company under it.
 */
export function shelvesFromRows(rows: string[][]): LabelData[] {
  const hr = headerRow(rows, [...SHELF_CODE, ...SHELF_NAME, ...SHELF_COMPANY]);
  const h = hr >= 0 ? rows[hr].map(norm) : [];
  let ci = hr >= 0 ? col(h, SHELF_CODE) : 0;
  if (ci < 0) ci = 0;
  const fi =
    hr >= 0 ? h.findIndex((c, i) => i !== ci && SHELF_COMPANY.some((w) => c.includes(w))) : -1;
  const ni =
    hr >= 0
      ? h.findIndex((c, i) => i !== ci && i !== fi && SHELF_NAME.some((w) => c.includes(w)))
      : 1;
  const out: LabelData[] = [];
  const seen = new Set<string>();
  for (const r of rows.slice(hr + 1)) {
    const code = clean(r[ci]).toUpperCase();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const name = ni >= 0 ? clean(r[ni]) : '';
    const company = fi >= 0 ? clean(r[fi]) : '';
    out.push({
      code,
      title: name && name.toUpperCase() !== code ? name : '',
      footer: company || undefined,
      mode: 'qr',
    });
  }
  return out;
}

/** The one value every label shares (branch or company), or null when they differ. */
export function sharedValue(items: LabelData[], key: 'title' | 'footer'): string | null {
  const values = new Set(items.map((d) => (d[key] ?? '').trim()));
  return values.size === 1 ? [...values][0] : null;
}

const P_BARCODE = ['შტრიხ', 'barcode', 'ean'];
const P_CODE = ['არტიკ', 'კოდი', 'code', 'sku', 'article'];
const P_NAME = ['დასახელ', 'სახელ', 'name', 'პროდუქ'];
const P_QTY = ['რაოდ', 'ნაშთ', 'qty', 'quantity', 'ცალ'];

export type ProductLabel = LabelData;

/**
 * Excel rows of products: barcode, code/article, name, quantity.
 * The barcode is printed as bars with its digits and the name under them.
 * Without a barcode the code itself becomes the bars.
 */
export function productsFromRows(rows: string[][]): ProductLabel[] {
  const hr = headerRow(rows, [...P_BARCODE, ...P_CODE, ...P_NAME, ...P_QTY]);
  const h = hr >= 0 ? rows[hr].map(norm) : [];
  const bi = hr >= 0 ? col(h, P_BARCODE) : 0;
  // "კოდი" must not match the barcode column ("შტრიხკოდი").
  // Without a header: A barcode, B name, C code, D quantity.
  const ci = hr >= 0 ? h.findIndex((c, i) => i !== bi && P_CODE.some((w) => c.includes(w))) : 2;
  const ni = hr >= 0 ? col(h, P_NAME) : 1;
  const qi = hr >= 0 ? col(h, P_QTY) : 3;
  const out: ProductLabel[] = [];
  for (const r of rows.slice(hr + 1)) {
    const barcode = bi >= 0 ? clean(r[bi]) : '';
    const code = ci >= 0 ? clean(r[ci]) : '';
    const main = barcode || code;
    if (!main) continue;
    const name = ni >= 0 ? clean(r[ni]) : '';
    out.push({
      code: main,
      title: name,
      mode: 'barcode',
      qty: qi >= 0 ? qty(r[qi]) : null,
    });
  }
  return out;
}

/** Pasted lines "barcode; name; code; qty" (tab works too, from Excel). */
export function productsFromText(text: string): ProductLabel[] {
  return productsFromRows(
    text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => l.split(/[;\t]/).map((c) => c.trim())),
  );
}

/** The link a fixed asset's QR holds: its card with photos in the app. */
export function assetQr(base: string, code: string): string | undefined {
  return base ? `${base.replace(/\/$/, '')}/inv/${encodeURIComponent(code)}` : undefined;
}

const A_CODE = ['ბუღ', 'საინვ', 'ინვენტ', 'კოდი', 'ნომერ', 'inv', 'code', '№'];
const A_NAME = ['დასახელ', 'სახელ', 'name', 'აღწერ'];

/**
 * Excel rows of fixed assets: accounting code + name. The accounting code is
 * the printed number and the barcode — nothing new is invented. The QR opens
 * the asset's card with its photos: {qrBase}/inv/{code}.
 * A row without a code gets an Inverse number (INV-0001…).
 */
export function assetsFromRows(rows: string[][], start = 1, qrBase = ''): LabelData[] {
  const hr = headerRow(rows, [...A_CODE, ...A_NAME]);
  const h = hr >= 0 ? rows[hr].map(norm) : [];
  let ci = hr >= 0 ? col(h, A_CODE) : 0;
  let ni = hr >= 0 ? col(h, A_NAME) : 1;
  if (ci < 0) ci = 0;
  if (ni === ci) ni = -1;
  const out: LabelData[] = [];
  const seen = new Set<string>();
  let n = start;
  for (const r of rows.slice(hr + 1)) {
    const code = clean(r[ci]);
    const name = ni >= 0 ? clean(r[ni]) : '';
    if (!code && !name) continue;
    if (code) {
      if (seen.has(code)) continue;
      seen.add(code);
      out.push({ code, title: name, qr: assetQr(qrBase, code), mode: 'both' });
    } else {
      let inv = '';
      do inv = `INV-${String(n++).padStart(4, '0')}`;
      while (seen.has(inv));
      seen.add(inv);
      out.push({ code: inv, title: name, qr: assetQr(qrBase, inv), mode: 'both' });
    }
  }
  return out;
}

/** Codes a line barcode cannot carry (Georgian letters etc.). */
export function notBarcodable(items: LabelData[]): string[] {
  return items.filter((i) => /[^\x20-\x7e]/.test(i.code)).map((i) => i.code);
}
