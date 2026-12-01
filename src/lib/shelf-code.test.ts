import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shelfOdd, tidyShelf } from './shelf-code.ts';

test('tidyShelf writes AA1 form', () => {
  assert.equal(tidyShelf('aa-01'), 'AA1');
  assert.equal(tidyShelf(' ab 3 '), 'AB3');
  assert.equal(tidyShelf('P--1'), 'P1');
  assert.equal(tidyShelf('ZZ10'), 'ZZ10');
});

test('shelfOdd only flags', () => {
  assert.equal(shelfOdd('AA1'), false);
  assert.equal(shelfOdd('ZZ10'), false);
  assert.equal(shelfOdd('AA11'), true);
  assert.equal(shelfOdd('P1'), true);
  assert.equal(shelfOdd('A--01'), true);
});
