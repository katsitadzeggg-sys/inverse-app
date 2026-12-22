import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tracker, iou, thresholdFrom } from './live-track.ts';

const box = (x: number, score = 0.9) => ({ x, y: 10, w: 40, h: 80, score });

test('one item over many frames keeps one ID and counts once', () => {
  const t = new Tracker({ threshold: 0.85 });
  const ids = new Set<number>();
  for (let f = 0; f < 10; f++) {
    const { tracks } = t.update([box(100 + f * 3)]);
    tracks.forEach((tr) => ids.add(tr.id));
  }
  assert.equal(ids.size, 1);
  assert.equal(t.count, 1);
});

test('confirmed only after two frames at or above 85%', () => {
  const t = new Tracker({ threshold: 0.85 });
  let r = t.update([box(100)]);
  assert.equal(r.tracks[0]!.confirmed, false);
  assert.deepEqual(r.newlyConfirmed, []);
  r = t.update([box(102)]);
  assert.equal(r.tracks[0]!.confirmed, true);
  assert.deepEqual(r.newlyConfirmed, [r.tracks[0]!.id]);
  r = t.update([box(104)]);
  assert.deepEqual(r.newlyConfirmed, [], 'reported once');
});

test('below the threshold stays yellow and is not counted', () => {
  const t = new Tracker({ threshold: 0.85 });
  for (let f = 0; f < 5; f++) t.update([box(100, 0.7)]);
  assert.equal(t.count, 0);
});

test('two items side by side get two IDs', () => {
  const t = new Tracker({ threshold: 0.85 });
  t.update([box(0), box(200)]);
  const r = t.update([box(2), box(202)]);
  assert.equal(new Set(r.tracks.map((x) => x.id)).size, 2);
  assert.equal(t.count, 2);
});

test('an item missing for a frame or two keeps its ID', () => {
  const t = new Tracker({ threshold: 0.85 });
  const first = t.update([box(100)]).tracks[0]!.id;
  t.update([]);
  t.update([]);
  const again = t.update([box(103)]).tracks[0]!.id;
  assert.equal(again, first);
});

test('threshold from the environment', () => {
  assert.equal(thresholdFrom(undefined), 0.7);
  assert.equal(thresholdFrom('0.9'), 0.9);
  assert.equal(thresholdFrom('80'), 0.8);
  assert.equal(thresholdFrom('abc'), 0.7);
  assert.equal(iou(box(0), box(0)), 1);
  assert.equal(iou(box(0), box(500)), 0);
});
