'use server';

import { revalidatePath } from 'next/cache';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

/**
 * A photo that is no good for teaching the recognition (a whole shelf, another
 * product, blurred) is marked, never deleted (Giorgi, 31.12). Row-level security
 * lets only an owner or admin of the photo's own company do it (0120).
 */
export async function markPhoto(
  productId: string,
  path: string,
  bad: boolean,
): Promise<{ error?: string }> {
  const { company, userId } = await requireSession();
  if (!path.startsWith(`${company.id}/`)) return { error: 'ფოტო ვერ მოიძებნა.' };
  const supabase = await createClient();
  const { error } = await supabase.from('product_photos').insert({
    company_id: company.id,
    product_id: productId,
    path,
    bad,
    created_by: userId,
  });
  if (error?.code === '23505') {
    const { data, error: again } = await supabase
      .from('product_photos')
      .update({ bad })
      .eq('company_id', company.id)
      .eq('product_id', productId)
      .eq('path', path)
      .select('id');
    if (again || !data?.length) return { error: 'ვერ შეინახა. სცადეთ თავიდან.' };
  } else if (error) return { error: 'ვერ შეინახა. სცადეთ თავიდან.' };
  revalidatePath('/manage/products');
  return {};
}
