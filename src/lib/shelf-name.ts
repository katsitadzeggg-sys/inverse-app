/**
 * A shelf as people read it outside its warehouse: "ვერა DT4" (Giorgi, 24.12).
 * The same code stands in several warehouses, so a file or photo taken out of
 * the app must say which one. For display and downloads only: the code itself
 * (QR label, search, import) stays "DT4".
 */
export function shelfName(branch: string | null | undefined, code: string | null | undefined) {
  const c = (code ?? '').trim();
  const b = (branch ?? '').trim();
  return !c || !b || c === b || c.startsWith(`${b} `) ? c : `${b} ${c}`;
}
