import { inTurns, poolStats } from '@/lib/pool-stats';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import type { Stocktake } from '@/types/database';
import StocktakesGrid, { type StRow } from './stocktakes-grid';
import AddDrawer from '@/components/add-drawer';
import NewStocktakeForm from '../new-stocktake-form';
import { cycleCode, cycleName } from '@/lib/cycles';
import { cycleLabel } from '@/lib/cycles';

const KINDS = [
  { kind: 'all', label: 'ყველა' },
  { kind: 'stock', label: '📦 მარაგები' },
  { kind: 'expiry', label: '⏳ ვადიანი' },
  { kind: 'assets', label: '🏷 ძირ. საშუალებები' },
];

/** Every stocktake — stock, expiry, fixed assets — on one page, with a filter and "+ new". */
export default async function StocktakesView({
  searchParams,
  archived,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  /** The archive tab: archived stocktakes, no "+". */
  archived: boolean;
}) {
  const { company } = await requireSession();
  const sp = await searchParams;
  // The top bar's search: number, client, branch or name, across every kind.
  const q =
    typeof sp.q === 'string'
      ? sp.q
          .trim()
          .replace(/[,()%*]/g, ' ')
          .trim()
      : '';
  const kind =
    typeof sp.kind === 'string' && ['stock', 'expiry', 'assets', 'all'].includes(sp.kind)
      ? sp.kind
      : q
        ? 'all'
        : 'stock';
  const base_ = archived ? '/manage/archive' : '/manage/stocktakes';
  const supabase = await createClient();
  const all = supabase.from('stocktakes').select('*');
  const kinded = kind === 'all' ? all : all.eq('kind', kind);
  const base = q
    ? kinded.or(
        ['number', 'client_name', 'branch', 'name'].map((c) => `${c}.ilike.%${q}%`).join(','),
      )
    : kinded;
  const { data } = await (
    archived ? base.not('archived_at', 'is', null) : base.is('archived_at', null)
  )
    .order('created_at', { ascending: false })
    .limit(100)
    .returns<Stocktake[]>();
  const list = data ?? [];
  type Stats = {
    stocktake_id: string;
    shelves: number;
    shelves_done: number;
    skus: number;
    counted_qty: number;
    plus_nocost: number;
    left_qty: number;
    left_sum: number;
    left_shelves: number;
    left_skus: number;
    plus_qty: number;
    plus_sum: number;
    minus_qty: number;
    minus_sum: number;
  };
  const { data: statRows } = list.length
    ? await supabase.rpc('stocktake_stats4', { p_ids: list.map((s) => s.id) })
    : { data: [] };
  const stats = new Map(((statRows ?? []) as Stats[]).map((r) => [r.stocktake_id, r]));
  const { data: sites } = await supabase
    .from('sites')
    .select('id, name, address, lat, lng')
    .order('name')
    .returns<
      { id: string; name: string; address: string | null; lat: number | null; lng: number | null }[]
    >();
  // Each stocktake's cycle (name and code), and every warehouse's open cycle for the form.
  const cycleIds = [...new Set(list.map((s) => s.cycle_id).filter((x): x is string => !!x))];
  const [{ data: cycles }, { data: openCycleRows }] = await Promise.all([
    cycleIds.length
      ? supabase
          .from('count_cycles')
          .select('id, started_at, closed_at, name, code')
          .in('id', cycleIds)
      : Promise.resolve({ data: [] as never[] }),
    supabase.from('count_cycles').select('warehouse, name, code, started_at').is('closed_at', null),
  ]);
  const cycleOf = new Map((cycles ?? []).map((c) => [c.id as string, c]));
  const openCycles = Object.fromEntries(
    (openCycleRows ?? []).map((c) => [
      c.warehouse as string,
      `${cycleName(c, company.cycle_period)} · ${cycleCode(c.code)}`,
    ]),
  );
  // Photo check per stocktake: products checked, matched, mean probability.
  const { data: aiSum } = list.length
    ? await supabase.rpc('stocktake_ai_summary', { p_ids: list.map((s) => s.id) })
    : { data: [] };
  const aiOf = new Map(
    (
      (aiSum ?? []) as {
        stocktake_id: string;
        checked: number;
        matched: number;
        confidence: number;
      }[]
    ).map((a) => [
      a.stocktake_id,
      { checked: a.checked, matched: a.matched, pct: Math.round(Number(a.confidence) * 100) },
    ]),
  );
  // Fixed assets: register lines and what was written (few stocktakes, counted one by one).
  const assetFigures = new Map<string, { reg: number; written: number; surplus: number }>();
  await Promise.all(
    list
      .filter((s) => s.kind === 'assets')
      .map(async (s) => {
        const [{ count: reg }, { count: written }, { count: surplus }] = await Promise.all([
          supabase
            .from('asset_register')
            .select('id', { count: 'exact', head: true })
            .eq('stocktake_id', s.id),
          supabase
            .from('asset_checks')
            .select('id', { count: 'exact', head: true })
            .eq('stocktake_id', s.id)
            .not('register_id', 'is', null),
          supabase
            .from('asset_checks')
            .select('id', { count: 'exact', head: true })
            .eq('stocktake_id', s.id)
            .is('register_id', null),
        ]);
        assetFigures.set(s.id, { reg: reg ?? 0, written: written ?? 0, surplus: surplus ?? 0 });
      }),
  );
  const rows: StRow[] = list.map((s) => {
    const t = stats.get(s.id);
    const cy = s.cycle_id ? cycleOf.get(s.cycle_id) : undefined;
    return {
      id: s.id,
      kind: s.kind,
      number: s.number,
      opened: s.created_at,
      closed: s.closed_at,
      warehouse: s.branch || s.client_name || s.name,
      shelves: t?.shelves ?? 0,
      shelvesDone: t?.shelves_done ?? 0,
      skus: t?.skus ?? 0,
      counted: Number(t?.counted_qty ?? 0),
      plusQty: Number(t?.plus_qty ?? 0),
      plusSum: Number(t?.plus_sum ?? 0),
      plusNocost: t?.plus_nocost ?? 0,
      minusQty: Number(t?.minus_qty ?? 0),
      minusSum: Number(t?.minus_sum ?? 0),
      diffSum: Number(t?.plus_sum ?? 0) - Number(t?.minus_sum ?? 0),
      status: s.status === 'open' ? 'open' : 'closed',
      formKind: s.form_kind,
      ai: aiOf.get(s.id),
      assets: assetFigures.get(s.id),
      cycle: cy ? cycleName(cy, company.cycle_period) : undefined,
      cycleCode: cy ? cycleCode(cy.code) : undefined,
    };
  });
  // On top, two pinned rows per warehouse:
  // "გამორჩენილი" (violet) — in the balance, counted in none of its stocktakes;
  // "გადასამოწმებელი" (amber) — counted, but the total over all of them differs.
  const blank: StRow = {
    id: '',
    kind: '',
    number: '',
    opened: '',
    closed: null,
    warehouse: '',
    shelves: 0,
    shelvesDone: 0,
    skus: 0,
    counted: 0,
    plusQty: 0,
    plusSum: 0,
    plusNocost: 0,
    minusQty: 0,
    minusSum: 0,
    diffSum: 0,
    status: 'open',
  };
  // The stocktakes of one warehouse are one count: book once, counts summed.
  type Pool = {
    missed_skus: number;
    missed_qty: number;
    missed_sum: number;
    review_skus: number;
    plus_qty: number;
    plus_sum: number;
    minus_qty: number;
    minus_sum: number;
    zeroed_skus: number;
    moved_skus: number;
  };
  const wh = (s: Stocktake) => s.branch || s.client_name || s.name;
  // Only the current (open) cycle of a warehouse is one count: a closed
  // quarter's stocktakes never mix into the new one's missed / to re-check.
  const groups = new Map<string, { name: string; since?: string; ids: string[] }>();
  // The archive is a plain register: no pinned missed / re-check rows (they
  // filled the table so it would not scroll, and search could not hide them).
  for (const s of archived ? [] : list) {
    if (s.kind === 'assets') continue;
    const c = s.cycle_id ? cycleOf.get(s.cycle_id) : undefined;
    if (c?.closed_at) continue;
    const key = s.cycle_id ?? wh(s);
    const g = groups.get(key) ?? {
      name: wh(s),
      since: c ? cycleName(c, company.cycle_period) : undefined,
      ids: [] as string[],
    };
    g.ids.push(s.id);
    groups.set(key, g);
  }
  const pools = await inTurns([...groups.values()], 2, async ({ name, since, ids }) => ({
    name,
    since,
    ids,
    p: await poolStats<Pool>(() => supabase.rpc('stocktake_pool_stats', { p_ids: ids })),
  }));
  const pinned: StRow[] = [];
  for (const { name, since, ids, p } of pools) {
    if (!p) continue;
    const label = `${name}${since ? ` · ${since}` : ''} · ${ids.length} ინვენტარიზაცია`;
    if (Number(p.missed_skus) > 0)
      pinned.push({
        ...blank,
        id: `missed-${name}`,
        warehouse: label,
        left: true,
        ids,
        skus: Number(p.missed_skus),
        counted: Number(p.missed_qty),
        diffSum: Number(p.missed_sum),
      });
    // The re-check row waits until nothing is missed any more: while products
    // are still uncounted, its differences are not final.
    if (Number(p.review_skus) > 0 && Number(p.missed_skus) === 0)
      pinned.push({
        ...blank,
        id: `review-${name}`,
        warehouse: label,
        review: true,
        ids,
        zeroed: Number(p.zeroed_skus),
        moved: Number(p.moved_skus),
        skus: Number(p.review_skus),
        plusQty: Number(p.plus_qty),
        plusSum: Number(p.plus_sum),
        minusQty: Number(p.minus_qty),
        minusSum: Number(p.minus_sum),
        diffSum: Number(p.plus_sum) - Number(p.minus_sum),
      });
  }

  return (
    <div className="grid gap-6 rounded-2xl bg-paper-sunk p-5">
      <section className="grid content-start gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {KINDS.map((t) => (
            <Link
              key={t.kind}
              href={`${base_}?kind=${t.kind}`}
              className={`rounded-control border px-3 py-2 text-sm font-medium ${
                t.kind === kind
                  ? 'border-ink bg-ink text-paper'
                  : 'border-rule-strong hover:bg-ink/5'
              }`}
            >
              {t.label}
            </Link>
          ))}
          {!archived && (
            <div className="ml-auto">
              {/* "+" on the right above the table: a new stocktake, in a drawer. */}
              <AddDrawer title="ახალი ინვენტარიზაცია" label="ახალი" startOpen={sp.add === '1'}>
                <NewStocktakeForm
                  kind={kind === 'all' ? 'stock' : kind}
                  companyName={company.name}
                  sites={sites ?? []}
                  openCycles={openCycles}
                  newCycleName={cycleLabel(new Date().toISOString(), company.cycle_period)}
                />
              </AddDrawer>
            </div>
          )}
        </div>
        {list.length === 0 && <p className="text-ink-soft">ჯერ არცერთი არ არის.</p>}
        {list.length > 0 && (
          <StocktakesGrid rows={rows} left={pinned} assetsOnly={kind === 'assets'} />
        )}
      </section>
    </div>
  );
}
