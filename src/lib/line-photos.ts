/** Photos kept with one line: the first and up to four more (0117). */
export const MAX_LINE_PHOTOS = 5;

/**
 * The columns of 0117 for a line, only when there is something to write. A path
 * outside the company's own folder is dropped.
 */
export function lineExtras(
  companyId: string,
  more?: string[] | null,
  photoQty?: number | null,
): { more_photos?: string[]; photo_qty?: number } {
  const own = (more ?? [])
    .filter((p) => p.startsWith(`${companyId}/`))
    .slice(0, MAX_LINE_PHOTOS - 1);
  return {
    ...(own.length ? { more_photos: own } : {}),
    ...(typeof photoQty === 'number' && Number.isFinite(photoQty) && photoQty >= 0
      ? { photo_qty: photoQty }
      : {}),
  };
}
