import test from 'node:test';
import assert from 'node:assert/strict';
import { shelfName } from './shelf-name.ts';

test('the warehouse stands before the shelf, once', () => {
  assert.equal(shelfName('ვერა', 'DT4'), 'ვერა DT4');
  assert.equal(shelfName('ვერა', 'ვერა DT4'), 'ვერა DT4');
  assert.equal(shelfName(null, 'DT4'), 'DT4');
  assert.equal(shelfName('ვერა', ''), '');
  assert.equal(shelfName('ვერა', null), '');
});
