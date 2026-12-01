import { test } from 'node:test';
import assert from 'node:assert/strict';
import { band, forecast, totals } from './expiry-forecast.ts';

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
