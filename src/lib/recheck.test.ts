import test from 'node:test';
import assert from 'node:assert/strict';
import { finalRecount } from './recheck.ts';

const r = (form: string, at: string, qty: number, ...shelves: string[]) => ({
  form,
  at,
  qty,
  shelves,
});

test('the newest complete re-count is the final one', () => {
  assert.equal(finalRecount(['A'], []), null);
  // Found on another shelf: still the product's count.
  assert.equal(finalRecount(['A'], [r('1', '2026-12-24', 0, 'B')])?.qty, 0);
  assert.equal(
    finalRecount(['A'], [r('1', '2026-12-24', 5, 'A'), r('2', '2026-12-28', 6, 'A')])?.qty,
    6,
  );
});

test('two shelves: both must be re-counted, or an older complete one stands', () => {
  assert.equal(finalRecount(['A', 'B'], [r('1', '2026-12-24', 5, 'A')]), null);
  assert.equal(
    finalRecount(['A', 'B', 'B'], [r('1', '2026-12-24', 5, 'A', 'B'), r('2', '2026-12-28', 2, 'B')])
      ?.qty,
    5,
  );
});
