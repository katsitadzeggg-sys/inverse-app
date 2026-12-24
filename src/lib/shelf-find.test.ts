import test from 'node:test';
import assert from 'node:assert/strict';
import { findShelves } from './shelf-find.ts';

const S = [
  { id: '1', code: 'საწყობი AH4', who: 'ნინო' },
  { id: '2', code: 'საწყობი AH40', who: 'ლევან' },
  { id: '3', code: 'საწყობი BL5', who: 'ნინო' },
];
test('nothing typed: every shelf, none named', () => {
  const r = findShelves(S, ' ');
  assert.equal(r.ids.size, 3);
  assert.equal(r.one, undefined);
});
test('a whole code names one shelf though a longer one matches too', () => {
  const r = findShelves(S, 'ah4');
  assert.deepEqual([...r.ids], ['1', '2']);
  assert.equal(r.one?.id, '1');
});
test('typed on the Georgian keyboard', () => {
  assert.equal(findShelves(S, 'ბლ5').one?.id, '3');
});
test('by counter; several matches name no shelf', () => {
  const r = findShelves(S, 'ნინო');
  assert.deepEqual([...r.ids], ['1', '3']);
  assert.equal(r.one, undefined);
  assert.equal(findShelves(S, 'ZZ').ids.size, 0);
});
