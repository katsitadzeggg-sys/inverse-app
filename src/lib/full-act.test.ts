import test from 'node:test';
import assert from 'node:assert/strict';
import { actFigures, fullRows, pastOf, type FullCount } from './full-act.ts';

const n = (pid: string, qty: number, shelf = 'A1', at = '2026-12-10T10:00:00Z'): FullCount => ({
  pid,
  qty,
  shelf,
  at,
});
const book = (o: Record<string, number>) =>
  new Map(Object.entries(o).map(([k, qty]) => [k, { qty, cost: 2 }]));

test('full act: differences, proved right again, right from the start', () => {
  const late = '2026-12-29T10:00:00Z';
  const rows = fullRows({
    book: book({ ok: 5, short: 4, again: 3, moved: 9, never: 2, zero: 0, old: 8 }),
    main: [n('ok', 5), n('short', 4), n('moved', 6), n('old', 7)],
    missed: [n('again', 1)],
    reviews: [
      {
        id: 'r1',
        at: '2026-12-20',
        book: book({ old: 7, short: 5 }),
        lines: [n('old', 7, 'A1', '2026-12-21T10:00:00Z'), n('short', 4)],
      },
      {
        id: 'r2',
        at: '2026-12-28',
        book: book({ short: 4, again: 3 }),
        lines: [n('short', 1, 'A1', late), n('again', 3, 'A1', late)],
      },
    ],
    past: (pid) => (pid === 'moved' ? [6] : []),
  });
  const by = Object.fromEntries(rows.map((r) => [r.pid, r]));
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.pid, r.group])), {
    ok: 'ok',
    short: 'diff',
    again: 'again',
    moved: 'ok',
    never: 'none',
    old: 'again',
  });
  assert.equal(by.short.diff, -3);
  assert.equal(by.short.at, late);
  assert.equal(by.again.missed && by.again.again, true);
  // Agreed when counted: shown with the balance of that day.
  assert.deepEqual([by.moved.book, by.moved.fact, by.moved.moved], [6, 6, true]);
  assert.deepEqual([by.old.book, by.old.moved], [7, true]);
  assert.equal(by.never.fact, null);
});

test('a real difference in the newest re-check is never explained away', () => {
  const [r] = fullRows({
    book: book({ a: 5 }),
    main: [n('a', 3)],
    missed: [],
    reviews: [{ id: 'r', at: '2026-12-28', book: book({ a: 5 }), lines: [n('a', 3)] }],
    past: () => [3],
  });
  assert.deepEqual([r.group, r.diff], ['diff', -2]);
});

test('in a re-check but not counted there yet: no result', () => {
  const [r] = fullRows({
    book: book({ a: 5 }),
    main: [n('a', 3)],
    missed: [],
    reviews: [{ id: 'r', at: '2026-12-28', book: book({ a: 5 }), lines: [] }],
  });
  assert.deepEqual([r.group, r.fact], ['none', null]);
});

test('the balance before and after the count; a load repeated in part is left out', () => {
  const past = pastOf(
    [
      { id: 'v1', loaded_at: '2026-12-03T10:00:00Z', lines: 100 },
      { id: 'half', loaded_at: '2026-12-03T10:00:00Z', lines: 10 },
      { id: 'v2', loaded_at: '2026-12-15T10:00:00Z', lines: 100 },
    ],
    [
      { version_id: 'v1', product_id: 'a', qty: 4 },
      { version_id: 'v2', product_id: 'a', qty: 2 },
    ],
  );
  assert.deepEqual(past('a', '2026-12-10T10:00:00Z'), [4, 2]);
  assert.deepEqual(past('a', '2026-12-20T10:00:00Z'), [2]);
});

test('the figures of the text: units apart, what waits is left out', () => {
  const f = actFigures([
    { fact: 6, diff: 1, cost: 2, unit: 'ცალი' },
    { fact: 0, diff: -3, cost: 4, unit: 'ცალი' },
    { fact: 1.5, diff: 0, cost: 10, unit: 'კგ' },
    { fact: 2, diff: 2, cost: null, unit: 'ცალი' },
    { fact: 0, diff: 0, cost: 5, unit: 'ცალი' },
    { fact: null, diff: null, cost: 5, unit: 'ცალი' },
  ]);
  assert.deepEqual(f, {
    checked: 5,
    found: 3,
    missing: 1,
    units: [
      ['ცალი', 8],
      ['კგ', 1.5],
    ],
    value: 27,
    noCost: 1,
    plus: { n: 2, sum: 2 },
    minus: { n: 1, sum: -12 },
  });
});

test('one shelf: the last one it was seen on, else the last one looked at', () => {
  const late = '2026-12-29T10:00:00Z';
  const rows = fullRows({
    book: book({ gone: 3, moved: 2, never: 1 }),
    main: [n('gone', 3, 'A1'), n('moved', 1, 'A1'), n('never', 0, 'A1')],
    missed: [],
    reviews: [
      {
        id: 'r',
        at: '2026-12-28',
        book: book({ gone: 3, moved: 2, never: 1 }),
        lines: [n('gone', 0, 'B2', late), n('moved', 2, 'C3', late), n('never', 0, 'D4', late)],
      },
    ],
  });
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.pid, r.shelf])), {
    gone: 'A1',
    moved: 'C3',
    never: 'D4',
  });
});
