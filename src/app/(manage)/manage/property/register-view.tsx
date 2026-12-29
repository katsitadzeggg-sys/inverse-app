'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import readXlsxFile from 'read-excel-file';
import writeXlsxFile from 'write-excel-file';
import AddDrawer from '@/components/add-drawer';
import DataGrid from '@/components/data-grid';
import { Button, inputClass } from '@/components/ui';
import { headCell } from '@/lib/xlsx-table';
import {
  ASSET_CONDITION,
  ASSET_KIND,
  CATEGORIES,
  categoryOf,
  dmy,
  lari,
  missingForDepreciation,
} from '@/lib/property';
import { groupCategory, importCount, setValues, type ValueRow } from './actions';
import AssetForm from './asset-form';
import { Result, useRun } from './bits';
import type { PropertyAsset } from './load';

export type RegisterRow = PropertyAsset & { depreciated: number };
type Count = { id: string; label: string };

const money = (p: { value: number | null | undefined }) => lari(p.value);

const cellDate = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const m = String(v ?? '')
    .trim()
    .match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : null;
};
const cellNum = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** From a count, by group, from the valuer's Excel: how thousands of assets get filled. */
function Bulk({ rows, counts }: { rows: RegisterRow[]; counts: Count[] }) {
  const { state, setState, pending, run } = useRun();
  const [count, setCount] = useState('');
  const [ask, setAsk] = useState<{ fd: FormData; n: number; text: string } | null>(null);
  const groups = [...new Set(rows.map((r) => r.group_name ?? ''))].sort((a, b) =>
    a.localeCompare(b, 'ka'),
  );

  async function template() {
    const head = [
      'საინვენტარო №',
      'დასახელება',
      'ღირებულება ₾',
      'ნარჩენი ₾',
      'ვადა, წელი',
      'ცვეთის დაწყება',
    ];
    await writeXlsxFile(
      [
        head.map(headCell),
        ...rows
          .filter((r) => !r.out_on)
          .map((r) => [
            { value: r.inv_no, type: String },
            { value: r.name, type: String },
            r.value == null ? null : { value: r.value, type: Number },
            { value: r.residual, type: Number },
            r.life_months
              ? { value: Math.round((r.life_months / 12) * 100) / 100, type: Number }
              : null,
            { value: dmy(r.start_on), type: String },
          ]),
      ],
      {
        fileName: 'shefaseba.xlsx',
        stickyRowsCount: 1,
        columns: [18, 40, 16, 12, 12, 16].map((width) => ({ width })),
      },
    );
  }
  async function upload(file: File) {
    try {
      const [, ...body] = await readXlsxFile(file);
      const list: ValueRow[] = body
        .filter((r) => r[0] != null && String(r[0]).trim())
        .map((r) => {
          const years = cellNum(r[4]);
          return {
            inv_no: String(r[0]).trim(),
            value: cellNum(r[2]),
            residual: cellNum(r[3]),
            life_months: years ? Math.max(1, Math.round(years * 12)) : null,
            start_on: cellDate(r[5]),
          };
        });
      run(() => setValues(list));
    } catch {
      setState({ error: 'ფაილი ვერ გავხსენი. გამოიყენე ჩამოტვირთული ნიმუში (.xlsx).' });
    }
  }

  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <p className="font-semibold">1. აღწერიდან გადმოტანა</p>
        <p className="text-sm text-ink-soft">
          აღწერა უცვლელი რჩება. რეესტრში უკვე არსებული ნომერი არ იცვლება.
        </p>
        <select value={count} onChange={(e) => setCount(e.target.value)} className={inputClass}>
          <option value="">აირჩიე ძირითადი საშუალებების აღწერა</option>
          {counts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <Button
          type="button"
          disabled={!count || pending}
          onClick={() => run(() => importCount(count))}
        >
          გადმოტანა
        </Button>
      </section>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          const group = String(fd.get('group') ?? '');
          setState({});
          setAsk({
            fd,
            // Same rows as property_group_category: the group, without those that left.
            n: rows.filter((r) => !r.out_on && (r.group_name ?? '') === group).length,
            text: `${group || 'ჯგუფის გარეშე'} → ${categoryOf(String(fd.get('category'))).label}`,
          });
        }}
        onChange={() => setAsk(null)}
        className="grid gap-2 border-t border-rule pt-5"
      >
        <p className="font-semibold">2. სახე და ვადა მთელ ჯგუფს</p>
        <select name="group" className={inputClass}>
          {groups.map((g) => (
            <option key={g} value={g}>
              {g || 'ჯგუფის გარეშე'}
            </option>
          ))}
        </select>
        <select name="category" className={inputClass}>
          {CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
              {c.years ? ` — ${c.years} წ.` : c.none ? ' — ცვეთის გარეშე' : ''}
            </option>
          ))}
        </select>
        <Button type="submit" disabled={pending || !rows.length}>
          მინიჭება
        </Button>
        {ask && (
          <div className="grid gap-2 rounded-xl border border-mismatch/50 p-3 text-sm">
            <p>
              <b>{ask.n}</b> აქტივს სახე და ვადა შეეცვლება: {ask.text}. გავაგრძელო?
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                disabled={pending || !ask.n}
                onClick={() => {
                  setAsk(null);
                  run(() => groupCategory(ask.fd));
                }}
              >
                კი
              </Button>
              <Button type="button" variant="secondary" onClick={() => setAsk(null)}>
                არა
              </Button>
            </div>
          </div>
        )}
      </form>
      <section className="grid gap-2 border-t border-rule pt-5">
        <p className="font-semibold">3. შეფასება Excel-ით</p>
        <p className="text-sm text-ink-soft">
          ჩამოტვირთე სია, შემფასებელმა შეავსოს ღირებულება და ვადა, მერე ატვირთე უკან.
        </p>
        <Button type="button" variant="secondary" onClick={template} disabled={!rows.length}>
          ⬇ სიის ჩამოტვირთვა
        </Button>
        <input
          type="file"
          accept=".xlsx"
          aria-label="შევსებული სიის ატვირთვა"
          className="text-sm"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void upload(f);
          }}
        />
      </section>
      <Result state={state} />
    </div>
  );
}

export default function RegisterView({ rows, counts }: { rows: RegisterRow[]; counts: Count[] }) {
  const [gone, setGone] = useState(false);
  const list = useMemo(() => rows.filter((r) => gone === !!r.out_on), [rows, gone]);
  const here = rows.filter((r) => !r.out_on);
  const value = here.reduce((s, r) => s + (r.value ?? 0), 0);
  const worn = here.reduce((s, r) => s + r.depreciated, 0);
  const lacking = here.filter((r) => missingForDepreciation(r)).length;

  const columns = useMemo<ColDef<RegisterRow>[]>(
    () => [
      {
        headerName: 'საინვენტარო №',
        field: 'inv_no',
        width: 150,
        cellRenderer: (p: ICellRendererParams<RegisterRow>) =>
          p.data?.id ? (
            <Link
              href={`/manage/property/${p.data.id}`}
              className="font-semibold text-[#155c39] hover:underline"
            >
              {p.value}
            </Link>
          ) : null,
      },
      { headerName: 'დასახელება', field: 'name', flex: 1, minWidth: 220 },
      {
        headerName: 'ტიპი',
        width: 110,
        valueGetter: (p) => (p.data?.kind ? ASSET_KIND[p.data.kind] : ''),
      },
      {
        headerName: 'სახე',
        width: 210,
        valueGetter: (p) => (p.data?.category ? categoryOf(p.data.category).label : ''),
      },
      { headerName: 'ადგილი', field: 'place', width: 170 },
      { headerName: 'პასუხისმგებელი', field: 'responsible', width: 160 },
      {
        headerName: 'მდგომარეობა',
        width: 130,
        valueGetter: (p) => (p.data?.condition ? ASSET_CONDITION[p.data.condition] : ''),
      },
      {
        headerName: 'ღირებულება',
        field: 'value',
        width: 140,
        type: 'rightAligned',
        filter: 'agNumberColumnFilter',
        valueFormatter: money,
      },
      {
        headerName: 'ცვეთა',
        field: 'depreciated',
        width: 130,
        type: 'rightAligned',
        filter: 'agNumberColumnFilter',
        valueFormatter: money,
      },
      {
        headerName: 'ღირებულება ცვეთის შემდეგ',
        width: 150,
        type: 'rightAligned',
        filter: 'agNumberColumnFilter',
        valueGetter: (p) =>
          p.data?.value == null ? null : p.data.value - (p.data.depreciated ?? 0),
        valueFormatter: money,
      },
      {
        headerName: 'აკლია',
        width: 170,
        valueGetter: (p) => (p.data?.id ? (missingForDepreciation(p.data) ?? '') : ''),
        cellClass: 'text-mismatch',
      },
      ...(gone
        ? [
            {
              headerName: 'გავიდა',
              width: 120,
              valueGetter: (p) => dmy(p.data?.out_on ?? null),
            } as ColDef<RegisterRow>,
          ]
        : []),
    ],
    [gone],
  );

  async function excel(shown: RegisterRow[]) {
    const head = [
      'საინვენტარო №',
      'დასახელება',
      'ტიპი',
      'სახე',
      'ადგილი',
      'პასუხისმგებელი',
      'მდგომარეობა',
      'ღირებულება ₾',
      'ცვეთა ₾',
      'ცვეთის შემდეგ ₾',
      'GPS',
    ];
    await writeXlsxFile(
      [
        head.map(headCell),
        ...shown.map((r) => [
          { value: r.inv_no, type: String },
          { value: r.name, type: String },
          { value: ASSET_KIND[r.kind], type: String },
          { value: categoryOf(r.category).label, type: String },
          { value: r.place ?? '', type: String },
          { value: r.responsible ?? '', type: String },
          { value: ASSET_CONDITION[r.condition], type: String },
          r.value == null ? null : { value: r.value, type: Number, format: '#,##0.00' },
          { value: r.depreciated, type: Number, format: '#,##0.00' },
          r.value == null
            ? null
            : { value: r.value - r.depreciated, type: Number, format: '#,##0.00' },
          { value: r.lat != null && r.lng != null ? `${r.lat}, ${r.lng}` : '', type: String },
        ]),
      ],
      {
        fileName: 'qoneba.xlsx',
        stickyRowsCount: 1,
        columns: [16, 40, 11, 28, 24, 22, 14, 15, 13, 15, 22].map((width) => ({ width })),
      },
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <p>
          აქტივი: <b className="tabular-nums">{here.length}</b>
        </p>
        <p>
          ღირებულება: <b className="tabular-nums">{lari(value)}</b>
        </p>
        <p>
          ცვეთის შემდეგ: <b className="tabular-nums">{lari(value - worn)}</b>
        </p>
        {lacking > 0 && (
          <p className="text-mismatch">
            ცვეთისთვის მონაცემი აკლია: <b className="tabular-nums">{lacking}</b>
          </p>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setGone((g) => !g)}
            className="h-10 rounded-full border border-rule-strong px-4 text-sm"
          >
            {gone ? 'არსებული აქტივები' : 'გასული აქტივები'}
          </button>
          <AddDrawer title="მასობრივი შევსება" label="მასობრივი შევსება">
            <Bulk rows={rows} counts={counts} />
          </AddDrawer>
          <AddDrawer title="ახალი აქტივი" label="ახალი აქტივი">
            <AssetForm />
          </AddDrawer>
        </div>
      </div>
      <DataGrid
        rows={list}
        columns={columns}
        rowId={(r) => r.id}
        height="calc(100dvh - 17rem)"
        fileName="qoneba"
        onExcel={excel}
      />
    </>
  );
}
