/**
 * A re-check line against the balance (Giorgi, 24.12): green when equal, red
 * when not. `null` — nothing to say: the balance is hidden, nothing is written,
 * or another shelf is still to be counted and the sum may yet come out right.
 */
export function reviewMatch(
  total: number | null | undefined,
  book: number | null | undefined,
  shelvesLeft = 0,
): { ok: boolean; diff: number } | null {
  if (total == null || book == null || !Number.isFinite(total)) return null;
  const diff = Math.round((total - book) * 1000) / 1000;
  if (shelvesLeft > 0 && diff <= 0) return null;
  return { ok: diff === 0, diff };
}

/** What the product comes to if `value` is written on `shelf` now; null when it cannot be told. */
export function totalWith(
  value: number,
  shelf: string,
  written: { qty?: number; at?: string[] },
  same: (a: string, b: string) => boolean,
): number | null {
  const at = written.at ?? [];
  if (!at.length) return value;
  if (!at.some((a) => same(a, shelf))) return (written.qty ?? 0) + value;
  // Written on this very shelf: the new number replaces it.
  return at.length === 1 ? value : null;
}
