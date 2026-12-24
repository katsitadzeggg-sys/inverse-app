import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

/** A column title in a download: tall, green, white type, framed (Giorgi, 24.12). */
export const headCell = (value: string) => ({
  value,
  fontWeight: 'bold' as const,
  color: '#FFFFFF',
  backgroundColor: '#1F7A4D',
  height: 42,
  wrap: true,
  align: 'center' as const,
  alignVertical: 'center' as const,
  borderColor: '#FFFFFF',
  borderStyle: 'thin' as const,
});

/** 1 → A, 27 → AA. */
export const colName = (n: number): string =>
  n <= 0 ? '' : colName(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26));

/**
 * Turns Excel's filter on over the first sheet's table (titles in row 1):
 * write-excel-file cannot, so the element is added to the finished file.
 */
export function withFilter(file: Uint8Array, cols: number, rows: number): Uint8Array {
  const zip = unzipSync(file);
  const path = 'xl/worksheets/sheet1.xml';
  const xml = zip[path] && strFromU8(zip[path]);
  if (!xml || !xml.includes('</sheetData>')) return file;
  zip[path] = strToU8(
    xml.replace('</sheetData>', `</sheetData><autoFilter ref="A1:${colName(cols)}${rows + 1}"/>`),
  );
  return zipSync(zip);
}
