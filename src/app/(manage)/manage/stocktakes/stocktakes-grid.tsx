'use client';

import { when } from '@/lib/when';
import Link from 'next/link';
import { FEATURES } from '@/lib/features';
import { useMemo } from 'react';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import DataGrid from '@/components/data-grid';

export type StRow = {
  id: string;
  kind: string;
  number: string;
  /** The cycle's name and code ("C4", shown beside the number). */
  cycle?: string;
  cycleCode?: string;
  /** Photo check: products checked, matched, mean match probability (%). */
  ai?: { checked: number; matched: number; pct: number };
  opened: string;
  closed: string | null;
  warehouse: string;
  shelves: number;
  shelvesDone: number;
  skus: number;
  counted: number;
  plusQty: number;
  plusSum: number;
  plusNocost: number;
  minusQty: number;
  minusSum: number;
  diffSum: number;
  status: 'open' | 'closed';
  /** Fixed assets: register lines, assets written (of the register), surplus found. */
  assets?: { reg: number; written: number; surplus: number };
  /** The warehouse's missed / re-check forms, shown inside this row. */
  forms?: {
    id: string;
    number: string;
    kind: string;
    skus: number;
    open: boolean;
    /** Which re-check it is (1, 2 …); null when it is the only one. */
    nth: number | null;
  }[];
  /** All stocktakes of the warehouse's open cycle: opens its missed list. */
  poolIds?: string[];
  /** The warehouse's re-check document, once it is made. */
  reviewId?: string;
  /** 'missed' / 'review': a form made from the pinned rows. */
  formKind?: string | null;
};

const KIND: Record<string, string> = { stock: '📦', expiry: '⏳', assets: '🏷' };
const KIND_NAME: Record<string, string> = {
  stock: 'მარაგები',
  expiry: 'ვადიანი პროდუქცია',
  assets: 'ძირითადი საშუალებები',
};
const n = (v: number) => Number(v).toLocaleString('ka-GE', { maximumFractionDigits: 2 });
const gel = (v: number) => `${Number(v).toLocaleString('ka-GE', { maximumFractionDigits: 0 })} ₾`;
const dayOf = (t: string) => when(t, { day: '2-digit', month: '2-digit', year: '2-digit' });
const hm = (t: string) => when(t, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function Actions({ data }: ICellRendererParams<StRow>) {
  if (!data) return null;
  if (data.kind === 'assets') return null;
  // One button of the four's size: the re-check document, or before it is made
  // the list it is made from; a row with neither, its act.
  if (!FEATURES.rowButtons)
    return (
      <Link
        href={
          data.reviewId
            ? `/manage/${data.reviewId}`
            : data.poolIds
              ? `/manage/stocktakes/pool?kind=review&ids=${data.poolIds.join(',')}`
              : `/manage/${data.id}/act`
        }
        prefetch={false}
        title={
          data.reviewId
            ? 'საბოლოო შედეგი: II დათვლა, სხვაობა, აქტი'
            : 'გადასამოწმებელი ჯერ არ შექმნილა'
        }
        className={`flex h-20 w-full max-w-40 items-center justify-center rounded-lg border-2 border-[#d9780f] text-base font-semibold ${data.reviewId ? 'bg-[#d9780f] text-white hover:bg-[#b45f08]' : 'bg-white text-[#a3480a] hover:bg-[#ffe8cc]'}`}
      >
        საბოლოო
      </Link>
    );
  // Each drawn as a button (Giorgi, 23.12).
  const a =
    'flex h-6 w-full items-center justify-center rounded-md border px-2 text-xs font-semibold leading-none';
  const green = `${a} border-[#1f7a4d] bg-white text-[#155c39] hover:bg-[#e8f3ed]`;
  return (
    <span className="flex w-full max-w-40 flex-col gap-1 whitespace-nowrap">
      <span className="grid grid-cols-2 gap-1">
        <Link href={`/manage/${data.id}/act`} className={green}>
          აქტი
        </Link>
        <a href={`/manage/${data.id}/act/xlsx`} className={green}>
          Excel
        </a>
      </span>
      {/* Two lists of products to go and look for (Giorgi, 24.12). */}
      {data.poolIds && (
        <Link
          href={`/manage/stocktakes/pool?kind=missed&ids=${data.poolIds.join(',')}`}
          prefetch={false}
          title="ნაშთშია, მაგრამ არსად დათვლილა"
          className={`${a} border-[#6d3fd1] bg-white text-[#5b21b6] hover:bg-[#ece5ff]`}
        >
          ⏳ გამორჩენილი
        </Link>
      )}
      {/* The document itself when it is made; before that, the list it is made from. */}
      {(data.reviewId || data.poolIds) && (
        <Link
          href={
            data.reviewId
              ? `/manage/${data.reviewId}`
              : `/manage/stocktakes/pool?kind=review&ids=${data.poolIds?.join(',')}`
          }
          prefetch={false}
          title={
            data.reviewId
              ? 'გადამოწმების დოკუმენტი: II დათვლა, სხვაობა, აქტი'
              : 'დათვლილია, მაგრამ ნაშთს არ ემთხვევა. აქედან შექმნი დოკუმენტს'
          }
          className={`${a} border-[#d9780f] ${data.reviewId ? 'bg-[#d9780f] text-white hover:bg-[#b45f08]' : 'bg-white text-[#a3480a] hover:bg-[#ffe8cc]'}`}
        >
          🔎 გადასამოწმებელი
        </Link>
      )}
    </span>
  );
}

/** Two lines in one cell: the main value, and a smaller one under it. */
function Two({
  top,
  sub,
  className = '',
}: {
  top: React.ReactNode;
  sub?: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={`flex min-w-0 flex-col justify-center leading-tight ${className}`}>
      <span className="truncate">{top}</span>
      {sub != null && sub !== '' && <span className="truncate text-xs text-ink-faint">{sub}</span>}
    </span>
  );
}

/** All stocktakes of the filter in one sortable, filterable table. */
export default function StocktakesGrid({
  rows,
  assetsOnly = false,
}: {
  rows: StRow[];
  /** The fixed-assets tab: rooms and register words, no stock money or AI columns. */
  assetsOnly?: boolean;
}) {
  const columns = useMemo<ColDef<StRow>[]>(
    () => [
      {
        headerName: '',
        field: 'kind',
        width: 36,
        minWidth: 36,
        valueFormatter: (p) => KIND[p.value] ?? '',
        tooltipValueGetter: (p) => KIND_NAME[p.value as string],
        headerTooltip: '📦 მარაგები · ⏳ ვადები · 🏷 ძირ. საშუალებები',
        filter: false,
      },
      {
        // The warehouse first and large, so each row is recognised at a glance;
        // the number, cycle and form badge below it.
        headerName: assetsOnly ? 'ობიექტი / ინვენტარიზაცია' : 'საწყობი / ინვენტარიზაცია',
        field: 'number',
        flex: 1.8,
        minWidth: 225,
        filterValueGetter: (p) =>
          `${p.data?.number ?? ''} ${p.data?.warehouse ?? ''} ${(p.data?.forms ?? []).map((f) => f.number).join(' ')}`,
        getQuickFilterText: (p) =>
          `${p.data?.number ?? ''} ${p.data?.warehouse ?? ''} ${p.data?.cycle ?? ''} ${(p.data?.forms ?? []).map((f) => f.number).join(' ')}`,
        cellRenderer: (p: ICellRendererParams<StRow>) => {
          const d = p.data;
          if (!d) return null;
          return (
            <span className="flex w-full min-w-0 flex-col justify-center leading-tight">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-[15px] font-semibold text-ink">{d.warehouse}</span>
                {d.kind === 'assets' && !assetsOnly && (
                  <span className="shrink-0 rounded-full bg-[#dbe7fb] px-2 py-0.5 text-[11px] font-semibold text-[#1e4f9c]">
                    🏷 ძირ. საშუალებები
                  </span>
                )}
              </span>
              <span className="truncate text-xs text-ink-faint">
                <span className="font-medium text-[#155c39]">{d.number}</span>
                {d.cycleCode && <span> · {d.cycleCode}</span>}
                {d.cycle && <span> · {d.cycle}</span>}
                {d.formKind === 'missed' && (
                  <span className="ml-1 rounded-full bg-[#ece5ff] px-1.5 text-[10px] text-[#5b21b6]">
                    გამორჩენილი
                  </span>
                )}
                {d.formKind === 'review' && (
                  <span className="ml-1 rounded-full bg-[#ffe8cc] px-1.5 text-[10px] text-[#b45309]">
                    გადამოწმება
                  </span>
                )}
              </span>
              {!!d.forms?.length && (
                <span className="mt-1 flex min-w-0 flex-col items-start gap-1">
                  {d.forms.map((f) => (
                    <Link
                      key={f.id}
                      href={`/manage/${f.id}`}
                      className={`max-w-full truncate rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                        f.kind === 'missed'
                          ? 'bg-[#ece5ff] text-[#5b21b6]'
                          : 'bg-[#ffe8cc] text-[#b45309]'
                      }`}
                    >
                      ↳{' '}
                      {f.kind === 'missed'
                        ? '⏳ გამორჩენილი'
                        : `🔎 გადასამოწმებელი${f.nth ? ` ${f.nth}` : ''}`}{' '}
                      {f.number.replace(/^INV-\d{4}-/, '№')} ·{' '}
                      {f.kind === 'missed'
                        ? `${f.skus} ნაპოვნია`
                        : f.open
                          ? 'მიმდინარე'
                          : 'დახურული'}
                    </Link>
                  ))}
                </span>
              )}
            </span>
          );
        },
      },
      {
        headerName: 'გაიხსნა / დაიხურა',
        field: 'opened',
        flex: 1,
        minWidth: 135,
        filter: 'agDateColumnFilter',
        filterParams: {
          comparator: (d: Date, v: string) => {
            const t = new Date(v);
            const a = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
            return a < d.getTime() ? -1 : a > d.getTime() ? 1 : 0;
          },
        },
        cellRenderer: (p: ICellRendererParams<StRow>) => {
          const d = p.data;
          if (!d) return null;
          return (
            <Two
              className="tabular-nums"
              top={`${dayOf(d.opened)} ${hm(d.opened)}`}
              sub={
                d.closed
                  ? `→ ${dayOf(d.closed) === dayOf(d.opened) ? hm(d.closed) : `${dayOf(d.closed)} ${hm(d.closed)}`}`
                  : 'მიმდინარე'
              }
            />
          );
        },
      },
      ...(assetsOnly
        ? ([
            {
              headerName: 'ოთახი',
              field: 'shelvesDone',
              flex: 0.7,
              minWidth: 100,
              type: 'numericColumn',
              filter: 'agNumberColumnFilter',
              cellRenderer: (p: ICellRendererParams<StRow>) =>
                p.data ? (
                  <Two
                    className="items-end tabular-nums"
                    top={`${p.data.shelvesDone} / ${p.data.shelves}`}
                    sub="დასრულდა"
                  />
                ) : null,
            },
            {
              headerName: 'ჩაწერილი / რეესტრში',
              colId: 'written',
              flex: 1,
              minWidth: 140,
              type: 'numericColumn',
              filter: 'agNumberColumnFilter',
              valueGetter: (p) => p.data?.assets?.written ?? 0,
              cellRenderer: (p: ICellRendererParams<StRow>) => {
                const a = p.data?.assets;
                if (!a) return <span className="text-ink-faint">—</span>;
                return (
                  <Two
                    className="items-end tabular-nums"
                    top={`${a.written} / ${a.reg}`}
                    sub={a.reg ? `${Math.round((a.written / a.reg) * 100)}%` : 'რეესტრი არ არის'}
                  />
                );
              },
            },
            {
              headerName: 'დარჩა / მეტობა',
              colId: 'leftover',
              flex: 1,
              minWidth: 130,
              type: 'numericColumn',
              filter: 'agNumberColumnFilter',
              valueGetter: (p) =>
                p.data?.assets ? Math.max(0, p.data.assets.reg - p.data.assets.written) : 0,
              cellRenderer: (p: ICellRendererParams<StRow>) => {
                const d = p.data;
                const a = d?.assets;
                if (!d || !a) return <span className="text-ink-faint">—</span>;
                return (
                  <span className="flex flex-col items-end justify-center leading-tight tabular-nums">
                    <span className="text-[#d64545]">
                      {Math.max(0, a.reg - a.written)} {d.status === 'open' ? 'დარჩა' : 'ვერ მოიძ.'}
                    </span>
                    <span className="text-[#0f766e]">+{a.surplus} მეტობა</span>
                  </span>
                );
              },
            },
            {
              headerName: 'სტატუსი',
              field: 'status',
              flex: 0.7,
              minWidth: 100,
              valueFormatter: (p) => (p.value === 'open' ? 'მიმდინარე' : 'დახურული'),
              cellStyle: (p) => ({
                color: p.value === 'open' ? '#8a5a00' : '#155c39',
                fontWeight: 600,
              }),
            },
          ] as ColDef<StRow>[])
        : ([
            {
              // Shelves · SKU over units counted.
              headerName: 'თარო · SKU / ერთ.',
              field: 'skus',
              flex: 0.9,
              // Wide enough for "185 თარო · 1949 SKU" so it never runs into the next column.
              minWidth: 165,
              type: 'numericColumn',
              filter: 'agNumberColumnFilter',
              cellRenderer: (p: ICellRendererParams<StRow>) => {
                const d = p.data;
                if (!d) return null;
                if (d.kind === 'assets')
                  return (
                    <Two
                      className="items-end tabular-nums"
                      top={`${d.shelves} ოთახი`}
                      sub={`ჩაწერილი ${d.assets?.written ?? 0} / ${d.assets?.reg ?? 0}`}
                    />
                  );
                return (
                  <Two
                    className="items-end tabular-nums"
                    top={`${d.shelves} თარო · ${d.skus} SKU`}
                    sub={`${n(d.counted)} ერთ.`}
                  />
                );
              },
              tooltipValueGetter: (p) =>
                `დასრულებული თარო ${p.data?.shelvesDone ?? 0} / ${p.data?.shelves ?? 0}`,
            },
            {
              // Surplus over shortage, quantity / money.
              headerName: 'მეტობა / დანაკლისი',
              field: 'plusSum',
              flex: 1.1,
              minWidth: 135,
              type: 'numericColumn',
              filter: 'agNumberColumnFilter',
              comparator: (a, b, x, y) => a - b || (x.data?.plusQty ?? 0) - (y.data?.plusQty ?? 0),
              cellRenderer: (p: ICellRendererParams<StRow>) => {
                const d = p.data;
                if (!d || d.kind === 'assets') return <span className="text-ink-faint">—</span>;
                return (
                  <span className="flex flex-col items-end justify-center whitespace-nowrap leading-tight tabular-nums">
                    <span
                      className="text-[#2563eb]"
                      title={
                        d.plusNocost
                          ? `${d.plusNocost} პროდუქტს ფასი არ აქვს — თანხაში არ ითვლება`
                          : undefined
                      }
                    >
                      {d.plusQty
                        ? `+${n(d.plusQty)} / ${gel(d.plusSum)}${d.plusNocost ? ' *' : ''}`
                        : '+0'}
                    </span>
                    <span className="text-[#d64545]">
                      {d.minusQty ? `−${n(d.minusQty)} / ${gel(d.minusSum)}` : '−0'}
                    </span>
                  </span>
                );
              },
            },
            {
              headerName: 'სხვაობა ₾',
              field: 'diffSum',
              flex: 0.8,
              minWidth: 112,
              type: 'numericColumn',
              filter: 'agNumberColumnFilter',
              cellRenderer: (p: ICellRendererParams<StRow>) => {
                const d = p.data;
                if (!d) return null;
                const tone =
                  d.diffSum < 0
                    ? 'text-[#d64545]'
                    : d.diffSum > 0
                      ? 'text-[#2563eb]'
                      : 'text-ink-faint';
                const v = d.plusQty || d.minusQty ? gel(d.diffSum) : '—';
                return (
                  <span className="flex flex-col items-end justify-center leading-tight">
                    <b className={`tabular-nums ${tone}`}>{v}</b>
                    <span
                      className={`text-[11px] ${d.status === 'open' ? 'text-[#8a5a00]' : 'text-[#155c39]'}`}
                    >
                      {d.status === 'open' ? 'მიმდინარე' : 'დახურული'}
                    </span>
                  </span>
                );
              },
            },
            {
              headerName: 'ფოტო %',
              colId: 'ai',
              headerTooltip:
                'ფოტოებით შემოწმება: დამთხვევის საშუალო ალბათობა · ემთხვევა / შემოწმდა',
              flex: 0.6,
              minWidth: 92,
              type: 'numericColumn',
              filter: 'agNumberColumnFilter',
              valueGetter: (p) => p.data?.ai?.pct ?? null,
              cellRenderer: (p: ICellRendererParams<StRow>) => {
                const a = p.data?.ai;
                if (!a) return <span className="text-ink-faint">—</span>;
                return (
                  <Two
                    className={`items-end font-semibold ${a.matched === a.checked ? 'text-match' : 'text-review'}`}
                    top={`${a.pct}%`}
                    sub={`${a.matched}/${a.checked}`}
                  />
                );
              },
            },
          ] as ColDef<StRow>[])),
      {
        headerName: '',
        colId: 'actions',
        flex: 0.8,
        minWidth: 170,
        sortable: false,
        filter: false,
        cellRenderer: Actions,
      },
    ],
    [assetsOnly],
  );
  return (
    <DataGrid
      rows={rows}
      columns={columns}
      rowId={(r) => r.id}
      fileName="inventarizaciebi"
      height={Math.min(860, 140 + rows.length * 118)}
      // Room for three forms under the warehouse; one more line for each above that.
      rowHeight={118 + 23 * Math.max(0, ...rows.map((r) => (r.forms?.length ?? 0) - 3))}
      // Each warehouse is a card of its own, with a gap between (globals.css).
      rowClass={(p) =>
        `row-card${p.data?.status === 'closed' ? ' row-card-closed' : ''}${p.data?.kind === 'assets' ? ' row-card-assets' : ''}`
      }
      rowHref={(r) => (r.id ? `/manage/${r.id}` : null)}
    />
  );
}
