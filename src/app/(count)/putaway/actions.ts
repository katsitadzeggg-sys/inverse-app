'use server';

import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { findProducts, matchShelf, type ProductHit } from '@/app/(count)/count/actions';
import { tidyShelf } from '@/lib/shelf-code';
import { fifoHint, fifoText, parseExpiry, type PutawayLine } from '@/lib/putaway';

/**
 * 📥 Putaway (Giorgi, 19.12): a module of its own. It writes only to
 * public.putaways — never to a stocktake's book or counts. Only this
 * company's data (company filter + RLS on auth_company_id()).
 */

const isManager = (role: string) => role === 'owner' || role === 'admin';
const MISSING = 'მოდული ჯერ არ არის ჩართული (მიგრაცია 0093) — მიმართე მენეჯერს.';
const missingTable = (msg?: string) => !!msg && /putaways/.test(msg) && /exist|schema/i.test(msg);

export type Site = { id: string; name: string };

/** The warehouses this person may put goods away in (a counter limited to some sees only those). */
export async function putawaySites(): Promise<Site[]> {
  const { profile } = await requireSession();
  const supabase = await createClient();
  let q = supabase.from('sites').select('id, name').order('name');
  const mine = profile.sites ?? [];
  if (!isManager(profile.role) && mine.length) q = q.in('id', mine);
  const { data } = await q.returns<Site[]>();
  return data ?? [];
}

/** A scanned or typed barcode → the product (exact match only, then other barcodes). */
export async function putawayProduct(code: string): Promise<ProductHit | null> {
  const hits = await findProducts(code, { partial: false });
  return hits.length === 1 ? hits[0]! : (hits[0] ?? null);
}

export type SaveResult = { error?: string; ok?: boolean; fifo?: string | null; shelf?: string };

export async function savePutaway(input: {
  siteId: string;
  barcode: string;
  productId: string | null;
  productName: string | null;
  qty: number;
  /** „უვადო“ was chosen; otherwise a date is required. */
  noExpiry?: boolean;
  expiry: string;
  shelf: string;
  photoPath: string | null;
  note: string;
}): Promise<SaveResult> {
  const session = await requireSession();
  if (!session.canWrite) return { error: 'ჩაწერის უფლება არ გაქვს.' };
  const company = session.company.id;
  const barcode = input.barcode.trim().slice(0, 64);
  if (!barcode) return { error: 'დაასკანერე ან ჩაწერე პროდუქტის შტრიხკოდი.' };
  const qty = Number(input.qty);
  if (!Number.isFinite(qty) || qty <= 0) return { error: 'ჩაწერე რაოდენობა.' };
  if (qty > 1_000_000) return { error: 'რაოდენობა ძალიან დიდია.' };
  let expiry: string | null = null;
  if (input.noExpiry === false && !input.expiry.trim())
    return { error: 'აირჩიე ვადის თარიღი ან „უვადო“.' };
  if (!input.noExpiry && input.expiry.trim()) {
    expiry = parseExpiry(input.expiry);
    if (!expiry) return { error: 'ვადა ვერ გავიგე — ჩაწერე ასე: 05.03.2027' };
  }
  const shelfText = input.shelf.trim();
  if (!shelfText) return { error: 'დაასკანერე ან ჩაწერე თარო.' };
  // The photo must sit in this company's own folder.
  const photo =
    input.photoPath && input.photoPath.startsWith(`${company}/putaway/`) ? input.photoPath : null;

  const supabase = await createClient();
  const sites = await putawaySites();
  const site = sites.find((s) => s.id === input.siteId);
  if (!site) return { error: 'აირჩიე საწყობი.' };

  const loc = await matchShelf(shelfText);
  const shelf = loc?.code ?? tidyShelf(shelfText).slice(0, 40);

  // FIFO: the same product already put on this shelf (not cancelled).
  let fifo: string | null = null;
  if (expiry) {
    let prev = supabase
      .from('putaways')
      .select('expiry, qty, created_at')
      .eq('company_id', company)
      .eq('shelf', shelf)
      .is('voided_at', null)
      .not('expiry', 'is', null)
      .limit(200);
    prev = input.productId ? prev.eq('product_id', input.productId) : prev.eq('barcode', barcode);
    const { data, error } = await prev;
    if (error && missingTable(error.message)) return { error: MISSING };
    fifo = fifoText(
      fifoHint(
        expiry,
        (data ?? []) as { expiry: string | null; qty: number; created_at: string }[],
      ),
    );
  }

  const { error } = await supabase.from('putaways').insert({
    company_id: company,
    site_id: site.id,
    site_name: site.name,
    product_id: input.productId,
    barcode,
    product_name: input.productName?.slice(0, 300) || null,
    qty,
    expiry,
    location_id: loc?.id ?? null,
    shelf,
    photo_path: photo,
    note: input.note.trim().slice(0, 500) || null,
    created_by: session.userId,
  });
  if (error) {
    if (missingTable(error.message)) return { error: MISSING };
    return { error: `ვერ შეინახა: ${error.message}` };
  }
  return { ok: true, fifo, shelf };
}

export type ListedLine = PutawayLine & {
  who: string | null;
  photo_url: string | null;
  mine: boolean;
};

/** Recent putaways (newest first), optionally of one warehouse and day range. */
export async function listPutaways(opts: {
  siteId?: string;
  days?: number;
}): Promise<{ lines: ListedLine[]; error?: string; manager: boolean }> {
  const session = await requireSession();
  const manager = isManager(session.profile.role);
  const supabase = await createClient();
  const days = Math.min(Math.max(opts.days ?? 1, 1), 366);
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (days - 1));
  let q = supabase
    .from('putaways')
    .select(
      'id, site_id, site_name, barcode, product_name, qty, expiry, shelf, photo_path, note, created_by, created_at, voided_at',
    )
    .eq('company_id', session.company.id)
    .gte('created_at', since.toISOString())
    .order('created_at', { ascending: false })
    .limit(2000);
  if (opts.siteId) q = q.eq('site_id', opts.siteId);
  // A counter limited to some warehouses sees only those.
  const allowed = (await putawaySites()).map((s) => s.id);
  if (!manager && (session.profile.sites ?? []).length) q = q.in('site_id', allowed);
  const { data, error } = await q;
  if (error)
    return { lines: [], manager, error: missingTable(error.message) ? MISSING : error.message };
  const rows = (data ?? []) as (PutawayLine & { site_id: string | null })[];

  const users = [...new Set(rows.map((r) => r.created_by).filter((x): x is string => !!x))];
  const { data: people } = users.length
    ? await supabase.from('user_profiles').select('id, full_name, email').in('id', users)
    : { data: [] };
  const name = new Map(
    ((people ?? []) as { id: string; full_name: string | null; email: string }[]).map((p) => [
      p.id,
      p.full_name || p.email,
    ]),
  );
  const paths = rows.map((r) => r.photo_path).filter((p): p is string => !!p);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await supabase.storage
      .from('stocktake-media')
      .createSignedUrls(paths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return {
    manager,
    lines: rows.map((r) => ({
      ...r,
      qty: Number(r.qty),
      who: r.created_by ? (name.get(r.created_by) ?? null) : null,
      photo_url: r.photo_path ? (urls.get(r.photo_path) ?? null) : null,
      mine: r.created_by === session.userId,
    })),
  };
}

/** A wrong line is cancelled (stays in the history), never deleted. */
export async function cancelPutaway(id: string): Promise<{ error?: string }> {
  const session = await requireSession();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('putaways')
    .update({ voided_at: new Date().toISOString(), voided_by: session.userId })
    .eq('id', id)
    .eq('company_id', session.company.id)
    .is('voided_at', null)
    .select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'გაუქმება შეუძლია ჩამწერს ან მენეჯერს.' };
  return {};
}
