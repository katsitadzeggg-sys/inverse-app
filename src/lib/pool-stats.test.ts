import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inTurns, poolStats } from './pool-stats.ts';

const timeout = { data: null, error: { message: 'canceling statement due to statement timeout' } };

test('a timeout is tried again', async (t) => {
  t.mock.method(console, 'error', () => {});
  const answers = [timeout, { data: [{ missed_skus: 5 }], error: null }];
  assert.deepEqual(await poolStats(async () => answers.shift()!), { missed_skus: 5 });
});

test('two timeouts are null, not zeros', async (t) => {
  t.mock.method(console, 'error', () => {});
  assert.equal(await poolStats(async () => timeout), null);
});

test('inTurns keeps the order and the limit', async () => {
  let now = 0;
  let most = 0;
  const r = await inTurns([3, 1, 2, 0], 2, async (n) => {
    most = Math.max(most, ++now);
    await new Promise((ok) => setTimeout(ok, n * 3));
    now--;
    return n * 10;
  });
  assert.deepEqual(r, [30, 10, 20, 0]);
  assert.equal(most, 2);
});
