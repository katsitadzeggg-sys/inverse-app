import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countedPct, stageOf, type StageRow } from './count-stage.ts';

const row = (x: Partial<StageRow>): StageRow => ({
  stocktake_id: 's',
  book: 1000,
  counted: 0,
  missed_open: null,
  missed_left: null,
  review_open: null,
  review_total: null,
  review_left: null,
  ...x,
});

test('counting: per cent rounded down, 100 only when nothing is left', () => {
  assert.deepEqual(stageOf(row({ counted: 800 })), { step: 1, label: 'დათვლილია 80%' });
  assert.equal(stageOf(row({ counted: 999 })).label, 'დათვლილია 99%');
  assert.equal(stageOf(row({ counted: 1000 })).label, 'დათვლილია 100%');
  assert.equal(stageOf(row({ counted: 4 })).label, 'დათვლილია 1%-ზე ნაკლები');
  assert.equal(stageOf(row({})).label, 'დათვლილია 0%');
  assert.equal(stageOf(row({ book: 0, counted: 0 })).label, 'მიმდინარეობს დათვლა');
});

test('looking for the missed', () => {
  assert.deepEqual(stageOf(row({ missed_open: true, missed_left: 52 })), {
    step: 2,
    label: 'გამორჩენილების ძებნა · დარჩა 52',
  });
  assert.equal(stageOf(row({ missed_open: false, missed_left: 7 })).step, 2);
});

test('re-check, then finished; a new form brings it back', () => {
  const r = { missed_open: false, missed_left: 0, review_total: 92 };
  assert.deepEqual(stageOf(row({ ...r, review_open: true, review_left: 92 })), {
    step: 3,
    label: 'გადასამოწმებელი · დარჩა 92 / 92',
  });
  assert.equal(stageOf(row({ ...r, review_open: true, review_left: 0 })).step, 4);
  assert.equal(stageOf(row({ ...r, review_open: false, review_left: 3 })).step, 4);
  // Missed ones still being looked for: not finished yet.
  assert.equal(
    stageOf(row({ missed_open: true, missed_left: 5, review_open: true, review_left: 0 })).step,
    2,
  );
});

test('per cent counted: the finds of the missed form belong to it', () => {
  assert.equal(countedPct(row({ counted: 907 })), 90);
  assert.equal(countedPct(row({ counted: 907, missed_open: false, missed_left: 0 })), 100);
  assert.equal(countedPct(row({ counted: 907, missed_open: true, missed_left: 5 })), 99);
  assert.equal(countedPct(row({ book: 0 })), null);
});
