import { parseDate } from './expiry.ts';
import type { Cell } from './expiry-sheets.ts';

/**
 * A branch's daily stock with expiry dates, as Balance sends it by e-mail
 * every day (Giorgi, 17.12): "შტრიხკოდი | ნომენკლატურა | მომწოდებელი |
 * <date> (რაოდენობა) | სულ | გამოშვება | გასვლა". The header may take two
 * rows; "გასვლა" is the expiry date, "უვადო" means no expiry.
 */
export type DailyLine = {
  barcode: string;
  name: string;
  supplier: string;
  qty: number;
  expiry: string | null;
  /** "უვადო" in the expiry column. */
  noExpiry: boolean;
};

export type DailyStock = {
  /** Branch name, from the file name ("16.12.26_მელიქიშვილი.xlsx"). */
  location: string;
  /** Stock date, from the header or the file name; null when not given. */
  date: string | null;
  lines: DailyLine[];
  /** Rows left out: no quantity. */
  skipped: number;
};

const txt = (v: Cell) => (v instanceof Date ? '' : String(v ?? '').trim());
const low = (v: Cell) => txt(v).toLowerCase();

const RE = {
  barcode: /შტრიხ|barcode|ean|штрих/,
  name: /ნომენკლატ|დასახელ|name|наимен|товар/,
  supplier: /მომწოდ|supplier|поставщ/,
  qty: /^(სულ|ნაშთი|რაოდენობა|qty|quantity|итого|остаток)$/,
  expiry: /გასვლ|ვარგ|^ვადა|expir|годен|срок/,
  made: /გამოშვ|წარმო|manufact|изготов/,
};

function num(v: Cell): number {
  if (typeof v === 'number') return v;
  const s = txt(v).replace(/\s/g, '').replace(',', '.');
  return s === '' ? NaN : Number(s);
}

function dateCell(v: Cell): string | null {
  if (v instanceof Date) return parseDate(v);
  const s = txt(v);
  return /\d{1,2}\.\d{1,2}\.\d{2,4}/.test(s) || /^\d{4}-\d{2}-\d{2}/.test(s)
    ? parseDate(s.split(' ')[0])
    : null;
}

/** "16.12.26_მელიქიშვილი.xlsx" → { location: "მელიქიშვილი", date: "2026-12-16" }. */
export function fromFileName(file: string): { location: string; date: string | null } {
  const base = file.replace(/\.[a-z0-9]+$/i, '').trim();
  const m = base.match(/^(\d{1,2})[._-](\d{1,2})[._-](\d{2,4})[\s_-]*(.*)$/);
  if (!m) return { location: base.replace(/[_]+/g, ' ').trim(), date: null };
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return {
    location: m[4].replace(/[_]+/g, ' ').trim(),
    date: parseDate(`${m[1]}.${m[2]}.${y}`),
  };
}

/** Reads one sheet of the daily file. Null when it is not that kind of sheet. */
export function readDailyStock(rows: Cell[][], fileName = ''): DailyStock | null {
  const h = rows.slice(0, 10).findIndex((r) => r.some((c) => RE.barcode.test(low(c))));
  if (h < 0) return null;
  const head = rows[h].map(low);
  const sub = (rows[h + 1] ?? []).map(low);
  const find = (re: RegExp, not?: RegExp) =>
    head.findIndex((c) => re.test(c) && !(not && not.test(c)));
  const col = {
    barcode: find(RE.barcode),
    name: find(RE.name, /მომწოდ/),
    supplier: find(RE.supplier),
    expiry: find(RE.expiry, /ვადაგასულ/),
    qty: find(RE.qty),
  };
  // The quantity: "სულ", else the dated column ("16.12.2026") or the one
  // the second header row calls "რაოდენობა".
  const dated = rows[h].findIndex((c) => dateCell(c) != null);
  if (col.qty < 0) col.qty = dated >= 0 ? dated : sub.findIndex((c) => /რაოდენ|ნაშთ|qty/.test(c));
  if (col.qty < 0 || col.expiry < 0) return null;

  const named = fromFileName(fileName);
  const date = (dated >= 0 ? dateCell(rows[h][dated]) : null) ?? named.date;
  // Skip the sub-header row when it has no barcode and no number.
  const start = sub.some((c) => /რაოდენ|ნაშთ|qty/.test(c)) ? h + 2 : h + 1;

  const lines: DailyLine[] = [];
  let skipped = 0;
  for (const r of rows.slice(start)) {
    const name = txt(r[col.name]);
    const barcode = txt(r[col.barcode]).replace(/\.0+$/, '');
    if (!name && !barcode) continue;
    if (/^(სულ|ჯამი|total|итого)$/i.test(name || barcode)) continue;
    const qty = num(r[col.qty]);
    if (!Number.isFinite(qty)) {
      skipped += 1;
      continue;
    }
    const raw = r[col.expiry];
    const noExpiry = /უვადო|без срока|no expiry/i.test(txt(raw));
    lines.push({
      barcode,
      name,
      supplier: col.supplier >= 0 ? txt(r[col.supplier]) : '',
      qty,
      expiry: noExpiry ? null : raw instanceof Date ? parseDate(raw) : parseDate(txt(raw)),
      noExpiry,
    });
  }
  return { location: named.location || 'ფილიალი', date, lines, skipped };
}

/**
 * A Balance transfer export has no from/to/date columns; they are in the file
 * name: "ყაზბეგი-მელიქიშვილი_15.12.2026.xlsx" → from ყაზბეგი, to მელიქიშვილი,
 * 15.12.2026. Null when the name does not look like that.
 */
export function transferFromFileName(
  file: string,
): { from: string; to: string; date: string | null } | null {
  const base = file.replace(/\.[a-z0-9]+$/i, '').trim();
  const m = base.match(/^(.+?)\s*[-–—>]+\s*(.+?)(?:[\s_]+(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}))?$/);
  if (!m) return null;
  const from = m[1].replace(/_/g, ' ').trim();
  const to = m[2].replace(/_/g, ' ').trim();
  if (!from || !to || /^\d/.test(from)) return null;
  const date = m[3]
    ? parseDate(m[3].replace(/(\d{1,2})[./-](\d{1,2})[./-](\d{2})$/, '$1.$2.20$3'))
    : null;
  return { from, to, date };
}

const GENERIC_SHEET = /^(tdsheet|sheet\s*\d*|лист\s*\d*|ფურცელი\s*\d*)$/i;

/**
 * A Balance export's sheet is "TDSheet" (or "Sheet1"): then the branch is in
 * the file name ("16.12.26_მელიქიშვილი.xlsx" → მელიქიშვილი).
 */
export function sheetLabel(file: string, sheet: string): string {
  return GENERIC_SHEET.test(sheet.trim()) ? fromFileName(file).location || sheet : sheet;
}

/** A transfer's from/to/date as the file name gives them; empty when it does not. */
export function transferDoc(file: string, today: string) {
  const t = transferFromFileName(file);
  return { from: t?.from ?? '', to: t?.to ?? '', date: t?.date ?? today };
}
