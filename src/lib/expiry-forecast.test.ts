import { test } from 'node:test';
import assert from 'node:assert/strict';
import { band, forecast, pivot, totals } from './expiry-forecast.ts';

const on = '2026-12-02';

test('stock is laid over the newest receipts first', () => {
  const out = forecast(
    [
      { location: 'A', barcode: '1', qty: 4, expiry: '2027-05-01', received: '2026-11-20' },
      { location: 'A', barcode: '1', qty: 5, expiry: '2026-12-04', received: '2026-10-01' },
      { location: 'A', barcode: '1', qty: 9, expiry: '2026-11-01', received: '2026-06-01' },
    ],
    [{ location: 'A', barcode: '1', qty: 7, unitCost: 2 }],
    on,
  );
  assert.deepEqual(
    out.map((b) => [b.qty, b.expiry, b.band, b.value]),
    [
      [4, '2027-05-01', 'watch', 8],
      [3, '2026-12-04', 'urgent', 6],
    ],
  );
});

test('stock the receipts cannot explain is unknown', () => {
  const out = forecast(
    [{ location: 'A', barcode: '1', qty: 2, expiry: '2026-11-30', received: '2026-11-01' }],
    [{ location: 'A', barcode: '1', qty: 5 }],
    on,
  );
  assert.deepEqual(
    out.map((b) => [b.qty, b.band]),
    [
      [2, 'expired'],
      [3, 'unknown'],
    ],
  );
});

test('locations are kept apart and zero stock gives nothing', () => {
  const out = forecast(
    [
      { location: 'A', barcode: '1', qty: 2, expiry: '2027-01-01', received: '2026-11-01' },
      { location: 'B', barcode: '1', qty: 2, expiry: '2026-12-01', received: '2026-11-01' },
    ],
    [
      { location: 'B', barcode: '1', qty: 1 },
      { location: 'A', barcode: '1', qty: 0 },
    ],
    on,
  );
  assert.equal(out.length, 1);
  assert.equal(out[0].location, 'B');
  assert.equal(out[0].band, 'expired');
});

test('bands and no-expiry items', () => {
  assert.equal(band('2026-12-05', on).band, 'urgent');
  assert.equal(band('2027-01-30', on).band, 'soon');
  assert.equal(band('2027-05-01', on).band, 'watch');
  assert.equal(band('2028-01-01', on).band, 'ok');
  assert.equal(band(null, on, undefined, true).band, 'none');
  assert.equal(band('2026-12-10', on, { urgent: 3, soon: 15, watch: 40 }).band, 'soon');
});

test('totals sum quantity and value per band', () => {
  const t = totals(
    forecast(
      [{ location: 'A', barcode: '1', qty: 3, expiry: '2026-12-01', received: '2026-11-01' }],
      [{ location: 'A', barcode: '1', qty: 3, unitCost: 1.5 }],
      on,
    ),
  );
  assert.deepEqual(
    t.find((x) => x.band === 'expired'),
    {
      band: 'expired',
      qty: 3,
      value: 4.5,
      lines: 1,
    },
  );
});

test('a transfer carries the soonest expiry of the sender', () => {
  const out = forecast(
    [
      { location: '1P', barcode: '1', qty: 5, expiry: '2027-06-01', received: '2026-11-01' },
      { location: '1P', barcode: '1', qty: 5, expiry: '2027-01-10', received: '2026-10-01' },
    ],
    [
      { location: '1P', barcode: '1', qty: 7 },
      { location: 'outlet', barcode: '1', qty: 3 },
    ],
    on,
    undefined,
    [{ from: '1P', to: 'outlet', barcode: '1', qty: 3, date: '2026-11-15' }],
  );
  const outlet = out.filter((b) => b.location === 'outlet');
  assert.deepEqual(
    outlet.map((b) => [b.qty, b.expiry, b.source, b.from]),
    [[3, '2027-01-10', 'transfer', '1P']],
  );
  // 1P keeps the rest: 5 new + 2 left of the older batch.
  assert.deepEqual(
    out.filter((b) => b.location === '1P').map((b) => [b.qty, b.expiry]),
    [
      [5, '2027-06-01'],
      [2, '2027-01-10'],
    ],
  );
});

test('goods moved to the expired store take the expired batch', () => {
  const out = forecast(
    [
      { location: 'A', barcode: '1', qty: 4, expiry: '2027-03-01', received: '2026-11-20' },
      { location: 'A', barcode: '1', qty: 2, expiry: '2026-11-25', received: '2026-09-01' },
    ],
    [
      { location: 'A', barcode: '1', qty: 4 },
      { location: 'A ვადაგასულები', barcode: '1', qty: 2 },
    ],
    on,
    undefined,
    [{ from: 'A', to: 'A ვადაგასულები', barcode: '1', qty: 2, date: '2026-11-28' }],
  );
  const store = out.find((b) => b.location === 'A ვადაგასულები')!;
  assert.equal(store.expiry, '2026-11-25');
  assert.equal(store.expiredStore, true);
  assert.deepEqual(
    out.filter((b) => b.location === 'A').map((b) => [b.qty, b.expiry]),
    [[4, '2027-03-01']],
  );
});

test('a checked expiry overrides older purchases; newer ones come on top', () => {
  const out = forecast(
    [
      { location: 'A', barcode: '1', qty: 9, expiry: '2026-12-01', received: '2026-10-01' },
      {
        location: 'A',
        barcode: '1',
        qty: Infinity,
        expiry: '2027-02-01',
        received: '2026-11-10',
        verified: true,
      },
      { location: 'A', barcode: '1', qty: 2, expiry: '2027-08-01', received: '2026-11-20' },
    ],
    [{ location: 'A', barcode: '1', qty: 6 }],
    on,
  );
  assert.deepEqual(
    out.map((b) => [b.qty, b.expiry, b.source]),
    [
      [2, '2027-08-01', 'purchase'],
      [4, '2027-02-01', 'verified'],
    ],
  );
});

test('expiry in one branch and none in another is flagged', () => {
  const out = forecast(
    [
      { location: 'A', barcode: '1', qty: 2, expiry: '2027-01-01', received: '2026-11-01' },
      { location: 'B', barcode: '1', qty: 2, expiry: null, noExpiry: true, received: '2026-11-01' },
    ],
    [
      { location: 'A', barcode: '1', qty: 1 },
      { location: 'B', barcode: '1', qty: 1 },
    ],
    on,
  );
  assert.deepEqual(
    out.map((b) => b.conflict),
    [true, true],
  );
});

test('pivot: one row per product, batches per location newest first', () => {
  const b = forecast(
    [
      { location: 'A', barcode: '1', qty: 2, expiry: '2027-05-01', received: '2026-11-20' },
      { location: 'A', barcode: '1', qty: 5, expiry: '2027-01-01', received: '2026-10-01' },
      { location: 'B', barcode: '1', qty: 1, expiry: '2026-12-03', received: '2026-11-01' },
    ],
    [
      { location: 'A', barcode: '1', qty: 9, name: 'რძე' },
      { location: 'B', barcode: '1', qty: 1, name: 'რძე' },
    ],
    on,
  );
  const { rows, lots } = pivot(b, ['A', 'B']);
  assert.equal(lots, 2);
  assert.equal(rows.length, 1);
  assert.deepEqual(
    rows[0].cells.A.lots.map((l) => [l.qty, l.expiry]),
    [
      [2, '2027-05-01'],
      [5, '2027-01-01'],
    ],
  );
  assert.equal(rows[0].cells.A.unknown, 2);
  assert.equal(rows[0].cells.B.lots[0].band, 'urgent');
});

test('a move between shops does not send goods already out of date', () => {
  const out = forecast(
    [
      { location: 'ვერა', barcode: '1', qty: 4, expiry: '2027-01-09', received: '2026-12-01' },
      { location: 'ვერა', barcode: '1', qty: 2, expiry: '2026-07-06', received: '2026-06-01' },
    ],
    [
      { location: 'ვერა', barcode: '1', qty: 4 },
      { location: 'საბურთალო', barcode: '1', qty: 2 },
    ],
    '2026-12-02',
    undefined,
    [{ from: 'ვერა', to: 'საბურთალო', barcode: '1', qty: 2, date: '2026-12-01' }],
  );
  assert.deepEqual(
    out.filter((b) => b.location === 'საბურთალო').map((b) => [b.qty, b.expiry]),
    [[2, '2027-01-09']],
  );
  // Vera keeps 2 fresh and the 2 expired ones (to go to its expired-goods store).
  assert.deepEqual(
    out.filter((b) => b.location === 'ვერა').map((b) => [b.qty, b.expiry]),
    [
      [2, '2027-01-09'],
      [2, '2026-07-06'],
    ],
  );
});

test('transfer between branches: sender gives its soonest batch, receiver gets that expiry', () => {
  const out = forecast(
    [
      { location: 'ყაზბეგი', barcode: 'X', qty: 10, expiry: '2027-01-01', received: '2026-12-01' },
      { location: 'ყაზბეგი', barcode: 'X', qty: 10, expiry: '2027-03-01', received: '2026-12-10' },
    ],
    [
      { location: 'ყაზბეგი', barcode: 'X', qty: 12 },
      { location: 'მელიქიშვილი', barcode: 'X', qty: 5 },
    ],
    '2026-12-17',
    undefined,
    [{ from: 'ყაზბეგი', to: 'მელიქიშვილი', barcode: 'X', qty: 5, date: '2026-12-15' }],
  );
  const at = (loc: string) =>
    out
      .filter((b) => b.location === loc)
      .map((b) => [b.qty, b.expiry])
      .sort();
  assert.deepEqual(
    at('ყაზბეგი'),
    [
      [10, '2027-03-01'],
      [2, '2027-01-01'],
    ].sort(),
  );
  assert.deepEqual(at('მელიქიშვილი'), [[5, '2027-01-01']]);
});
