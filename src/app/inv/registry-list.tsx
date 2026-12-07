'use client';

import { useMemo, useState, type ReactNode } from 'react';
import type { GridApi } from 'ag-grid-community';
import type { ColDef } from 'ag-grid-community';
import writeXlsxFile from 'write-excel-file';
import DataGrid from '@/components/data-grid';
import { CONDITION, type AssetStatus } from '@/lib/assets-result';

export type RegistryItem = {
  invNo: string;
  /** The client's accounting inventory number, when it differs from ours. */
  accountingNo: string | null;
  name: string;
  room: string | null;
  /** Moved: the room the register had it in. */
  fromRoom: string | null;
  responsible: string | null;
  qty: number | null;
  /** Book value of the asset (register), ₾. */
  value: number | null;
  status: AssetStatus;
  condition: string | null;
  photo: string | null;
  group: string | null;
  needsLabel: boolean;
};

type Row = RegistryItem & { statusText: string; conditionText: string };

const STATUS_COLOR: Record<AssetStatus, string> = {
  found: '#1f7a4d',
  moved: '#b45309',
  missing: '#b42318',
  surplus: '#0f766e',
};
const CONDITION_COLOR: Record<string, string> = {
  new: '#0f766e',
  good: '#1f7a4d',
  damaged: '#b45309',
  writeoff: '#b42318',
};

/**
 * The register as a table: status tiles and room chips on top, then every
 * asset (photo, number, name, room, responsible, status, condition) with sort
 * and column filters; a row opens the asset's card. Excel = what is shown.
 */
export default function RegistryList({
  items,
  closed,
  fileName,
  actions,
}: {
  items: RegistryItem[];
  closed: boolean;
  fileName: string;
  /** Buttons of the page, put top right beside Excel and CSV. */
  actions?: ReactNode;
}) {
  const [api, setApi] = useState<GridApi<Row> | null>(null);
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(items.length);
  const hasAccounting = items.some((i) => i.accountingNo);
  const [colFiltered, setColFiltered] = useState(false);
  const [status, setStatus] = useState<AssetStatus | null>(null);
  const missingWord = closed ? 'ვერ მოიძებნა' : 'ჯერ არ დათვლილა';

  const all: Row[] = useMemo(() => {
    const word: Record<AssetStatus, string> = {
      found: 'ნაპოვნი',
      moved: 'გადაადგილებული',
      missing: closed ? 'ვერ მოიძებნა' : 'ჯერ არ დათვლილა',
      surplus: 'რეესტრის გარეშე',
    };
    return items.map((i) => ({
      ...i,
      statusText:
        i.status === 'moved' && i.fromRoom ? `გადაადგილებული (${i.fromRoom}-დან)` : word[i.status],
      conditionText: i.condition ? (CONDITION[i.condition] ?? i.condition) : '',
    }));
  }, [items, closed]);
  const inRoom = all;
  const rows = inRoom.filter((i) => !status || i.status === status);
  const count = (s: AssetStatus) => inRoom.filter((i) => i.status === s).length;
  const tiles: [AssetStatus | null, string, number][] = [
    [null, 'სულ', inRoom.filter((i) => i.status !== 'surplus').length],
    ['found', 'ნაპოვნი', count('found')],
    ['moved', 'გადაადგილებული', count('moved')],
    ['missing', missingWord, count('missing')],
    ['surplus', 'რეესტრის გარეშე', count('surplus')],
  ];

  const columns = useMemo<ColDef<Row>[]>(
    () => [
      {
        headerName: '',
        field: 'photo',
        width: 64,
        minWidth: 64,
        maxWidth: 64,
        sortable: false,
        filter: false,
        cellRenderer: (p: { value: string | null }) =>
          p.value ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
            <img
              src={p.value}
              alt=""
              loading="lazy"
              className="my-1 h-11 w-11 rounded-md object-cover"
            />
          ) : (
            <span className="text-ink-faint">—</span>
          ),
      },
      { headerName: 'საინვ. №', field: 'invNo', flex: 0.8, minWidth: 95 },
      {
        headerName: 'ბუღ. №',
        field: 'accountingNo',
        flex: 0.8,
        minWidth: 90,
        hide: !hasAccounting,
      },
      { headerName: 'დასახელება', field: 'name', flex: 2.4, minWidth: 170 },
      { headerName: 'ჯგუფი', field: 'group', flex: 1, minWidth: 100 },
      { headerName: 'ოთახი / ზონა', field: 'room', flex: 1, minWidth: 105 },
      { headerName: 'პასუხისმგებელი', field: 'responsible', flex: 1.2, minWidth: 120 },
      {
        headerName: 'რაოდ.',
        field: 'qty',
        type: 'numericColumn',
        filter: 'agNumberColumnFilter',
        flex: 0.4,
        minWidth: 64,
        valueFormatter: (p) => (p.value == null ? '' : String(p.value)),
      },
      {
        headerName: 'ღირებულება, ₾',
        field: 'value',
        type: 'numericColumn',
        filter: 'agNumberColumnFilter',
        flex: 0.7,
        minWidth: 95,
        valueFormatter: (p) =>
          p.value == null
            ? ''
            : Number(p.value).toLocaleString('ka-GE', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              }),
      },
      {
        headerName: 'სტატუსი',
        field: 'statusText',
        flex: 1.1,
        minWidth: 120,
        cellStyle: (p) => ({
          color: p.data ? STATUS_COLOR[p.data.status] : 'inherit',
          fontWeight: 600,
        }),
      },
      {
        headerName: 'მდგომარეობა',
        field: 'conditionText',
        flex: 0.9,
        minWidth: 105,
        cellStyle: (p) => ({
          color: (p.data?.condition && CONDITION_COLOR[p.data.condition]) || 'inherit',
        }),
      },
    ],
    [hasAccounting],
  );

  async function excel(list: Row[]) {
    const head = [
      'საინვენტარო №',
      'ბუღალტრული საინვენტარო №',
      'დასახელება',
      'ჯგუფი',
      'ოთახი / ზონა',
      'პასუხისმგებელი',
      'რაოდენობა',
      'ღირებულება, ₾',
      'სტატუსი',
      'მდგომარეობა',
    ];
    await writeXlsxFile(
      [
        head.map((value) => ({ value, fontWeight: 'bold' as const })),
        ...list.map((r) => [
          { value: r.invNo, type: String },
          { value: r.accountingNo ?? '', type: String },
          { value: r.name, type: String },
          { value: r.group ?? '', type: String },
          { value: r.room ?? '', type: String },
          { value: r.responsible ?? '', type: String },
          r.qty == null ? null : { value: r.qty, type: Number },
          r.value == null ? null : { value: r.value, type: Number, format: '#,##0.00' },
          { value: r.statusText, type: String },
          { value: r.conditionText, type: String },
        ]),
      ],
      {
        fileName: `${fileName}.xlsx`,
        columns: [
          { width: 16 },
          { width: 18 },
          { width: 48 },
          { width: 20 },
          { width: 18 },
          { width: 24 },
          { width: 10 },
          { width: 16 },
          { width: 26 },
          { width: 16 },
        ],
      },
    );
  }

  const visible = () => {
    const out: Row[] = [];
    api?.forEachNodeAfterFilterAndSort((n) => {
      if (n.data) out.push(n.data);
    });
    return out;
  };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="ძებნა ცხრილში…"
          className="min-w-0 flex-1 rounded-full border border-rule bg-paper px-4 py-2 text-sm focus:outline-none sm:max-w-xs"
        />
        <span className="text-xs text-ink-faint tabular-nums">{shown} ჩანაწერი</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {(colFiltered || q || status) && (
            <button
              type="button"
              onClick={() => {
                setQ('');
                setStatus(null);
                api?.setFilterModel(null);
              }}
              className="rounded-full border border-[#d64545]/40 px-4 py-2 text-sm font-medium text-[#d64545] hover:bg-[#d64545]/5"
            >
              ✕ ფილტრების გასუფთავება
            </button>
          )}
          {actions}
          <button
            type="button"
            onClick={() => excel(visible())}
            className="rounded-full bg-[#1f7a4d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#155c39]"
          >
            ⬇ Excel ({shown})
          </button>
          <button
            type="button"
            onClick={() => api?.exportDataAsCsv({ fileName: `${fileName}.csv` })}
            className="rounded-full border border-rule-strong px-4 py-2 text-sm font-medium hover:bg-ink/5"
          >
            ⬇ CSV
          </button>
        </div>
      </div>
      {/* One bar of totals; a tap filters the table by that status. */}
      <div className="flex flex-wrap overflow-hidden rounded-2xl border border-rule/60 bg-paper-sunk">
        {tiles
          .filter(([s, , n]) => s !== 'surplus' || n > 0)
          .map(([s, label, n]) => (
            <button
              key={label}
              type="button"
              onClick={() => setStatus(s === status ? null : s)}
              className={`min-w-[8rem] flex-1 border-r border-rule/50 px-4 py-2.5 text-left last:border-r-0 ${s === status ? 'bg-[#1f7a4d]/10' : 'hover:bg-paper'}`}
            >
              <span className="block text-xs text-ink-faint">{label}</span>
              <span
                className="text-xl font-semibold tabular-nums"
                style={{ color: s ? STATUS_COLOR[s] : undefined }}
              >
                {n}
              </span>
            </button>
          ))}
      </div>

      <DataGrid<Row>
        rows={rows}
        columns={columns}
        height="max(22rem, calc(100dvh - 22rem))"
        rowHeight={48}
        fileName={fileName}
        rowId={(r) => `${r.status}-${r.invNo}`}
        rowHref={(r) => `/inv/${encodeURIComponent(r.invNo)}`}
        bare
        quickFilter={q}
        onApi={(a) => {
          setApi(a);
          setShown(a.getDisplayedRowCount());
          a.addEventListener('modelUpdated', () => setShown(a.getDisplayedRowCount()));
          a.addEventListener('filterChanged', () => setColFiltered(a.isAnyFilterPresent()));
        }}
      />
    </div>
  );
}
