/**
 * Switches for finished features that are hidden for now (kept, not deleted).
 * Flip to true to show them again.
 */
export const FEATURES = {
  /** Counter app: shelf-label printing (home link and the 🏷 button on the shelf step). */
  counterLabels: false,
  /** „⇄ ფილიალებს შორის“: surplus here, shortage there. On hold (Giorgi, 25.12). */
  betweenWarehouses: false,
  /**
   * Act, Excel, missed and re-check as four buttons in a row of the stocktakes
   * list; off: only the re-check one, large, named „საბოლოო“ (Giorgi, 30.12). The rest are on the
   * count's own page.
   */
  rowButtons: false,
} as const;
