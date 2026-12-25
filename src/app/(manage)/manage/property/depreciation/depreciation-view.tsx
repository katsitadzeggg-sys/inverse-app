'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import DataGrid from '@/components/data-grid';
import { Button, inputClass } from '@/components/ui';
import { categoryOf, dmy, lari } from '@/lib/property';
import { accrue, cancelAccrual } from '../actions';
import { Result, Sure, useRun } from '../bits';

export type DepRow = {
  asset_id: string;
  inv_no: string;
  name: string;
  category: string;
  value: number;
  period_from: string;
  period_to: string;
  months: number;
  amount: number;
};
export type Accrual = { id: string; period_to: string; total: number; assets: number };

/** What would be accrued up to a day, line by line, then posted; the latest posting can be cancelled. */
export default function DepreciationView({
  to,
  preview,
  accruals,
  lacking,
}: {
  to: string;
  preview: DepRow[];
  accruals: Accrual[];
  lacking: number;
}) {
  const { state, pending, run } = useRun();
  const total = preview.reduce((s, r) => s + r.amount, 0);
  const columns = useMemo<ColDef<DepRow>[]>(
    () => [
      {
        headerName: 'საინვენტარო №',
        field: 'inv_no',
        width: 150,
        cellRenderer: (p: ICellRendererParams<DepRow>) =>
          p.data?.asset_id ? (
            <Link
              href={`/manage/property/${p.data.asset_id}`}
              className="font-semibold text-[#155c39] hover:underline"
            >
              {p.value}
            </Link>
          ) : (
            <b>{p.value}</b>
          ),
      },
      { headerName: 'აქტივი', field: 'name', flex: 1, minWidth: 200 },
      {
        headerName: 'სახე',
        width: 220,
        valueGetter: (p) => (p.data?.category ? categoryOf(p.data.category).label : ''),
      },
      {
        headerName: 'ღირებულება',
        field: 'value',
        width: 140,
        type: 'rightAligned',
        valueFormatter: (p) => lari(p.value),
      },
      {
        headerName: 'პერიოდი',
        width: 190,
        valueGetter: (p) =>
          p.data?.period_from ? `${dmy(p.data.period_from)} – ${dmy(p.data.period_to)}` : '',
      },
      { headerName: 'თვე', field: 'months', width: 80, type: 'rightAligned' },
      {
        headerName: 'ცვეთა',
        field: 'amount',
        width: 140,
        type: 'rightAligned',
        valueFormatter: (p) => lari(p.value),
      },
    ],
    [],
  );
  return (
    <div className="grid gap-4 2xl:grid-cols-[1fr_20rem]">
      <div className="grid min-w-0 content-start gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <form className="flex items-end gap-2">
            <label className="grid gap-1 text-sm">
              დარიცხვა ამ დღემდე
              <input type="date" name="to" defaultValue={to} key={to} className={inputClass} />
            </label>
            <Button type="submit" variant="secondary">
              ნახვა
            </Button>
          </form>
          <Button
            type="button"
            disabled={pending || !preview.length}
            onClick={() => run(() => accrue(to))}
          >
            {pending ? '…' : `დარიცხვა: ${lari(total)}`}
          </Button>
        </div>
        <Result state={state} />
        {lacking > 0 && (
          <p className="text-sm text-mismatch">
            {lacking} აქტივს ღირებულება, ვადა ან თარიღი აკლია, ამიტომ აქ არ არის. ნახე რეესტრში
            სვეტი „აკლია“.
          </p>
        )}
        <DataGrid
          rows={preview}
          columns={columns}
          rowId={(r) => r.asset_id}
          height="calc(100dvh - 20rem)"
          fileName={`cveta-${to}`}
          totals={preview.length ? [{ inv_no: 'სულ', amount: total }] : undefined}
        />
        <p className="text-xs text-ink-faint">
          წრფივი მეთოდი, თვეების მიხედვით (ფინანსთა მინისტრის ბრძანება №289, 02.12.2020). ნახევარი
          თვე და მეტი სრულ თვედ ითვლება.
        </p>
      </div>
      <div className="grid content-start gap-2 sm:max-w-md">
        <p className="font-semibold">დარიცხვები</p>
        {!accruals.length && <p className="text-sm text-ink-faint">ჯერ არ არის.</p>}
        {accruals.map((a, i) => (
          <div key={a.id} className="rounded-xl border border-rule p-3 text-sm">
            <p className="flex justify-between gap-2">
              <span>{dmy(a.period_to)}-მდე</span>
              <b className="tabular-nums">{lari(a.total)}</b>
            </p>
            <p className="flex items-center justify-between gap-2 text-ink-soft">
              {a.assets} აქტივი
              {i === 0 && (
                <Sure
                  label="გაუქმება"
                  ask="ნამდვილად?"
                  pending={pending}
                  onYes={() => run(() => cancelAccrual(a.id))}
                />
              )}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
