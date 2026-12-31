'use server';

import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { findProducts, matchShelf, type ProductHit } from '@/app/(count)/count/actions';
import { tidyShelf } from '@/lib/shelf-code';
import { overQuota } from '@/lib/ai-quota';
import { logAiUsage } from '@/lib/ai-usage';
import { IDENTIFY_MODEL } from '@/lib/verification/identify';
import { estimateShelfFill } from '@/lib/verification/shelf-fill';
import {
  expiryKind,
  fifoHint,
  fifoText,
  parseExpiry,
  suggestShelves,
  type PutawayLine,
  type ShelfSeen,
  type ShelfTip,
} from '@/lib/putaway';

/**
 * 📥 Putaway (Giorgi, 19.12): a module of its own. It writes only to
 * public.putaways — never to a stocktake's book or counts. Only this
 * company's data (company filter + RLS on auth_company_id()).
 */

const isManager = (role: string) => role === 'owner' || role === 'admin';
const MISSING = 'მოდული ჯერ არ არის ჩართული (მიგრაცია 0093) — მიმართე მენეჯერს.';
const missingTable = (msg?: string) => !!msg && /putaways/.test(msg) && /exist|schema/i.test(msg);
/** shelf_fill arrives with migration 0095; before it, fill is simply not known. */
const noFillTable = (msg?: string) => !!msg && /shelf_fill/.test(msg) && /exist|schema/i.test(msg);

/** The latest fill (0–100) of every shelf of a warehouse that has one. */
async function latestFill(
  supabase: Awaited<ReturnType<typeof createClient>>,
  company: string,
  siteId: string,
): Promise<Map<string, number>> {
  const { data, error } = await supabase
    .from('shelf_fill')
    .select('shelf, fill_pct, created_at')
    .eq('company_id', company)
    .eq('site_id', siteId)
    .order('created_at', { ascending: false })
    .limit(5000);
  const out = new Map<string, number>();
  if (error) return out; // before 0095, or a passing error: no fill shown
  for (const r of (data ?? []) as { shelf: string; fill_pct: number }[]) {
    const k = r.shelf.trim().toUpperCase();
    if (!out.has(k)) out.set(k, r.fill_pct);
  }
  return out;
}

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

export type PutawayHints = {
  shelves: (ShelfTip & { fill?: number })[];
  expiry: 'dated' | 'none' | null;
  /** When its usual shelves are full: the emptiest known shelf of the same rack. */
  roomy?: { shelf: string; fill: number } | null;
};

/**
 * After a scan (Giorgi, 22.12): where this product usually sits in this
 * warehouse — earlier putaways and counts — and whether it carries an expiry.
 * Reads only; this company's rows only (filter + RLS).
 */
export async function putawayHints(input: {
  siteId: string;
  productId: string | null;
  codes: string[];
}): Promise<PutawayHints> {
  const session = await requireSession();
  const company = session.company.id;
  const supabase = await createClient();
  const site = (await putawaySites()).find((s) => s.id === input.siteId);
  const codes = [...new Set(input.codes.map((c) => c.trim()).filter(Boolean))].slice(0, 20);
  const pid = input.productId;
  if (!codes.length && !pid) return { shelves: [], expiry: null };

  let put = supabase
    .from('putaways')
    .select('site_id, shelf, qty, expiry, created_at')
    .eq('company_id', company)
    .is('voided_at', null)
    .order('created_at', { ascending: false })
    .limit(200);
  put = pid ? put.eq('product_id', pid) : put.in('barcode', codes);

  const [puts, dated, moves, takes] = await Promise.all([
    put,
    pid
      ? supabase
          .from('stocktake_entries')
          .select('id')
          .eq('company_id', company)
          .eq('product_id', pid)
          .not('expiry_date', 'is', null)
          .limit(1)
      : Promise.resolve({ data: [] }),
    codes.length
      ? supabase
          .from('expiry_movements')
          .select('expiry, no_expiry')
          .eq('company_id', company)
          .in('barcode', codes)
          .limit(50)
      : Promise.resolve({ data: [] }),
    site && pid
      ? supabase
          .from('stocktakes')
          .select('id, count_date, created_at')
          .eq('company_id', company)
          .eq('branch', site.name)
      : Promise.resolve({ data: [] }),
  ]);

  type Put = {
    site_id: string | null;
    shelf: string;
    qty: number;
    expiry: string | null;
    created_at: string;
  };
  const putRows = (puts.data ?? []) as Put[];
  const seen: ShelfSeen[] = putRows
    .filter((r) => site && r.site_id === site.id)
    .map((r) => ({
      shelf: r.shelf,
      at: r.created_at,
      from: 'putaway' as const,
      qty: Number(r.qty),
    }));

  // Counts of this product on shelves of this warehouse's stocktakes.
  const st = (takes.data ?? []) as { id: string; count_date: string | null; created_at: string }[];
  if (pid && st.length) {
    const when = new Map(st.map((t) => [t.id, t.count_date ?? t.created_at]));
    const { data: ent } = await supabase
      .from('stocktake_entries')
      .select('stocktake_id, location_id, quantity')
      .eq('company_id', company)
      .eq('product_id', pid)
      .in(
        'stocktake_id',
        st.map((t) => t.id),
      )
      .not('location_id', 'is', null)
      .limit(500);
    const rows = (ent ?? []) as { stocktake_id: string; location_id: string; quantity: number }[];
    const locIds = [...new Set(rows.map((r) => r.location_id))];
    const { data: locs } = locIds.length
      ? await supabase
          .from('locations')
          .select('id, code')
          .eq('company_id', company)
          .in('id', locIds)
      : { data: [] };
    const code = new Map(
      ((locs ?? []) as { id: string; code: string }[]).map((l) => [l.id, l.code]),
    );
    for (const r of rows) {
      const c = code.get(r.location_id);
      if (c)
        seen.push({
          shelf: c,
          at: when.get(r.stocktake_id) ?? '',
          from: 'count',
          qty: Number(r.quantity),
        });
    }
  }

  const marks = [
    ...((dated.data ?? []) as unknown[]).map(() => ({ dated: true })),
    ...putRows.map((r) => ({ dated: !!r.expiry })),
    ...((moves.data ?? []) as { expiry: string | null; no_expiry: boolean }[])
      .filter((m) => m.expiry || m.no_expiry)
      .map((m) => ({ dated: !!m.expiry })),
  ];
  const tips = suggestShelves(seen);
  const fill = site ? await latestFill(supabase, company, site.id) : new Map<string, number>();
  const shelves = tips.map((t) => ({ ...t, fill: fill.get(t.shelf) }));
  // Usual shelves all full (≥ 80 %): offer the emptiest known shelf of the same rack.
  let roomy: PutawayHints['roomy'] = null;
  if (shelves.length && shelves.every((t) => (t.fill ?? 0) >= 80)) {
    const rack = shelves[0]!.shelf.match(/^[A-Zა-ჰ]+/)?.[0];
    for (const [k, v] of fill)
      if (rack && k.startsWith(rack) && v < 60 && (!roomy || v < roomy.fill))
        roomy = { shelf: k, fill: v };
  }
  return { shelves, expiry: expiryKind(marks), roomy };
}

export type SaveResult = {
  error?: string;
  ok?: boolean;
  fifo?: string | null;
  shelf?: string;
  id?: string;
};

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
  /** How full the shelf is now, 0–100, if the receiver tapped it. */
  fill?: number | null;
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

  const { data: row, error } = await supabase
    .from('putaways')
    .insert({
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
    })
    .select('id')
    .single<{ id: string }>();
  if (error) {
    if (missingTable(error.message)) return { error: MISSING };
    return { error: `ვერ შეინახა: ${error.message}` };
  }
  // The receiver's own reading of how full the shelf now is.
  if (input.fill != null && Number.isInteger(input.fill) && input.fill >= 0 && input.fill <= 100)
    await supabase.from('shelf_fill').insert({
      company_id: company,
      site_id: site.id,
      shelf,
      location_id: loc?.id ?? null,
      fill_pct: input.fill,
      source: 'manual',
      putaway_id: row.id,
      created_by: session.userId,
    });
  return { ok: true, fifo, shelf, id: row.id };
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

/**
 * 📊 After a putaway with a photo and no reading tapped: estimate how full the
 * shelf is from the photo and keep it (Giorgi, 23.12). Called by the form
 * without waiting, so saving is not slower. Never throws.
 */
export async function estimatePutawayFill(putawayId: string): Promise<{ fill?: number }> {
  try {
    const session = await requireSession();
    if (!session.canWrite || !process.env.ANTHROPIC_API_KEY) return {};
    const company = session.company.id;
    const supabase = await createClient();
    const { data: p } = await supabase
      .from('putaways')
      .select('id, site_id, shelf, location_id, photo_path')
      .eq('id', putawayId)
      .eq('company_id', company)
      .maybeSingle<{
        id: string;
        site_id: string | null;
        shelf: string;
        location_id: string | null;
        photo_path: string | null;
      }>();
    if (!p?.photo_path || !p.site_id || !p.photo_path.startsWith(`${company}/putaway/`)) return {};
    const { data: had, error: fillErr } = await supabase
      .from('shelf_fill')
      .select('id')
      .eq('company_id', company)
      .eq('putaway_id', p.id)
      .limit(1);
    if (fillErr || had?.length) return {}; // before 0095, or already read by hand
    const { data: blob } = await supabase.storage.from('stocktake-media').download(p.photo_path);
    if (!blob) return {};
    if (await overQuota(supabase, false)) return {};
    const r = await estimateShelfFill(Buffer.from(await blob.arrayBuffer()));
    await logAiUsage(supabase, 'identify', IDENTIFY_MODEL, r.usage);
    if (!r.sure) return {};
    const { error } = await supabase.from('shelf_fill').insert({
      company_id: company,
      site_id: p.site_id,
      shelf: p.shelf,
      location_id: p.location_id,
      fill_pct: r.fill_pct,
      source: 'photo',
      putaway_id: p.id,
      created_by: session.userId,
    });
    if (error && !noFillTable(error.message))
      console.error('[inverse-ai] shelf fill', error.message);
    return error ? {} : { fill: r.fill_pct };
  } catch (e) {
    console.error('[inverse-ai] shelf fill', e instanceof Error ? e.message : e);
    return {};
  }
}

export type FillShelf = { id: string; code: string; fill: number | null; tip: boolean };

/**
 * 📊 The shelves of one warehouse with their latest fill, for the 3D map at
 * putaway. Shelves come from its stocktakes, putaways and fill readings;
 * `tips` are the product's usual shelves, lit on the map.
 */
export async function shelfFillMap(siteId: string, tips: string[] = []) {
  const session = await requireSession();
  const company = session.company.id;
  const supabase = await createClient();
  const site = (await putawaySites()).find((s) => s.id === siteId);
  if (!site) return { site: null, shelves: [] as FillShelf[], layout: null as unknown };
  const [{ data: siteRow }, { data: takes }, { data: puts }, fill] = await Promise.all([
    supabase
      .from('sites')
      .select('layout')
      .eq('id', site.id)
      .eq('company_id', company)
      .maybeSingle(),
    supabase.from('stocktakes').select('id').eq('company_id', company).eq('branch', site.name),
    supabase
      .from('putaways')
      .select('shelf')
      .eq('company_id', company)
      .eq('site_id', site.id)
      .limit(5000),
    latestFill(supabase, company, site.id),
  ]);
  const codes = new Set<string>();
  const ids = ((takes ?? []) as { id: string }[]).map((t) => t.id);
  if (ids.length) {
    // Every shelf counted in this warehouse's stocktakes (in pages of 1000).
    const locIds = new Set<string>();
    for (let from = 0; from < 20000; from += 1000) {
      const { data } = await supabase
        .from('stocktake_entries')
        .select('location_id')
        .eq('company_id', company)
        .in('stocktake_id', ids)
        .not('location_id', 'is', null)
        .range(from, from + 999);
      for (const r of (data ?? []) as { location_id: string }[]) locIds.add(r.location_id);
      if ((data ?? []).length < 1000) break;
    }
    const list = [...locIds];
    for (let i = 0; i < list.length; i += 300) {
      const { data } = await supabase
        .from('locations')
        .select('code')
        .eq('company_id', company)
        .in('id', list.slice(i, i + 300));
      for (const l of (data ?? []) as { code: string }[]) codes.add(l.code.trim().toUpperCase());
    }
  }
  for (const r of (puts ?? []) as { shelf: string }[]) codes.add(r.shelf.trim().toUpperCase());
  for (const k of fill.keys()) codes.add(k);
  const lit = new Set(tips.map((t) => t.trim().toUpperCase()));
  const shelves: FillShelf[] = [...codes]
    .filter(Boolean)
    .map((code) => ({ id: code, code, fill: fill.get(code) ?? null, tip: lit.has(code) }));
  return { site, shelves, layout: (siteRow as { layout?: unknown } | null)?.layout ?? null };
}
