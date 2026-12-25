import { createClient } from '@/lib/supabase/server';
import { readAll } from '@/lib/read-all';
import { unitWord } from '@/lib/stock-act';

type Line = {
  product_id: string | null;
  unknown_label: string | null;
  quantity: number;
  products: { name: string; barcode: string | null; sku: string; unit: string | null } | null;
};

/** What another counter wrote on this shelf, to look at only. No balance is shown. */
export default async function CountedLines({ id, loc }: { id: string; loc: string }) {
  const supabase = await createClient();
  const lines = await readAll<Line>((a, b) =>
    supabase
      .from('stocktake_entries')
      .select('product_id, unknown_label, quantity, products (name, barcode, sku, unit)')
      .eq('stocktake_id', id)
      .eq('location_id', loc)
      .order('id')
      .range(a, b)
      .returns<Line[]>(),
  );
  const sum = new Map<string, { name: string; code: string; unit: string; qty: number }>();
  for (const l of lines) {
    const key = l.product_id ?? `? ${l.unknown_label ?? ''}`;
    const row = sum.get(key) ?? {
      name: l.products?.name ?? l.unknown_label ?? '?',
      code: l.products?.barcode ?? l.products?.sku ?? '',
      unit: unitWord(l.products?.unit),
      qty: 0,
    };
    row.qty += Number(l.quantity);
    sum.set(key, row);
  }
  const rows = [...sum.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, 'ka'));
  return (
    <section className="grid gap-2 rounded-control border border-rule/70 p-3">
      <p className="font-semibold">დათვლილი: {rows.length} პროდუქტი</p>
      <ul className="grid gap-1">
        {rows.map(([key, r]) => (
          <li
            key={key}
            className="flex items-center justify-between gap-3 border-t border-rule/60 pt-1"
          >
            <span className="min-w-0">
              <span className="block break-words text-sm">{r.name}</span>
              <span className="block text-xs text-ink-faint">{r.code}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums">
              {Math.round(r.qty * 1000) / 1000} {r.unit}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
