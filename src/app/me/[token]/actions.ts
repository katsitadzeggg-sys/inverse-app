'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';

/**
 * One answer from the „ჩემთანაა“ link. No sign-in: the token is checked by
 * self_check_answer() in the database, which reaches only that link's
 * stocktake and person (0086).
 */
export async function answerSelfCheck(
  token: string,
  registerId: string,
  answer: 'here' | 'not_here',
  note: string,
  photo: string | null,
): Promise<{ ok: boolean }> {
  if (!/^[0-9a-f]{64}$/.test(token)) return { ok: false };
  if (photo && (!photo.startsWith('data:image/jpeg;base64,') || photo.length >= 400000))
    photo = null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('self_check_answer', {
    p_token: token,
    p_register: registerId,
    p_answer: answer,
    p_note: note.slice(0, 500),
    p_photo: photo,
  });
  if (error || !data) return { ok: false };
  revalidatePath(`/me/${token}`);
  return { ok: true };
}
