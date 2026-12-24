import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { colName, withFilter } from './xlsx-table.ts';

test('the filter covers the table on the first sheet', () => {
  assert.equal(colName(17), 'Q');
  assert.equal(colName(28), 'AB');
  const path = 'xl/worksheets/sheet1.xml';
  const file = zipSync({ [path]: strToU8('<worksheet><sheetData></sheetData></worksheet>') });
  const xml = strFromU8(unzipSync(withFilter(file, 17, 10))[path]!);
  assert.ok(xml.includes('</sheetData><autoFilter ref="A1:Q11"/>'));
});
