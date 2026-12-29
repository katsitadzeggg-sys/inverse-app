/**
 * Zebra's own packing of a ^GFA picture (ZPL guide, "Alternative Data
 * Compression"): a repeat count before a digit (G–Y = 1–19, g–z = 20–400),
 * "," = the rest of the row is 0, "!" = the rest is F, ":" = the row above
 * again. A label is mostly white, so far less goes over Bluetooth.
 */
export function packGfa(rows: string[]): string {
  let out = '';
  let above = '';
  for (const row of rows) {
    if (row === above) {
      out += ':';
      continue;
    }
    above = row;
    const end = /(0{2,}|F{2,})$/.exec(row);
    const body = end ? row.slice(0, -end[0].length) : row;
    for (const [run] of body.matchAll(/(.)\1*/g)) out += count(run.length) + run[0];
    if (end) out += end[0][0] === '0' ? ',' : '!';
  }
  return out;
}

function count(n: number): string {
  if (n < 2) return '';
  let s = '';
  for (; n > 419; n -= 400) s += 'z';
  if (n >= 20) s += String.fromCharCode(102 + Math.floor(n / 20)); // g = 20 … z = 400
  if (n % 20) s += String.fromCharCode(70 + (n % 20)); // G = 1 … Y = 19
  return s;
}
