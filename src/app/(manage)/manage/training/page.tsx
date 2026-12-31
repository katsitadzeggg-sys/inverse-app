import { notFound } from 'next/navigation';
import { hasPhotoTest } from '@/lib/features';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { orderForTraining } from '@/lib/training-pick';
import TrainingPhotos from './training-photos';

export const metadata = { title: 'ფოტოები გაწვრთნისთვის' };

type Row = {
  id: string;
  path: string;
  locations: { code: string } | null;
  stocktakes: { name: string } | null;
};

/** Whole-shelf photos of the stock counts, ordered for teaching the shelf model. */
export default async function TrainingPage() {
  const { profile, company } = await requireSession();
  if ((profile.role !== 'owner' && profile.role !== 'admin') || !hasPhotoTest(company.id))
    notFound();
  const supabase = await createClient();
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('stocktake_media')
      .select('id, path, locations (code), stocktakes!inner (name, kind)')
      .eq('company_id', company.id)
      .eq('kind', 'photo')
      .eq('stocktakes.kind', 'stock')
      .is('asset_check_id', null)
      .order('id')
      .range(from, from + 999)
      .returns<Row[]>();
    // An error is said, not shown as "0 photos".
    if (error) throw new Error(`Training photos did not load: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const photos = orderForTraining(
    rows
      .filter((r) => !/\/product-[^/]+$/.test(r.path))
      .map((r) => ({
        id: r.id,
        site: (r.stocktakes?.name ?? '').split('·').pop()!.trim(),
        shelf: r.locations?.code ?? '',
      })),
  );
  return <TrainingPhotos photos={photos} />;
}
