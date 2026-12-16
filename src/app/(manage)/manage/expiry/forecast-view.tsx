'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import type { ColDef } from 'ag-grid-community';
import readXlsxFile, { readSheetNames } from 'read-excel-file';
import writeXlsxFile from 'write-excel-file';
import DataGrid from '@/components/data-grid';
import { TONE_FILL, daysTo, isOutlet, summarize, tone } from '@/lib/expiry-tone';
import ExpiryAnalytics from './expiry-analytics';
import DailyFiles from './daily-files';
import { FIFO_LABEL, fifoAlerts, type FifoAlert } from '@/lib/expiry-fifo';
import { Alert } from '@/components/ui';
import { fmtDate } from '@/lib/expiry';
import { sheetLabel, transferDoc } from '@/lib/daily-expiry';
import {
  BAND_LABEL,
  DEFAULT_THRESHOLDS,
  SOURCE_LABEL,
  forecast,
  isExpiredStore,
  pivot,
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
import {
  CHECK_REASON_LABEL,
  checkLines,
  verifiedFromCheck,
  type CheckedCount,
} from '@/lib/expiry-check';
import {
  expiryCheckCounts,
  listExpiryChecks,
  listLocationAliases,
  loadDailyMovements,
  openExpiryCheck,
  setLocationAlias,
  type ExpiryCheck,
} from './actions';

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

type View = 'final' | 'all' | 'check' | 'store' | 'fifo';

type Stored = Awaited<ReturnType<typeof loadDailyMovements>>;

/** Fill of an expiry cell, as the workbook colours it (3 / 90 / 180 days). */
/** A row of the "final" table: product fields + `<loc>|<column>` values. */
type Flat = Record<string, string | number | null> & { _row: number };

const today = () => new Date().toISOString().slice(0, 10);

const docFromName = (file: string) => transferDoc(file, today());
const sheetName = (l: { file: string; sheet: string }) => sheetLabel(l.file, l.sheet);

/**
 * Expiry forecast from files, worked out in the browser: nothing is uploaded
 * to the server. Purchases (with expiry dates), transfers, expiry dates the
 * branches checked and stock on hand → batches by expiry date, value at
 * risk, what to check, Excel.
 */
export default function ForecastView({ manager = false }: { manager?: boolean }) {
  const [sheets, setSheets] = useState<Loaded[]>([]);
  const [data, setData] = useState<Map<string, Sheet>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState(today());
  // The day the stock file was taken: purchases and transfers after it are not
  // in that stock yet, so they are left out (daily files vs a stock 1–2× a week).
  const [stockOn, setStockOn] = useState(today());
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
  const [view, setView] = useState<View>('final');
  // The outlet apart, with its own rule (Giorgi, 17.12).
  const [scope, setScope] = useState<'main' | 'outlet'>('main');
  const fileStore = useRef(new Map<string, File>());
  // On-site expiry checks counted in the app (⏳): which ones feed the forecast, and where.
  const [checks, setChecks] = useState<ExpiryCheck[] | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [picked, setPicked] = useState<Record<string, { loc: string; counts: CheckedCount[] }>>({});
  const [checkBranch, setCheckBranch] = useState('');
  const [opened, setOpened] = useState<{ id: string; lines: number } | null>(null);
  const [pending, start] = useTransition();
  // The daily files kept in the app (0091): used by "გამოთვლა" unless unticked.
  const [stored, setStored] = useState<Stored | null>(null);
  const [late, setLate] = useState(0);
  const [useStored, setUseStored] = useState(true);
  const loadStored = useCallback(() => {
    loadDailyMovements().then(setStored);
  }, []);
  useEffect(() => {
    loadStored();
    // One branch under two names, shared by the company: overrides this browser's memory.
    listLocationAliases().then((a) => {
      if (Object.keys(a).length) setMap((m) => ({ ...m, ...a }));
    });
  }, [loadStored]);
  const id = (l: { file: string; sheet: string }) => `${l.file}\u0000${l.sheet}`;

  const setMapping = (loc: string, col: string) =>
    setMap((m) => {
      const next = { ...m, [loc]: col };
      try {
        localStorage.setItem(MAP_KEY, JSON.stringify(next));
      } catch {
        // Not remembered; works for this visit.
      }
      if (manager) setLocationAlias(loc, col);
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
          next.set(id(l), { name: sheetName(l), rows });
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
        doc: l.doc ?? docFromName(l.file),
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
    if (useStored && stored) {
      stored.receipts.forEach((r) => set.add(r.location));
      stored.transfers.forEach((m) => (set.add(m.from), set.add(m.to)));
    }
    set.delete('');
    return [...set].filter((x) => !stockLocs.includes(x));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheets, data, on, stored, useStored]);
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
    // Expiry dates the counters found on site, from the app's ⏳ checks.
    for (const [cid, p] of Object.entries(picked)) {
      const c = checks?.find((x) => x.id === cid);
      if (c && p.loc) receipts.push(...verifiedFromCheck(p.counts, p.loc, c.date || on));
    }
    const fileTransfers = of('transfers').flatMap((l) => readTransfers(sheetOf(l), l.doc));
    // Kept daily files; a line also given in a file chosen here is taken once.
    if (useStored && stored) {
      const rk = (r: Receipt) => `${r.location}|${r.barcode}|${r.qty}|${r.expiry}|${r.received}`;
      const have = new Set(receipts.map(rk));
      for (const r of stored.receipts) {
        const x = { ...r, location: mapped(r.location) };
        if (!have.has(rk(x))) receipts.push(x);
      }
      const tk = (m: Transfer) => `${m.from}|${m.to}|${m.barcode}|${m.qty}|${m.date}`;
      const seen = new Set(fileTransfers.map(tk));
      for (const m of stored.transfers) if (!seen.has(tk(m))) fileTransfers.push(m);
    }
    const transfers: Transfer[] = fileTransfers.map((m) => ({
      ...m,
      from: mapped(m.from),
      to: mapped(m.to),
    }));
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
    // After the stock day: not in this stock yet.
    const after = (d: string | null) => !!d && d > stockOn;
    const lateR = receipts.filter((r) => !r.verified && after(r.received)).length;
    const lateT = transfers.filter((m) => after(m.date)).length;
    if (lateR)
      receipts.splice(
        0,
        receipts.length,
        ...receipts.filter((r) => r.verified || !after(r.received)),
      );
    if (lateT) transfers.splice(0, transfers.length, ...transfers.filter((m) => !after(m.date)));
    setLate(lateR + lateT);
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
    setView('final');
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

  const fifoCols = useMemo<ColDef<FifoAlert & { id: string }>[]>(
    () => [
      { field: 'location', headerName: 'ფილიალი', width: 140 },
      {
        field: 'kind',
        headerName: 'რა ვქნათ',
        width: 300,
        valueFormatter: (p) => FIFO_LABEL[p.value as FifoAlert['kind']],
        cellStyle: (p) => ({
          color: p.value === 'shorter' ? '#b42318' : '#9C5700',
          fontWeight: 600,
        }),
      },
      { field: 'barcode', headerName: 'შტრიხკოდი', width: 140 },
      { field: 'name', headerName: 'დასახელება', flex: 2, minWidth: 220 },
      {
        colId: 'old',
        headerName: 'ძველი: ვადა · რაოდ.',
        width: 170,
        valueGetter: (p) => `${fmtDate(p.data?.older.expiry ?? null)} · ${p.data?.older.qty ?? ''}`,
      },
      {
        colId: 'oldIn',
        headerName: 'ძველი შემოვიდა',
        width: 130,
        valueGetter: (p) => fmtDate(p.data?.older.received ?? null),
      },
      {
        colId: 'new',
        headerName: 'ახალი: ვადა · რაოდ.',
        width: 170,
        valueGetter: (p) => `${fmtDate(p.data?.newer.expiry ?? null)} · ${p.data?.newer.qty ?? ''}`,
      },
      {
        colId: 'newIn',
        headerName: 'ახალი შემოვიდა',
        width: 130,
        valueGetter: (p) => fmtDate(p.data?.newer.received ?? null),
      },
      { field: 'gap', headerName: 'სხვაობა, დღე', width: 120, type: 'numericColumn' },
    ],
    [],
  );

  // The "final" table: one row per product, per location stock + batches.
  const finalLocs = useMemo(() => {
    const inResult = new Set((result ?? []).filter((b) => !b.expiredStore).map((b) => b.location));
    const order = [...stockLocs, ...inResult];
    return [...new Set(order)].filter(
      (l) =>
        inResult.has(l) && (!locFilter || l === locFilter) && isOutlet(l) === (scope === 'outlet'),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, locFilter, scope]);
  const summary = useMemo(() => summarize(result ?? [], on), [result, on]);
  // Two batches on a shelf that expire out of arrival order (FIFO).
  const fifo = useMemo(
    () =>
      fifoAlerts(result ?? []).filter(
        (f) =>
          (!locFilter || f.location === locFilter) && isOutlet(f.location) === (scope === 'outlet'),
      ),
    [result, locFilter, scope],
  );
  // The workbook's colour of an expiry cell (outlet: its own rule).
  const fillOf = (loc: string, expiry: string | null, band: Band | null) =>
    band ? TONE_FILL[tone(daysTo(expiry, on), band, isOutlet(loc))] : undefined;
  const label = (loc: string) => otherLocs.find((o) => o !== loc && mapped(o) === loc) ?? loc;
  const wide = useMemo(() => pivot(result ?? [], finalLocs), [result, finalLocs]);
  const wideRows = useMemo(
    () =>
      wide.rows.filter(
        (r) =>
          !bandFilter ||
          finalLocs.some(
            (l) =>
              r.cells[l]?.lots.some((x) => x.band === bandFilter) ||
              (bandFilter === 'unknown' && (r.cells[l]?.unknown ?? 0) > 0),
          ),
      ),
    [wide, bandFilter, finalLocs],
  );
  const flat = useMemo<Flat[]>(
    () =>
      wideRows.map((r, i) => {
        const o: Flat = {
          _row: i,
          name: r.name,
          barcode: r.barcode,
          category: r.category,
          supplier: r.supplier,
          cost: r.unitCost,
        };
        for (const l of finalLocs) {
          const c = r.cells[l];
          o[`L${finalLocs.indexOf(l)}_stock`] = c?.stock ?? 0;
          for (let k = 0; k < wide.lots; k++) {
            const x = c?.lots[k];
            o[`L${finalLocs.indexOf(l)}_q${k}`] = x ? x.qty : 0;
            o[`L${finalLocs.indexOf(l)}_e${k}`] = x
              ? x.band === 'none'
                ? 'უვადო'
                : x.expiry
              : '-';
            o[`L${finalLocs.indexOf(l)}_b${k}`] = x ? x.band : null;
            o[`L${finalLocs.indexOf(l)}_v${k}`] = x?.source === 'verified' ? 1 : 0;
          }
          o[`L${finalLocs.indexOf(l)}_u`] = c?.unknown ?? 0;
        }
        return o;
      }),
    [wideRows, finalLocs, wide.lots],
  );
  const finalCols = useMemo<ColDef<Flat>[]>(() => {
    const cols: ColDef<Flat>[] = [
      { field: 'name', headerName: 'ნომენკლატურა', minWidth: 240, flex: 2, pinned: 'left' },
      { field: 'barcode', headerName: 'შტრიხკოდი', width: 140 },
      { field: 'category', headerName: 'კატეგორია', width: 140 },
      { field: 'supplier', headerName: 'მომწოდებელი', width: 150 },
      {
        field: 'cost',
        headerName: 'ფასი',
        width: 90,
        type: 'numericColumn',
        valueFormatter: (p) => (p.value == null ? '' : Number(p.value).toFixed(2)),
      },
    ];
    for (const l of finalLocs) {
      const n = label(l);
      cols.push({
        field: `L${finalLocs.indexOf(l)}_stock`,
        headerName: `ნაშთი ${n}`,
        width: 110,
        type: 'numericColumn',
        cellStyle: { fontWeight: 700, background: '#eef6f0' },
      });
      for (let k = 0; k < wide.lots; k++) {
        cols.push({
          field: `L${finalLocs.indexOf(l)}_q${k}`,
          headerName: `რაოდ ${k + 1}`,
          width: 80,
          type: 'numericColumn',
        });
        cols.push({
          field: `L${finalLocs.indexOf(l)}_e${k}`,
          headerName: `ვადა ${k + 1}`,
          width: 105,
          valueFormatter: (p) =>
            p.value && p.value !== '-' && p.value !== 'უვადო'
              ? fmtDate(String(p.value))
              : String(p.value ?? ''),
          cellStyle: (p) => {
            const b = p.data?.[`L${finalLocs.indexOf(l)}_b${k}`] as Band | null;
            const v = p.data?.[`L${finalLocs.indexOf(l)}_v${k}`] === 1;
            const e = p.value && p.value !== '-' && p.value !== 'უვადო' ? String(p.value) : null;
            return {
              background: fillOf(l, e, b) || 'transparent',
              color: v ? '#b42318' : 'inherit',
              fontWeight: v ? 700 : 400,
            };
          },
        });
      }
      cols.push({
        field: `L${finalLocs.indexOf(l)}_u`,
        headerName: 'უცნობი',
        width: 85,
        type: 'numericColumn',
        cellStyle: (p) =>
          Number(p.value) > 0
            ? { color: '#64748b', fontWeight: 600 }
            : { color: 'transparent', fontWeight: 400 },
      });
    }
    return cols;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finalLocs, wide.lots, map, on]);

  /** The "final" table as Excel, laid out like the workbook: date and location names on top. */
  async function excelFinal() {
    const L = wide.lots;
    const per = 2 + 2 * L;
    const top = [
      { value: on.split('-').reverse().join('.'), type: String, fontWeight: 'bold' as const },
      null,
      null,
      null,
      null,
      ...finalLocs.flatMap((l) => [
        {
          value: label(l),
          type: String,
          span: per,
          align: 'center' as const,
          fontWeight: 'bold' as const,
          backgroundColor: '#ffef9e',
        },
        ...Array(per - 1).fill(null),
      ]),
    ];
    const head = [
      'ნომენკლატურა',
      'შტრიხკოდი',
      'კატეგორია',
      'მომწოდებელი',
      'ფასი',
      ...finalLocs.flatMap((l) => [
        `ნაშთი ${label(l)}`,
        ...Array.from({ length: L }, (_, k) => [`რაოდ ${k + 1}`, `ვადა ${k + 1}`]).flat(),
        'უცნობი',
      ]),
    ].map((value) => ({ value, fontWeight: 'bold' as const, wrap: true }));
    const body = wideRows.map((r) => [
      { value: r.name, type: String },
      { value: r.barcode, type: String },
      { value: r.category, type: String },
      { value: r.supplier, type: String },
      r.unitCost == null ? null : { value: r.unitCost, type: Number, format: '0.00' },
      ...finalLocs.flatMap((l) => {
        const c = r.cells[l];
        return [
          { value: c?.stock ?? 0, type: Number, fontWeight: 'bold' as const },
          ...Array.from({ length: L }, (_, k) => {
            const x = c?.lots[k];
            if (!x)
              return [
                { value: 0, type: Number },
                { value: '-', type: String },
              ];
            return [
              { value: x.qty, type: Number },
              {
                value: x.band === 'none' ? 'უვადო' : fmtDate(x.expiry),
                type: String,
                backgroundColor: fillOf(l, x.expiry, x.band),
                color: x.source === 'verified' ? '#b42318' : undefined,
                fontWeight: x.source === 'verified' ? ('bold' as const) : undefined,
              },
            ];
          }).flat(),
          c?.unknown ? { value: c.unknown, type: Number } : null,
        ];
      }),
    ]);
    await writeXlsxFile([top, head, ...body], {
      fileName: `vadebi-${scope === 'outlet' ? 'final-outlet' : 'final'}-${on}.xlsx`,
      sheet: scope === 'outlet' ? 'final outlet' : 'final',
      stickyRowsCount: 2,
    });
  }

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

  function loadChecks() {
    start(async () => {
      const r = await listExpiryChecks();
      setChecks(r.checks);
      setBranches(r.branches);
    });
  }

  function pickCheck(c: ExpiryCheck, on_: boolean) {
    if (!on_) {
      setPicked(({ [c.id]: _, ...rest }) => rest);
      return;
    }
    start(async () => {
      const r = await expiryCheckCounts(c.id);
      if (r.error) return setError(r.error);
      setPicked((p) => ({
        ...p,
        [c.id]: {
          loc: guessLocation(c.branch.replace(' · ვადების შემოწმება', ''), stockLocs) ?? '',
          counts: r.counts ?? [],
        },
      }));
    });
  }

  /** The list of the chosen location goes to the app as an on-site ⏳ check. */
  const onSite = useMemo(
    () => (result && locFilter ? checkLines(result, locFilter) : []),
    [result, locFilter],
  );
  function openCheck() {
    setError(null);
    setOpened(null);
    start(async () => {
      const r = await openExpiryCheck(checkBranch || label(locFilter ?? ''), onSite);
      if (r.error) setError(r.error);
      if (r.id) setOpened({ id: r.id, lines: r.lines ?? 0 });
    });
  }

  const input = 'rounded-lg border border-rule-strong bg-paper px-2 py-1 text-sm';
  const chip = (activeChip: boolean) =>
    `rounded-full border px-3 py-1 ${activeChip ? 'border-[#1f7a4d] bg-[#1f7a4d] text-white' : 'border-rule-strong'}`;
  const read_ = sheets.some((l) => l.info);

  return (
    <div className="grid gap-4">
      <DailyFiles manager={manager} onChange={loadStored} />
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
                <span className="font-medium">{sheetName(l)}</span>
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
          <div className="grid gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <b>📲 ადგილზე შემოწმებული ვადები (აპიდან)</b>
              {!checks && (
                <button
                  type="button"
                  onClick={loadChecks}
                  disabled={pending}
                  className="rounded-full border border-rule-strong px-3 py-1 hover:bg-ink/5 disabled:opacity-50"
                >
                  {pending ? 'იტვირთება…' : 'ჩვენება'}
                </button>
              )}
            </div>
            {checks && !checks.length && (
              <span className="text-ink-soft">ვადების შემოწმება (⏳) აპში ჯერ არ ჩატარებულა.</span>
            )}
            {checks?.map((c) => (
              <label key={c.id} className="flex flex-wrap items-center gap-2">
                <input
                  type="checkbox"
                  checked={c.id in picked}
                  disabled={pending}
                  onChange={(e) => pickCheck(c, e.target.checked)}
                />
                <span className="w-72 truncate">
                  {c.number} · {c.branch} · {fmtDate(c.date)} · {c.lines} ხაზი
                  {c.status === 'open' ? ' · ღიაა' : ''}
                </span>
                {c.id in picked && (
                  <select
                    className={input}
                    value={picked[c.id].loc}
                    onChange={(e) =>
                      setPicked((p) => ({ ...p, [c.id]: { ...p[c.id], loc: e.target.value } }))
                    }
                  >
                    <option value="">— რომელი ნაშთის სვეტი? —</option>
                    {stockLocs.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                )}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1">
              ნაშთის თარიღი
              <input
                type="date"
                className={input}
                value={stockOn}
                onChange={(e) => setStockOn(e.target.value)}
              />
            </label>
            <label className="flex items-center gap-1">
              პროგნოზის თარიღი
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
            {stored && stored.receipts.length + stored.transfers.length > 0 && (
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={useStored}
                  onChange={(e) => setUseStored(e.target.checked)}
                />
                📥 შენახული დღის ფაილები ({stored.receipts.length} შესყიდვის და{' '}
                {stored.transfers.length} გადაადგილების სტრიქონი)
              </label>
            )}
            <button
              type="button"
              onClick={run}
              className="rounded-full bg-[#1f7a4d] px-4 py-2 font-semibold text-white hover:bg-[#155c39]"
            >
              2. გამოთვლა
            </button>
            {late > 0 && result && (
              <span className="text-ink-soft">
                ნაშთის თარიღის შემდეგ შემოსული/გადატანილი {late} სტრიქონი ამ ნაშთში ჯერ არ არის — არ
                ჩაითვალა.
              </span>
            )}
          </div>
        </section>
      )}

      {error && <Alert tone="error">{error}</Alert>}

      {result && (
        <section className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['main', '🏬 ფილიალები და 1P'],
                ['outlet', '🏷 აუთლეტი'],
              ] as const
            ).map(([k, t]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setScope(k);
                  setLocFilter(null);
                }}
                className={`rounded-xl border-2 px-4 py-2 text-base font-semibold ${scope === k ? 'border-[#1f7a4d] bg-[#1f7a4d] text-white' : 'border-rule-strong'}`}
              >
                {t}
              </button>
            ))}
          </div>
          {view === 'final' && (
            <ExpiryAnalytics
              summary={summary}
              outlet={scope === 'outlet'}
              on={on}
              label={label}
              manager={manager}
            />
          )}
          <div className="flex flex-wrap gap-2 text-sm">
            {[null, ...locations.filter((l) => isOutlet(l) === (scope === 'outlet'))].map((l) => (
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
            <button
              type="button"
              onClick={() => setView('final')}
              className={chip(view === 'final')}
            >
              📋 final
            </button>
            <button type="button" onClick={() => setView('all')} className={chip(view === 'all')}>
              პარტიებად
            </button>
            <button
              type="button"
              onClick={() => setView('check')}
              className={chip(view === 'check')}
            >
              🔎 გადასამოწმებელი ({checkCount})
            </button>
            <button type="button" onClick={() => setView('fifo')} className={chip(view === 'fifo')}>
              🔄 FIFO ({fifo.length})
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
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-paper-sunk p-3 text-sm">
            <b>📲 ადგილზე შემოწმება აპით</b>
            {!locFilter ? (
              <span className="text-ink-soft">ჯერ აირჩიე ლოკაცია ზემოთ.</span>
            ) : (
              <>
                <span className="text-ink-soft">
                  {new Set(onSite.map((l) => l.barcode)).size} პროდუქტი (
                  {(['expired', 'urgent', 'soon', 'fifo', 'unknown', 'conflict'] as const)
                    .map(
                      (r) =>
                        [
                          r,
                          new Set(onSite.filter((l) => l.reason === r).map((l) => l.barcode)).size,
                        ] as const,
                    )
                    .filter(([, n]) => n)
                    .map(([r, n]) => `${CHECK_REASON_LABEL[r]} ${n}`)
                    .join(' · ')}
                  )
                </span>
                <input
                  list="expiry-branches"
                  placeholder="ფილიალი აპში"
                  className={`${input} w-48`}
                  value={checkBranch || label(locFilter)}
                  onChange={(e) => setCheckBranch(e.target.value)}
                  onFocus={() => !checks && loadChecks()}
                />
                <datalist id="expiry-branches">
                  {branches.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
                <button
                  type="button"
                  onClick={openCheck}
                  disabled={pending || !onSite.length}
                  className="rounded-full bg-[#1f7a4d] px-3 py-1 font-semibold text-white hover:bg-[#155c39] disabled:opacity-50"
                >
                  {pending ? 'იხსნება…' : '⏳ შემოწმების გახსნა'}
                </button>
                {opened && (
                  <Link href={`/manage/${opened.id}`} className="underline">
                    {opened.lines
                      ? `გახსნილია: ${opened.lines} ხაზი → ნახვა`
                      : 'ღია შემოწმება → ნახვა'}
                  </Link>
                )}
              </>
            )}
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
          {view === 'fifo' ? (
            <div className="grid gap-2">
              <p className="text-sm text-ink-soft">
                ფილიალში ერთი პროდუქტის ორი პარტიაა და ვადები შემოსვლის რიგს არ მიჰყვება.
                <b> ძველი წინ</b> — ახალს უფრო გრძელი ვადა აქვს, ძველი წინ დადგეს და პირველი
                გაიყიდოს.
                <b> ახალი წინ</b> — ახალს უფრო მოკლე ვადა აქვს. ფილიალი ამ სიას „📲 ადგილზე
                შემოწმებაში“ მიიღებს (FIFO).
              </p>
              <DataGrid<FifoAlert & { id: string }>
                rows={fifo.map((f, i) => ({ ...f, id: String(i) }))}
                columns={fifoCols}
                height="max(22rem, calc(100dvh - 26rem))"
                fileName={`fifo-${on}`}
                rowId={(r) => r.id}
              />
            </div>
          ) : view === 'final' ? (
            <DataGrid<Flat>
              rows={flat}
              columns={finalCols}
              height="max(22rem, calc(100dvh - 26rem))"
              fileName={`vadebi-final-${on}`}
              rowId={(r) => String(r.barcode)}
              onExcel={() => excelFinal()}
            />
          ) : (
            <DataGrid<Batch>
              rows={shown}
              columns={columns}
              height="max(22rem, calc(100dvh - 26rem))"
              fileName={`vadebi-prognozi-${on}`}
              onExcel={excel}
            />
          )}
        </section>
      )}
    </div>
  );
}
