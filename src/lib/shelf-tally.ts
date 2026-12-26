export type TallyRow = {
  location_id: string | null;
  product_id: string | null;
  unknown_label?: string | null;
};

/** Photos and videos of each shelf. */
export function mediaByShelf(
  rows: { location_id: string | null; kind: string }[],
): Map<string, { photos: number; videos: number }> {
  const out = new Map<string, { photos: number; videos: number }>();
  for (const r of rows) {
    if (!r.location_id) continue;
    const m = out.get(r.location_id) ?? { photos: 0, videos: 0 };
    if (r.kind === 'video') m.videos += 1;
    else m.photos += 1;
    out.set(r.location_id, m);
  }
  return out;
}

/** How many different products were counted on each shelf; the same one twice is one. */
export function skuByShelf(rows: TallyRow[]): Map<string, number> {
  const seen = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.location_id) continue;
    const key = r.product_id ?? (r.unknown_label ? `?${r.unknown_label.trim()}` : null);
    if (!key) continue;
    const set = seen.get(r.location_id) ?? new Set<string>();
    set.add(key);
    seen.set(r.location_id, set);
  }
  return new Map([...seen].map(([id, set]) => [id, set.size]));
}
