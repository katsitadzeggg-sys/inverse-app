import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guessShelves, type Known, type Wanted } from './shelf-guess.ts';

const k = (code: string, name: string, shelves: string[], group = 'სასმელი'): Known => ({
  code,
  name,
  brand: null,
  group,
  shelves,
});
const w = (id: string, code: string, name: string, group = 'სასმელი'): Wanted => ({
  id,
  code,
  name,
  brand: null,
  group,
});
const known = [
  k('4860000000017', 'წყალი მთა 0.5ლ შუშა', ['MF3']),
  k('4860000000024', 'წყალი მთა 1ლ პეტი', ['MF3', '4860109190011']),
  k('5900000000013', 'კეტჩუპი ტომატის 200გრ', ['AC2'], 'ბაკალეა'),
  k('5900000000020', 'მაკარონი სპაგეტი 500გრ', ['AC4'], 'ბაკალეა'),
  k('5900000000037', 'ბრინჯი გრძელი 1კგ', ['AD1'], 'ბაკალეა'),
];

test('a missed water goes to the shelf of the same maker and name', () => {
  const g = guessShelves(known, [w('a', '4860000000031', 'წყალი მთა 1.5ლ პეტი')]);
  assert.equal(g.get('a')?.shelves[0], 'MF3');
  assert.equal(g.get('a')?.sure, true);
  // The counter is told what stands there, not just a code.
  assert.match(g.get('a')!.like[0]!, /^წყალი მთა/);
});

test('a barcode opened as a shelf is never named as a place', () => {
  const g = guessShelves(known, [w('a', '4860000000031', 'წყალი მთა 1.5ლ პეტი')]);
  assert.ok(!g.get('a')!.shelves.includes('4860109190011'));
});

test('nothing alike: no guess rather than a wrong one', () => {
  const g = guessShelves(known, [w('a', '7300000000019', 'საპარსი მანქანა', 'ჰიგიენა')]);
  assert.equal(g.has('a'), false);
});

test('a group nobody counted yet gets no shelves', () => {
  const fruit = Array.from({ length: 12 }, (_, i) =>
    w(`f${i}`, `486000000010${i}`, 'წყალი მთა ხილი', 'ხილი'),
  );
  assert.equal(guessShelves(known, fruit).size, 0);
});
