import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classify,
  guessLocation,
  readPrices,
  readReceipts,
  readStock,
  readTransfers,
  readVerified,
  needsDirection,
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

test('transfers and checked expiries are read', () => {
  const tr: Sheet = {
    name: 'გადაადგილება',
    rows: [
      ['თარიღი', 'შტრიხკოდი', 'დასახელება', 'გამგზავნი', 'მიმღები', 'რაოდენობა'],
      ['15.11.2026', '111', 'რძე', '1P', 'outlet', 3],
    ],
  };
  assert.equal(classify(tr).kind, 'transfers');
  assert.deepEqual(readTransfers(tr), [
    { barcode: '111', qty: 3, from: '1P', to: 'outlet', date: '2026-11-15' },
  ]);
  const ver: Sheet = {
    name: 'შემოწმებული',
    rows: [
      ['ფილიალი', 'შტრიხკოდი', 'ვადის გასვლა', 'შემოწმების თარიღი'],
      ['ვერა', '111', '01.02.2027', '20.11.2026'],
      ['ვერა', '222', 'უვადო', null],
    ],
  };
  assert.equal(classify(ver).kind, 'verified');
  const v = readVerified(ver, '2026-12-02');
  assert.deepEqual(
    v.map((x) => [x.location, x.barcode, x.expiry, x.noExpiry, x.received, x.qty, x.verified]),
    [
      ['ვერა', '111', '2027-02-01', false, '2026-11-20', Infinity, true],
      ['ვერა', '222', null, true, '2026-12-02', Infinity, true],
    ],
  );
});

test('a program transfer document: header lines above, direction asked', () => {
  const doc: Sheet = {
    name: 'Sheet1',
    rows: [
      ['გადაადგილება №125'],
      [],
      [
        'N',
        'არტიკული',
        'ნომენკლატურა',
        'ძირითადი შტრიხკოდი',
        'სრული დასახელება',
        'ერთ.',
        'რაოდენობა',
        'რეზერვი',
        'შეკვეთა გადაადგილებაზე',
      ],
      [
        1,
        '00-00008363',
        'იოგურტი ჩუდო 290 გრ',
        null,
        'იოგურტი ჩუდო 290 გრ',
        'ცალი',
        '2.0000',
        null,
        null,
      ],
      [
        2,
        '00-00049814',
        'იოგურტი კენკრა 270გრ',
        '4860008431406',
        'იოგურტი კენკრა 270გრ',
        'ცალი',
        '2.0000',
        null,
        null,
      ],
    ],
  };
  assert.equal(classify(doc).kind, 'transfers');
  assert.equal(needsDirection(doc), true);
  assert.deepEqual(readTransfers(doc, { from: '1P', to: 'outlet', date: '2026-11-30' }), [
    { barcode: '#იოგურტი ჩუდო 290 გრ', qty: 2, from: '1P', to: 'outlet', date: '2026-11-30' },
    { barcode: '4860008431406', qty: 2, from: '1P', to: 'outlet', date: '2026-11-30' },
  ]);
});

test('a report with a two-row header and the date above is read as receipts', () => {
  const s: Sheet = {
    name: 'TDSheet',
    rows: [
      [
        'შტრიხკოდი',
        'ნომენკლატურა',
        'მომწოდებელი (ნომენკლატურა)',
        new Date(2026, 11, 1),
        'სულ',
        null,
        null,
      ],
      [null, null, null, 'რაოდენობა', 'რაოდენობა', 'გამოსვლა', 'გასვლა'],
      ['5900942242610', 'ხელთათმანი M', 'შპს შაბა', 10, 10, null, 'უვადო'],
      ['4860008431406', 'იოგურტი', 'შპს ვიმ-ბილ-დანი', 4, 4, null, new Date(2027, 0, 9)],
      ['სულ', null, null, 14, 14, null, null],
    ],
  };
  assert.equal(classify(s).kind, 'receipts');
  assert.deepEqual(
    readReceipts(s).map((r) => [r.barcode, r.qty, r.expiry, r.noExpiry, r.received]),
    [
      ['5900942242610', 10, null, true, '2026-12-01'],
      ['4860008431406', 4, '2027-01-09', false, '2026-12-01'],
    ],
  );
});

test('a shelf life after opening is no fixed expiry, not a date', () => {
  const s: Sheet = {
    name: '1P',
    rows: [
      ['შტრიხკოდი', 'რაოდენობა', 'ვადის გასვლა', 'მიღების თარიღი'],
      ['1', 3, 'open 12', '2026-11-01'],
      ['2', 5, 'გახსნიდან 12 თვე', '2026-11-01'],
      ['3', 6, 'უადო', '2026-11-01'],
    ],
  };
  assert.deepEqual(
    readReceipts(s).map((r) => [r.expiry, r.noExpiry]),
    [
      [null, true],
      [null, true],
      [null, true],
    ],
  );
});
