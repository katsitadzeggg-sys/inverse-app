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
  SOURCE_LABEL,
  forecast,
  isExpiredStore,
  totals,
  type Band,
  type Batch,
  type Receipt,
  type Thresholds,
  type Transfer,
} from '@/lib/expiry-forecast';
import {
  KIND_LABEL,
  classify,
  guessLocation,
  needsDirection,
  readPrices,
  readReceipts,
  readStock,
  readTransfers,
  readVerified,
  type Classified,
  type Kind,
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
/** This browser remembers which stock column each location name is. */
const MAP_KEY = 'inv_expiry_locations';

type Loaded = {
  file: string;
  sheet: string;
  on: boolean;
  info: Classified | null;
  kind: Kind | null;
  /** A transfer document without from/to columns: what the user set. */
  doc?: { from: string; to: string; date: string };
};

type View = 'all' | 'check' | 'store';

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Expiry forecast from files, worked out in the browser: nothing is uploaded
 * to the server. Purchases (with expiry dates), transfers, expiry dates the
 * branches checked and stock on hand → batches by expiry date, value at
 * risk, what to check, Excel.
 */
export default function ForecastView() {
  const [sheets, setSheets] = useState<Loaded[]>([]);
  const [data, setData] = useState<Map<string, Sheet>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState(today());
  const [t, setT] = useState<Thresholds>(DEFAULT_THRESHOLDS);
  // Read once; it only shows after files are read, so no server/browser mismatch.
  const [map, setMap] = useState<Record<string, string>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(MAP_KEY) ?? '{}');
      return saved && typeof saved === 'object' ? saved : {};
    } catch {
      return {};
    }
  });
  const [result, setResult] = useState<Batch[] | null>(null);
  const [bandFilter, setBandFilter] = useState<Band | null>(null);
  const [locFilter, setLocFilter] = useState<string | null>(null);
  const [view, setView] = useState<View>('all');
  const fileStore = useRef(new Map<string, File>());
  const id = (l: { file: string; sheet: string }) => `${l.file}\u0000${l.sheet}`;

  const setMapping = (loc: string, col: string) =>
    setMap((m) => {
      const next = { ...m, [loc]: col };
      try {
        localStorage.setItem(MAP_KEY, JSON.stringify(next));
      } catch {
        // Not remembered; works for this visit.
      }
      return next;
    });

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setResult(null);
    const list: Loaded[] = [];
    for (const f of Array.from(files)) {
      try {
        const names = await readSheetNames(f);
        fileStore.current.set(f.name, f);
        for (const n of names)
          list.push({ file: f.name, sheet: n, on: !SKIP.test(n), info: null, kind: null });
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
      const info = classify(next.get(id(l))!);
      out.push({
        ...l,
        info,
        kind: l.kind ?? info.kind,
        doc: l.doc ?? { from: '', to: '', date: today() },
      });
    }
    setBusy(null);
    setData(next);
    setSheets(out);
  }

  const active = sheets.filter((l) => l.on && l.info && l.kind);
  const sheetOf = (l: Loaded) => data.get(id(l))!;
  const of = (k: Kind) => active.filter((l) => l.kind === k);
  const stockLocs = [...new Set(of('stock').flatMap((l) => l.info!.locations))];
  const longStock = of('stock').some((l) => !l.info!.locations.length);

  // Every location name the other files use, to match to a stock column.
  const otherLocs = useMemo(() => {
    const set = new Set<string>();
    for (const l of sheets) {
      if (!l.on || !l.kind || !data.has(id(l))) continue;
      const s = data.get(id(l))!;
      if (l.kind === 'receipts') readReceipts(s).forEach((r) => set.add(r.location));
      if (l.kind === 'verified') readVerified(s, on).forEach((r) => set.add(r.location));
      if (l.kind === 'transfers')
        readTransfers(s, l.doc).forEach((m) => (set.add(m.from), set.add(m.to)));
    }
    return [...set].filter((x) => !stockLocs.includes(x));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheets, data, on]);
  const mapped = (loc: string) =>
    stockLocs.includes(loc)
      ? loc
      : loc in map
        ? map[loc] || loc
        : guessLocation(loc, stockLocs) || loc;

  function run() {
    setError(null);
    const receipts: Receipt[] = [
      ...of('receipts').flatMap((l) => readReceipts(sheetOf(l))),
      ...of('verified').flatMap((l) => readVerified(sheetOf(l), on)),
    ].map((r) => ({ ...r, location: mapped(r.location) }));
    const transfers: Transfer[] = of('transfers')
      .flatMap((l) => readTransfers(sheetOf(l), l.doc))
      .map((m) => ({ ...m, from: mapped(m.from), to: mapped(m.to) }));
    const missing = of('transfers').filter(
      (l) => needsDirection(sheetOf(l)) && (!l.doc?.from || !l.doc?.to),
    );
    if (missing.length) {
      setError(`გადაადგილებას აკლია გამგზავნი/მიმღები: ${missing.map((l) => l.file).join(', ')}`);
      return;
    }
    const prices = new Map<string, number>();
    for (const l of of('prices'))
      for (const [k, v] of readPrices(sheetOf(l))) if (!prices.has(k)) prices.set(k, v);
    // Two stock reports may share a location (a weekly one and a full one):
    // each location is taken from the first sheet that has it.
    const taken = new Set<string>();
    const stock = of('stock')
      .flatMap((l) => {
        const lines = readStock(sheetOf(l));
        const mine = new Set(lines.map((x) => x.location).filter((x) => !taken.has(x)));
        mine.forEach((x) => taken.add(x));
        return lines.filter((x) => mine.has(x.location));
      })
      .map((s) => ({
        ...s,
        unitCost: s.unitCost ?? prices.get(s.barcode) ?? prices.get(s.name ?? '') ?? null,
      }));
    if (!receipts.length || !stock.length) {
      setError('საჭიროა ორივე: შესყიდვები (ვადებით) და ნაშთი.');
      return;
    }
    // Only locations something arrives at: the rest would be all "unknown".
    const known = new Set([...receipts.map((r) => r.location), ...transfers.map((m) => m.to)]);
    setResult(
      forecast(
        receipts,
        stock.filter((s) => known.has(s.location) || isExpiredStore(s.location)),
        on,
        t,
        transfers,
      ),
    );
    setBandFilter(null);
    setLocFilter(null);
    setView('all');
  }

  const inView = (b: Batch) =>
    view === 'store'
      ? b.expiredStore
      : view === 'check'
        ? !b.expiredStore && (b.conflict || b.band === 'unknown')
        : !b.expiredStore;
  const shown = useMemo(
    () =>
      (result ?? []).filter(
        (b) =>
          inView(b) &&
          (!bandFilter || b.band === bandFilter) &&
          (!locFilter || b.location === locFilter),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result, bandFilter, locFilter, view],
  );
  const scoped = useMemo(
    () => (result ?? []).filter((b) => !locFilter || b.location === locFilter),
    [result, locFilter],
  );
  const sums = useMemo(() => totals(scoped.filter((b) => !b.expiredStore)), [scoped]);
  const checkCount = scoped.filter(
    (b) => !b.expiredStore && (b.conflict || b.band === 'unknown'),
  ).length;
  const store = scoped.filter((b) => b.expiredStore);
  const storeValue = store.reduce((s, b) => s + (b.value ?? 0), 0);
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
        cellStyle: (p) => (p.data?.source === 'verified' ? { color: '#b42318' } : null),
      },
      { field: 'days', headerName: 'დღე', width: 80, type: 'numericColumn' },
      {
        field: 'band',
        headerName: 'სტატუსი',
        width: 140,
        valueFormatter: (p) =>
          BAND_LABEL[p.value as Band] + (p.data?.conflict ? ' · გადასამოწმებელი' : ''),
        cellStyle: (p) => ({ color: BAND_COLOR[p.value as Band] ?? 'inherit', fontWeight: 600 }),
      },
      {
        field: 'source',
        headerName: 'ვადა საიდან',
        width: 150,
        valueFormatter: (p) =>
          SOURCE_LABEL[p.value as Batch['source']] + (p.data?.from ? ` ← ${p.data.from}` : ''),
      },
      {
        field: 'received',
        headerName: 'შემოსვლა',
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
      'ვადა საიდან',
      'შემოსვლა',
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
          {
            value: b.band === 'none' ? 'უვადო' : fmtDate(b.expiry),
            type: String,
            color: b.source === 'verified' ? '#b42318' : undefined,
          },
          b.days == null ? null : { value: b.days, type: Number },
          { value: BAND_LABEL[b.band] + (b.conflict ? ' · გადასამოწმებელი' : ''), type: String },
          { value: SOURCE_LABEL[b.source] + (b.from ? ` ← ${b.from}` : ''), type: String },
          { value: fmtDate(b.received), type: String },
          b.value == null ? null : { value: b.value, type: Number, format: '#,##0.00' },
        ]),
      ],
      { fileName: `vadebi-prognozi-${on}.xlsx` },
    );
  }

  /**
   * A list for the branches to check: one row per product and location. The
   * branch fills in the checked expiry and the date; the same file then comes
   * back here as "checked expiry dates".
   */
  async function checkList() {
    const seen = new Set<string>();
    const rows = shown.filter((b) => {
      const k = `${b.location}|${b.barcode}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const head = [
      'ფილიალი',
      'შტრიხკოდი',
      'დასახელება',
      'ნაშთი',
      'სისტემის ვადა',
      'ვადის გასვლა (შემოწმებული)',
      'შემოწმების თარიღი',
    ];
    await writeXlsxFile(
      [
        head.map((value) => ({ value, fontWeight: 'bold' as const })),
        ...rows.map((b) => [
          { value: b.location, type: String },
          { value: b.barcode, type: String },
          { value: b.name, type: String },
          { value: b.stock, type: Number },
          { value: b.band === 'none' ? 'უვადო' : fmtDate(b.expiry), type: String },
          null,
          null,
        ]),
      ],
      { fileName: `shesamowmebeli-${locFilter ?? 'yvela'}-${on}.xlsx`, sheet: 'შემოწმება' },
    );
  }

  const input = 'rounded-lg border border-rule-strong bg-paper px-2 py-1 text-sm';
  const chip = (activeChip: boolean) =>
    `rounded-full border px-3 py-1 ${activeChip ? 'border-[#1f7a4d] bg-[#1f7a4d] text-white' : 'border-rule-strong'}`;
  const read_ = sheets.some((l) => l.info);

  return (
    <div className="grid gap-4">
      <section className="grid gap-3 rounded-2xl bg-paper-sunk p-4">
        <p className="text-sm text-ink-soft">
          ატვირთეთ: ნაშთი, შესყიდვები (ვადებით), გადაადგილებები და ფილიალების შემოწმებული ვადები.
          ნაშთი ბოლო შემოსვლებს ედება; გადაადგილებას გამგზავნის ის ვადა მიყვება, რომელიც ყველაზე
          მალე გადის; შემოწმებული ვადა ფორმულას სჯობს. თარიღებით დალაგება საჭირო არ არის. ფაილები
          სერვერზე არ იგზავნება.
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
          <div className="grid gap-2 text-sm">
            {sheets.map((l) => (
              <div key={id(l)} className="flex flex-wrap items-center gap-2">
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
                  {l.info && ` · ${l.info.rows} სტრ.`}
                </span>
                {l.info && l.on && (
                  <select
                    className={input}
                    value={l.kind ?? 'other'}
                    onChange={(e) =>
                      setSheets((s) =>
                        s.map((x) =>
                          id(x) === id(l) ? { ...x, kind: e.target.value as Kind } : x,
                        ),
                      )
                    }
                  >
                    {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                      <option key={k} value={k}>
                        {KIND_LABEL[k]}
                      </option>
                    ))}
                  </select>
                )}
                {l.on &&
                  l.kind === 'transfers' &&
                  data.has(id(l)) &&
                  needsDirection(sheetOf(l)) && (
                    <span className="flex flex-wrap items-center gap-1">
                      {(['from', 'to'] as const).map((k) => (
                        <input
                          key={k}
                          list="expiry-locs"
                          placeholder={k === 'from' ? 'გამგზავნი' : 'მიმღები'}
                          className={`${input} w-40`}
                          value={l.doc?.[k] ?? ''}
                          onChange={(e) =>
                            setSheets((s) =>
                              s.map((x) =>
                                id(x) === id(l)
                                  ? { ...x, doc: { ...x.doc!, [k]: e.target.value } }
                                  : x,
                              ),
                            )
                          }
                        />
                      ))}
                      <input
                        type="date"
                        className={input}
                        value={l.doc?.date ?? ''}
                        onChange={(e) =>
                          setSheets((s) =>
                            s.map((x) =>
                              id(x) === id(l)
                                ? { ...x, doc: { ...x.doc!, date: e.target.value } }
                                : x,
                            ),
                          )
                        }
                      />
                    </span>
                  )}
              </div>
            ))}
            <datalist id="expiry-locs">
              {stockLocs.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <button
              type="button"
              onClick={read}
              disabled={!!busy}
              className="mt-1 w-fit rounded-full border border-rule-strong px-4 py-2 text-sm font-medium hover:bg-ink/5 disabled:opacity-50"
            >
              {busy ?? '1. მონიშნული ფურცლების წაკითხვა'}
            </button>
          </div>
        )}
      </section>

      {read_ && (
        <section className="grid gap-3 rounded-2xl bg-paper-sunk p-4 text-sm">
          {!longStock && stockLocs.length > 0 && otherLocs.length > 0 && (
            <div className="grid gap-1">
              <b>ლოკაციის სახელი → ნაშთის სვეტი</b>
              {otherLocs.map((loc) => (
                <label key={loc} className="flex items-center gap-2">
                  <span className="w-48 truncate">{loc}</span>
                  <select
                    className={input}
                    value={loc in map ? map[loc] : (guessLocation(loc, stockLocs) ?? '')}
                    onChange={(e) => setMapping(loc, e.target.value)}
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
          <div className="flex flex-wrap gap-2 text-sm">
            {[null, ...locations].map((l) => (
              <button
                key={l ?? 'all'}
                type="button"
                onClick={() => setLocFilter(l)}
                className={chip(locFilter === l)}
              >
                {l ?? 'ყველა ლოკაცია'}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <button type="button" onClick={() => setView('all')} className={chip(view === 'all')}>
              თაროზე
            </button>
            <button
              type="button"
              onClick={() => setView('check')}
              className={chip(view === 'check')}
            >
              🔎 გადასამოწმებელი ({checkCount})
            </button>
            <button
              type="button"
              onClick={() => setView('store')}
              className={chip(view === 'store')}
            >
              🗑 ვადაგასულების საწყობში ({store.length} ·{' '}
              {storeValue.toLocaleString('ka-GE', { maximumFractionDigits: 0 })} ₾)
            </button>
            <button
              type="button"
              onClick={checkList}
              className="rounded-full border border-rule-strong px-3 py-1 hover:bg-ink/5"
            >
              📤 ფილიალისთვის შესამოწმებელი (Excel)
            </button>
          </div>
          {view === 'all' && (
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
          )}
          <DataGrid<Batch>
            rows={shown}
            columns={columns}
            height="max(22rem, calc(100dvh - 26rem))"
            fileName={`vadebi-prognozi-${on}`}
            onExcel={excel}
          />
        </section>
      )}
    </div>
  );
}
