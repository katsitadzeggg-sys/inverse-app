import type { SupabaseClient } from '@supabase/supabase-js';
import type { ActData } from './stock-act';
import { when } from './when.ts';

export type ActWork = {
  /** The first and the last counted line, ISO. */
  from: string | null;
  to: string | null;
  shelvesDone: number;
  shelvesOpen: number;
};

/** When the counting went on, and how many shelves were closed. RLS: own company. */
export async function actWork(
  supabase: SupabaseClient,
  id: string,
  forms: { id: string }[],
): Promise<ActWork> {
  const ids = [id, ...forms.map((f) => f.id)];
  const edge = (ascending: boolean) =>
    supabase
      .from('stocktake_entries')
      .select('created_at')
      .in('stocktake_id', ids)
      .order('created_at', { ascending })
      .limit(1)
      .maybeSingle<{ created_at: string }>();
  const zones = (status: 'done' | 'counting') =>
    supabase
      .from('stocktake_zones')
      .select('id', { count: 'exact', head: true })
      .eq('stocktake_id', id)
      .eq('status', status);
  const [a, b, done, open] = await Promise.all([
    edge(true),
    edge(false),
    zones('done'),
    zones('counting'),
  ]);
  return {
    from: a.data?.created_at ?? null,
    to: b.data?.created_at ?? null,
    shelvesDone: done.count ?? 0,
    shelvesOpen: open.count ?? 0,
  };
}

const group = (v: string) => v.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const q = (v: number) => {
  const [i, f] = String(Math.round(v * 1000) / 1000).split('.');
  return group(i!) + (f ? `,${f}` : '');
};
const gel = (v: number) => {
  const [i, f] = Math.abs(v).toFixed(2).split('.');
  return `${v < 0 ? '−' : ''}${group(i!)},${f} ₾`;
};
const day = (t: string) => when(t, { day: '2-digit', month: '2-digit', year: 'numeric' });

/**
 * The act in words (Giorgi, 25.12): from when to when, how many shelves, SKUs
 * and units, what agrees, the surplus and the shortage. One text for the page,
 * the print and the Excel; every figure is the table's own.
 */
export function actSummary(
  d: Pick<ActData, 'lines' | 'totals' | 'hasCost' | 'team' | 'left' | 'final' | 'forms'>,
  w: ActWork,
  now: string | Date = new Date(),
): string[] {
  const { lines, totals: t } = d;
  const counted = lines.filter((l) => l.counted !== 0 || l.shelves.length > 0);
  const plus = lines.filter((l) => l.diff > 0);
  const minus = lines.filter((l) => l.diff < 0);
  const noCost = lines.filter((l) => l.diff !== 0 && l.cost == null).length;
  const out: string[] = [];
  if (w.from && w.to)
    out.push(
      (day(w.from) === day(w.to)
        ? `ინვენტარიზაცია ჩატარდა ${day(w.from)}.`
        : `ინვენტარიზაცია მიმდინარეობდა ${day(w.from)}-დან ${day(w.to)}-მდე.`) +
        (d.team.length ? ` აღწერაში მონაწილეობდნენ: ${d.team.join(', ')}.` : ''),
    );
  const missed = d.forms.reduce((n, f) => n + f.products, 0);
  out.push(
    `აღიწერა ${q(w.shelvesDone)} თარო. დაითვალა ${q(counted.length)} SKU, სულ ${q(t.counted)} ერთეული.` +
      (missed ? ` აქედან ${q(missed)} SKU გამორჩენილების ფორმით.` : ''),
  );
  const again = lines.filter((l) => l.first != null).length;
  if (again) out.push(`გადამოწმდა ${q(again)} SKU: მათზე აღებულია მეორე დათვლის შედეგი.`);
  out.push(
    `სააღრიცხვო ნაშთს დაემთხვა ${q(lines.length - plus.length - minus.length)} SKU. ` +
      `მეტობა: ${q(plus.length)} SKU, ${q(t.plus)} ერთეული${d.hasCost ? `, ${gel(t.plusSum)}` : ''}. ` +
      `დანაკლისი: ${q(minus.length)} SKU, ${q(t.minus)} ერთეული${d.hasCost ? `, ${gel(t.minusSum)}` : ''}.` +
      (d.hasCost ? ` საბოლოო სხვაობა: ${gel(t.plusSum - t.minusSum)}.` : ''),
  );
  if (d.hasCost)
    out.push(
      `ნაშთი აღრიცხვით: ${gel(t.bookSum)}, ფაქტობრივად: ${gel(t.countedSum)}.` +
        (noCost ? ` ${q(noCost)} SKU-ს სხვაობას ფასი არ აქვს და თანხაში არ შედის.` : ''),
    );
  if (!d.final) {
    const left = [
      w.shelvesOpen ? `დაუხურავია ${q(w.shelvesOpen)} თარო` : '',
      d.left.skus ? `დასათვლელია ${q(d.left.skus)} SKU (${q(d.left.qty)} ერთეული)` : '',
    ].filter(Boolean);
    out.push(
      `აღწერა ჯერ არ დახურულა, მონაცემები ${when(now, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}-ის მდგომარეობითაა.` +
        (left.length ? ` ${left.join(', ')}.` : ''),
    );
  }
  return out;
}
