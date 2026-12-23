import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTemporary, isUuid, lineKey, oneAtATime } from './outbox-rules.ts';

test('a retry of the same line keeps its key, a changed line gets a new one', () => {
  let n = 0;
  const make = () => `k${++n}`;
  const a = lineKey(null, 'milk 5', make);
  assert.equal(lineKey(a, 'milk 5', make).key, a.key);
  assert.notEqual(lineKey(a, 'milk 6', make).key, a.key);
});

test('after a save (null) an equal line is a new line, so both are counted', () => {
  let n = 0;
  const make = () => `k${++n}`;
  assert.notEqual(lineKey(null, 'milk 5', make).key, lineKey(null, 'milk 5', make).key);
});

test('a busy database is retried; a closed stocktake is shown to the counter', () => {
  assert.equal(isTemporary('canceling statement due to statement timeout'), true);
  assert.equal(isTemporary('ინვენტარიზაცია დახურულია.'), false);
  assert.equal(isTemporary('new row violates row-level security policy'), false);
});

test('only a real uuid is a key', () => {
  assert.equal(isUuid('3611b3a8-042f-4d9c-8b8a-a2b9b890b5f5'), true);
  assert.equal(isUuid('x'), false);
  assert.equal(isUuid(null), false);
});

test('the queue is sent again after an empty run and after a failed one', async () => {
  let runs = 0;
  const flush = oneAtATime(async () => {
    runs += 1;
    if (runs === 2) throw new Error('no signal');
  });
  await flush(); // nothing waiting
  await assert.rejects(flush());
  await flush();
  assert.equal(runs, 3);
});

test('two calls at once are one run', async () => {
  let runs = 0;
  const flush = oneAtATime(async () => {
    runs += 1;
    await new Promise((r) => setTimeout(r, 5));
  });
  await Promise.all([flush(), flush()]);
  assert.equal(runs, 1);
});
