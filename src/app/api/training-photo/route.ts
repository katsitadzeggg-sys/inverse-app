import sharp from 'sharp';
import { hasPhotoTest } from '@/lib/features';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * One shelf photo, small for the list or large for teaching. Read as the user
 * (row-level security) and written anew: place, time and phone, which a photo
 * file carries, do not go with it. X-Sharpness tells a blurred one.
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
    const side = large ? 1920 : 360;
    const out = await sharp(Buffer.from(await file.arrayBuffer()))
      .rotate()
      .resize(side, side, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: large ? 88 : 70 })
      .toBuffer();
    const { sharpness } = large ? { sharpness: 0 } : await sharp(out).stats();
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
