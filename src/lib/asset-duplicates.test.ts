import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicates } from './asset-duplicates.ts';

const c = (id: string, inv_no: string | null, serial: string | null, room = 'A') => ({
  id,
  inv_no,
  serial,
  name: id,
  room,
});

test('same code, serial and photo are found; short serials are ignored', () => {
  const d = findDuplicates(
    [
      c('1', '401344', 'SN-ABC-1', 'A'),
      c('2', ' 401344', 'sn-abc-1', 'B'),
      c('3', '401345', 'N/A'),
      c('4', '401346', 'N/A'),
      c('5', '401347', '123'),
      c('6', '401348', '123'),
    ],
    [
      { checkId: '3', hash: 'aaaa1111' },
      { checkId: '5', hash: 'aaaa1111' },
      { checkId: '6', hash: 'bbbb' },
    ],
  );
  assert.deepEqual(
    d.map((x) => [x.kind, x.value, x.checks.map((k) => k.id)]),
    [
      ['code', '401344', ['1', '2']],
      ['serial', 'SN-ABC-1', ['1', '2']],
      ['photo', 'aaaa1111', ['3', '5']],
    ],
  );
});

test('no duplicates → empty', () => {
  assert.deepEqual(findDuplicates([c('1', 'A1', null), c('2', 'A2', null)]), []);
});
