import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogueParts, joinParts } from './parts.ts';
import type { CatalogueEntry } from './prompt.ts';
import type { ShelfAnalysis } from './schema.ts';

const cat = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ sku: `s${i}`, name: `p ${i}` }) as CatalogueEntry);
const obs = (sku: string, q: number) =>
  ({
    sku,
    detected_quantity: q,
    confidence: 1,
    identifiable: true,
    notes: '',
    boxes: [],
  }) as ShelfAnalysis['observations'][number];
const answer = (o: ShelfAnalysis['observations'], quality: ShelfAnalysis['image_quality']) => ({
  observations: o,
  image_quality: quality,
  summary: quality,
});

test('a shelf that fits is one part; a big one is cut evenly, nothing lost', () => {
  assert.equal(catalogueParts(cat(28)).length, 1);
  const parts = catalogueParts(cat(115));
  assert.equal(parts.length, 5);
  assert.ok(parts.every((p) => p.length <= 28 && p.length >= 20));
  assert.equal(new Set(parts.flat().map((p) => p.sku)).size, 115);
});

test('the answers are joined: own products only, unknown packs once, worst quality', () => {
  const r = joinParts([
    { skus: ['a'], analysis: answer([obs('a', 2), obs('b', 9), obs('UNKNOWN', 1)], 'good') },
    { skus: ['b'], analysis: answer([obs('b', 3), obs('UNKNOWN', 1)], 'fair') },
  ]);
  assert.deepEqual(
    r.observations.map((o) => [o.sku, o.detected_quantity]),
    [
      ['a', 2],
      ['UNKNOWN', 1],
      ['b', 3],
    ],
  );
  assert.equal(r.image_quality, 'fair');
});
