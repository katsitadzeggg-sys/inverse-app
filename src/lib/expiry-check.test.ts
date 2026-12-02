import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forecast } from './expiry-forecast.ts';
import { checkLines, verifiedFromCheck } from './expiry-check.ts';

const on = '2026-12-02';
const receipts = [
  { location: 'ვერა', barcode: 'A', qty: 4, expiry: '2027-06-01', received: '2026-11-20' },
  { location: 'ვერა', barcode: 'A', qty: 3, expiry: '2026-11-01', received: '2026-08-01' },
  { location: 'ვერა', barcode: 'B', qty: 5, expiry: '2028-01-01', received: '2026-11-20' },
  { location: 'ვერა', barcode: 'C', qty: 2, expiry: '2026-12-04', received: '2026-11-25' },
];
const stock = [
  { location: 'ვერა', barcode: 'A', qty: 6, name: 'რძე' },
  { location: 'ვერა', barcode: 'B', qty: 5, name: 'ბრინჯი' },
  { location: 'ვერა', barcode: 'C', qty: 2, name: 'იოგურტი' },
  { location: 'ვერა', barcode: 'D', qty: 1, name: 'ზეთი' },
];

test('the on-site list holds risky products with all their batches, most urgent first', () => {
  const lines = checkLines(forecast(receipts, stock, on), 'ვერა');
  assert.deepEqual(
    lines.map((l) => [l.barcode, l.qty, l.expiry, l.reason]),
    [
      ['A', 2, '2026-11-01', 'expired'],
      ['A', 4, '2027-06-01', 'expired'],
      ['C', 2, '2026-12-04', 'urgent'],
      ['D', 1, null, 'unknown'],
    ],
  );
});

test('what the counters found overrides the books from the day of the check', () => {
  const checked = verifiedFromCheck(
    [
      { barcode: 'A', expiry: '2027-06-01', qty: 4 },
      { barcode: 'A', expiry: '2027-06-01', qty: 1 },
      { barcode: 'A', expiry: null, qty: 3 }, // no date entered: not a check
      { barcode: 'D', expiry: null, noExpiry: true, qty: 1 },
    ],
    'ვერა',
    '2026-12-01',
  );
  assert.deepEqual(
    checked.map((r) => [r.barcode, r.qty, r.expiry, r.noExpiry, r.verified]),
    [
      ['A', 5, '2027-06-01', false, true],
      ['D', 1, null, true, true],
    ],
  );
  const out = forecast([...receipts, ...checked], stock, on);
  // A: 5 found in date, the 6th is unexplained (the expired 2 were not on the shelf).
  assert.deepEqual(
    out.filter((b) => b.barcode === 'A').map((b) => [b.qty, b.expiry, b.band, b.source]),
    [
      [5, '2027-06-01', 'ok', 'verified'],
      [1, null, 'unknown', 'none'],
    ],
  );
  assert.equal(out.find((b) => b.barcode === 'D')?.band, 'none');
});
