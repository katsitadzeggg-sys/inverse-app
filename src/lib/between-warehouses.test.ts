import test from 'node:test';
import assert from 'node:assert/strict';
import { betweenWarehouses } from './between-warehouses.ts';

const l = (productId: string, diff: number, cost: number | null = 2) => ({
  productId,
  name: productId,
  code: productId,
  diff,
  cost,
});

test('only opposite differences are listed, the dearest first', () => {
  const rows = betweenWarehouses([
    { id: 'a', lines: [l('p1', 5), l('p2', -1), l('p3', 2), l('p4', 1, 100)] },
    { id: 'b', lines: [l('p1', -3), l('p2', -2), l('p3', 0), l('p4', -4, 100)] },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.id, r.covered, r.sum]),
    [
      ['p4', 1, 100],
      ['p1', 3, 6],
    ],
  );
  assert.deepEqual(rows[1].diffs, { a: 5, b: -3 });
});

test('three warehouses: shortages add up; no price gives no sum', () => {
  const [r] = betweenWarehouses([
    { id: 'a', lines: [l('p', 4, null)] },
    { id: 'b', lines: [l('p', -1, null)] },
    { id: 'c', lines: [l('p', -2, null)] },
  ]);
  assert.equal(r.covered, 3);
  assert.equal(r.sum, 0);
});
