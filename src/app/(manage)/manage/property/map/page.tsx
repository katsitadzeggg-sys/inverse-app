import { leaseState, todayTbilisi } from '@/lib/property';
import { allRows, propertySession, type PropertyLease } from '../load';
import MapView, { type MapAsset } from './map-view';

export default async function PropertyMapPage() {
  const { supabase } = await propertySession();
  const today = todayTbilisi();
  const [assets, leases] = await Promise.all([
    allRows<Omit<MapAsset, 'leased'>>((a, b) =>
      supabase
        .from('property_assets')
        .select('id, inv_no, name, category, place, lat, lng, value, area')
        .eq('kind', 'immovable')
        .is('out_on', null)
        .order('id')
        .range(a, b),
    ),
    allRows<PropertyLease>((a, b) =>
      supabase.from('property_leases').select('*').is('cancelled_at', null).order('id').range(a, b),
    ),
  ]);
  const leased = new Set(
    leases
      .filter((l) => ['active', 'ending', 'expired'].includes(leaseState(l, today)))
      .map((l) => l.asset_id),
  );
  return <MapView assets={assets.map((a) => ({ ...a, leased: leased.has(a.id) }))} />;
}
