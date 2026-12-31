import test from 'node:test';
import assert from 'node:assert/strict';
import { chosenFrom, orderForTraining } from './training-pick.ts';

const photos = [
  ...Array.from({ length: 60 }, (_, i) => ({ id: 'v' + i, site: 'a', shelf: 's' + (i % 30) })),
  ...Array.from({ length: 30 }, (_, i) => ({ id: 'b' + i, site: 'b', shelf: 's' + (i % 15) })),
];

test('one photo a shelf first, both sites in proportion, nothing lost', () => {
  const all = orderForTraining(photos, 30);
  assert.equal(new Set(all.map((p) => p.id)).size, 90);
  const first = all.slice(0, 30);
  assert.equal(new Set(first.map((p) => p.site + p.shelf)).size, 30);
  assert.equal(first.filter((p) => p.site === 'a').length, 20);
});
test('more than the shelves: every shelf is in, then second photos', () => {
  const first = orderForTraining(photos, 60).slice(0, 60);
  assert.equal(new Set(first.map((p) => p.site + p.shelf)).size, 45);
});
test('a photo taken out is replaced by the next one', () => {
  const all = orderForTraining(photos, 30);
  const got = chosenFrom(all, new Set([all[3]!.id]), 30);
  assert.equal(got.length, 30);
  assert.ok(!got.includes(all[3]!) && got[29] === all[30]);
});
