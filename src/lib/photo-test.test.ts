import test from 'node:test';
import assert from 'node:assert/strict';
import { pickLines, score, PER_BAND } from './photo-test.ts';

test('eight of each size, a product once, whole pieces only', () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({
    product_id: 'p' + (i % 150),
    quantity: 1 + (i % 45),
  }));
  const got = pickLines([{ product_id: 'kg', quantity: 2.5 }, ...rows]);
  assert.equal(got.length, 3 * PER_BAND);
  assert.equal(new Set(got.map((g) => g.product_id)).size, got.length);
  assert.ok(got.every((g) => Number.isInteger(g.quantity) && g.quantity >= 2 && g.quantity <= 40));
});
test('score', () => {
  assert.deepEqual(
    score([
      { qty: 10, seen: 10 },
      { qty: 10, seen: 9 },
      { qty: 30, seen: 20 },
      { qty: 5, seen: 9 },
      { qty: 5, seen: null },
    ]),
    { all: 5, none: 1, exact: 1, near: 1, less: 2, more: 1 },
  );
});
