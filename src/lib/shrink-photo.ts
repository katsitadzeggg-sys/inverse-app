/** A phone photo made smaller (long side 1600 px, JPEG) before upload. */
export async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, no) =>
      c.toBlob((b) => (b ? ok(b) : no(new Error('photo'))), 'image/jpeg', 0.82),
    );
  } catch {
    return file;
  }
}
