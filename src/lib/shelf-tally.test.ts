import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mediaByShelf, skuByShelf } from './shelf-tally.ts';

const e = (location_id: string | null, product_id: string | null, unknown_label?: string) => ({
  location_id,
  product_id,
  unknown_label: unknown_label ?? null,
});

test('a product entered twice on a shelf is one, and shelves stay apart', () => {
  const t = skuByShelf([e('a', 'p1'), e('a', 'p1'), e('a', 'p2'), e('b', 'p1')]);
  assert.equal(t.get('a'), 2);
  assert.equal(t.get('b'), 1);
});

test('unknown products count by their label; rows without a shelf or a product do not', () => {
  const t = skuByShelf([e('a', null, 'ქილა'), e('a', null, 'ქილა '), e('a', null), e(null, 'p1')]);
  assert.equal(t.get('a'), 1);
  assert.equal(t.size, 1);
});

test('photos and videos are counted apart, per shelf', () => {
  const m = mediaByShelf([
    { location_id: 'a', kind: 'photo' },
    { location_id: 'a', kind: 'photo' },
    { location_id: 'a', kind: 'video' },
    { location_id: 'b', kind: 'video' },
    { location_id: null, kind: 'photo' },
  ]);
  assert.deepEqual(m.get('a'), { photos: 2, videos: 1 });
  assert.deepEqual(m.get('b'), { photos: 0, videos: 1 });
  assert.equal(m.size, 2);
});
