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
  /**
   * Re-check page: the panel with "start counting", the team, a new re-check and
   * the shelves; hidden (Giorgi, 30.12). The document buttons stand beside the figures.
   */
  reviewPanel: false,
  /**
   * Stock count's page: the two frames of buttons (differences, act, forms; shelf
   * search, the act's Excel); hidden (Giorgi, 30.12). The book, the map, photos and
   * the view stand without frames.
   */
  countPanels: false,
} as const;

/**
 * Companies whose balance files carry the sale price (Extra: never the cost price,
 * Giorgi). Only their acts say so; what price another company sends is not known.
 */
const SALE_PRICES = new Set(['3611b3a8-042f-4d9c-8b8a-a2b9b890b5f5']);
export const hasSalePrices = (companyId: string) => SALE_PRICES.has(companyId);

/**
 * The test of counting by photo on photos already taken (Giorgi, 31.12): only the
 * company that agreed to it.
 */
const PHOTO_TEST = new Set(['3611b3a8-042f-4d9c-8b8a-a2b9b890b5f5']);
export const hasPhotoTest = (companyId: string) => PHOTO_TEST.has(companyId);
