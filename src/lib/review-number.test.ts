import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewNumber } from './review-number.ts';

const f = (id: string, created_at: string, form_kind = 'review') => ({ id, created_at, form_kind });

test('re-checks are numbered from the oldest', () => {
  const forms = [f('b', '2026-12-29'), f('m', '2026-12-20', 'missed'), f('a', '2026-12-24')];
  assert.equal(reviewNumber(forms, 'a'), 1);
  assert.equal(reviewNumber(forms, 'b'), 2);
  assert.equal(reviewNumber(forms, 'm'), null);
});

test('the only re-check has no number', () => {
  assert.equal(reviewNumber([f('a', '2026-12-24')], 'a'), null);
});
