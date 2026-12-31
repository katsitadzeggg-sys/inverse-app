'use server';

import { aiUnavailable } from '@/lib/ai-error';
import { aiCost, logAiUsage } from '@/lib/ai-usage';
import { hasPhotoTest } from '@/lib/features';
import { photoAdvice } from '@/lib/photo-advice';
import type { PhotoTestResult } from '@/lib/photo-test';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { VISION_MODEL } from '@/lib/verification/analyze';
import { countUnits } from '@/lib/verification/count-photo';

/**
 * Counts one line's stored photo again. Nothing is written to the count: the
 * number goes back to the page, and without a product's name to the server log.
 * The line, the product and the file are read as the user (row-level security).
 */
export async function testPhoto(entryId: string): Promise<PhotoTestResult | { error: string }> {
  const { profile, company } = await requireSession();
  if ((profile.role !== 'owner' && profile.role !== 'admin') || !hasPhotoTest(company.id))
    return { error: 'ტესტი მიუწვდომელია.' };
  const supabase = await createClient();
  const { data: e } = await supabase
    .from('stocktake_entries')
    .select('quantity, photo_path, products (name, brand, variant)')
    .eq('id', entryId)
    .eq('company_id', company.id)
    .maybeSingle<{
      quantity: number;
      photo_path: string | null;
      products: { name: string; brand: string | null; variant: string | null } | null;
    }>();
  if (!e?.photo_path?.startsWith(`${company.id}/`) || !e.products)
    return { error: 'ფოტო ვერ მოიძებნა.' };
  const { data: file } = await supabase.storage.from('stocktake-media').download(e.photo_path);
  if (!file) return { error: 'ფოტო ვერ გაიხსნა.' };
  try {
    const { usage, ...seen } = await countUnits(
      [Buffer.from(await file.arrayBuffer())],
      [e.products.name, e.products.brand, e.products.variant].filter(Boolean).join(' | '),
    );
    await logAiUsage(supabase, 'identify', VISION_MODEL, usage);
    const usd = aiCost(VISION_MODEL, usage.input_tokens, usage.output_tokens);
    console.info(
      '[photo-test]',
      JSON.stringify({ entry: entryId, wrote: Number(e.quantity), ...seen, usd }),
    );
    return { seen: photoAdvice(seen).qty, hidden: seen.hidden, usd };
  } catch (err) {
    return { error: aiUnavailable('identify', err, true) };
  }
}
