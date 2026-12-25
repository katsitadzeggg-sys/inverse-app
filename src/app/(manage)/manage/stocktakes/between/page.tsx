import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FEATURES } from '@/lib/features';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { stockActData } from '@/lib/stock-act';
import { betweenWarehouses } from '@/lib/between-warehouses';
import BetweenGrid from './between-grid';

export const metadata = { title: 'ფილიალებს შორის' };
export const maxDuration = 60;

/**
 * What one warehouse has too much of and another is short of (Giorgi, 25.12),
 * by the acts' own figures, and a button that makes a re-check of just these
 * products in each of those warehouses. RLS: own company only.
 */
export default async function BetweenPage() {
  if (!FEATURES.betweenWarehouses) notFound();
  await requireSession();
  const supabase = await createClient();
  const { data } = await supabase
    .from('stocktakes')
    .select('id, number, branch, client_name, name, cycle_id')
    .eq('kind', 'stock')
    .eq('status', 'open')
    .is('archived_at', null)
    .is('form_kind', null)
    .not('cycle_id', 'is', null)
    .order('created_at', { ascending: false })
    .returns<
      {
        id: string;
        number: string;
        branch: string | null;
        client_name: string | null;
        name: string;
        cycle_id: string;
      }[]
    >();
  // One per warehouse: the newest ordinary count of its cycle.
  const sts = [...new Map((data ?? []).reverse().map((s) => [s.cycle_id, s])).values()];
  const acts = await Promise.all(
    sts.map(async (s) => ({
      id: s.id,
      name: s.branch ?? s.client_name ?? s.name,
      lines: (await stockActData(supabase, s.id, { marks: false })).lines
        .filter((l) => l.productId && l.diff)
        .map((l) => ({
          productId: l.productId!,
          name: l.name,
          code: l.barcode || l.sku,
          diff: l.diff,
          cost: l.cost,
        })),
    })),
  );
  const rows = betweenWarehouses(acts);
  const warehouses = acts
    .filter((a) => rows.some((r) => r.diffs[a.id]))
    .map(({ id, name }) => ({ id, name }));

  return (
    <div className="grid gap-3 rounded-2xl bg-paper-sunk p-5">
      <h1 className="text-lg font-semibold">ფილიალებს შორის: ერთგან მეტია, მეორეგან აკლია</h1>
      {rows.length === 0 ? (
        <>
          <p className="text-ink-soft">ასეთი პროდუქტი ამ ეტაპზე არ არის.</p>
          <Link
            href="/manage/stocktakes?kind=stock"
            className="w-fit rounded-control border border-rule-strong px-3 py-1.5 text-sm font-medium"
          >
            ← დაბრუნება
          </Link>
        </>
      ) : (
        <BetweenGrid rows={rows} warehouses={warehouses} />
      )}
    </div>
  );
}
