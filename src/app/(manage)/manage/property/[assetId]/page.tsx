import { notFound } from 'next/navigation';
import { photoName, todayTbilisi } from '@/lib/property';
import {
  ASSET_COLS,
  propertySession,
  type PropertyAsset,
  type PropertyEvent,
  type PropertyLease,
} from '../load';
import CardView, { type AccrualLine } from './card-view';

export default async function AssetPage({ params }: PageProps<'/manage/property/[assetId]'>) {
  const { assetId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(assetId)) notFound();
  const { supabase, company } = await propertySession();
  const { data: asset } = await supabase
    .from('property_assets')
    .select(ASSET_COLS)
    .eq('id', assetId)
    .maybeSingle<PropertyAsset>();
  if (!asset) notFound();
  const [{ data: events }, { data: leases }, { data: lines }, { data: counted }] =
    await Promise.all([
      supabase
        .from('property_events')
        .select('*')
        .eq('asset_id', assetId)
        .order('happened_on', { ascending: false })
        .order('created_at', { ascending: false })
        .returns<PropertyEvent[]>(),
      supabase
        .from('property_leases')
        .select('*')
        .eq('asset_id', assetId)
        .is('cancelled_at', null)
        .order('starts_on', { ascending: false })
        .returns<PropertyLease[]>(),
      supabase
        .from('property_accrual_lines')
        .select(
          'period_from, period_to, months, amount, accrual:property_accruals!inner(cancelled_at)',
        )
        .eq('asset_id', assetId)
        .is('accrual.cancelled_at', null)
        .order('period_to', { ascending: false })
        .returns<AccrualLine[]>(),
      // Photos taken in the count it came from (read only).
      asset.source_check
        ? supabase
            .from('stocktake_media')
            .select('path')
            .eq('asset_check_id', asset.source_check)
            .eq('kind', 'photo')
            .order('created_at')
            .limit(12)
        : Promise.resolve({ data: [] as { path: string }[] }),
    ]);
  // The count's photos first: a photo added later does not change their numbers.
  const paths = [...(counted ?? []).map((m) => m.path as string), ...asset.photos];
  const { data: signed } = paths.length
    ? await supabase.storage.from('stocktake-media').createSignedUrls(paths, 60 * 60)
    : { data: [] };
  return (
    <CardView
      asset={asset}
      photos={(signed ?? []).flatMap((s) =>
        s.signedUrl && s.path
          ? [
              {
                url: s.signedUrl,
                path: s.path,
                off: asset.photos_off.includes(s.path),
                name: photoName(asset.inv_no, paths.indexOf(s.path) + 1),
              },
            ]
          : [],
      )}
      events={events ?? []}
      leases={leases ?? []}
      lines={lines ?? []}
      company={company.id}
      today={todayTbilisi()}
    />
  );
}
