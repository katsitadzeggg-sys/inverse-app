import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewMatch, totalWith } from './review-match.ts';

const same = (a: string, b: string) => a === b;

test('equal is green, more or less is red', () => {
  assert.deepEqual(reviewMatch(3, 3), { ok: true, diff: 0 });
  assert.deepEqual(reviewMatch(4, 3), { ok: false, diff: 1 });
  assert.deepEqual(reviewMatch(2, 3), { ok: false, diff: -1 });
  assert.deepEqual(reviewMatch(0, 0), { ok: true, diff: 0 });
  assert.deepEqual(reviewMatch(0.1 + 0.2, 0.3), { ok: true, diff: 0 });
});

test('nothing is said without the balance or a number', () => {
  assert.equal(reviewMatch(3, null), null);
  assert.equal(reviewMatch(undefined, 3), null);
  assert.equal(reviewMatch(NaN, 3), null);
});

test('another shelf is still to be counted: only too many is red', () => {
  assert.equal(reviewMatch(2, 3, 1), null);
  assert.deepEqual(reviewMatch(4, 3, 1), { ok: false, diff: 1 });
});

test('the sum over shelves', () => {
  assert.equal(totalWith(3, 'A', {}, same), 3);
  assert.equal(totalWith(3, 'B', { qty: 2, at: ['A'] }, same), 5);
  assert.equal(totalWith(3, 'A', { qty: 2, at: ['A'] }, same), 3);
  assert.equal(totalWith(3, 'A', { qty: 5, at: ['A', 'B'] }, same), null);
});
