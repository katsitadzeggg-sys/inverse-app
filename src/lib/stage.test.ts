import test from 'node:test';
import assert from 'node:assert/strict';
import { closeFirst, type FamilyRow } from './stage.ts';

const row = (id: string, form_kind: string | null, status: string, day: number): FamilyRow => ({
  id,
  number: id,
  form_kind,
  status,
  created_at: `2026-12-0${day}T00:00:00Z`,
});

test('the count is closed first, then its forms in turn', () => {
  const all = [
    row('r2', 'review', 'open', 4),
    row('r1', 'review', 'open', 3),
    row('m', 'missed', 'open', 2),
    row('main', null, 'open', 1),
  ];
  const close = (id: string) => (all.find((f) => f.id === id)!.status = 'closed');
  assert.equal(closeFirst(all, 'main'), null);
  assert.equal(closeFirst(all, 'r2')?.id, 'main');
  close('main');
  assert.equal(closeFirst(all, 'r2')?.id, 'm');
  assert.equal(closeFirst(all, 'm'), null);
  close('m');
  assert.equal(closeFirst(all, 'r2')?.id, 'r1');
  close('r1');
  assert.equal(closeFirst(all, 'r2'), null);
});
test('a later form does not hold an earlier one', () => {
  const all = [row('r1', 'review', 'open', 2), row('main', null, 'open', 1)];
  assert.equal(closeFirst(all, 'main'), null);
});
