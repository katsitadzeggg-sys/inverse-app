import sharp from 'sharp';
import { cutAt } from '@/lib/caption-strip';
import { hasPhotoTest } from '@/lib/features';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * One shelf photo, small for the list or large for teaching. Read as the user
 * (row-level security) and written anew: place, time and phone, which a photo
 * file carries, do not go with it, and the caption strip is cut off. X-Sharpness tells a blurred one.
 */
export async function GET(request: Request) {
  const { profile, company } = await requireSession();
  if ((profile.role !== 'owner' && profile.role !== 'admin') || !hasPhotoTest(company.id))
    return new Response(null, { status: 404 });
  const q = new URL(request.url).searchParams;
  const large = q.get('size') === 'large';
  const supabase = await createClient();
  const { data: row } = await supabase
    .from('stocktake_media')
    .select('path')
    .eq('id', q.get('id') ?? '')
    .eq('company_id', company.id)
    .eq('kind', 'photo')
    .maybeSingle<{ path: string }>();
  if (!row?.path.startsWith(`${company.id}/`)) return new Response(null, { status: 404 });
  const { data: file } = await supabase.storage.from('stocktake-media').download(row.path);
  if (!file) return new Response(null, { status: 404 });
  try {
    // Upright first: the strip is under the picture as it is seen.
    const { data: whole, info } = await sharp(Buffer.from(await file.arrayBuffer()))
      .rotate()
      .toBuffer({ resolveWithObject: true });
    const margin = await sharp(whole)
      .extract({ left: 0, top: 0, width: 4, height: info.height })
      .greyscale()
      .raw()
      .toBuffer();
    const cut = cutAt(info.width, info.height, (y) =>
      margin.subarray(y * 4, y * 4 + 4).every((v) => v < 24),
    );
    const picture = cut
      ? await sharp(whole).extract({ left: 0, top: 0, width: info.width, height: cut }).toBuffer()
      : whole;
    const sized = (side: number, quality: number) =>
      sharp(picture)
        .resize(side, side, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality })
        .toBuffer();
    const small = await sized(360, 70);
    const { sharpness, channels } = await sharp(small).stats();
    // A black or wholly blurred shot teaches nothing: the next one is taken.
    if (sharpness < 0.7 || channels.every((c) => c.mean < 8))
      return new Response(null, { status: 422 });
    const out = large ? await sized(1920, 88) : small;
    return new Response(new Uint8Array(out), {
      headers: {
        'Content-Type': 'image/jpeg',
        // This browser only: never a shared cache.
        'Cache-Control': 'private, max-age=604800',
        'X-Sharpness': sharpness.toFixed(3),
      },
    });
  } catch {
    return new Response(null, { status: 422 });
  }
}
