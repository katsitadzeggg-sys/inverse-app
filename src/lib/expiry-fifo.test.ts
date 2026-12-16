import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fifoAlerts } from './expiry-fifo.ts';
import type { Batch } from './expiry-forecast.ts';

const b = (p: Partial<Batch>): Batch => ({
  location: 'ვერა',
  barcode: '1',
  name: 'რძე',
  category: '',
  supplier: '',
  stock: 10,
  qty: 5,
  expiry: null,
  received: null,
  days: null,
  band: 'ok',
  unitCost: null,
  value: null,
  source: 'purchase',
  from: null,
  conflict: false,
  expiredStore: false,
  ...p,
});

test('newer batch lasts longer → rotate; newer expires sooner → shorter', () => {
  const a = fifoAlerts([
    b({ received: '2026-12-01', expiry: '2026-12-30' }),
    b({ received: '2026-12-10', expiry: '2027-03-15' }),
    b({ barcode: '2', received: '2026-12-01', expiry: '2027-05-01' }),
    b({ barcode: '2', received: '2026-12-12', expiry: '2027-02-01' }),
    b({ barcode: '3', received: '2026-12-12', expiry: '2027-02-01' }),
  ]);
  assert.deepEqual(
    a.map((x) => [x.barcode, x.kind, x.older.expiry, x.newer.expiry]),
    [
      ['1', 'rotate', '2026-12-30', '2027-03-15'],
      ['2', 'shorter', '2027-05-01', '2027-02-01'],
    ],
  );
});

test('same arrival, same expiry, expired store and no-expiry are left out', () => {
  assert.equal(
    fifoAlerts([
      b({ received: '2026-12-01', expiry: '2027-01-01' }),
      b({ received: '2026-12-01', expiry: '2027-02-01' }),
      b({ barcode: '4', received: '2026-12-01', expiry: '2027-01-01', expiredStore: true }),
      b({ barcode: '4', received: '2026-12-05', expiry: '2027-03-01', expiredStore: true }),
    ]).length,
    0,
  );
});
