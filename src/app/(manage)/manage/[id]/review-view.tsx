'use client';

import { useMemo, useState } from 'react';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import DataGrid from '@/components/data-grid';
import {
  reviewSums,
  reviewTotals,
  shownShelves,
  type ReviewLine,
  type reviewCounts,
} from '@/lib/review-lines';
import { LinePhoto } from './media-links';

/** Times are written on the server: the browser's own format may differ. */
export type ReviewRow = ReviewLine & {
  when1: string;
  when2: string;
  /** A totals row's amount, and its counts for the columns without numbers. */
  sum?: number;
  counts?: ReturnType<typeof reviewCounts>;
};
type Tab = 'all' | ReviewLine['status'];

const q = (v: number | null | undefined) =>
  v == null
    ? '—'
    : Number(v).toLocaleString('en-US', { maximumFractionDigits: 3, useGrouping: false });
const gel = (v: number) => `${Math.round(v).toLocaleString('ka-GE')} ₾`;

const people = (n: number) => (n ? `${n} მთვლელი` : '');

const STATUS: Record<ReviewLine['status'], [string, string]> = {
  ok: ['✓ დაემთხვა', 'text-[#155c39]'],
  diff: ['⚠ სხვაობა', 'text-[#c53030]'],
  todo: ['⏳ დასათვლელი', 'text-[#8a5a00]'],
};

/** Under the table: what is over, what is short and both together. */
function sumRows(rows: ReviewRow[]): Partial<ReviewRow>[] {
  const s = reviewSums(rows);
  return (
    [
      ['t+', 'მეტობა', s.plus],
      ['t-', 'დანაკლისი', s.minus],
      ['t=', 'ჯამი', s.all],
    ] as const
  ).map(([id, label, { n, ...sums }]) => ({ id, name: `${label}: ${n} პროდუქტი`, ...sums }));
}

/** The re-check document: four figures that filter the table under them. */
export default function ReviewView({ rows, fileName }: { rows: ReviewRow[]; fileName: string }) {
  const [tab, setTab] = useState<Tab>('all');
  const t = useMemo(() => reviewTotals(rows), [rows]);
  const shown = useMemo(
    () => (tab === 'all' ? rows : rows.filter((r) => r.status === tab)),
    [rows, tab],
  );
  const counted = t.ok + t.diff;
  const pct = t.all ? Math.floor((counted / t.all) * 100) : 0;
  const tiles: { key: Tab; label: string; n: number; line: string; tone: string }[] = [
    {
      key: 'all',
      label: '📋 სულ',
      n: t.all,
      line: 'ამ დოკუმენტის პროდუქტი',
      tone: '#3b4c43',
    },
    { key: 'ok', label: '✓ დაემთხვა', n: t.ok, line: 'ნაშთი სწორია', tone: '#1f7a4d' },
    {
      key: 'diff',
      label: '⚠ დადასტურებული სხვაობა',
      n: t.diff,
      line: `+${gel(t.plusSum)} · −${gel(t.minusSum)}`,
      tone: '#d64545',
    },
    {
      key: 'todo',
      label: '⏳ დასათვლელი',
      n: t.todo,
      line: t.todo ? 'ჯერ არ გადათვლილა' : 'ყველაფერი გადათვლილია',
      tone: '#d98a06',
    },
  ];
  const columns = useMemo<ColDef<ReviewRow>[]>(() => {
    const num: ColDef<ReviewRow> = {
      type: 'numericColumn',
      filter: 'agNumberColumnFilter',
      width: 98,
      // A totals row has no figure in every column.
      valueFormatter: (p) => (p.value == null && p.node?.rowPinned ? '' : q(p.value)),
    };
    const tone = {
      'text-[#d64545] font-semibold': (p: { value: number | null }) => (p.value ?? 0) < 0,
      'text-[#2563eb] font-semibold': (p: { value: number | null }) => (p.value ?? 0) > 0,
    };
    return [
      {
        headerName: 'შედეგი',
        field: 'status',
        width: 145,
        valueFormatter: (p) => STATUS[p.value as ReviewLine['status']]?.[0] ?? '',
        filterValueGetter: (p) => (p.data ? STATUS[p.data.status][0] : ''),
        cellRenderer: (p: ICellRendererParams<ReviewRow>) =>
          p.data?.counts ? (
            <span className="tabular-nums">
              {[
                p.data.counts.ok && `✓ ${p.data.counts.ok}`,
                p.data.counts.diff && `⚠ ${p.data.counts.diff}`,
                p.data.counts.todo && `⏳ ${p.data.counts.todo}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          ) : p.data?.status ? (
            <span
              className={`font-semibold ${STATUS[p.data.status][1]}`}
              title={
                p.data.partly
                  ? `ნაწილობრივ: იდო ${p.data.shelves1.join(', ')}, გადათვლილია ${p.data.shelves2.join(', ')}`
                  : undefined
              }
            >
              {p.data.partly ? '⏳ ნაწილობრივ' : STATUS[p.data.status][0]}
            </span>
          ) : null,
      },
      { headerName: 'ნომენკლატურა', field: 'name', flex: 2, minWidth: 200 },
      {
        headerName: 'ბარკოდი',
        colId: 'code',
        width: 140,
        valueGetter: (p) => (p.data?.counts ? `${p.data.counts.codes} კოდი` : p.data?.code),
      },
      { headerName: 'ერთ.', field: 'unit', width: 75 },
      { ...num, headerName: 'ნაშთი', field: 'book' },
      { ...num, headerName: 'I დათვ.', field: 'first' },
      {
        ...num,
        headerName: 'II დათვ.',
        field: 'second',
        cellClass: 'ag-right-aligned-cell font-semibold',
      },
      { ...num, headerName: 'სხვაობა', field: 'diff', cellClassRules: tone },
      {
        ...num,
        headerName: 'თანხა ₾',
        colId: 'sum',
        valueGetter: (p) =>
          p.data?.sum ?? (p.data?.diff != null && p.data.cost ? p.data.diff * p.data.cost : null),
        valueFormatter: (p) => (p.value ? Number(p.value).toFixed(2) : ''),
        cellClassRules: tone,
      },
      {
        headerName: 'თარო',
        colId: 'shelf',
        width: 150,
        valueGetter: (p) =>
          p.data?.counts
            ? `${p.data.counts.shelves} თარო`
            : p.data
              ? shownShelves(p.data).join(', ')
              : '',
      },
      {
        headerName: 'ვინ გადათვალა',
        colId: 'who',
        width: 150,
        valueGetter: (p) =>
          p.data?.counts ? people(p.data.counts.who) : (p.data?.by2 ?? []).join(', '),
      },
      { headerName: 'როდის', field: 'when2', width: 115 },
      {
        headerName: '📷',
        field: 'photo',
        width: 65,
        filter: false,
        sortable: false,
        cellRenderer: (p: ICellRendererParams<ReviewRow>) =>
          p.data?.counts ? (
            <span className="tabular-nums">{p.data.counts.photos}</span>
          ) : p.data?.photo ? (
            <LinePhoto url={p.data.photo} name={p.data.name} />
          ) : null,
      },
      {
        headerName: 'I დათვლა: ვინ, როდის',
        colId: 'who1',
        width: 200,
        valueGetter: (p) =>
          p.data?.counts
            ? people(p.data.counts.who1)
            : [(p.data?.by1 ?? []).join(', '), p.data?.when1].filter(Boolean).join(' · '),
      },
    ];
  }, []);

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((x) => (
          <button
            key={x.key}
            type="button"
            aria-pressed={tab === x.key}
            onClick={() => setTab(x.key)}
            style={{
              borderColor: x.tone,
              boxShadow: tab === x.key ? `inset 0 0 0 2px ${x.tone}` : undefined,
            }}
            className="rounded-xl border-[1.5px] border-l-8 bg-paper-sunk px-4 py-3 text-left hover:bg-ink/5"
          >
            <span className="block text-sm font-semibold">{x.label}</span>
            <span
              className="block text-3xl font-semibold tabular-nums leading-tight"
              style={{ color: x.tone }}
            >
              {x.n}
            </span>
            <span className="block text-xs text-ink-soft">{x.line}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3 text-sm font-semibold">
        <span className="h-3 flex-1 overflow-hidden rounded-full border border-rule-strong bg-paper-sunk">
          <span className="block h-full bg-[#1f7a4d]" style={{ width: `${pct}%` }} />
        </span>
        <span className="tabular-nums">
          {counted} / {t.all} · {pct}%
        </span>
      </div>
      <DataGrid
        rows={shown}
        columns={columns}
        rowId={(r) => r.id}
        fileName={fileName}
        dense
        totalsOf={sumRows}
        rowClass={(p) => (p.node.rowPinned ? 'font-semibold' : undefined)}
        height={Math.min(720, 60 + (Math.max(4, shown.length) + 3) * 24)}
      />
    </div>
  );
}
