'use server';

import { loadBookVersions, type BookVersion } from '@/lib/book-versions';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

/** The loaded books for the window; owners and admins, as on the book's page. */
export async function bookWindowVersions(stocktakeId: string): Promise<BookVersion[]> {
  const { profile } = await requireSession();
  if (profile.role !== 'owner' && profile.role !== 'admin') return [];
  return loadBookVersions(await createClient(), stocktakeId);
}
