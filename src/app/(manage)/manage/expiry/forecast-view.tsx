'use client';

import { useMemo, useRef, useState } from 'react';
import type { ColDef } from 'ag-grid-community';
import readXlsxFile, { readSheetNames } from 'read-excel-file';
import writeXlsxFile from 'write-excel-file';
import DataGrid from '@/components/data-grid';
import { Alert } from '@/components/ui';
import { fmtDate } from '@/lib/expiry';
import {
  BAND_LABEL,
  DEFAULT_THRESHOLDS,
  forecast,
  totals,
  type Band,
  type Batch,
  type Thresholds,
} from '@/lib/expiry-forecast';
import {
  classify,
  guessLocation,
  readPrices,
  readReceipts,
  readStock,
  type Classified,
  type Sheet,
} from '@/lib/expiry-sheets';

const BAND_COLOR: Record<Band, string> = {
  expired: '#b42318',
  urgent: '#d64545',
  soon: '#b45309',
  watch: '#a16207',
  ok: '#1f7a4d',
  none: '#64748b',
  unknown: '#64748b',
};

/** Sheets that only repeat others (the workbook's result sheets) start unticked. */
const SKIP = /final|შედეგ|result/i;

type Loaded = { file: string; sheet: string; on: boolean; info: Classified | null };

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Expiry forecast from files, worked out in the browser: nothing is uploaded
 * to the server. Receipts (with expiry dates) + stock on hand → batches by
 * expiry date, value at risk, Excel.
 */
export default function ForecastView() {
  const [sheets, setSheets] = useState<Loaded[]>([]);
  const [data, setData] = useState<Map<string, Sheet>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState(today());
  const [t, setT] = useState<Thresholds>(DEFAULT_THRESHOLDS);
  const [map, setMap] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Batch[] | null>(null);
  const [bandFilter, setBandFilter] = useState<Band | null>(null);
  const [locFilter, setLocFilter] = useState<string | null>(null);

  const fileStore = useRef(new Map<string, File>());
  const id = (l: { file: string; sheet: string }) => `${l.file}\u0000${l.sheet}`;

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setResult(null);
    const list: Loaded[] = [];
    for (const f of Array.from(files)) {
      try {
        const names = await readSheetNames(f);
        for (const n of names) list.push({ file: f.name, sheet: n, on: !SKIP.test(n), info: null });
        fileStore.current.set(f.name, f);
      } catch {
        setError(`${f.name} — ფაილი ვერ წავიკითხე (საჭიროა .xlsx).`);
      }
    }
    setSheets((s) => [...s.filter((x) => !list.some((y) => id(y) === id(x))), ...list]);
  }

  async function read() {
    setError(null);
    setResult(null);
    const next = new Map(data);
    const out: Loaded[] = [];
    for (const l of sheets) {
      if (!l.on) {
        out.push(l);
        continue;
      }
      if (!next.has(id(l))) {
        setBusy(`ვკითხულობ: ${l.sheet}…`);
        try {
          const rows = (await readXlsxFile(fileStore.current.get(l.file)!, {
            sheet: l.sheet,
          })) as Sheet['rows'];
          next.set(id(l), { name: l.sheet, rows });
        } catch {
          setError(`ფურცელი „${l.sheet}“ ვერ წავიკითხე.`);
          out.push(l);
          continue;
        }
      }
      out.push({ ...l, info: classify(next.get(id(l))!) });
    }
    setBusy(null);
    setData(next);
    setSheets(out);
    // Guess which stock column each receipts location is.
    const stockLocs = out.flatMap((l) =>
      l.on && l.info?.kind === 'stock' ? l.info.locations : [],
    );
    const guess: Record<string, string> = {};
    for (const loc of receiptLocations(out, next)) guess[loc] = guessLocation(loc, stockLocs) ?? '';
    setMap((m) => ({ ...guess, ...Object.fromEntries(Object.entries(m).filter(([, v]) => v)) }));
  }

  const active = sheets.filter((l) => l.on && l.info);
  const stockLocs = active.flatMap((l) => (l.info?.kind === 'stock' ? l.info.locations : []));
  const longStock = active.some((l) => l.info?.kind === 'stock' && !l.info.locations.length);
  const rLocs = useMemo(() => receiptLocations(sheets, data), [sheets, data]);

  function run() {
    const receipts = active
      .filter((l) => l.info!.kind === 'receipts')
      .flatMap((l) => readReceipts(data.get(id(l))!))
      // A receipts location is renamed to the stock column it was matched to.
      .map((r) => ({ ...r, location: map[r.location] || r.location }));
    const prices = new Map<string, number>();
    for (const l of active.filter((x) => x.info!.kind === 'prices'))
      for (const [k, v] of readPrices(data.get(id(l))!)) if (!prices.has(k)) prices.set(k, v);
    const stock = active
      .filter((l) => l.info!.kind === 'stock')
      .flatMap((l) => readStock(data.get(id(l))!))
      .map((s) => ({
        ...s,
        unitCost: s.unitCost ?? prices.get(s.barcode) ?? prices.get(s.name ?? '') ?? null,
      }));
    if (!receipts.length || !stock.length) {
      setError('საჭიროა ორივე: მიღებები (ვადებით) და ნაშთი.');
      return;
    }
    // Only locations that have receipts: the rest would be all "unknown".
    const withReceipts = new Set(receipts.map((r) => r.location));
    setResult(
      forecast(
        receipts,
        stock.filter((s) => withReceipts.has(s.location)),
        on,
        t,
      ),
    );
    setBandFilter(null);
    setLocFilter(null);
  }

  const shown = useMemo(
    () =>
      (result ?? []).filter(
        (b) => (!bandFilter || b.band === bandFilter) && (!locFilter || b.location === locFilter),
      ),
    [result, bandFilter, locFilter],
  );
  const sums = useMemo(
    () => totals((result ?? []).filter((b) => !locFilter || b.location === locFilter)),
    [result, locFilter],
  );
  const locations = useMemo(() => [...new Set((result ?? []).map((b) => b.location))], [result]);

  const columns = useMemo<ColDef<Batch>[]>(
    () => [
      { field: 'location', headerName: 'ლოკაცია', width: 150 },
      { field: 'barcode', headerName: 'შტრიხკოდი', width: 140 },
      { field: 'name', headerName: 'დასახელება', flex: 2, minWidth: 220 },
      { field: 'category', headerName: 'კატეგორია', width: 150 },
      { field: 'supplier', headerName: 'მომწოდებელი', width: 160 },
      { field: 'stock', headerName: 'ნაშთი', width: 90, type: 'numericColumn' },
      { field: 'qty', headerName: 'რაოდ.', width: 90, type: 'numericColumn' },
      {
        field: 'expiry',
        headerName: 'ვადა',
        width: 110,
        valueFormatter: (p) => (p.data?.band === 'none' ? 'უვადო' : fmtDate(p.value)),
      },
      { field: 'days', headerName: 'დღე', width: 80, type: 'numericColumn' },
      {
        field: 'band',
        headerName: 'სტატუსი',
        width: 140,
        valueFormatter: (p) => BAND_LABEL[p.value as Band],
        cellStyle: (p) => ({ color: BAND_COLOR[p.value as Band] ?? 'inherit', fontWeight: 600 }),
      },
      {
        field: 'received',
        headerName: 'მიღებულია',
        width: 110,
        valueFormatter: (p) => fmtDate(p.value),
      },
      {
        field: 'value',
        headerName: 'ღირებულება ₾',
        width: 130,
        type: 'numericColumn',
        valueFormatter: (p) => (p.value == null ? '' : Number(p.value).toFixed(2)),
      },
    ],
    [],
  );

  async function excel(rows: Batch[]) {
    const head = [
      'ლოკაცია',
      'შტრიხკოდი',
      'დასახელება',
      'კატეგორია',
      'მომწოდებელი',
      'ნაშთი',
      'რაოდენობა',
      'ვადა',
      'დღე',
      'სტატუსი',
      'მიღებულია',
      'ღირებულება ₾',
    ];
    await writeXlsxFile(
      [
        head.map((value) => ({ value, fontWeight: 'bold' as const })),
        ...rows.map((b) => [
          { value: b.location, type: String },
          { value: b.barcode, type: String },
          { value: b.name, type: String },
          { value: b.category, type: String },
          { value: b.supplier, type: String },
          { value: b.stock, type: Number },
          { value: b.qty, type: Number },
          { value: b.band === 'none' ? 'უვადო' : fmtDate(b.expiry), type: String },
          b.days == null ? null : { value: b.days, type: Number },
          { value: BAND_LABEL[b.band], type: String },
          { value: fmtDate(b.received), type: String },
          b.value == null ? null : { value: b.value, type: Number, format: '#,##0.00' },
        ]),
      ],
      { fileName: `vadebi-prognozi-${on}.xlsx` },
    );
  }

  const input = 'rounded-lg border border-rule-strong bg-paper px-2 py-1 text-sm';

  return (
    <div className="grid gap-4">
      <section className="grid gap-3 rounded-2xl bg-paper-sunk p-4">
        <p className="text-sm text-ink-soft">
          ატვირთე მიღებები (შტრიხკოდი, რაოდენობა, ვადის გასვლა, მიღების თარიღი — თითო ფურცელი ერთი
          ლოკაცია) და ნაშთი. ნაშთს მივაწერთ ბოლო მიღებებს (რაც ბოლოს შემოვიდა, ის დევს თაროზე) და
          ვნახავთ, რა ვადით დევს. ფაილები სერვერზე არ იგზავნება.
        </p>
        <label className="w-fit cursor-pointer rounded-full bg-[#1f7a4d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#155c39]">
          📄 ფაილების არჩევა (.xlsx)
          <input
            type="file"
            accept=".xlsx"
            multiple
            className="hidden"
            onChange={(e) => addFiles(e.target.files)}
          />
        </label>
        {sheets.length > 0 && (
          <div className="grid gap-1 text-sm">
            {sheets.map((l) => (
              <label key={id(l)} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={l.on}
                  onChange={(e) =>
                    setSheets((s) =>
                      s.map((x) => (id(x) === id(l) ? { ...x, on: e.target.checked } : x)),
                    )
                  }
                />
                <span className="font-medium">{l.sheet}</span>
                <span className="text-ink-soft">
                  {l.file}
                  {l.info &&
                    ` · ${
                      {
                        receipts: 'მიღებები',
                        stock: 'ნაშთი',
                        prices: 'ფასები',
                        other: 'არ გამოიყენება',
                      }[l.info.kind]
                    } · ${l.info.rows} სტრ.`}
                </span>
              </label>
            ))}
            <button
              type="button"
              onClick={read}
              disabled={!!busy}
              className="mt-2 w-fit rounded-full border border-rule-strong px-4 py-2 text-sm font-medium hover:bg-ink/5 disabled:opacity-50"
            >
              {busy ?? '1. მონიშნული ფურცლების წაკითხვა'}
            </button>
          </div>
        )}
      </section>

      {rLocs.length > 0 && (
        <section className="grid gap-3 rounded-2xl bg-paper-sunk p-4 text-sm">
          {!longStock && stockLocs.length > 0 && (
            <div className="grid gap-1">
              <b>მიღებების ლოკაცია → ნაშთის სვეტი</b>
              {rLocs.map((loc) => (
                <label key={loc} className="flex items-center gap-2">
                  <span className="w-40">{loc}</span>
                  <select
                    className={input}
                    value={map[loc] ?? ''}
                    onChange={(e) => setMap((m) => ({ ...m, [loc]: e.target.value }))}
                  >
                    <option value="">— არ ვითვლით —</option>
                    {stockLocs.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1">
              თარიღი
              <input
                type="date"
                className={input}
                value={on}
                onChange={(e) => setOn(e.target.value)}
              />
            </label>
            {(['urgent', 'soon', 'watch'] as const).map((k) => (
              <label key={k} className="flex items-center gap-1">
                {BAND_LABEL[k]} ≤
                <input
                  type="number"
                  min={0}
                  className={`${input} w-16`}
                  value={t[k]}
                  onChange={(e) => setT((x) => ({ ...x, [k]: Math.max(0, +e.target.value) }))}
                />
                დღე
              </label>
            ))}
            <button
              type="button"
              onClick={run}
              className="rounded-full bg-[#1f7a4d] px-4 py-2 font-semibold text-white hover:bg-[#155c39]"
            >
              2. გამოთვლა
            </button>
          </div>
        </section>
      )}

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <section className="grid gap-3">
          {locations.length > 1 && (
            <div className="flex flex-wrap gap-2 text-sm">
              {[null, ...locations].map((l) => (
                <button
                  key={l ?? 'all'}
                  type="button"
                  onClick={() => setLocFilter(l)}
                  className={`rounded-full border px-3 py-1 ${locFilter === l ? 'border-[#1f7a4d] bg-[#1f7a4d] text-white' : 'border-rule-strong'}`}
                >
                  {l ?? 'ყველა ლოკაცია'}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {sums.map((s) => (
              <button
                key={s.band}
                type="button"
                onClick={() => setBandFilter(bandFilter === s.band ? null : s.band)}
                className={`rounded-xl border bg-paper p-3 text-left ${bandFilter === s.band ? 'border-2' : 'border-rule'}`}
                style={{ borderColor: bandFilter === s.band ? BAND_COLOR[s.band] : undefined }}
              >
                <div className="text-xs font-semibold" style={{ color: BAND_COLOR[s.band] }}>
                  {BAND_LABEL[s.band]}
                </div>
                <div className="text-lg font-semibold tabular-nums">
                  {s.value.toLocaleString('ka-GE', { maximumFractionDigits: 0 })} ₾
                </div>
                <div className="text-xs text-ink-soft tabular-nums">
                  {s.qty.toLocaleString('ka-GE')} ც · {s.lines} პარტია
                </div>
              </button>
            ))}
          </div>
          <DataGrid<Batch>
            rows={shown}
            columns={columns}
            height="max(22rem, calc(100dvh - 24rem))"
            fileName={`vadebi-prognozi-${on}`}
            onExcel={excel}
          />
        </section>
      )}
    </div>
  );
}

function receiptLocations(sheets: Loaded[], data: Map<string, Sheet>): string[] {
  const set = new Set<string>();
  for (const l of sheets) {
    if (!l.on || l.info?.kind !== 'receipts') continue;
    const s = data.get(`${l.file}\u0000${l.sheet}`);
    if (s) for (const r of readReceipts(s)) set.add(r.location);
  }
  return [...set];
}
