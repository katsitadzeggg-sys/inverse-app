import { missingForDepreciation, todayTbilisi } from '@/lib/property';
import { allRows, propertySession } from '../load';
import DepreciationView, { type Accrual, type DepRow } from './depreciation-view';

type Line = {
  asset_id: string;
  period_from: string;
  period_to: string;
  months: number;
  amount: number;
};

export default async function DepreciationPage({
  searchParams,
}: PageProps<'/manage/property/depreciation'>) {
  const { supabase } = await propertySession();
  const sp = await searchParams;
  const asked = typeof sp.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : null;
  const to = asked && !Number.isNaN(Date.parse(asked)) ? asked : todayTbilisi();
  const [lines, assets, { data: accruals }] = await Promise.all([
    allRows<Line>((a, b) =>
      supabase.rpc('property_accrual_preview', { p_to: to }).order('asset_id').range(a, b),
    ),
    allRows<{
      id: string;
      inv_no: string;
      name: string;
      category: string;
      value: number | null;
      life_months: number | null;
      start_on: string | null;
      depreciable: boolean;
      out_on: string | null;
    }>((a, b) =>
      supabase
        .from('property_assets')
        .select('id, inv_no, name, category, value, life_months, start_on, depreciable, out_on')
        .order('id')
        .range(a, b),
    ),
    supabase
      .from('property_accruals')
      .select('id, period_to, total, assets')
      .is('cancelled_at', null)
      .order('period_to', { ascending: false })
      .limit(60)
      .returns<Accrual[]>(),
  ]);
  const by = new Map(assets.map((a) => [a.id, a]));
  const preview: DepRow[] = lines.flatMap((l) => {
    const a = by.get(l.asset_id);
    return a
      ? [
          {
            ...l,
            amount: Number(l.amount),
            inv_no: a.inv_no,
            name: a.name,
            category: a.category,
            value: a.value ?? 0,
          },
        ]
      : [];
  });
  return (
    <DepreciationView
      to={to}
      preview={preview}
      accruals={accruals ?? []}
      lacking={assets.filter((a) => !a.out_on && missingForDepreciation(a)).length}
    />
  );
}
