'use server';

import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { barcodeVariants } from '@/lib/text';

export type LinkResult = {
  linked: number;
  /** Groups whose codes belong to more than one product here: left alone. */
  conflicts: { codes: string[]; products: string[] }[];
  /** Groups with no code in the company's catalogue. */
  unknown: number;
  /** Groups where every code was already known. */
  done: number;
};

/**
 * Second barcodes from a list (Giorgi, 03.12): each group is the codes one
 * product carries (the same name in the program's barcode list). When exactly
 * one of the company's products has one of them, the others are added to it
 * as extra barcodes. A code already on another product is never moved.
 * Owners/admins only; everything stays inside the signed-in company.
 */
export async function linkBarcodeGroups(groups: string[][]): Promise<LinkResult> {
  const session = await requireSession();
  const out: LinkResult = { linked: 0, conflicts: [], unknown: 0, done: 0 };
  if (session.profile.role !== 'owner' && session.profile.role !== 'admin') return out;
  const company = session.company.id;
  const supabase = await createClient();

  const clean = groups
    .slice(0, 2000)
    .map((g) => [...new Set(g.map((c) => String(c).trim()).filter((c) => c.length >= 3))])
    .filter((g) => g.length > 1);
  const all = [...new Set(clean.flat().flatMap(barcodeVariants))];

  // Which product owns each code: main barcode or an extra one.
  const owner = new Map<string, { id: string; name: string }>();
  for (let i = 0; i < all.length; i += 250) {
    const part = all.slice(i, i + 250);
    const [{ data: main }, { data: extra }] = await Promise.all([
      supabase
        .from('products')
        .select('id, name, barcode')
        .eq('company_id', company)
        .in('barcode', part)
        .returns<{ id: string; name: string; barcode: string }[]>(),
      supabase
        .from('product_barcodes')
        .select('barcode, products (id, name)')
        .eq('company_id', company)
        .in('barcode', part)
        .returns<{ barcode: string; products: { id: string; name: string } | null }[]>(),
    ]);
    for (const p of main ?? []) owner.set(p.barcode, { id: p.id, name: p.name });
    for (const b of extra ?? []) if (b.products) owner.set(b.barcode, b.products);
  }
  const find = (code: string) =>
    barcodeVariants(code)
      .map((v) => owner.get(v))
      .find(Boolean);

  const rows: { company_id: string; product_id: string; barcode: string }[] = [];
  for (const g of clean) {
    const hits = new Map<string, string>();
    for (const c of g) {
      const o = find(c);
      if (o) hits.set(o.id, o.name);
    }
    if (hits.size === 0) {
      out.unknown++;
      continue;
    }
    if (hits.size > 1) {
      if (out.conflicts.length < 50) out.conflicts.push({ codes: g, products: [...hits.values()] });
      continue;
    }
    const [productId] = hits.keys();
    const fresh = g.filter((c) => !find(c));
    if (!fresh.length) {
      out.done++;
      continue;
    }
    for (const c of fresh) rows.push({ company_id: company, product_id: productId, barcode: c });
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error, count } = await supabase
      .from('product_barcodes')
      .upsert(rows.slice(i, i + 500), {
        onConflict: 'company_id,barcode',
        ignoreDuplicates: true,
        count: 'exact',
      });
    if (error) throw new Error(error.message);
    out.linked += count ?? 0;
  }
  return out;
}
