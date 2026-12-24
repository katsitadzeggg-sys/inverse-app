import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewLines, reviewTotals } from './review-lines.ts';

const c = (pid: string, qty: number, shelf: string, at = '2026-01-01') => ({
  pid,
  qty,
  shelf,
  who: 'ნ',
  at,
});
const products = new Map(
  ['a', 'b', 'c', 'd'].map((id) => [id, { id, code: id, name: id, unit: 'ცალი' }]),
);
const book = [
  { pid: 'a', qty: 5, cost: 2 },
  { pid: 'b', qty: 5, cost: 2 },
  { pid: 'c', qty: 5, cost: 2 },
  { pid: 'd', qty: 4, cost: null },
];
const lines = reviewLines(
  book,
  products,
  [c('a', 7, 'A1'), c('b', 3, 'A1'), c('c', 2, 'A1'), c('c', 2, 'A2'), c('d', 1, 'A1')],
  [c('a', 5, 'A1'), c('b', 3, 'A1'), c('c', 2, 'A1'), c('d', 6, 'B1')],
);
const by = (id: string) => lines.find((l) => l.id === id)!;

test('agrees, confirmed difference, half re-counted', () => {
  assert.equal(by('a').status, 'ok');
  assert.equal(by('a').first, 7);
  assert.equal(by('b').status, 'diff');
  assert.equal(by('b').diff, -2);
  assert.equal(by('c').status, 'todo');
  assert.equal(by('c').partly, true);
});
test('a count of 0 is a count; nothing written is not', () => {
  const [z, n] = reviewLines(
    [
      { pid: 'a', qty: 1, cost: 1 },
      { pid: 'b', qty: 1, cost: 1 },
    ],
    products,
    [],
    [c('a', 0, 'A1')],
  );
  assert.equal(z.status, 'diff');
  assert.equal(n.status, 'todo');
});
test('totals: confirmed differences only', () => {
  const t = reviewTotals(lines);
  assert.deepEqual(
    [t.all, t.ok, t.diff, t.todo, t.minusQty, t.minusSum, t.plusQty, t.plusSum, t.noCost],
    [4, 1, 2, 1, 2, 4, 2, 0, 1],
  );
});
