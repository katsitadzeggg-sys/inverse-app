import test from 'node:test';
import assert from 'node:assert/strict';
import { bookMoves, byExpiry, mayShow, type Batch } from './product-moves.ts';

const s = (stocktake: string, at: string, qty: number) => ({
  stocktake,
  warehouse: stocktake.toUpperCase(),
  at,
  qty,
});

test('only a change makes a row, each warehouse on its own', () => {
  const m = bookMoves([
    s('a', '2026-12-03', 5),
    s('b', '2026-12-03', 9),
    s('a', '2026-12-04', 5),
    s('a', '2026-12-05', 2),
  ]);
  assert.deepEqual(
    m.map((x) => [x.warehouse, x.from, x.to]),
    [
      ['A', 5, 2],
      ['A', null, 5],
      ['B', null, 9],
    ],
  );
});
test('a product that appears later starts there, and nought is a change', () => {
  const m = bookMoves([s('a', '1', 0), s('a', '2', 3), s('a', '3', 0)]);
  assert.deepEqual(
    m.map((x) => [x.from, x.to]),
    [
      [3, 0],
      [null, 3],
    ],
  );
});
test('fractions of a kilogram do not make a false change', () => {
  assert.equal(bookMoves([s('a', '1', 0.1 + 0.2), s('a', '2', 0.3)]).length, 1);
});
test('batches: soonest first, the same batch added up', () => {
  const b = (x: Partial<Batch>): Batch => ({
    expiry: '2027-01-10',
    where: 'A',
    shelf: 'S1',
    qty: 1,
    from: 'putaway',
    at: '2026-12-01',
    ...x,
  });
  const r = byExpiry(
    [b({}), b({ qty: 2, at: '2026-12-05' }), b({ expiry: '2026-12-30' })],
    '2026-12-31',
  );
  assert.deepEqual(
    r.map((x) => [x.days, x.qty, x.at]),
    [
      [-1, 1, '2026-12-01'],
      [10, 3, '2026-12-05'],
    ],
  );
});

test('a shelf photo taken before the product was reached is set aside', () => {
  const began = '2026-12-23T07:29:34Z';
  const product = ['2026-12-23T07:42:32.206957+00:00', '2026-12-23T07:49:12Z'];
  // Other goods had been counted, this one not yet: another part of the shelf.
  assert.equal(mayShow('2026-12-23T07:39:04Z', product, began), false);
  assert.equal(mayShow('2026-12-23T07:43:00.5+00:00', product, began), true);
  // Photographed whole before the counting began.
  assert.equal(mayShow('2026-12-23T07:20:00Z', product, began), true);
});
