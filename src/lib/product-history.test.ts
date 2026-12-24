import test from 'node:test';
import assert from 'node:assert/strict';
import { productHistory, type HistoryStocktake } from './product-history.ts';

const st = (id: string, x: Partial<HistoryStocktake> = {}): HistoryStocktake => ({
  id,
  number: id,
  branch: 'A',
  cycle_id: 'c1',
  kind: 'stock',
  form_kind: null,
  created_at: '2026-12-01',
  archived_at: null,
  ...x,
});
const e = (stocktake_id: string, quantity: number, at: string, second = false) => ({
  stocktake_id,
  quantity,
  at,
  shelf: 'A1',
  who: 'x',
  second,
});

test('a missed form is part of its stocktake; a re-check is a row of its own', () => {
  const { rows } = productHistory(
    [
      st('main'),
      st('miss', { form_kind: 'missed', created_at: '2026-12-05' }),
      st('rev', { form_kind: 'review', created_at: '2026-12-06' }),
    ],
    [e('main', 3, '2026-12-02'), e('miss', 2, '2026-12-05'), e('rev', 7, '2026-12-06')],
    [
      { stocktake_id: 'main', qty: 4, cost: null },
      { stocktake_id: 'main', qty: 2, cost: 10 },
      { stocktake_id: 'miss', qty: 6, cost: 10 },
      { stocktake_id: 'rev', qty: 7, cost: 10 },
    ],
  );
  assert.deepEqual(
    rows.map((r) => [r.id, r.what, r.book, r.counted, r.diff, r.sum, r.missed]),
    [
      ['rev', 'review', 7, 7, 0, 0, 0],
      ['main', 'count', 6, 5, -1, -10, 2],
    ],
  );
});

test('archived counts stay; a second count is apart; not counted yet is listed', () => {
  const { rows, waiting } = productHistory(
    [
      st('old', { archived_at: '2026-12-03', cycle_id: 'c0' }),
      st('b', { branch: 'B', cycle_id: 'c2' }),
    ],
    [e('old', 1, '2026-12-01'), e('old', 2, '2026-12-02', true)],
    [{ stocktake_id: 'b', qty: 5, cost: 1 }],
  );
  assert.deepEqual(
    rows.map((r) => [r.what, r.counted, r.diff, r.sum, r.archived]),
    [
      ['second', 2, 2, null, true],
      ['count', 1, 1, null, true],
    ],
  );
  assert.deepEqual(waiting, [{ id: 'b', warehouse: 'B', book: 5 }]);
});
