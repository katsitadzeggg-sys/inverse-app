import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Duplicates in a fixed-asset count, to see before the act is closed:
 *  - the same label code recorded twice (in one room or in two);
 *  - the same serial number on two records;
 *  - the very same photo file on two records (same content hash).
 * Read-only: nothing is changed, the manager decides.
 */
export type DupCheck = {
  id: string;
  inv_no: string | null;
  serial: string | null;
  name: string | null;
  room: string;
};

export type Duplicate = {
  kind: 'code' | 'serial' | 'photo';
  /** The shared value (code, serial, or a short photo hash). */
  value: string;
  checks: DupCheck[];
};

const norm = (s: string | null) => (s ?? '').trim().toUpperCase().replace(/\s+/g, '');

/** Groups records that share a code, a serial or a photo (pure, for tests). */
export function findDuplicates(
  checks: DupCheck[],
  photos: { checkId: string; hash: string }[] = [],
): Duplicate[] {
  const out: Duplicate[] = [];
  const group = (kind: Duplicate['kind'], key: (c: DupCheck) => string) => {
    const by = new Map<string, DupCheck[]>();
    for (const c of checks) {
      const k = key(c);
      if (!k) continue;
      by.set(k, [...(by.get(k) ?? []), c]);
    }
    for (const [value, list] of by) if (list.length > 1) out.push({ kind, value, checks: list });
  };
  group('code', (c) => norm(c.inv_no));
  // A serial of 3 characters or less ("-", "N/A", "123") says nothing.
  group('serial', (c) => {
    const s = norm(c.serial);
    return s.length > 3 && !/^(N\/?A|NONE|NO|ARA|არა)$/.test(s) ? s : '';
  });
  const byId = new Map(checks.map((c) => [c.id, c]));
  const byHash = new Map<string, Set<string>>();
  for (const p of photos) {
    if (!p.hash || !byId.has(p.checkId)) continue;
    byHash.set(p.hash, (byHash.get(p.hash) ?? new Set()).add(p.checkId));
  }
  for (const [hash, ids] of byHash)
    if (ids.size > 1)
      out.push({
        kind: 'photo',
        value: hash.slice(0, 8),
        checks: [...ids].map((i) => byId.get(i)!),
      });
  return out;
}

/** Loads one stocktake's records and photo hashes and finds the duplicates. */
export async function loadDuplicates(
  supabase: SupabaseClient,
  companyId: string,
  stocktakeId: string,
): Promise<Duplicate[]> {
  const { data: rows } = await supabase
    .from('asset_checks')
    .select('id, inv_no, serial, name, location_id, locations (code, name)')
    .eq('stocktake_id', stocktakeId)
    .limit(20000);
  type Row = {
    id: string;
    inv_no: string | null;
    serial: string | null;
    name: string | null;
    location_id: string | null;
    locations: { code: string | null; name: string | null } | null;
  };
  const checks: DupCheck[] = ((rows ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    inv_no: r.inv_no,
    serial: r.serial,
    name: r.name,
    room: r.locations?.name ?? r.locations?.code ?? '',
  }));

  // Photo hashes: the storage keeps an MD5 (eTag) of every file. Listed per
  // room folder: <company>/<stocktake>/<room>/<file>.
  const { data: media } = await supabase
    .from('stocktake_media')
    .select('asset_check_id, path, location_id')
    .eq('stocktake_id', stocktakeId)
    .not('asset_check_id', 'is', null)
    .limit(20000);
  const byPath = new Map((media ?? []).map((m) => [m.path as string, m.asset_check_id as string]));
  const folders = new Set(
    (media ?? []).map((m) => (m.path as string).split('/').slice(0, -1).join('/')),
  );
  const photos: { checkId: string; hash: string }[] = [];
  for (const folder of folders) {
    // Only this company's own folders are listed.
    if (!folder.startsWith(`${companyId}/`)) continue;
    const { data: files } = await supabase.storage
      .from('stocktake-media')
      .list(folder, { limit: 1000 });
    for (const f of files ?? []) {
      const checkId = byPath.get(`${folder}/${f.name}`);
      const hash = String((f.metadata as { eTag?: string } | null)?.eTag ?? '').replace(/"/g, '');
      if (checkId && hash) photos.push({ checkId, hash });
    }
  }
  return findDuplicates(checks, photos);
}
