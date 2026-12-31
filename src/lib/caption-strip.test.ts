import test from 'node:test';
import assert from 'node:assert/strict';
import { cutAt, pictureHeight, stripHeight } from './caption-strip.ts';

test('the strip is found and cut for upright and lying photos', () => {
  for (const [w, ch] of [
    [3000, 4000],
    [4000, 3000],
    [1080, 1920],
  ] as const)
    for (const lines of [3, 4]) {
      const h = ch + stripHeight(w, ch, lines);
      assert.equal(pictureHeight(w, h, lines), ch);
      assert.equal(
        cutAt(w, h, (y) => y >= ch),
        ch,
      );
    }
});
test('a dark photo loses a little more, never less; no strip, no cut', () => {
  const h = 3000 + stripHeight(4000, 3000, 3);
  const cut = cutAt(4000, h, () => true)!;
  assert.ok(cut <= 3000 && cut > 2700);
  assert.equal(
    cutAt(4000, 3000, () => false),
    null,
  );
});
