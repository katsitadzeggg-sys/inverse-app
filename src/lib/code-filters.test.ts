import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeFilters } from './code-filters.ts';

test('a barcode is two exact lookups', () => {
  assert.deepEqual(codeFilters('4860006042253'), [
    'barcode.eq.4860006042253',
    'sku.eq.4860006042253',
  ]);
});

test('an article number is found whatever the case it is typed in', () => {
  const f = codeFilters('n-Ab1');
  assert.ok(f.includes('sku.eq.N-AB1') && f.includes('sku.eq.n-ab1') && f.includes('sku.eq.n-Ab1'));
  assert.ok(!f.some((x) => x.includes('ilike')));
});
