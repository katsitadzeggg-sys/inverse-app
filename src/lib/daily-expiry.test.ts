import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromFileName, readDailyStock, transferFromFileName } from './daily-expiry.ts';

const d = (s: string) => new Date(`${s}T00:00:00Z`);

test('daily stock file as Balance sends it (two-row header, უვადო, no barcode)', () => {
  const rows = [
    [
      'შტრიხკოდი',
      'ნომენკლატურა',
      'მომწოდებელი (ნომენკლატურა)',
      '16.12.2026 00:00:00',
      'სულ',
      'გამოშვება',
      'გასვლა',
    ],
    [null, null, null, 'რაოდენობა', 'რაოდენობა', null, null],
    ['4860106170016', 'კამა 50გრ', 'შპს ჰერბია', 10, 10, null, d('2026-12-30')],
    ['2005933000002', 'ღორის ანტრეკოტი', 'შპს მით შოპ', 1.12, 1.12, null, 'უვადო'],
    [null, 'ბრუსკეტი 70გრ', 'შპს ორბიტა', 6, 6, null, d('2027-10-07')],
  ];
  const s = readDailyStock(rows, '16.12.26_მელიქიშვილი.xlsx')!;
  assert.equal(s.location, 'მელიქიშვილი');
  assert.equal(s.date, '2026-12-16');
  assert.equal(s.lines.length, 3);
  assert.deepEqual(s.lines[0], {
    barcode: '4860106170016',
    name: 'კამა 50გრ',
    supplier: 'შპს ჰერბია',
    qty: 10,
    expiry: '2026-12-30',
    noExpiry: false,
  });
  assert.equal(s.lines[1].noExpiry, true);
  assert.equal(s.lines[1].expiry, null);
  assert.equal(s.lines[2].barcode, '');
});

test('file name → branch and date', () => {
  assert.deepEqual(fromFileName('16.12.26_მელიქიშვილი.xlsx'), {
    location: 'მელიქიშვილი',
    date: '2026-12-16',
  });
  assert.equal(fromFileName('ვერა.xlsx').location, 'ვერა');
});

test('not a daily stock sheet', () => {
  assert.equal(
    readDailyStock([
      ['a', 'b'],
      [1, 2],
    ]),
    null,
  );
});

test('transfer file name → from, to, date', () => {
  assert.deepEqual(transferFromFileName('ყაზბეგი-მელიქიშვილი_15.12.2026.xlsx'), {
    from: 'ყაზბეგი',
    to: 'მელიქიშვილი',
    date: '2026-12-15',
  });
  assert.equal(transferFromFileName('16.12.26_მელიქიშვილი.xlsx'), null);
});
