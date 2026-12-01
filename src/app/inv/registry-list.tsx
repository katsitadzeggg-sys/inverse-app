'use client';

import { useMemo, useState } from 'react';
import type { ColDef } from 'ag-grid-community';
import writeXlsxFile from 'write-excel-file';
import DataGrid from '@/components/data-grid';
import { CONDITION, type AssetStatus } from '@/lib/assets-result';

export type RegistryItem = {
  invNo: string;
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
}: {
  items: RegistryItem[];
  closed: boolean;
  fileName: string;
}) {
  const [room, setRoom] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [grp, setGrp] = useState<string | null>(null);
  // Extra cut: damaged / unusable / sticker missing.
  const [extra, setExtra] = useState<'damaged' | 'writeoff' | 'label' | null>(null);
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
  const rooms = useMemo(
    () =>
      [...new Set(items.map((i) => i.room).filter((r): r is string => !!r))].sort((a, b) =>
        a.localeCompare(b, 'ka', { numeric: true }),
      ),
    [items],
  );
  const people = useMemo(
    () =>
      [...new Set(items.map((i) => i.responsible?.trim()).filter((r): r is string => !!r))].sort(
        (a, b) => a.localeCompare(b, 'ka'),
      ),
    [items],
  );
  const groups = useMemo(
    () =>
      [...new Set(items.map((i) => i.group?.trim()).filter((r): r is string => !!r))].sort((a, b) =>
        a.localeCompare(b, 'ka'),
      ),
    [items],
  );
  const inRoom = all.filter(
    (i) =>
      (!room || i.room === room) &&
      (!who || i.responsible?.trim() === who) &&
      (!grp || i.group?.trim() === grp),
  );
  const rows = inRoom.filter(
    (i) =>
      (!status || i.status === status) &&
      (!extra || (extra === 'label' ? i.needsLabel : i.condition === extra)),
  );
  const damaged = inRoom.filter((i) => i.condition === 'damaged').length;
  const writeoff = inRoom.filter((i) => i.condition === 'writeoff').length;
  const labels = inRoom.filter((i) => i.needsLabel).length;
  const lostValue = closed
    ? inRoom
        .filter((i) => i.status === 'missing')
        .reduce((a, i) => a + (i.value ?? 0) * (i.qty ?? 1), 0)
    : 0;
  const byGroup = new Map<string, { all: number; found: number; missing: number }>();
  for (const i of inRoom) {
    if (i.status === 'surplus') continue;
    const k = i.group?.trim() || 'ჯგუფის გარეშე';
    const v = byGroup.get(k) ?? { all: 0, found: 0, missing: 0 };
    v.all += 1;
    if (i.status === 'missing') v.missing += 1;
    else v.found += 1;
    byGroup.set(k, v);
  }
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
      { headerName: 'საინვ. №', field: 'invNo', flex: 0.8, minWidth: 110 },
      { headerName: 'დასახელება', field: 'name', flex: 3, minWidth: 240 },
      { headerName: 'ოთახი / ზონა', field: 'room', flex: 1, minWidth: 130 },
      { headerName: 'პასუხისმგებელი', field: 'responsible', flex: 1.3, minWidth: 150 },
      {
        headerName: 'რაოდ.',
        field: 'qty',
        type: 'numericColumn',
        filter: 'agNumberColumnFilter',
        flex: 0.5,
        minWidth: 80,
        valueFormatter: (p) => (p.value == null ? '' : String(p.value)),
      },
      {
        headerName: 'ღირებულება, ₾',
        field: 'value',
        type: 'numericColumn',
        filter: 'agNumberColumnFilter',
        flex: 0.9,
        minWidth: 120,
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
        flex: 1.3,
        minWidth: 150,
        cellStyle: (p) => ({
          color: p.data ? STATUS_COLOR[p.data.status] : 'inherit',
          fontWeight: 600,
        }),
      },
      {
        headerName: 'მდგომარეობა',
        field: 'conditionText',
        flex: 1,
        minWidth: 130,
        cellStyle: (p) => ({
          color: (p.data?.condition && CONDITION_COLOR[p.data.condition]) || 'inherit',
        }),
      },
    ],
    [],
  );

  async function excel(list: Row[]) {
    const head = [
      'საინვენტარო №',
      'დასახელება',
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
          { value: r.name, type: String },
          { value: r.room ?? '', type: String },
          { value: r.responsible ?? '', type: String },
          r.qty == null ? null : { value: r.qty, type: Number },
          r.value == null ? null : { value: r.value, type: Number, format: '#,##0.00' },
          { value: r.statusText, type: String },
          { value: r.conditionText, type: String },
        ]),
      ],
      {
        fileName: `${fileName}${room ? `-${room}` : ''}${who ? `-${who}` : ''}${grp ? `-${grp}` : ''}.xlsx`,
        columns: [
          { width: 16 },
          { width: 48 },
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

  return (
    <div className="grid gap-4">
      <div className="grid auto-rows-fr grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        {tiles
          .filter(([s, , n]) => s !== 'surplus' || n > 0)
          .map(([s, label, n]) => (
            <button
              key={label}
              type="button"
              onClick={() => setStatus(s === status ? null : s)}
              className={`grid h-full content-between rounded-2xl border bg-paper-sunk px-4 py-3 text-left transition ${
                s === status ? 'border-[#1f7a4d] ring-2 ring-[#1f7a4d]/30' : 'border-rule/60'
              }`}
            >
              <span className="block text-xs text-ink-faint">{label}</span>
              <span
                className="text-2xl font-semibold tabular-nums"
                style={{ color: s ? STATUS_COLOR[s] : undefined }}
              >
                {n}
              </span>
            </button>
          ))}
        {rooms.length > 1 && (
          <label
            className={`grid h-full content-between rounded-2xl border bg-paper-sunk px-4 py-3 ${room ? 'border-[#1f7a4d] ring-2 ring-[#1f7a4d]/30' : 'border-rule/60'}`}
          >
            <span className="text-xs text-ink-faint">ოთახი / ზონა</span>
            <select
              value={room ?? ''}
              onChange={(e) => setRoom(e.target.value || null)}
              className="mt-1 w-full cursor-pointer truncate bg-transparent text-base font-semibold outline-none"
            >
              <option value="">ყველა ({rooms.length})</option>
              {rooms.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
        )}
        {people.length > 1 && (
          <label
            className={`grid h-full content-between rounded-2xl border bg-paper-sunk px-4 py-3 ${who ? 'border-[#1f7a4d] ring-2 ring-[#1f7a4d]/30' : 'border-rule/60'}`}
          >
            <span className="text-xs text-ink-faint">პასუხისმგებელი</span>
            <select
              value={who ?? ''}
              onChange={(e) => setWho(e.target.value || null)}
              className="mt-1 w-full cursor-pointer truncate bg-transparent text-base font-semibold outline-none"
            >
              <option value="">ყველა ({people.length})</option>
              {people.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
        )}
        {groups.length > 1 && (
          <label
            className={`grid h-full content-between rounded-2xl border bg-paper-sunk px-4 py-3 ${grp ? 'border-[#1f7a4d] ring-2 ring-[#1f7a4d]/30' : 'border-rule/60'}`}
          >
            <span className="text-xs text-ink-faint">ჯგუფი</span>
            <select
              value={grp ?? ''}
              onChange={(e) => setGrp(e.target.value || null)}
              className="mt-1 w-full cursor-pointer truncate bg-transparent text-base font-semibold outline-none"
            >
              <option value="">ყველა ({groups.length})</option>
              {groups.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* Condition and stickers, and what the lost assets were worth. */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {(
          [
            ['damaged', 'დაზიანებული', damaged, '#b45309'],
            ['writeoff', 'გამოუსადეგარი', writeoff, '#b42318'],
            ['label', '🏷 ეტიკეტი აკლია', labels, '#17251e'],
          ] as const
        ).map(([k, label, n, color]) => (
          <button
            key={k}
            type="button"
            onClick={() => setExtra(extra === k ? null : k)}
            className={`rounded-full border px-3 py-1 ${extra === k ? 'border-[#1f7a4d] bg-[#1f7a4d] text-white' : 'border-rule-strong bg-paper-sunk'}`}
          >
            {label}: <b style={{ color: extra === k ? undefined : color }}>{n}</b>
          </button>
        ))}
        {lostValue > 0 && (
          <span className="rounded-full border border-[#b42318]/40 bg-paper-sunk px-3 py-1">
            ვერ მოძებნილის ღირებულება:{' '}
            <b className="text-[#b42318]">
              {lostValue.toLocaleString('ka-GE', { maximumFractionDigits: 2 })} ₾
            </b>
          </span>
        )}
        {byGroup.size > 1 && (
          <details className="relative">
            <summary className="cursor-pointer list-none rounded-full border border-rule-strong bg-paper-sunk px-3 py-1">
              ჯგუფების მიხედვით ▾
            </summary>
            <div className="absolute left-0 z-20 mt-2 w-80 rounded-xl border border-rule bg-paper-sunk p-3 shadow-lg">
              <table className="w-full text-xs">
                <thead className="text-ink-faint">
                  <tr>
                    <th className="text-left font-medium">ჯგუფი</th>
                    <th className="text-right font-medium">სულ</th>
                    <th className="text-right font-medium">ნაპოვნი</th>
                    <th className="text-right font-medium">{closed ? 'ვერ მოიძ.' : 'დარჩა'}</th>
                  </tr>
                </thead>
                <tbody>
                  {[...byGroup.entries()]
                    .sort((a, b) => b[1].all - a[1].all)
                    .map(([k, v]) => (
                      <tr key={k} className="border-t border-rule/60">
                        <td className="py-1">{k}</td>
                        <td className="text-right tabular-nums">{v.all}</td>
                        <td className="text-right tabular-nums text-[#1f7a4d]">{v.found}</td>
                        <td className="text-right tabular-nums text-[#b42318]">{v.missing}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </div>

      <DataGrid<Row>
        key={`${room ?? ''}-${status ?? ''}-${who ?? ''}-${grp ?? ''}-${extra ?? ''}`}
        rows={rows}
        columns={columns}
        height="max(22rem, calc(100dvh - 26rem))"
        rowHeight={48}
        fileName={fileName}
        rowId={(r) => `${r.status}-${r.invNo}`}
        rowHref={(r) => `/inv/${encodeURIComponent(r.invNo)}`}
        onExcel={excel}
      />
    </div>
  );
}
