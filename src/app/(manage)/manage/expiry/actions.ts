'use server';

import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import type { CheckedCount, CheckLine } from '@/lib/expiry-check';
import { importBook } from '@/app/(count)/count/actions';

const isManager = (role: string) => role === 'owner' || role === 'admin';

/** The check's own "warehouse": a new stocktake joins its warehouse's open count
 * cycle, so under the branch's own name a partial list would mix into the
 * branch's stock count (missed / re-check lines, dashboard). */
const CHECK_SUFFIX = ' · ვადების შემოწმება';

/**
 * Opens an on-site expiry check (⏳) at a branch with the forecast's list as
 * its book: counters see it in their ⏳ module and enter the expiry dates they
 * find. Existing stocktakes are never changed: when a check is already open
 * there, it is returned as it is. Only this company's data (company filter + RLS).
 */
export async function openExpiryCheck(
  branch: string,
  lines: CheckLine[],
): Promise<{ error?: string; id?: string; lines?: number }> {
  const session = await requireSession();
  if (!isManager(session.profile.role))
    return { error: 'შემოწმებას მხოლოდ მფლობელი ან ადმინი ხსნის.' };
  const base = branch.trim().replace(CHECK_SUFFIX, '').slice(0, 100);
  if (!base) return { error: 'ჩაწერე ფილიალი.' };
  const name = base + CHECK_SUFFIX;
  if (!lines.length) return { error: 'შესამოწმებელი არაფერია.' };
  if (lines.length > 20000) return { error: 'ერთ ჯერზე მაქსიმუმ 20 000 ხაზი.' };

  const supabase = await createClient();
  const company = session.company.id;
  const { data: open } = await supabase
    .from('stocktakes')
    .select('id')
    .eq('company_id', company)
    .eq('kind', 'expiry')
    .eq('status', 'open')
    .is('archived_at', null)
    .is('form_kind', null)
    .ilike('branch', name.replace(/[%_\\]/g, '\\$&'))
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string }>();
  if (open)
    return {
      id: open.id,
      error: 'ამ ფილიალში ვადების შემოწმება უკვე ღიაა — ჯერ ის დაასრულე. ის არ შემიცვლია.',
    };
  let id: string;
  {
    const { data, error } = await supabase
      .from('stocktakes')
      .insert({
        company_id: company,
        name: `${session.company.name} · ${name}`,
        client_name: session.company.name,
        branch: name,
        kind: 'expiry',
        created_by: session.userId,
      })
      .select('id')
      .single<{ id: string }>();
    if (error || !data) return { error: `შემოწმება ვერ შეიქმნა: ${error?.message ?? ''}` };
    id = data.id;
  }
  // The book goes in parts, as the book import sends it.
  const rows = lines.map((l) => ({
    code: l.barcode,
    barcode: l.barcode,
    name: l.name,
    location: '',
    qty: l.qty,
    cost: l.cost,
    unit: '',
    expiry: l.expiry,
    // No group: the book import would move the products to it company-wide.
  }));
  for (let i = 0; i < rows.length; i += 1000) {
    const res = await importBook(id, rows.slice(i, i + 1000), i > 0);
    if (res.error) return { error: res.error, id };
  }
  return { id, lines: rows.length };
}

export type ExpiryCheck = {
  id: string;
  number: string;
  branch: string;
  date: string;
  status: 'open' | 'closed';
  lines: number;
};

/** The company's on-site expiry checks, newest first, with how many lines were counted. */
export async function listExpiryChecks(): Promise<{ checks: ExpiryCheck[]; branches: string[] }> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { checks: [], branches: [] };
  const supabase = await createClient();
  const company = session.company.id;
  const [{ data: st }, { data: br }] = await Promise.all([
    supabase
      .from('stocktakes')
      .select('id, number, branch, count_date, closed_at, status')
      .eq('company_id', company)
      .eq('kind', 'expiry')
      .is('archived_at', null)
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('stocktakes')
      .select('branch')
      .eq('company_id', company)
      .not('branch', 'is', null)
      .order('created_at', { ascending: false })
      .limit(500),
  ]);
  const checks: ExpiryCheck[] = [];
  for (const s of st ?? []) {
    const { count } = await supabase
      .from('stocktake_entries')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', company)
      .eq('stocktake_id', s.id);
    checks.push({
      id: s.id,
      number: s.number ?? '',
      branch: s.branch ?? '',
      date: (s.closed_at ?? s.count_date ?? '').slice(0, 10),
      status: s.status,
      lines: count ?? 0,
    });
  }
  const branches = [
    ...new Set((br ?? []).map((b) => String(b.branch ?? '').trim()).filter(Boolean)),
  ];
  return { checks, branches };
}

/**
 * What the counters found in an expiry check: product barcode, expiry, qty.
 * A line counted without a date stays out of it (see verifiedFromCheck).
 */
export async function expiryCheckCounts(
  stocktakeId: string,
): Promise<{ error?: string; counts?: CheckedCount[] }> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { error: 'მხოლოდ მფლობელი ან ადმინი.' };
  const supabase = await createClient();
  const company = session.company.id;
  const { data: st } = await supabase
    .from('stocktakes')
    .select('id, kind')
    .eq('company_id', company)
    .eq('id', stocktakeId)
    .maybeSingle<{ id: string; kind: string }>();
  if (!st || st.kind !== 'expiry') return { error: 'ვადების შემოწმება ვერ მოიძებნა.' };
  const entries: { product_id: string | null; quantity: number; expiry_date: string | null }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase
      .from('stocktake_entries')
      .select('product_id, quantity, expiry_date')
      .eq('company_id', company)
      .eq('stocktake_id', stocktakeId)
      .range(from, from + 999);
    entries.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const ids = [...new Set(entries.map((e) => e.product_id).filter(Boolean))] as string[];
  const code = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase
      .from('products')
      .select('id, barcode, sku')
      .eq('company_id', company)
      .in('id', ids.slice(i, i + 300));
    for (const p of data ?? []) code.set(p.id, String(p.barcode || p.sku || ''));
  }
  return {
    counts: entries
      .filter((e) => e.product_id && code.get(e.product_id))
      .map((e) => ({
        barcode: code.get(e.product_id!)!,
        expiry: e.expiry_date,
        qty: Number(e.quantity),
      })),
  };
}

export type SnapshotRow = {
  location: string;
  outlet: boolean;
  tone: 'red' | 'green' | 'yellow' | 'ok' | 'unknown' | 'none';
  qty: number;
  value: number;
  lines: number;
};
export type Snapshot = {
  id: string;
  forecastOn: string;
  createdAt: string;
  rows: SnapshotRow[];
};

/**
 * Keeps the forecast's totals (per location and colour) so past weeks can be
 * compared (Giorgi, 17.12). Managers only; this company only (RLS). Needs 0090.
 */
export async function saveExpirySnapshot(
  forecastOn: string,
  rows: SnapshotRow[],
): Promise<{ error?: string; id?: string }> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { error: 'შენახვა მხოლოდ მენეჯერს შეუძლია.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(forecastOn) || !rows.length)
    return { error: 'შესანახი არაფერია.' };
  const supabase = await createClient();
  const id = crypto.randomUUID();
  const { error } = await supabase.from('expiry_snapshots').insert(
    rows.slice(0, 500).map((r) => ({
      company_id: session.company.id,
      snapshot_id: id,
      forecast_on: forecastOn,
      location: r.location.slice(0, 200),
      outlet: r.outlet,
      tone: r.tone,
      qty: r.qty,
      value: r.value,
      lines: r.lines,
    })),
  );
  if (error)
    return {
      error: /expiry_snapshots/.test(error.message)
        ? 'ისტორიის შენახვა ჯერ არ არის ჩართული (მიგრაცია 0090).'
        : 'ვერ შეინახა — სცადე თავიდან.',
    };
  return { id };
}

/** Saved forecasts, newest first (at most 26 — half a year of weeks). */
export async function listExpirySnapshots(): Promise<{ error?: string; snapshots: Snapshot[] }> {
  const session = await requireSession();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expiry_snapshots')
    .select('snapshot_id, forecast_on, created_at, location, outlet, tone, qty, value, lines')
    .eq('company_id', session.company.id)
    .order('created_at', { ascending: false })
    .limit(26 * 60);
  if (error) return { error: 'ისტორია ჯერ არ არის ჩართული (მიგრაცია 0090).', snapshots: [] };
  const m = new Map<string, Snapshot>();
  for (const r of data ?? []) {
    let s = m.get(r.snapshot_id as string);
    if (!s)
      m.set(
        r.snapshot_id as string,
        (s = {
          id: r.snapshot_id as string,
          forecastOn: r.forecast_on as string,
          createdAt: r.created_at as string,
          rows: [],
        }),
      );
    s.rows.push({
      location: r.location as string,
      outlet: r.outlet as boolean,
      tone: r.tone as SnapshotRow['tone'],
      qty: Number(r.qty),
      value: Number(r.value),
      lines: Number(r.lines),
    });
  }
  return { snapshots: [...m.values()].slice(0, 26) };
}

/**
 * Unit cost per barcode for the daily stock file, which has no prices: the
 * latest cost the company's own books (stocktake_book) carry for that product.
 * This company only (company filter + RLS). Barcodes with no cost are left out.
 */
export async function costsForBarcodes(barcodes: string[]): Promise<Record<string, number>> {
  const session = await requireSession();
  const supabase = await createClient();
  const codes = [...new Set(barcodes.map((b) => b.trim()).filter(Boolean))].slice(0, 5000);
  const out: Record<string, number> = {};
  for (let i = 0; i < codes.length; i += 100) {
    const part = codes.slice(i, i + 100);
    const { data: prods } = await supabase
      .from('products')
      .select('id, barcode')
      .eq('company_id', session.company.id)
      .in('barcode', part);
    const byId = new Map((prods ?? []).map((p) => [p.id as string, p.barcode as string]));
    if (!byId.size) continue;
    const { data: book } = await supabase
      .from('stocktake_book')
      .select('product_id, unit_cost, created_at')
      .eq('company_id', session.company.id)
      .in('product_id', [...byId.keys()])
      .not('unit_cost', 'is', null)
      .gt('unit_cost', 0)
      .order('created_at', { ascending: false });
    for (const b of book ?? []) {
      const code = byId.get(b.product_id as string);
      if (code && !(code in out)) out[code] = Number(b.unit_cost);
    }
  }
  return out;
}
