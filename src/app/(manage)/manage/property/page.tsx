import RegisterView from './register-view';
import { allRows, ASSET_COLS, propertySession, type PropertyAsset } from './load';

export default async function PropertyPage() {
  const { supabase } = await propertySession();
  const [assets, worn, { data: counts }] = await Promise.all([
    allRows<PropertyAsset>((a, b) =>
      supabase.from('property_assets').select(ASSET_COLS).order('inv_no').order('id').range(a, b),
    ),
    allRows<{ asset_id: string; amount: number }>((a, b) =>
      supabase.rpc('property_depreciated').order('asset_id').range(a, b),
    ),
    supabase
      .from('stocktakes')
      .select('id, number, name, branch')
      .eq('kind', 'assets')
      .is('archived_at', null)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);
  const by = new Map(worn.map((w) => [w.asset_id, Number(w.amount)]));
  return (
    <RegisterView
      rows={assets.map((a) => ({ ...a, depreciated: by.get(a.id) ?? 0 }))}
      counts={(counts ?? []).map((c) => ({
        id: c.id as string,
        label: [c.number, c.branch ?? c.name].filter(Boolean).join(' · '),
      }))}
    />
  );
}
