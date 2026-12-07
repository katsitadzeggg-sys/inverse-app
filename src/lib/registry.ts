import type { SupabaseClient } from '@supabase/supabase-js';
import { loadAssetResult } from './assets-result';
import type { RegistryItem } from '@/app/inv/registry-list';

/**
 * One fixed-asset stocktake as register rows for the table (/inv and the
 * manager's stocktake page): status, room, person, quantity, value and the
 * latest photo of each asset as a short-lived signed link. Reads go through
 * row-level security and an explicit company filter.
 */
export async function loadRegistry(
  supabase: SupabaseClient,
  companyId: string,
  stocktakeId: string,
): Promise<RegistryItem[]> {
  const rows = await loadAssetResult(supabase, stocktakeId);

  const ids = rows.filter((r) => r.checkId && r.photos + r.videos > 0).map((r) => r.checkId!);
  const first = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase
      .from('stocktake_media')
      .select('asset_check_id, path, poster_path, kind, created_at')
      .eq('company_id', companyId)
      .in('asset_check_id', ids.slice(i, i + 200))
      .order('created_at', { ascending: false })
      .returns<
        {
          asset_check_id: string;
          path: string;
          poster_path: string | null;
          kind: string;
          created_at: string;
        }[]
      >();
    for (const m of data ?? []) {
      const p = m.kind === 'video' ? m.poster_path : m.path;
      if (p && !first.has(m.asset_check_id)) first.set(m.asset_check_id, p);
    }
  }
  const paths = [...new Set(first.values())];
  const signed = new Map<string, string>();
  for (let i = 0; i < paths.length; i += 100) {
    const { data } = await supabase.storage
      .from('stocktake-media')
      .createSignedUrls(paths.slice(i, i + 100), 60 * 60);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }

  return rows.map((r) => ({
    invNo: r.invNo,
    accountingNo: r.accountingNo,
    name: r.name,
    room: r.actualRoom ?? r.registerRoom,
    fromRoom: r.status === 'moved' ? r.registerRoom : null,
    responsible: r.responsible,
    qty: r.qty,
    value: r.value,
    group: r.group,
    needsLabel: r.needsLabel,
    status: r.status,
    condition: r.condition,
    photo: r.checkId && first.has(r.checkId) ? (signed.get(first.get(r.checkId)!) ?? null) : null,
  }));
}
