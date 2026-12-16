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
  for (let i = 0; i < ids.length; i += 300) {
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
  skus: number;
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
      skus: r.skus,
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
    .select('snapshot_id, forecast_on, created_at, location, outlet, tone, qty, value, lines, skus')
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
      skus: Number(r.skus ?? 0),
    });
  }
  return { snapshots: [...m.values()].slice(0, 26) };
}

// ── Daily files kept in the app (0091) ──────────────────────────────────────

export type DailyKind = 'receipts' | 'transfers';
export type DailyLineIn = {
  location?: string;
  from?: string;
  to?: string;
  barcode: string;
  qty: number;
  expiry: string | null;
  noExpiry?: boolean;
  date: string | null;
};
export type DailyUpload = {
  id: string;
  kind: DailyKind;
  fileName: string;
  lines: number;
  movedOn: string | null;
  location: string | null;
  from: string | null;
  to: string | null;
  createdAt: string;
};

const NOT_READY = 'დღის ფაილების შენახვა ჯერ არ არის ჩართული (მიგრაცია 0091).';
const iso = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);

/**
 * Keeps one daily file (purchases or transfers). The same content again is
 * not added twice; a file with the same name replaces the earlier upload.
 * Managers only; this company only (company filter + RLS).
 */
export async function saveDailyUpload(input: {
  kind: DailyKind;
  fileName: string;
  hash: string;
  lines: DailyLineIn[];
}): Promise<{ error?: string; status?: 'added' | 'replaced' | 'same'; lines?: number }> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { error: 'ატვირთვა მხოლოდ მენეჯერს შეუძლია.' };
  const lines = input.lines.filter((l) => l.barcode && Number.isFinite(l.qty)).slice(0, 50000);
  if (!lines.length) return { error: `${input.fileName}: შესანახი სტრიქონი არ არის.` };
  const company = session.company.id;
  const supabase = await createClient();

  const { data: same, error: e0 } = await supabase
    .from('expiry_uploads')
    .select('id')
    .eq('company_id', company)
    .eq('content_hash', input.hash)
    .maybeSingle();
  if (e0) return { error: /expiry_uploads/.test(e0.message) ? NOT_READY : e0.message };
  if (same) return { status: 'same', lines: lines.length };

  const { data: older } = await supabase
    .from('expiry_uploads')
    .select('id')
    .eq('company_id', company)
    .eq('kind', input.kind)
    .eq('file_name', input.fileName.slice(0, 300));
  const first = lines[0];
  const dates = lines.map((l) => iso(l.date)).filter(Boolean) as string[];
  const { data: up, error: e1 } = await supabase
    .from('expiry_uploads')
    .insert({
      company_id: company,
      kind: input.kind,
      file_name: input.fileName.slice(0, 300),
      content_hash: input.hash.slice(0, 128),
      lines: lines.length,
      moved_on: dates.sort().at(-1) ?? null,
      location: input.kind === 'receipts' ? (first.location ?? '').slice(0, 200) : null,
      from_loc: input.kind === 'transfers' ? (first.from ?? '').slice(0, 200) : null,
      to_loc: input.kind === 'transfers' ? (first.to ?? '').slice(0, 200) : null,
    })
    .select('id')
    .single<{ id: string }>();
  if (e1 || !up) return { error: `ვერ შეინახა: ${e1?.message ?? ''}` };

  const rows = lines.map((l) => ({
    company_id: company,
    upload_id: up.id,
    kind: input.kind,
    location: l.location?.slice(0, 200) ?? null,
    from_loc: l.from?.slice(0, 200) ?? null,
    to_loc: l.to?.slice(0, 200) ?? null,
    barcode: l.barcode.slice(0, 64),
    qty: l.qty,
    expiry: iso(l.expiry),
    no_expiry: !!l.noExpiry,
    moved_on: iso(l.date),
  }));
  for (let i = 0; i < rows.length; i += 1000) {
    const { error } = await supabase.from('expiry_movements').insert(rows.slice(i, i + 1000));
    if (error) {
      await supabase.from('expiry_uploads').delete().eq('id', up.id).eq('company_id', company);
      return { error: `სტრიქონები ვერ შეინახა: ${error.message}` };
    }
  }
  const old = (older ?? []).map((o) => o.id as string);
  if (old.length)
    await supabase.from('expiry_uploads').delete().eq('company_id', company).in('id', old);
  return { status: old.length ? 'replaced' : 'added', lines: rows.length };
}

/** Kept daily files, newest first. */
export async function listDailyUploads(): Promise<{ error?: string; uploads: DailyUpload[] }> {
  const session = await requireSession();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expiry_uploads')
    .select('id, kind, file_name, lines, moved_on, location, from_loc, to_loc, created_at')
    .eq('company_id', session.company.id)
    .order('moved_on', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(400);
  if (error) return { error: NOT_READY, uploads: [] };
  return {
    uploads: (data ?? []).map((u) => ({
      id: u.id as string,
      kind: u.kind as DailyKind,
      fileName: u.file_name as string,
      lines: Number(u.lines),
      movedOn: (u.moved_on as string) ?? null,
      location: (u.location as string) ?? null,
      from: (u.from_loc as string) ?? null,
      to: (u.to_loc as string) ?? null,
      createdAt: u.created_at as string,
    })),
  };
}

/** Removes one kept file (a wrong upload) with its lines. Managers only. */
export async function deleteDailyUpload(id: string): Promise<{ error?: string }> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return { error: 'მხოლოდ მენეჯერს შეუძლია.' };
  const supabase = await createClient();
  const { error } = await supabase
    .from('expiry_uploads')
    .delete()
    .eq('company_id', session.company.id)
    .eq('id', id);
  return error ? { error: error.message } : {};
}

/** The kept lines of the last `days` days, for the forecast. */
export async function loadDailyMovements(days = 365): Promise<{
  error?: string;
  receipts: {
    location: string;
    barcode: string;
    qty: number;
    expiry: string | null;
    noExpiry: boolean;
    received: string | null;
  }[];
  transfers: { from: string; to: string; barcode: string; qty: number; date: string | null }[];
}> {
  const session = await requireSession();
  const supabase = await createClient();
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const receipts: Awaited<ReturnType<typeof loadDailyMovements>>['receipts'] = [];
  const transfers: Awaited<ReturnType<typeof loadDailyMovements>>['transfers'] = [];
  for (let from = 0; from < 500000; from += 1000) {
    const { data, error } = await supabase
      .from('expiry_movements')
      .select('kind, location, from_loc, to_loc, barcode, qty, expiry, no_expiry, moved_on')
      .eq('company_id', session.company.id)
      .or(`moved_on.gte.${since},moved_on.is.null`)
      .order('id')
      .range(from, from + 999);
    if (error) return { error: NOT_READY, receipts: [], transfers: [] };
    for (const m of data ?? []) {
      if (m.kind === 'receipts')
        receipts.push({
          location: (m.location as string) ?? '',
          barcode: m.barcode as string,
          qty: Number(m.qty),
          expiry: (m.expiry as string) ?? null,
          noExpiry: !!m.no_expiry,
          received: (m.moved_on as string) ?? null,
        });
      else
        transfers.push({
          from: (m.from_loc as string) ?? '',
          to: (m.to_loc as string) ?? '',
          barcode: m.barcode as string,
          qty: Number(m.qty),
          date: (m.moved_on as string) ?? null,
        });
    }
    if ((data ?? []).length < 1000) break;
  }
  return { receipts, transfers };
}

/** One branch under two names, shared by the company. */
export async function listLocationAliases(): Promise<Record<string, string>> {
  const session = await requireSession();
  const supabase = await createClient();
  const { data } = await supabase
    .from('expiry_location_aliases')
    .select('name, same_as')
    .eq('company_id', session.company.id);
  return Object.fromEntries((data ?? []).map((a) => [a.name as string, a.same_as as string]));
}

export async function setLocationAlias(name: string, sameAs: string): Promise<{ error?: string }> {
  const session = await requireSession();
  if (!isManager(session.profile.role)) return {};
  const supabase = await createClient();
  const n = name.trim().slice(0, 200);
  if (!n) return {};
  const { error } = sameAs.trim()
    ? await supabase.from('expiry_location_aliases').upsert({
        company_id: session.company.id,
        name: n,
        same_as: sameAs.trim().slice(0, 200),
        updated_at: new Date().toISOString(),
      })
    : await supabase
        .from('expiry_location_aliases')
        .delete()
        .eq('company_id', session.company.id)
        .eq('name', n);
  return error ? { error: error.message } : {};
}
