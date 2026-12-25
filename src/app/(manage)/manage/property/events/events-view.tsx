'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import DataGrid from '@/components/data-grid';
import { dmy, eventLabel, lari } from '@/lib/property';
import type { PropertyEvent } from '../load';

export type EventRow = PropertyEvent & { asset: { inv_no: string; name: string } | null };

/** Every economic event of every asset; a cancelled one stays, marked. New ones are added on the asset's card. */
export default function EventsView({ rows }: { rows: EventRow[] }) {
  const columns = useMemo<ColDef<EventRow>[]>(
    () => [
      {
        headerName: 'თარიღი',
        field: 'happened_on',
        width: 120,
        sort: 'desc',
        valueFormatter: (p) => dmy(p.value),
      },
      {
        headerName: 'მოძრაობა',
        width: 120,
        valueGetter: (p) => (p.data?.direction === 'in' ? 'მიღება' : 'გასვლა'),
      },
      {
        headerName: 'ეკონომიკური მოვლენა',
        width: 300,
        valueGetter: (p) => (p.data ? eventLabel(p.data.direction, p.data.kind) : ''),
      },
      {
        headerName: 'საინვენტარო №',
        width: 150,
        valueGetter: (p) => p.data?.asset?.inv_no,
        cellRenderer: (p: ICellRendererParams<EventRow>) =>
          p.data ? (
            <Link
              href={`/manage/property/${p.data.asset_id}`}
              className="font-semibold text-[#155c39] hover:underline"
            >
              {p.value}
            </Link>
          ) : null,
      },
      { headerName: 'აქტივი', flex: 1, minWidth: 200, valueGetter: (p) => p.data?.asset?.name },
      {
        headerName: 'თანხა',
        field: 'amount',
        width: 140,
        type: 'rightAligned',
        filter: 'agNumberColumnFilter',
        valueFormatter: (p) => lari(p.value),
      },
      { headerName: 'დოკუმენტი', field: 'document_no', width: 140 },
      {
        headerName: 'სტატუსი',
        width: 120,
        valueGetter: (p) => (p.data?.cancelled_at ? 'გაუქმებული' : 'მოქმედი'),
      },
    ],
    [],
  );
  return (
    <DataGrid
      rows={rows}
      columns={columns}
      rowId={(r) => r.id}
      rowClass={(p) => (p.data?.cancelled_at ? 'line-through opacity-60' : undefined)}
      height="calc(100dvh - 14rem)"
      fileName="modzraoba"
    />
  );
}
