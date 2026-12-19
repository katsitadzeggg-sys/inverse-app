import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ddmmyyyy, fifoHint, fifoText, parseExpiry } from './putaway.ts';

const b = (expiry: string | null) => ({ expiry, qty: 5, created_at: '2026-12-19T10:00:00Z' });

test('new batch lasts longer than what is on the shelf: old one to the front', () => {
  const h = fifoHint('2027-06-01', [b('2027-02-01'), b(null)]);
  assert.deepEqual(h, { kind: 'older-in-front', older: '2027-02-01' });
  assert.match(fifoText(h)!, /ძველი წინ დადე/);
});

test('new batch runs out first: it goes to the front', () => {
  assert.deepEqual(fifoHint('2027-01-10', [b('2027-05-01')]), {
    kind: 'new-in-front',
    later: '2027-05-01',
  });
});

test('no dates or the same date: no hint', () => {
  assert.equal(fifoHint(null, [b('2027-01-01')]), null);
  assert.equal(fifoHint('2027-01-01', [b(null)]), null);
  assert.equal(fifoHint('2027-01-01', [b('2027-01-01')]), null);
  assert.equal(fifoHint('2027-01-01', []), null);
  assert.equal(fifoText(null), null);
});

test('expiry typed on a phone', () => {
  assert.equal(parseExpiry('05.03.2027'), '2027-03-05');
  assert.equal(parseExpiry('5/3/27'), '2027-03-05');
  assert.equal(parseExpiry('2027-03-05'), '2027-03-05');
  assert.equal(parseExpiry('050327'), '2027-03-05');
  assert.equal(parseExpiry('31.02.2027'), null);
  assert.equal(parseExpiry('abc'), null);
  assert.equal(parseExpiry(''), null);
  assert.equal(ddmmyyyy('2027-03-05'), '05.03.2027');
});
