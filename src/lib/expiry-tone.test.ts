import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tone, daysTo } from './expiry-tone.ts';

test('workbook colours: <3 red, <90 green, <180 yellow', () => {
  assert.equal(tone(-5, 'expired', false), 'red');
  assert.equal(tone(2, 'urgent', false), 'red');
  assert.equal(tone(3, 'urgent', false), 'green');
  assert.equal(tone(89, 'soon', false), 'green');
  assert.equal(tone(90, 'soon', false), 'yellow');
  assert.equal(tone(179, 'watch', false), 'yellow');
  assert.equal(tone(180, 'watch', false), 'ok');
});

test('outlet: red under 15 days only', () => {
  assert.equal(tone(14, 'soon', true), 'red');
  assert.equal(tone(15, 'soon', true), 'ok');
  assert.equal(tone(100, 'watch', true), 'ok');
});

test('no date and no expiry', () => {
  assert.equal(tone(null, 'unknown', false), 'unknown');
  assert.equal(tone(null, 'none', false), 'none');
  assert.equal(daysTo('2026-12-20', '2026-12-17'), 3);
});
