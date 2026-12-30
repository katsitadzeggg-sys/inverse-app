import test from 'node:test';
import assert from 'node:assert/strict';
import { lineExtras } from './line-photos.ts';

test('nothing to write: no columns', () => assert.deepEqual(lineExtras('co', [], null), {}));
test("another company's folder is dropped, four at most", () =>
  assert.deepEqual(lineExtras('co', ['x/1', 'co/1', 'co/2', 'co/3', 'co/4', 'co/5'], 7), {
    more_photos: ['co/1', 'co/2', 'co/3', 'co/4'],
    photo_qty: 7,
  }));
test('a wrong number is not written', () => assert.deepEqual(lineExtras('co', null, -1), {}));
