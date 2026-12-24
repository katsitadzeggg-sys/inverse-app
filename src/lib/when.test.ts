import assert from 'node:assert/strict';
import { test } from 'node:test';
import { when } from './when.ts';

test('the day comes first, without a stray dot', () => {
  const t = '2026-12-04T19:05:00Z';
  const d = { day: '2-digit', month: '2-digit' } as const;
  assert.equal(when(t, d), '04.12');
  assert.equal(when(t, { ...d, hour: '2-digit', minute: '2-digit' }), '04.12, 23:05');
  assert.equal(when(t, { ...d, year: 'numeric' }), '04.12.2026');
});
