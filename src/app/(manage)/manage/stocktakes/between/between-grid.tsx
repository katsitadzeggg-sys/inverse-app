'use client';

import Link from 'next/link';
import { useMemo, useState, useTransition } from 'react';
import type { ColDef } from 'ag-grid-community';
import DataGrid from '@/components/data-grid';
import type { BetweenRow } from '@/lib/between-warehouses';
import { openSharedReview } from '../actions';

const signed = (v: number | null | undefined) =>
  !v
    ? '—'
    : `${v > 0 ? '+' : '−'}${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 3, useGrouping: false })}`;
const money = (v: number) =>
  v ? v.toLocaleString('ka-GE', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : '';

export default function BetweenGrid({
  rows,
  warehouses,
}: {
  rows: BetweenRow[];
  warehouses: { id: string; name: string }[];
}) {
  const [find, setFind] = useState('');
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const columns = useMemo<ColDef<BetweenRow>[]>(() => {
    const num: ColDef<BetweenRow> = {
      type: 'numericColumn',
      filter: 'agNumberColumnFilter',
      flex: 0.8,
      minWidth: 100,
    };
    return [
      { headerName: 'ნომენკლატურა', field: 'name', flex: 3, minWidth: 220 },
      { headerName: 'ბარკოდი', field: 'code', flex: 1.2, minWidth: 120 },
      ...warehouses.map((w): ColDef<BetweenRow> => ({
        ...num,
        minWidth: 160,
        colId: w.id,
        headerName: w.name,
        valueGetter: (p) => p.data?.diffs?.[w.id] ?? null,
        valueFormatter: (p) => (p.node?.rowPinned ? '' : signed(p.value)),
        cellClassRules: {
          'text-[#d64545] font-semibold': (p) => p.value < 0,
          'text-[#2563eb] font-semibold': (p) => p.value > 0,
        },
      })),
      { ...num, headerName: 'ერთმანეთს ფარავს', field: 'covered', minWidth: 190 },
      { ...num, headerName: 'ფასი', field: 'price', valueFormatter: (p) => money(p.value) },
      {
        ...num,
        headerName: 'თანხა ₾',
        field: 'sum',
        minWidth: 120,
        valueFormatter: (p) => money(p.value),
      },
    ];
  }, [warehouses]);
  const totals = useMemo(
    () => [
      {
        name: `სულ · ${rows.length} პოზიცია`,
        sum: rows.reduce((a, r) => a + r.sum, 0),
      } as Partial<BetweenRow>,
    ],
    [rows],
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/manage/stocktakes?kind=stock"
          className="rounded-control border border-rule-strong px-3 py-1.5 text-sm font-medium"
        >
          ← დაბრუნება
        </Link>
        <input
          value={find}
          onChange={(e) => setFind(e.target.value)}
          placeholder="ძებნა ცხრილში…"
          aria-label="ძებნა ცხრილში"
          className="min-w-40 flex-1 rounded-full border border-rule bg-paper px-4 py-2 text-sm focus:border-accent focus:outline-none sm:max-w-xs"
        />
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {err && <span className="text-xs text-[#d64545]">{err}</span>}
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (
                !confirm(
                  `შეიქმნება გადასამოწმებელი ფორმა (${rows.length} პოზიცია) თითოეულ საწყობში: ${warehouses.map((w) => w.name).join(', ')}. გავაგრძელო?`,
                )
              )
                return;
              start(async () => {
                const r = await openSharedReview(
                  warehouses.map((w) => w.id),
                  rows.map((x) => x.id),
                );
                if (r?.error) setErr(r.error);
              });
            }}
            className="rounded-full bg-[#1f7a4d] px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {pending ? 'იქმნება…' : '🔎 გადასამოწმებელი ყველა ამ საწყობში'}
          </button>
        </span>
      </div>
      <DataGrid
        rows={rows}
        columns={columns}
        totals={totals}
        rowId={(r) => r.id}
        bare
        quickFilter={find}
        height={Math.min(680, 150 + rows.length * 40)}
      />
    </>
  );
}
