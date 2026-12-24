import type { CatalogueEntry } from './prompt';
import type { ShelfAnalysis } from './schema';

/** One request answers for this many products well within the time limit. */
export const PART = 28;

/**
 * A big shelf's catalogue in parts of similar size (Giorgi, 24.12: AH4, 115
 * products, ran past 120 s and gave nothing). By name, so products that look
 * alike are told apart within one part. A shelf that fits stays whole.
 */
export function catalogueParts(catalogue: CatalogueEntry[], size = PART): CatalogueEntry[][] {
  if (catalogue.length <= size) return [catalogue];
  const n = Math.ceil(catalogue.length / size);
  const by = [...catalogue].sort((a, b) => a.name.localeCompare(b.name, 'ka', { numeric: true }));
  const out: CatalogueEntry[][] = [];
  for (let i = 0; i < n; i++)
    out.push(by.slice(Math.floor((i * by.length) / n), Math.floor(((i + 1) * by.length) / n)));
  return out;
}

const WORST = ['poor', 'fair', 'good'] as const;

/** The parts' answers as one; each product only from the part it belongs to. */
export function joinParts(done: { skus: string[]; analysis: ShelfAnalysis }[]): ShelfAnalysis {
  if (done.length === 1) return done[0].analysis;
  const seen = new Set<string>();
  const observations: ShelfAnalysis['observations'] = [];
  done.forEach(({ skus, analysis }, i) => {
    const mine = new Set(skus);
    for (const o of analysis.observations) {
      // Packs that are in no list are asked of the first part only.
      if (!mine.has(o.sku)) {
        if (o.sku === 'UNKNOWN' && i === 0) observations.push(o);
        continue;
      }
      if (seen.has(o.sku)) continue;
      seen.add(o.sku);
      observations.push(o);
    }
  });
  return {
    views: done.find((d) => d.analysis.views?.length)?.analysis.views,
    observations,
    image_quality: WORST.find((q) => done.some((d) => d.analysis.image_quality === q)) ?? 'fair',
    summary: done
      .map((d) => d.analysis.summary.trim())
      .filter(Boolean)
      .join(' '),
  };
}
