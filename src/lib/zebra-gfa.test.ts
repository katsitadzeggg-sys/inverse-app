import test from 'node:test';
import assert from 'node:assert/strict';
import { packGfa } from './zebra-gfa.ts';

/** Reads the packed picture the way the printer does. */
function unpack(s: string, width: number): string[] {
  const rows: string[] = [];
  let row = '';
  let n = 0;
  for (const c of s) {
    if (c === ':') rows.push(rows[rows.length - 1]);
    else if (c === ',') row = row.padEnd(width, '0');
    else if (c === '!') row = row.padEnd(width, 'F');
    else if (/[G-Y]/.test(c)) n += c.charCodeAt(0) - 70;
    else if (/[g-z]/.test(c)) n += (c.charCodeAt(0) - 102) * 20;
    else {
      row += c.repeat(n || 1);
      n = 0;
    }
    if (row.length >= width) {
      assert.equal(row.length, width);
      rows.push(row);
      row = '';
    }
  }
  assert.equal(row, '');
  return rows;
}

test('known codes from the ZPL guide', () => {
  assert.equal(packGfa(['BBBBBBB0']), 'MB0');
  assert.equal(packGfa(['0'.repeat(8), '0'.repeat(8), 'F'.repeat(8)]), ',:!');
  assert.equal(packGfa(['A'.repeat(40)]), 'hA');
});

test('unpacks to the same picture', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (const width of [2, 76, 116, 152, 900]) {
    const rows: string[] = [];
    for (let y = 0; y < 60; y++) {
      if (y && rnd() < 0.3) {
        rows.push(rows[y - 1]);
        continue;
      }
      let r = '';
      while (r.length < width) {
        const d =
          rnd() < 0.5 ? '0' : rnd() < 0.5 ? 'F' : '0123456789ABCDEF'[Math.floor(rnd() * 16)];
        r += d.repeat(1 + Math.floor(rnd() * (rnd() < 0.3 ? width : 5)));
      }
      rows.push(r.slice(0, width));
    }
    assert.deepEqual(unpack(packGfa(rows), width), rows);
  }
});
