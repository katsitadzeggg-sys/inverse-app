import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { CATALOG_MARK } from '@/lib/catalog';
import { readAll } from '@/lib/read-all';
import type { ProductHit } from '@/app/(count)/count/actions';

/**
 * The product list the counter's phone keeps for lookups without a connection.
 *
 * Plain HTTP, not a server action: Next.js runs a page's actions one after
 * another, so a scan waited until the whole list had come down (23.12).
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  const session = await requireSession();
  const supabase = await createClient();
  const company = session.company.id;
  const out: ProductHit[] = [];
  // By the last id, not by offset: each page starts where the one before ended.
  let last = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const { data, error } = await supabase
      .from('products')
      .select('id, sku, barcode, name, variant, unit, alt_name')
      .eq('company_id', company)
      .eq('active', true)
      // Catalogue-only products: found online when scanned, not kept offline.
      .or(`description.is.null,description.neq.${CATALOG_MARK}`)
      .gt('id', last)
      .order('id')
      .limit(1000)
      .returns<ProductHit[]>();
    if (error) return Response.json({ error: 'not loaded' }, { status: 503 });
    out.push(...(data ?? []));
    if (!data || data.length < 1000 || out.length >= 50_000) break;
    last = data[data.length - 1]!.id;
  }
  // Other barcodes, so they are recognised with no connection too.
  const codes = await readAll<{ product_id: string; barcode: string }>((a, b) =>
    supabase
      .from('product_barcodes')
      .select('product_id, barcode')
      .eq('company_id', company)
      .order('barcode')
      .range(a, b),
  ).catch(() => []);
  const byId = new Map(out.map((p) => [p.id, p]));
  for (const r of codes) {
    const p = byId.get(r.product_id);
    if (p) (p.codes ??= []).push(r.barcode);
  }
  return Response.json(out, { headers: { 'Cache-Control': 'private, no-store' } });
}
