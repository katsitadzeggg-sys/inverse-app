import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quotaText } from './ai-quota.ts';

test('recognition stops only at the limit', () => {
  assert.equal(quotaText({ used: 99, monthly_limit: 100 }, true), null);
  assert.match(quotaText({ used: 100, monthly_limit: 100 }, true)!, /\(100\)/);
  assert.match(quotaText({ used: 0, monthly_limit: 0 }, false)!, /გამორთულია/);
});
test('no limit, or an unread one, never stops the count', () => {
  assert.equal(quotaText({ used: 9999, monthly_limit: null }, true), null);
  assert.equal(quotaText(null, false), null);
});
