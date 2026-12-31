import type { SupabaseClient } from '@supabase/supabase-js';

export type Quota = { used: number; monthly_limit: number | null };

/** What the person sees when the month's recognitions are used up; null while some are left. */
export function quotaText(q: Quota | null, manager: boolean): string | null {
  if (!q || q.monthly_limit === null || q.used < q.monthly_limit) return null;
  return manager
    ? `ამ თვის ფოტოთი ამოცნობა ამოიწურა (${q.monthly_limit}). განახლდება მომდევნო თვის 1-ში. მეტი თუ გჭირდებათ, მოგვწერეთ: info@inverse.ge`
    : 'ფოტოთი ამოცნობა ახლა გამორთულია. გააგრძელეთ დათვლა ჩვეულებრივ.';
}

/** This company's use this month (0118). An unread quota does not stop the count. */
export async function readQuota(supabase: SupabaseClient): Promise<Quota | null> {
  const { data, error } = await supabase.rpc('ai_quota').maybeSingle<Quota>();
  return error ? null : data;
}

export const overQuota = async (supabase: SupabaseClient, manager: boolean) =>
  quotaText(await readQuota(supabase), manager);
