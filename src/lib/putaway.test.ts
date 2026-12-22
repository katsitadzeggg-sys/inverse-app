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

test('suggested shelves: latest first, one per shelf, empty counts skipped', async () => {
  const { suggestShelves } = await import('./putaway.ts');
  const tips = suggestShelves([
    { shelf: 'cf3', at: '2026-12-01', from: 'count', qty: 4 },
    { shelf: 'DA1', at: '2026-12-20', from: 'putaway', qty: 20 },
    { shelf: 'CF3', at: '2026-12-10', from: 'count', qty: 2 },
    { shelf: 'B2', at: '2026-12-21', from: 'count', qty: 0 },
    { shelf: 'CW3', at: '2026-12-10', from: 'count', qty: 110 },
  ]);
  assert.deepEqual(
    tips.map((t) => [t.shelf, t.last]),
    [
      ['DA1', '2026-12-20'],
      ['CW3', '2026-12-10'],
      ['CF3', '2026-12-10'],
    ],
  );
});

test('expiry kind: any dated record wins; only „უვადო“ gives none; nothing gives null', async () => {
  const { expiryKind } = await import('./putaway.ts');
  assert.equal(expiryKind([{ dated: false }, { dated: true }]), 'dated');
  assert.equal(expiryKind([{ dated: false }]), 'none');
  assert.equal(expiryKind([]), null);
});
