/**
 * Where a missed product most likely stands (Giorgi, 23.12): on the shelf
 * where the products most like it were counted — the same words in the name,
 * the same maker's barcode, the same supplier. A guess, shown as a guess.
 *
 * Tried on ვერა's 3 960 counted products, each guessed as if it were missing:
 * the real shelf was among the three named about 9 times in 10 when "sure",
 * about half of the time when not.
 */
export type Known = {
  code: string;
  name: string;
  brand: string | null;
  group: string | null;
  shelves: string[];
};
export type Wanted = {
  id: string;
  code: string;
  name: string;
  brand: string | null;
  group: string | null;
};
/** `like[i]`: the counted product that points to `shelves[i]` — what to look for there. */
export type Guess = { shelves: string[]; like: string[]; sure: boolean };

const words = (s: string) => new Set(s.toLowerCase().match(/\p{L}{3,}/gu) ?? []);
/** A product's barcode opened as a shelf by mistake is not a place. */
const isShelf = (code: string) => !/^\d{8,}$/.test(code);

function samePrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n;
}

export function guessShelves(known: Known[], wanted: Wanted[]): Map<string, Guess> {
  const items = known.map((k) => ({
    ...k,
    words: words(k.name),
    shelves: k.shelves.filter(isShelf),
  }));
  const byWord = new Map<string, number[]>();
  const byMaker = new Map<string, number[]>();
  const add = (m: Map<string, number[]>, k: string, i: number) => {
    const list = m.get(k);
    if (list) list.push(i);
    else m.set(k, [i]);
  };
  items.forEach((it, i) => {
    for (const w of it.words) add(byWord, w, i);
    if (it.code.length >= 12) add(byMaker, it.code.slice(0, 8), i);
  });

  // A group nobody has counted yet (fruit, meat): any guess would send people
  // to the wrong end of the warehouse.
  const total = new Map<string, [number, number]>();
  for (const k of known) if (k.group) total.set(k.group, [(total.get(k.group)?.[0] ?? 0) + 1, 0]);
  for (const w of wanted)
    if (w.group) {
      const t = total.get(w.group) ?? [0, 0];
      total.set(w.group, [t[0], t[1] + 1]);
    }
  const untouched = (g: string | null) => {
    const t = g ? total.get(g) : undefined;
    return !!t && t[1] >= 10 && t[0] < (t[0] + t[1]) * 0.1;
  };

  const out = new Map<string, Guess>();
  for (const w of wanted) {
    if (untouched(w.group)) continue;
    const mine = words(w.name);
    const near = new Set<number>();
    for (const x of mine) for (const i of byWord.get(x) ?? []) near.add(i);
    if (w.code.length >= 12) for (const i of byMaker.get(w.code.slice(0, 8)) ?? []) near.add(i);
    const score = new Map<string, number>();
    const closest = new Map<string, { v: number; name: string }>();
    let best = 0;
    for (const i of near) {
      const it = items[i]!;
      let common = 0;
      let v = 0;
      for (const x of mine)
        if (it.words.has(x)) {
          common += 1;
          v += Math.log(items.length / byWord.get(x)!.length);
        }
      v /= 1 + 0.15 * (mine.size + it.words.size - 2 * common);
      if (w.code.length >= 12 && it.code.length === w.code.length) {
        const n = samePrefix(w.code, it.code);
        if (n >= 8) v += (n - 6) * 1.6;
      }
      if (w.brand && it.brand === w.brand) v += 1;
      if (v <= 4 || !it.shelves.length) continue;
      best = Math.max(best, v);
      for (const s of it.shelves) {
        score.set(s, (score.get(s) ?? 0) + (v * v) / it.shelves.length);
        if (v > (closest.get(s)?.v ?? 0)) closest.set(s, { v, name: it.name });
      }
    }
    if (!score.size) continue;
    const shelves = [...score]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([s]) => s);
    out.set(w.id, { shelves, like: shelves.map((s) => closest.get(s)!.name), sure: best >= 9 });
  }
  return out;
}
