export type ShelfPhoto = { id: string; site: string; shelf: string };

/** How many photos one round of teaching takes. */
export const TRAINING_SIZE = 300;

/** Items taken evenly from the whole list, not its first ones. */
function spread<T>(list: T[], n: number): T[] {
  if (n >= list.length) return list;
  return Array.from({ length: n }, (_, i) => list[Math.floor((i * list.length) / n)]!);
}

/**
 * Which photos to teach with: every shelf is seen once before any is seen
 * twice, sites in proportion to their shelves. Returns the whole list in that
 * order: the first `size` are the choice, the rest replace what is taken out.
 */
export function orderForTraining<T extends ShelfPhoto>(photos: T[], size = TRAINING_SIZE): T[] {
  const byShelf = new Map<string, T[]>();
  for (const p of photos) {
    const k = `${p.site}|${p.shelf}`;
    byShelf.set(k, [...(byShelf.get(k) ?? []), p]);
  }
  const shelves = [...byShelf.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  const out: T[] = [];
  for (let round = 0; shelves.some((s) => s.length > round); round++) {
    const layer = shelves.flatMap((s) => (s[round] ? [s[round]!] : []));
    // The round that crosses the limit is thinned evenly, the rest of it follows.
    const chosen = spread(layer, Math.max(0, size - out.length));
    const taken = new Set(chosen.map((p) => p.id));
    out.push(...chosen, ...layer.filter((p) => !taken.has(p.id)));
  }
  return out;
}

/** The choice after some were taken out by hand: the next ones step in. */
export const chosenFrom = <T extends { id: string }>(
  ordered: T[],
  out: ReadonlySet<string>,
  size = TRAINING_SIZE,
): T[] => ordered.filter((p) => !out.has(p.id)).slice(0, size);
