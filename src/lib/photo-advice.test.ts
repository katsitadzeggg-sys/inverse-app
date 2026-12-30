import test from 'node:test';
import assert from 'node:assert/strict';
import { countableUnit, photoAdvice } from './photo-advice.ts';

const c = { count: 24, same_product: true, hidden: false, confidence: 0.9 };

test('a clear photo proposes its number', () => {
  assert.equal(photoAdvice(c).qty, 24);
  assert.equal(photoAdvice(c).tone, 'ok');
});
test('something hidden: the number comes with a warning', () => {
  const a = photoAdvice({ ...c, hidden: true });
  assert.equal(a.qty, 24);
  assert.equal(a.tone, 'warn');
});
test('another product, nothing seen or not sure: no number', () => {
  assert.equal(photoAdvice({ ...c, same_product: false }).qty, null);
  assert.equal(photoAdvice({ ...c, count: 0 }).qty, null);
  assert.equal(photoAdvice({ ...c, confidence: 0.3 }).qty, null);
  assert.equal(photoAdvice({ ...c, count: Number.NaN }).qty, null);
});
test('only pieces are counted by photo', () => {
  for (const u of [null, undefined, 'ცალი', 'pcs', '#ERROR_undefined']) assert.ok(countableUnit(u));
  for (const u of ['კგ', 'kg', 'ლ', 'მ']) assert.ok(!countableUnit(u));
});
