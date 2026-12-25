'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import DataGrid from '@/components/data-grid';
import { dmy, LEASE_STATE, lari, leaseState, rentDue } from '@/lib/property';
import type { PropertyLease } from '../load';

export type LeaseRow = PropertyLease & { asset: { inv_no: string; name: string } | null };

/** Leased assets: the app itself adds up the rent due and marks what is ending or overdue. */
export default function LeasesView({ rows, today }: { rows: LeaseRow[]; today: string }) {
  const live = rows.filter((r) => ['active', 'ending', 'expired'].includes(leaseState(r, today)));
  const count = (s: string) => rows.filter((r) => leaseState(r, today) === s).length;
  const columns = useMemo<ColDef<LeaseRow>[]>(
    () => [
      {
        headerName: 'აქტივი',
        flex: 1,
        minWidth: 220,
        valueGetter: (p) => (p.data?.asset ? `${p.data.asset.inv_no} · ${p.data.asset.name}` : ''),
        cellRenderer: (p: ICellRendererParams<LeaseRow>) =>
          p.data ? (
            <Link
              href={`/manage/property/${p.data.asset_id}`}
              className="font-semibold text-[#155c39] hover:underline"
            >
              {p.value}
            </Link>
          ) : null,
      },
      { headerName: 'მოიჯარე', field: 'lessee', width: 200 },
      { headerName: 'ხელშეკრულება', field: 'contract_no', width: 140 },
      {
        headerName: 'დაწყება',
        field: 'starts_on',
        width: 120,
        valueFormatter: (p) => dmy(p.value),
      },
      {
        headerName: 'დასრულება',
        field: 'ends_on',
        width: 120,
        valueFormatter: (p) => dmy(p.value),
      },
      {
        headerName: 'ქირა თვეში',
        field: 'monthly_rent',
        width: 130,
        type: 'rightAligned',
        filter: 'agNumberColumnFilter',
        valueFormatter: (p) => lari(p.value),
      },
      {
        headerName: 'დარიცხულია დღემდე',
        width: 160,
        type: 'rightAligned',
        filter: 'agNumberColumnFilter',
        valueGetter: (p) => (p.data ? rentDue(p.data, today) : null),
        valueFormatter: (p) => lari(p.value),
      },
      {
        headerName: 'სტატუსი',
        width: 230,
        valueGetter: (p) => (p.data ? LEASE_STATE[leaseState(p.data, today)] : ''),
        cellClass: (p) =>
          p.data && ['expired', 'ending'].includes(leaseState(p.data, today))
            ? 'text-mismatch font-semibold'
            : '',
      },
    ],
    [today],
  );
  return (
    <>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <p>
          გაცემულია: <b>{live.length}</b>
        </p>
        <p>
          ქირა თვეში:{' '}
          <b className="tabular-nums">{lari(live.reduce((s, r) => s + r.monthly_rent, 0))}</b>
        </p>
        {count('ending') > 0 && (
          <p className="text-mismatch">
            30 დღეში მთავრდება: <b>{count('ending')}</b>
          </p>
        )}
        {count('expired') > 0 && (
          <p className="text-mismatch">
            ვადაგასული: <b>{count('expired')}</b>
          </p>
        )}
      </div>
      <DataGrid
        rows={rows}
        columns={columns}
        rowId={(r) => r.id}
        height="calc(100dvh - 16rem)"
        fileName="ijara"
      />
    </>
  );
}
