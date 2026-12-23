/**
 * One code looked up as a barcode or an article number, for `.or(…)`.
 *
 * Exact comparisons only: they use the two unique indexes (6 ms). `ilike` on
 * the article number read all 92 000 products on every scan (182 ms and up to
 * 7 s on a busy day, 23.12). Letters are tried as written, upper and lower.
 */
export function codeFilters(code: string): string[] {
  const skus = new Set([code, code.toUpperCase(), code.toLowerCase()]);
  return [`barcode.eq.${code}`, ...[...skus].map((s) => `sku.eq.${s}`)];
}
