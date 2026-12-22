import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extraUsers, monthName, monthStart, monthlyTotal, vatSplit } from './billing.ts';

test('99 with one user, 39 for each further one', () => {
  assert.equal(monthlyTotal(0), 99);
  assert.equal(monthlyTotal(1), 99);
  assert.equal(monthlyTotal(2), 138);
  assert.equal(monthlyTotal(5), 255);
  assert.equal(extraUsers(5), 4);
});

test('a client price', () => {
  assert.equal(monthlyTotal(4, { base: 150, perUser: 30, included: 3 }), 180);
});

test('VAT is inside the price', () => {
  assert.deepEqual(vatSplit(118), { net: 100, vat: 18 });
  const { net, vat } = vatSplit(99);
  assert.equal(Math.round((net + vat) * 100) / 100, 99);
});

test('months', () => {
  assert.equal(monthName('2027-01-01'), 'იანვარი 2027');
  assert.equal(monthStart(new Date(2026, 11, 22)), '2026-12-01');
});
