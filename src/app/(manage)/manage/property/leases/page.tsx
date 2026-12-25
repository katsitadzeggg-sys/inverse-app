import { todayTbilisi } from '@/lib/property';
import { allRows, propertySession } from '../load';
import LeasesView, { type LeaseRow } from './leases-view';

export default async function PropertyLeasesPage() {
  const { supabase } = await propertySession();
  const rows = await allRows<LeaseRow>((a, b) =>
    supabase
      .from('property_leases')
      .select(
        'id, asset_id, lessee, lessee_code, contract_no, starts_on, ends_on, monthly_rent, returned_on, cancelled_at, asset:property_assets(inv_no, name)',
      )
      .is('cancelled_at', null)
      .order('ends_on')
      .order('id')
      .range(a, b),
  );
  return <LeasesView rows={rows} today={todayTbilisi()} />;
}
