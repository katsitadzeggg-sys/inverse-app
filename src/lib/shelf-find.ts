/** Georgian keyboard → the Latin key in the same place: "აჰ4" is meant as "AH4". */
const KEYS: Record<string, string> = Object.fromEntries(
  [...'აბცდეფგჰიჯკლმნოპქრსტუვწხყზ'].map((k, i) => [k, 'abcdefghijklmnopqrstuvwxyz'[i]]),
);
const latin = (s: string) => [...s].map((c) => KEYS[c] ?? c).join('');

type Shelf = { id: string; code: string; who?: string };

/**
 * The shelves (or their counter) that match what was typed, and the one shelf
 * it names: typed whole ("AH4", though AH40 matches too), or the only match.
 */
export function findShelves(shelves: Shelf[], typed: string): { ids: Set<string>; one?: Shelf } {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const has = (text: string, w: string) => text.includes(w) || text.includes(latin(w));
  const hits = shelves.filter((s) => {
    const text = `${s.code} ${s.who ?? ''}`.toLowerCase();
    return words.every((w) => has(text, w));
  });
  const last = words.at(-1);
  const whole = last
    ? hits.filter((s) => {
        const end = s.code.toLowerCase().split(/\s+/).at(-1);
        return end === last || end === latin(last);
      })
    : [];
  return {
    ids: new Set(hits.map((s) => s.id)),
    one: !words.length
      ? undefined
      : whole.length === 1
        ? whole[0]
        : hits.length === 1
          ? hits[0]
          : undefined,
  };
}
