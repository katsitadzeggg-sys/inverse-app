import test from 'node:test';
import assert from 'node:assert/strict';
import { actSummary } from './act-summary.ts';

const line = (counted: number, book: number, cost: number | null) =>
  ({ counted, book, diff: counted - book, cost, shelves: counted ? [{ id: 'a' }] : [] }) as never;

test('the text repeats the table: SKUs, units, surplus, shortage, dates', () => {
  const s = actSummary(
    {
      lines: [line(1200, 1200, 1), line(5, 3, 10), line(0, 4, 2.5), line(1, 0, null)],
      totals: {
        book: 1207,
        counted: 1206,
        diff: -1,
        plus: 3,
        minus: 4,
        bookSum: 1240,
        countedSum: 1250,
        plusSum: 20,
        minusSum: 10,
      },
      hasCost: true,
      team: ['ა', 'ბ'],
      left: { qty: 0, sum: 0, shelves: 0, skus: 0 },
      final: true,
      forms: [],
    },
    { from: '2026-12-03T10:00:00Z', to: '2026-12-24T10:00:00Z', shelvesDone: 7, shelvesOpen: 0 },
  );
  assert.deepEqual(s, [
    'ინვენტარიზაცია მიმდინარეობდა 03.12.2026-დან 24.12.2026-მდე. აღწერაში მონაწილეობდნენ: ა, ბ.',
    'აღიწერა 7 თარო. დაითვალა 3 SKU, სულ 1 206 ერთეული.',
    'სააღრიცხვო ნაშთს დაემთხვა 1 SKU. მეტობა: 2 SKU, 3 ერთეული, 20,00 ₾. დანაკლისი: 1 SKU, 4 ერთეული, 10,00 ₾. საბოლოო სხვაობა: 10,00 ₾.',
    'ნაშთი აღრიცხვით: 1 240,00 ₾, ფაქტობრივად: 1 250,00 ₾. 1 SKU-ს სხვაობას ფასი არ აქვს და თანხაში არ შედის.',
  ]);
});

test('re-checked products are named', () => {
  const l = { ...(line(5, 5, 1) as object), first: 4 } as never;
  const s = actSummary(
    {
      lines: [l],
      totals: {
        book: 5,
        counted: 5,
        diff: 0,
        plus: 0,
        minus: 0,
        bookSum: 5,
        countedSum: 5,
        plusSum: 0,
        minusSum: 0,
      },
      hasCost: false,
      team: [],
      left: { qty: 0, sum: 0, shelves: 0, skus: 0 },
      final: true,
      forms: [],
    },
    { from: null, to: null, shelvesDone: 1, shelvesOpen: 0 },
  );
  assert.ok(s.includes('გადამოწმდა 1 SKU: მათზე აღებულია მეორე დათვლის შედეგი.'));
});
