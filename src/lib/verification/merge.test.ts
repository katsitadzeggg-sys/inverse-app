import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergedQuantity } from './merge.ts';

const obs = (per: { image: number; count: number }[], total = 99) => ({
  sku: 'X',
  detected_quantity: total,
  confidence: 0.9,
  identifiable: true,
  notes: '',
  boxes: [],
  per_image: per,
});

test('whole-shelf photos overlap: the largest, not the sum', () => {
  const views = [
    { image: 1, view: 'whole' as const },
    { image: 2, view: 'whole' as const },
    { image: 3, view: 'whole' as const },
  ];
  assert.equal(
    mergedQuantity(
      obs([
        { image: 1, count: 5 },
        { image: 2, count: 4 },
        { image: 3, count: 5 },
      ]),
      views,
    ),
    5,
  );
});

test('parts of the shelf are added', () => {
  const views = [
    { image: 1, view: 'part' as const },
    { image: 2, view: 'part' as const },
  ];
  assert.equal(
    mergedQuantity(
      obs([
        { image: 1, count: 3 },
        { image: 2, count: 4 },
      ]),
      views,
    ),
    7,
  );
});

test('a close-up sharpens but is not added to the whole shelf', () => {
  const views = [
    { image: 1, view: 'whole' as const },
    { image: 2, view: 'closeup' as const },
  ];
  assert.equal(
    mergedQuantity(
      obs([
        { image: 1, count: 3 },
        { image: 2, count: 5 },
      ]),
      views,
    ),
    5,
  );
});

test('no per-image counts: the model total stays', () => {
  assert.equal(mergedQuantity(obs([], 6), []), 6);
});

test('overlapping "parts" (each shows all units) are not added', () => {
  const views = [
    { image: 0, view: 'part' as const },
    { image: 2, view: 'part' as const },
    { image: 3, view: 'part' as const },
  ];
  assert.equal(
    mergedQuantity(
      obs(
        [
          { image: 0, count: 3 },
          { image: 2, count: 3 },
          { image: 3, count: 3 },
        ],
        3,
      ),
      views,
    ),
    3,
  );
});

test('real sections still add up when no image shows the total', () => {
  const views = [
    { image: 1, view: 'part' as const },
    { image: 2, view: 'part' as const },
  ];
  assert.equal(
    mergedQuantity(
      obs(
        [
          { image: 1, count: 2 },
          { image: 2, count: 3 },
        ],
        5,
      ),
      views,
    ),
    5,
  );
});
