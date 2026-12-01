import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classify,
  guessLocation,
  readPrices,
  readReceipts,
  readStock,
  type Sheet,
} from './expiry-sheets.ts';

const receipts: Sheet = {
  name: 'ცენტრი',
  rows: [
    [
      'key',
      'შტრიხკოდი',
      'ნომენკლატურა',
      'მომწოდებელი (ნომენკლატურა)',
      'რაოდენობა',
      'რაოდენობა',
      'გამოშვების ვადა',
      'ვადის გასვლა',
      'მიღების თარიღი',
    ],
    ['x', 4860000000017, 'რძე 1ლ', 'შპს ა', 6, 6, null, 46400, 46350],
    ['x', '4860000000024', 'ხელთათმანი', 'შპს ბ', 2, 2, null, 'უვადო', '29.11.2026'],
  ],
};

const stock: Sheet = {
  name: 'ნაშთი',
  rows: [
    [
      'ნომენკლატურა',
      'ძირითადი შტრიხკოდი',
      'კატეგორია (ნომენკლატურა)',
      'მომწოდებელი (ნომენკლატურა)',
      '1.ცენტრის #5',
      '2.ვაკის 10',
      'ახალი ვადაგასულები',
      'სულ',
    ],
    ['რძე 1ლ', '4860000000017', 'რძის', 'შპს ა', 4, null, null, 4],
    ['ხელთათმანი', '4860000000024', 'სახარჯი', 'შპს ბ', null, 3, 1, 4],
  ],
};

const prices: Sheet = {
  name: 'ფასი',
  rows: [
    ['ნომენკლატურა', 'ძირითადი შტრიხკოდი', 'შესყიდვის ფასი'],
    ['რძე 1ლ', '4860000000017', 2.5],
    ['რძე 1ლ', '4860000000017', 2.7],
  ],
};

test('sheets are told apart by their headers', () => {
  assert.equal(classify(receipts).kind, 'receipts');
  const s = classify(stock);
  assert.equal(s.kind, 'stock');
  assert.deepEqual(s.locations, ['1.ცენტრის #5', '2.ვაკის 10', 'ახალი ვადაგასულები']);
  assert.equal(classify(prices).kind, 'prices');
  assert.equal(classify({ name: 'x', rows: [['a', 'b']] }).kind, 'other');
});

test('receipts read expiry, no-expiry and received dates', () => {
  const r = readReceipts(receipts);
  assert.equal(r.length, 2);
  assert.deepEqual(
    [r[0].barcode, r[0].qty, r[0].expiry, r[0].received, r[0].location],
    ['4860000000017', 6, '2027-01-13', '2026-11-24', 'ცენტრი'],
  );
  assert.equal(r[1].noExpiry, true);
  assert.equal(r[1].received, '2026-11-29');
});

test('wide stock becomes one line per location', () => {
  const s = readStock(stock);
  assert.deepEqual(
    s.map((x) => [x.barcode, x.location, x.qty]),
    [
      ['4860000000017', '1.ცენტრის #5', 4],
      ['4860000000024', '2.ვაკის 10', 3],
      ['4860000000024', 'ახალი ვადაგასულები', 1],
    ],
  );
});

test('first price wins', () => {
  assert.equal(readPrices(prices).get('4860000000017'), 2.5);
});

test('location names are matched by word stem', () => {
  const locs = [
    '1.მელიქიშვილის #17-19',
    '2.ალ. ყაზბეგის 34',
    'ახალი საწყობი 1P',
    'ახალი საწყობი outlet',
  ];
  assert.equal(guessLocation('მელიქიშვილი', locs), locs[0]);
  assert.equal(guessLocation('ყაზბეგი', locs), locs[1]);
  assert.equal(guessLocation('1პ ვადები', locs), locs[2]);
  assert.equal(guessLocation('outlet', locs), locs[3]);
  assert.equal(guessLocation('ბათუმი', locs), null);
});
