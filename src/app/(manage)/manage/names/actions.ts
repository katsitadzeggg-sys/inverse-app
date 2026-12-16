'use server';

import { revalidatePath } from 'next/cache';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

/** A counter's name flag fixed (in the accounting program). Managers only (RLS too). */
export async function resolveNameFlag(id: string): Promise<void> {
  const session = await requireSession();
  if (session.profile.role !== 'owner' && session.profile.role !== 'admin') return;
  const supabase = await createClient();
  await supabase
    .from('product_name_flags')
    .update({ resolved_at: new Date().toISOString(), resolved_by: session.userId })
    .eq('id', id)
    .eq('company_id', session.company.id);
  revalidatePath('/manage/names');
}
