import type { ShelfAnalysis, ShelfObservation } from './schema';

/**
 * One total per product from the per-image counts (Giorgi, 10.12: a second
 * check with more photos gave a worse result — the model was adding up the
 * same units seen in overlapping images).
 *
 * The same units seen twice must not be added, so:
 * - whole-shelf images overlap each other: take the largest one;
 * - parts of the shelf (left / right / one level) are different units: add them;
 * - a close-up only sharpens its own product: take the largest one.
 * The total is the largest of the three. Without per-image counts the
 * model's own total stays. Parts that add up to more than the model's own
 * total while one image alone already shows it are overlapping shots, not
 * sections: then the largest single image counts.
 */
export function mergedQuantity(
  o: ShelfObservation,
  views: NonNullable<ShelfAnalysis['views']>,
): number {
  const per = o.per_image ?? [];
  if (!per.length) return o.detected_quantity;
  const viewOf = new Map(views.map((v) => [v.image, v.view]));
  let whole = 0;
  let parts = 0;
  let close = 0;
  const seen = new Set<number>();
  for (const p of per) {
    if (seen.has(p.image)) continue; // one count per image
    seen.add(p.image);
    const v = viewOf.get(p.image) ?? 'whole';
    if (v === 'part') parts += p.count;
    else if (v === 'closeup') close = Math.max(close, p.count);
    else whole = Math.max(whole, p.count);
  }
  // "Parts" that each already show the model's own total are the same units
  // photographed again (Giorgi, 16.12: 3 boxes in three shots became 9).
  const most = Math.max(0, ...per.map((p) => p.count));
  if (parts > o.detected_quantity && most >= o.detected_quantity)
    return Math.max(whole, most, close);
  return Math.max(whole, parts, close);
}
