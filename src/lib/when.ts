/**
 * A date or time as text in Tbilisi, day first: 04.12.2026, 23:05.
 *
 * For code that runs in the browser. Chrome has no Georgian dates of its own
 * and writes 'ka-GE' the American way, month first (12/04/2026); German
 * numbers look the same as Georgian ones and are in every browser.
 */
export function when(t: string | number | Date, o: Intl.DateTimeFormatOptions = {}): string {
  return new Date(t)
    .toLocaleString('de-DE', { timeZone: 'Asia/Tbilisi', ...o })
    .replace(/\.(?=,|$)/, '');
}
