import { upperLatin } from './text.ts';

/**
 * Shelf codes (Giorgi, 1.12.2026): two letters + the floor, AA1 … ZZ10.
 * Earlier books came with dashes (A--01, P--1); new shelves are written
 * without them. A code in another form is only flagged, never refused.
 */
export const SHELF_FORMAT = /^[A-Z]{2}([1-9]|10)$/;

/** "aa-01", "AA 1" → "AA1": capitals, no dashes or spaces, no leading zero. */
export function tidyShelf(code: string): string {
  return upperLatin(code.trim())
    .replace(/[\s\-–—_./]+/g, '')
    .replace(/^([A-Z]+)0+(?=\d)/, '$1');
}

export const shelfOdd = (code: string) => !SHELF_FORMAT.test(code.trim());

export const SHELF_HINT = 'ჩვეულებრივი ფორმა: ორი ასო + სართული (AA1 … ZZ10)';
