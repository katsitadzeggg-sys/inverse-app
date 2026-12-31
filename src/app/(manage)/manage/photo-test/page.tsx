import { notFound } from 'next/navigation';
import { hasPhotoTest } from '@/lib/features';
import { countableUnit } from '@/lib/photo-advice';
import { pickLines } from '@/lib/photo-test';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import PhotoTest from './photo-test';

export const metadata = { title: 'ფოტოთი დათვლის ტესტი' };

type Row = {
  id: string;
  product_id: string;
  quantity: number;
  photo_path: string;
  products: { name: string; unit: string | null } | null;
};

/** Lines of the missed and re-check forms that have a photo and a counted quantity. */
export default async function PhotoTestPage() {
  const { profile, company } = await requireSession();
  if ((profile.role !== 'owner' && profile.role !== 'admin') || !hasPhotoTest(company.id))
    notFound();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('stocktake_entries')
    .select(
      'id, product_id, quantity, photo_path, products (name, unit), stocktakes!inner (form_kind)',
    )
    .eq('company_id', company.id)
    .in('stocktakes.form_kind', ['missed', 'review'])
    .not('photo_path', 'is', null)
    .not('product_id', 'is', null)
    .gte('quantity', 2)
    .lte('quantity', 40)
    .order('id')
    .limit(600)
    .returns<Row[]>();
  if (error) throw new Error(`Photo test lines did not load: ${error.message}`);
  const lines = pickLines(
    (data ?? []).filter(
      (r) => r.photo_path.startsWith(`${company.id}/`) && countableUnit(r.products?.unit),
    ),
  );
  const { data: urls } = lines.length
    ? await supabase.storage.from('stocktake-media').createSignedUrls(
        lines.map((l) => l.photo_path),
        60 * 60,
      )
    : { data: [] };
  const urlOf = new Map((urls ?? []).map((u) => [u.path, u.signedUrl]));
  return (
    <PhotoTest
      lines={lines.map((l) => ({
        id: l.id,
        name: l.products?.name ?? '',
        qty: Number(l.quantity),
        url: urlOf.get(l.photo_path) ?? null,
      }))}
    />
  );
}
