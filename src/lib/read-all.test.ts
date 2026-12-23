import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAll } from './read-all.ts';

const rows = Array.from({ length: 3403 }, (_, i) => i);

test('reads past the first 1000 rows', async () => {
  const got = await readAll(async (a, b) => ({ data: rows.slice(a, b + 1) }));
  assert.equal(got.length, 3403);
  assert.deepEqual(got, rows);
});

test('a failed page is an error, not a short list', async () => {
  await assert.rejects(
    readAll(async (a) =>
      a ? { data: null, error: { message: 'timeout' } } : { data: rows.slice(0, 1000) },
    ),
    /timeout/,
  );
});
