import type { Band, Batch } from './expiry-forecast';

/**
 * The workbook's colours (Giorgi's "final" sheet, conditional formatting),
 * reproduced exactly:
 *  - red    — expiry earlier than today + 3 days (expired included);
 *  - green  — earlier than today + 90 days;
 *  - yellow — earlier than today + 180 days;
 *  - no colour after that.
 * The outlet has one rule only: red when earlier than today + 15 days.
 */
export type Tone = 'red' | 'green' | 'yellow' | 'ok' | 'none' | 'unknown';

export const TONES: Tone[] = ['red', 'green', 'yellow', 'ok', 'unknown', 'none'];

export const isOutlet = (location: string) => /outlet|აუთლეტ/i.test(location);

const dayNum = (d: string) => Math.round(Date.parse(d.slice(0, 10)) / 86400000);

/** Days from `on` to `expiry` (negative = expired); null when there is no date. */
export const daysTo = (expiry: string | null, on: string) =>
  expiry ? dayNum(expiry) - dayNum(on) : null;

export function tone(days: number | null, band: Band, outlet: boolean): Tone {
  if (band === 'none') return 'none';
  if (days == null) return 'unknown';
  if (outlet) return days < 15 ? 'red' : 'ok';
  if (days < 3) return 'red';
  if (days < 90) return 'green';
  if (days < 180) return 'yellow';
  return 'ok';
}

/** Cell fill and text colour, as Excel's built-in styles the workbook uses. */
export const TONE_FILL: Partial<Record<Tone, string>> = {
  red: '#FFC7CE',
  green: '#C6EFCE',
  yellow: '#FFEB9C',
};
export const TONE_TEXT: Record<Tone, string> = {
  red: '#9C0006',
  green: '#006100',
  yellow: '#9C5700',
  ok: '#1f2937',
  none: '#64748b',
  unknown: '#64748b',
};

export function toneLabel(t: Tone, outlet = false): string {
  if (outlet && t === 'red') return 'წითელი — 15 დღეზე ნაკლები ან ვადაგასული';
  if (outlet && t === 'ok') return 'ვადაში — 15 დღე და მეტი';
  return {
    red: 'წითელი — 3 დღეზე ნაკლები ან ვადაგასული',
    green: 'მწვანე — 3–89 დღე',
    yellow: 'ყვითელი — 90–179 დღე',
    ok: 'ვადაში — 180 დღე და მეტი',
    none: 'უვადო',
    unknown: 'ვადა უცნობია',
  }[t];
}

export const TONE_SHORT: Record<Tone, string> = {
  red: 'წითელი',
  green: 'მწვანე',
  yellow: 'ყვითელი',
  ok: 'ვადაში',
  none: 'უვადო',
  unknown: 'ვადა უცნობია',
};

export type ToneSum = {
  qty: number;
  value: number;
  lines: number;
  /** Different products (SKU) in this colour. */
  skus: number;
};
export type LocationSummary = { location: string; outlet: boolean; tones: Record<Tone, ToneSum> };

const empty = (): Record<Tone, ToneSum> =>
  Object.fromEntries(TONES.map((t) => [t, { qty: 0, value: 0, lines: 0, skus: 0 }])) as Record<
    Tone,
    ToneSum
  >;

/** Quantity, value and batches per colour, per location (expired-goods stores left out). */
export function summarize(batches: Batch[], on: string): LocationSummary[] {
  const m = new Map<string, LocationSummary>();
  const seen = new Set<string>();
  for (const b of batches) {
    if (b.expiredStore) continue;
    let s = m.get(b.location);
    if (!s)
      m.set(
        b.location,
        (s = { location: b.location, outlet: isOutlet(b.location), tones: empty() }),
      );
    const t = tone(b.days ?? daysTo(b.expiry, on), b.band, s.outlet);
    const x = s.tones[t];
    x.qty = Math.round((x.qty + b.qty) * 1000) / 1000;
    x.value = Math.round((x.value + (b.value ?? 0)) * 100) / 100;
    x.lines += 1;
    const k = `${b.location}|${t}|${b.barcode}`;
    if (!seen.has(k)) {
      seen.add(k);
      x.skus += 1;
    }
  }
  return [...m.values()];
}
