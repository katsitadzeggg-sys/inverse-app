import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLayout, levelOf, placeShelves } from './rack-layout.ts';

test('a bay of levels: every code at the bay, level from its number', () => {
  const plan = cleanLayout({
    w: 30,
    d: 8,
    racks: { AA: { x: 6.35, z: 2.55, rot: 0, levels: true } },
  });
  assert.equal(plan?.racks.AA?.levels, true);
  const { placed } = placeShelves([{ code: 'AA1' }, { code: 'AA5' }, { code: 'aa3' }], plan);
  assert.deepEqual(
    placed.map((p) => [p.label, p.x, p.z, p.level]),
    [
      ['AA-01', 6.35, 2.55, 1],
      ['AA-03', 6.35, 2.55, 3],
      ['AA-05', 6.35, 2.55, 5],
    ],
  );
});

test('an ordinary rack still runs section after section', () => {
  const plan = cleanLayout({ w: 30, d: 8, racks: { K: { x: 1, z: 1, rot: 0 } } });
  const { placed } = placeShelves([{ code: 'K01' }, { code: 'K02' }], plan);
  assert.deepEqual(
    placed.map((p) => [p.x, p.level]),
    [
      [1, undefined],
      [2, undefined],
    ],
  );
  assert.equal(levelOf('D-G-1'), 1);
});
