import 'server-only';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import type { AssetKind } from '@/lib/property';

export type PropertyAsset = {
  id: string;
  inv_no: string;
  name: string;
  kind: AssetKind;
  category: string;
  group_name: string | null;
  condition: 'good' | 'damaged' | 'writeoff';
  place: string | null;
  responsible: string | null;
  serial: string | null;
  cadastral: string | null;
  area: number | null;
  lat: number | null;
  lng: number | null;
  note: string | null;
  photos: string[];
  /** Cancelled photos (own or from the count): kept, not shown. */
  photos_off: string[];
  value: number | null;
  residual: number;
  start_on: string | null;
  life_months: number | null;
  depreciable: boolean;
  out_on: string | null;
  source_check: string | null;
};
export type PropertyEvent = {
  id: string;
  asset_id: string;
  direction: 'in' | 'out';
  kind: string;
  happened_on: string;
  amount: number | null;
  document_no: string | null;
  note: string | null;
  leaves: boolean;
  cancelled_at: string | null;
};
export type PropertyLease = {
  id: string;
  asset_id: string;
  lessee: string;
  lessee_code: string | null;
  contract_no: string | null;
  starts_on: string;
  ends_on: string;
  monthly_rent: number;
  returned_on: string | null;
  cancelled_at: string | null;
};

export const ASSET_COLS =
  'id, inv_no, name, kind, category, group_name, condition, place, responsible, serial, cadastral, area, lat, lng, note, photos, photos_off, value, residual, start_on, life_months, depreciable, out_on, source_check';

/** The section exists only for companies that have it switched on. */
export async function propertySession() {
  const s = await requireSession();
  if (!s.company.property_on) notFound();
  return { ...s, supabase: await createClient() };
}

/** Every row of a query, 1000 at a time (the API's page). */
export async function allRows<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 100000; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
