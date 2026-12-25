import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fileTag,
  photoName,
  CATEGORIES,
  EVENT_IN,
  EVENT_OUT,
  leaseState,
  missingForDepreciation,
  propertyError,
  rentDue,
} from './property.ts';

const lease = (p = {}) => ({
  starts_on: '2026-01-01',
  ends_on: '2026-12-31',
  returned_on: null as string | null,
  monthly_rent: 100,
  ...p,
});

test('rent: whole months, part of a month, the end and an early return', () => {
  assert.equal(rentDue(lease(), '2026-03-31'), 300);
  assert.equal(rentDue(lease(), '2026-04-15'), 350);
  assert.equal(rentDue(lease(), '2027-05-01'), 1200);
  assert.equal(rentDue(lease({ returned_on: '2026-02-28' }), '2026-12-01'), 200);
  assert.equal(rentDue(lease(), '2025-12-31'), 0);
  assert.equal(rentDue(lease({ starts_on: '2026-01-31' }), '2026-02-27'), 100);
});

test('lease state', () => {
  assert.equal(leaseState(lease(), '2026-06-01'), 'active');
  assert.equal(leaseState(lease(), '2026-12-10'), 'ending');
  assert.equal(leaseState(lease(), '2027-01-01'), 'expired');
  assert.equal(leaseState(lease({ returned_on: '2026-02-28' }), '2026-06-01'), 'returned');
  assert.equal(leaseState(lease(), '2025-12-01'), 'future');
});

test('what depreciation still needs', () => {
  const a = { depreciable: true, value: 10, life_months: 60, start_on: '2026-01-01' };
  assert.equal(missingForDepreciation(a), null);
  assert.equal(
    missingForDepreciation({ ...a, value: null, life_months: null }),
    'ღირებულება, ვადა',
  );
  assert.equal(missingForDepreciation({ ...a, value: null, depreciable: false }), null);
});

test('categories and events', () => {
  assert.equal(new Set(CATEGORIES.map((c) => c.key)).size, CATEGORIES.length);
  assert.ok(CATEGORIES.every((c) => !c.none || c.years === null));
  assert.equal(Object.keys(EVENT_IN).length, 10);
  assert.equal(Object.keys(EVENT_OUT).length, 14);
  assert.match(propertyError('already leased'), /იჯარით/);
});

test('photo names carry the asset number', () => {
  assert.equal(photoName('001', 1), '001_01');
  assert.equal(photoName('A/12', 12), 'A_12_12');
  assert.equal(fileTag('001'), '001_');
  assert.equal(fileTag(' A/12..b '), 'A-12-b_');
  assert.equal(fileTag('ინვ-7'), '7_');
  assert.equal(fileTag('ინვ'), '');
  assert.equal(fileTag(null), '');
});
