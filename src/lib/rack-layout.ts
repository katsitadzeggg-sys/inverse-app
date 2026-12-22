/**
 * Where the racks of a warehouse stand, for the 3D map. Without a saved plan
 * the racks are laid out by themselves (letters in order, pairs back to back);
 * a plan drawn on the warehouse page (sites.layout) puts each rack where it
 * really is: its first section's centre in metres and the direction it runs.
 */

export type RackPlace = {
  x: number;
  z: number;
  rot: 0 | 90 | 180 | 270;
  /**
   * The rack is one bay and its codes are its levels, bottom up ("AA1" … "AA5"
   * in a store whose bays have letters): every code stands at the same spot,
   * one above the other.
   */
  levels?: boolean;
};
/** A rack drawn on the floor plan (from the warehouse's own drawing), before it has its letter. */
export type FloorBlock = {
  no: number;
  x: number;
  z: number;
  w: number;
  d: number;
  kind: 'shelf' | 'pallet' | 'post' | 'door';
};
export type SiteLayout = {
  w: number;
  d: number;
  racks: Record<string, RackPlace>;
  blocks?: FloorBlock[];
};

// Sizes in metres, as on inverse.ge's demo: a section 1 m wide, 0.9 m deep,
// four levels; racks stand back to back in pairs with a 2.4 m aisle between.
export const SEC = 1;
export const DEP = 0.9;
export const AISLE = 2.4;
export const CROSS = 3; // the main aisle between blocks
export const MAX_RUN = 30; // a longer rack continues on the next line

/**
 * Shelf numbering as on the website's map: letters, a dash, the number with
 * two digits — "A--1" → "A-01", "m118" → "M-118", "K02" → "K-02". Codes of
 * another shape keep their parts, joined by single dashes.
 */
export const shelfLabel = (code: string) => {
  const s = code.trim().toUpperCase();
  const m = s.match(/^([A-Zა-ჰ]+)[\s\-._/]*(\d+)$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  return s.replace(/[\s\-._/]+/g, '-');
};
/** The rack (aisle) a shelf stands in: "A-01" → "A", "D-G-1" → "D-G". */
export const rackOf = (label: string) => {
  const parts = label.split('-');
  return parts.length > 1 ? parts.slice(0, -1).join('-') : label.match(/^[^\d]+/)?.[0] || '#';
};
export const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** A rack's direction: the unit step from one section to the next. */
export const dirOf = (rot: number): [number, number] =>
  rot === 90 ? [0, 1] : rot === 180 ? [-1, 0] : rot === 270 ? [0, -1] : [1, 0];

export type Placed<T> = {
  item: T;
  label: string;
  rack: string;
  x: number;
  z: number;
  rot: number;
  /** For a bay whose codes are levels: 1 = bottom. */
  level?: number;
};

/** "AA-03" → 3: the level a code names in a bay of levels. */
export const levelOf = (label: string) => {
  const n = Number(label.match(/(\d+)$/)?.[1]);
  return Number.isFinite(n) && n > 0 ? n : 1;
};

/**
 * Places every shelf: racks in the plan where the plan says, the rest laid out
 * by themselves beside the plan (to its right), so a new rack is never lost.
 */
export function placeShelves<T extends { code: string }>(
  items: T[],
  plan?: SiteLayout | null,
): { placed: Placed<T>[]; racks: string[]; W: number; D: number } {
  const byRack = new Map<string, { item: T; label: string }[]>();
  for (const t of items) {
    const label = shelfLabel(t.code);
    const k = rackOf(label);
    byRack.set(k, [...(byRack.get(k) ?? []), { item: t, label }]);
  }
  const keys = [...byRack.keys()].sort(natural);
  for (const k of keys) byRack.get(k)!.sort((a, b) => natural(a.label, b.label));

  const placed: Placed<T>[] = [];
  const fixed = plan?.racks ?? {};
  for (const k of keys) {
    const p = fixed[k];
    if (!p) continue;
    if (p.levels) {
      for (const { item, label } of byRack.get(k)!)
        placed.push({ item, label, rack: k, x: p.x, z: p.z, rot: p.rot, level: levelOf(label) });
      continue;
    }
    const [ux, uz] = dirOf(p.rot);
    byRack.get(k)!.forEach(({ item, label }, i) =>
      placed.push({
        item,
        label,
        rack: k,
        x: p.x + ux * i * SEC,
        z: p.z + uz * i * SEC,
        rot: p.rot,
      }),
    );
  }

  // The rest: racks of up to 30 sections, paired back to back, in blocks.
  const free = keys.filter((k) => !fixed[k]);
  const lines: { k: string; list: { item: T; label: string }[] }[] = [];
  for (const k of free) {
    const list = byRack.get(k)!;
    for (let i = 0; i < list.length; i += MAX_RUN)
      lines.push({ k, list: list.slice(i, i + MAX_RUN) });
  }
  if (lines.length) {
    const x0 = placed.length ? Math.max(plan?.w ?? 0, ...placed.map((s) => s.x)) + CROSS : SEC / 2;
    const run = Math.min(MAX_RUN, Math.max(1, ...lines.map((l) => l.list.length)));
    const pairs = Math.ceil(lines.length / 2);
    const pairDepth = 2 * DEP + AISLE;
    const blocks = Math.max(1, Math.round(Math.sqrt((pairs * pairDepth) / (run * SEC + CROSS))));
    const perBlock = Math.ceil(pairs / blocks);
    const blockW = run * SEC + CROSS;
    lines.forEach((line, i) => {
      const pair = Math.floor(i / 2);
      const block = Math.floor(pair / perBlock);
      const z = (pair % perBlock) * pairDepth + (i % 2) * DEP + DEP / 2;
      line.list.forEach(({ item, label }, j) =>
        placed.push({ item, label, rack: line.k, x: x0 + block * blockW + j * SEC, z, rot: 0 }),
      );
    });
  }
  const W = Math.max(plan?.w ?? 0, ...placed.map((s) => s.x + SEC)) || 1;
  const D = Math.max(plan?.d ?? 0, ...placed.map((s) => s.z + DEP)) || 1;
  return { placed, racks: keys, W, D };
}

/** A saved plan, checked: numbers only, a known turn, sizes within reason. */
export function cleanLayout(raw: unknown): SiteLayout | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { w?: unknown; d?: unknown; racks?: unknown };
  const num = (v: unknown, max = 2000) =>
    typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? v : null;
  const w = num(r.w);
  const d = num(r.d);
  if (w == null || d == null || w <= 0 || d <= 0) return null;
  const racks: Record<string, RackPlace> = {};
  if (r.racks && typeof r.racks === 'object')
    for (const [k, v] of Object.entries(r.racks as Record<string, unknown>).slice(0, 2000)) {
      const p = v as { x?: unknown; z?: unknown; rot?: unknown; levels?: unknown };
      const x = num(p?.x);
      const z = num(p?.z);
      const rot = [0, 90, 180, 270].includes(p?.rot as number) ? (p.rot as RackPlace['rot']) : null;
      if (x != null && z != null && rot != null && k.length <= 40)
        racks[k] = p.levels === true ? { x, z, rot, levels: true } : { x, z, rot };
    }
  const blocks: FloorBlock[] = [];
  const rawBlocks = (raw as { blocks?: unknown }).blocks;
  if (Array.isArray(rawBlocks))
    for (const v of rawBlocks.slice(0, 500)) {
      const b = v as Record<string, unknown>;
      const vals = [b.no, b.x, b.z, b.w, b.d].map((n) => num(n));
      const kind = ['shelf', 'pallet', 'post', 'door'].includes(b.kind as string)
        ? (b.kind as FloorBlock['kind'])
        : null;
      if (
        vals.every((n) => n != null) &&
        kind &&
        (vals[3] as number) > 0 &&
        (vals[4] as number) > 0
      )
        blocks.push({
          no: vals[0] as number,
          x: vals[1] as number,
          z: vals[2] as number,
          w: vals[3] as number,
          d: vals[4] as number,
          kind,
        });
    }
  return blocks.length ? { w, d, racks, blocks } : { w, d, racks };
}
