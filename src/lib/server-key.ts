import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { supabaseAnonKey, supabaseUrl } from '@/lib/env';

/**
 * The server's own key (CRON_SECRET, set in Vercel by the owner). Work done
 * without a signed-in user — the nightly billing job, the bank's answers —
 * shows it to the database, which keeps only its hash (0118).
 */
export const serverKey = (): string | null => {
  const k = process.env.CRON_SECRET?.trim();
  return k && k.length >= 24 ? k : null;
};
export const keyHash = (key: string) => createHash('sha256').update(key, 'utf8').digest('hex');

/** Vercel Cron sends "Bearer <CRON_SECRET>". */
export function isCron(request: Request): boolean {
  const key = serverKey();
  if (!key) return false;
  const a = Buffer.from(keyHash(request.headers.get('authorization') ?? ''));
  const b = Buffer.from(keyHash(`Bearer ${key}`));
  return timingSafeEqual(a, b);
}

/** A database connection with no user: row-level security shows it nothing. */
export const anonClient = () =>
  createClient(supabaseUrl(), supabaseAnonKey(), { auth: { persistSession: false } });
