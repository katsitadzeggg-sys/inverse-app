'use server';

import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { CATALOG_MARK } from '@/lib/catalog';

const isManager = (role: string) => role === 'owner' || role === 'admin';

/**
 * The products in the books of the company's open stocktakes (stock and
 * expiry): id, name, barcode. Only these get barcodes from a list (Giorgi,
 * 03.12: "only what is in the book, matched by name").
 */
export async function bookProducts(): Promise<
  { id: string; name: string; barcode: string | null }[]
> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return [];
  const supabase = await createClient();
  const { data: open } = await supabase
    .from('stocktakes')
    .select('id')
    .eq('company_id', session.company.id)
    .eq('status', 'open')
    .in('kind', ['stock', 'expiry'])
    .returns<{ id: string }[]>();
  const ids = new Set<string>();
  for (const st of open ?? []) {
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase
        .from('stocktake_book')
        .select('product_id')
        .eq('stocktake_id', st.id)
        .order('id')
        .range(from, from + 999)
        .returns<{ product_id: string }[]>();
      for (const r of data ?? []) ids.add(r.product_id);
      if (!data || data.length < 1000) break;
    }
  }
  const all = [...ids];
  const out: { id: string; name: string; barcode: string | null }[] = [];
  for (let i = 0; i < all.length; i += 300) {
    const { data } = await supabase
      .from('products')
      .select('id, name, barcode')
      .eq('company_id', session.company.id)
      .in('id', all.slice(i, i + 300))
      .returns<{ id: string; name: string; barcode: string | null }[]>();
    out.push(...(data ?? []));
  }
  return out;
}

export type LinkResult = {
  linked: number;
  /** Codes already on another product: left where they are. */
  taken: number;
};

/** Adds each code to its product as an extra barcode, unless a product already has it. */
export async function linkCodes(
  items: { productId: string; codes: string[] }[],
): Promise<LinkResult> {
  const session = await requireSession();
  const out: LinkResult = { linked: 0, taken: 0 };
  if (!isManager(session.profile.role)) return out;
  const company = session.company.id;
  const supabase = await createClient();
  const list = items.slice(0, 3000);

  // The products must be this company's.
  const mine = new Set<string>();
  const pids = [...new Set(list.map((i) => i.productId))];
  for (let i = 0; i < pids.length; i += 300) {
    const { data } = await supabase
      .from('products')
      .select('id')
      .eq('company_id', company)
      .in('id', pids.slice(i, i + 300))
      .returns<{ id: string }[]>();
    for (const p of data ?? []) mine.add(p.id);
  }
  const codes = [
    ...new Set(
      list.flatMap((i) =>
        i.codes.map((c) => c.trim()).filter((c) => c.length >= 3 && c.length <= 64),
      ),
    ),
  ];
  const owner = new Map<string, string>();
  for (let i = 0; i < codes.length; i += 250) {
    const part = codes.slice(i, i + 250);
    const [{ data: main }, { data: extra }] = await Promise.all([
      supabase
        .from('products')
        .select('id, barcode')
        .eq('company_id', company)
        .in('barcode', part)
        .returns<{ id: string; barcode: string }[]>(),
      supabase
        .from('product_barcodes')
        .select('product_id, barcode')
        .eq('company_id', company)
        .in('barcode', part)
        .returns<{ product_id: string; barcode: string }[]>(),
    ]);
    for (const p of main ?? []) owner.set(p.barcode, p.id);
    for (const b of extra ?? []) owner.set(b.barcode, b.product_id);
  }
  const rows: { company_id: string; product_id: string; barcode: string }[] = [];
  const seen = new Set<string>();
  for (const it of list) {
    if (!mine.has(it.productId)) continue;
    for (const raw of it.codes) {
      const c = raw.trim();
      if (c.length < 3 || c.length > 64 || seen.has(c)) continue;
      const o = owner.get(c);
      if (o) {
        if (o !== it.productId) out.taken++;
        continue;
      }
      seen.add(c);
      rows.push({ company_id: company, product_id: it.productId, barcode: c });
    }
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

export type CatalogResult = { added: number; codes: number; known: number; suppliers: number };

/**
 * Products of the list that the company does not have yet (none of their
 * codes is known): added as catalogue products, first code as the main
 * barcode, the rest as other barcodes. A product with any known code is left.
 */
export async function addCatalog(
  items: { name: string; codes: string[]; unit?: string; supplier?: string }[],
): Promise<CatalogResult> {
  const session = await requireSession();
  const out: CatalogResult = { added: 0, codes: 0, known: 0, suppliers: 0 };
  if (!isManager(session.profile.role)) return out;
  const company = session.company.id;
  const supabase = await createClient();
  const list = items
    .slice(0, 2000)
    .map((i) => ({
      name: i.name.trim().slice(0, 300),
      unit: (i.unit ?? '').trim().slice(0, 30) || 'ცალი',
      supplier: (i.supplier ?? '').trim().slice(0, 200),
      codes: [
        ...new Set(i.codes.map((c) => c.trim()).filter((c) => c.length >= 3 && c.length <= 64)),
      ],
    }))
    .filter((i) => i.name && i.codes.length);
  const codes = [...new Set(list.flatMap((i) => i.codes))];
  const known = new Set<string>();
  // code → product, for a known product's supplier.
  const owner = new Map<string, string>();
  for (let i = 0; i < codes.length; i += 250) {
    const part = codes.slice(i, i + 250);
    const [{ data: main }, { data: sku }, { data: extra }] = await Promise.all([
      supabase
        .from('products')
        .select('id, barcode')
        .eq('company_id', company)
        .in('barcode', part)
        .returns<{ id: string; barcode: string }[]>(),
      supabase
        .from('products')
        .select('id, sku')
        .eq('company_id', company)
        .in('sku', part)
        .returns<{ id: string; sku: string }[]>(),
      supabase
        .from('product_barcodes')
        .select('product_id, barcode')
        .eq('company_id', company)
        .in('barcode', part)
        .returns<{ product_id: string; barcode: string }[]>(),
    ]);
    for (const p of main ?? []) {
      known.add(p.barcode);
      owner.set(p.barcode, p.id);
    }
    for (const p of sku ?? []) {
      known.add(p.sku);
      owner.set(p.sku, p.id);
    }
    for (const b of extra ?? []) {
      known.add(b.barcode);
      owner.set(b.barcode, b.product_id);
    }
  }
  // A known product's supplier from the list: kept in its supplier history,
  // and set as its supplier when it has none (a book's supplier wins).
  {
    const sup = new Map<string, string>();
    for (const i of list) {
      if (!i.supplier) continue;
      const id = i.codes.map((c) => owner.get(c)).find(Boolean);
      if (id) sup.set(id, i.supplier);
    }
    const ids = [...sup.keys()];
    for (let i = 0; i < ids.length; i += 300) {
      const part = ids.slice(i, i + 300);
      await supabase.from('product_supplier_log').upsert(
        part.map((id) => ({ company_id: company, product_id: id, supplier: sup.get(id)! })),
        { onConflict: 'company_id,product_id,supplier', ignoreDuplicates: true },
      );
      const { data: empty } = await supabase
        .from('products')
        .select('id')
        .eq('company_id', company)
        .in('id', part)
        .is('supplier', null)
        .returns<{ id: string }[]>();
      for (let j = 0; j < (empty ?? []).length; j += 25)
        await Promise.all(
          (empty ?? []).slice(j, j + 25).map((p) =>
            supabase
              .from('products')
              .update({ supplier: sup.get(p.id)! })
              .eq('id', p.id)
              .eq('company_id', company),
          ),
        );
      out.suppliers += empty?.length ?? 0;
    }
  }
  const fresh = list.filter((i) => {
    if (i.codes.some((c) => known.has(c))) {
      out.known++;
      return false;
    }
    i.codes.forEach((c) => known.add(c));
    return true;
  });
  for (let i = 0; i < fresh.length; i += 500) {
    const part = fresh.slice(i, i + 500);
    const { data, error } = await supabase
      .from('products')
      .insert(
        part.map((p) => ({
          company_id: company,
          sku: p.codes[0],
          barcode: p.codes[0],
          name: p.name,
          unit: p.unit,
          description: CATALOG_MARK,
          ...(p.supplier ? { supplier: p.supplier } : {}),
        })),
      )
      .select('id, sku')
      .returns<{ id: string; sku: string }[]>();
    if (error) throw new Error(error.message);
    out.added += data?.length ?? 0;
    const id = new Map((data ?? []).map((p) => [p.sku, p.id]));
    // Every supplier a product has had is kept (migration 0080).
    const log = part
      .filter((p) => p.supplier && id.get(p.codes[0]))
      .map((p) => ({ company_id: company, product_id: id.get(p.codes[0])!, supplier: p.supplier }));
    if (log.length)
      await supabase
        .from('product_supplier_log')
        .upsert(log, { onConflict: 'company_id,product_id,supplier', ignoreDuplicates: true });
    const rows = part
      .flatMap((p) =>
        p.codes
          .slice(1)
          .map((c) => ({ company_id: company, product_id: id.get(p.codes[0])!, barcode: c })),
      )
      .filter((r) => r.product_id);
    if (rows.length) {
      const { error: e2 } = await supabase
        .from('product_barcodes')
        .upsert(rows, { onConflict: 'company_id,barcode', ignoreDuplicates: true });
      if (e2) throw new Error(e2.message);
      out.codes += rows.length;
    }
  }
  return out;
}
