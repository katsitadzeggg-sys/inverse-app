'use client';

import { useMemo, useState } from 'react';
import readXlsxFile, { readSheetNames } from 'read-excel-file';
import writeXlsxFile from 'write-excel-file';
import { readDailyStock, type DailyStock } from '@/lib/daily-expiry';
import type { Batch } from '@/lib/expiry-forecast';
import type { Sheet } from '@/lib/expiry-sheets';
import {
  TONE_FILL,
  TONE_SHORT,
  TONE_TEXT,
  daysTo,
  isOutlet,
  summarize,
  tone,
  type Tone,
} from '@/lib/expiry-tone';
import ExpiryAnalytics, { DAILY_MARK, isDaily } from './expiry-analytics';
import { costsForBarcodes } from './actions';

const today = () => new Date().toISOString().slice(0, 10);
const dmy = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('.') : '—');
const n = (v: number) => v.toLocaleString('ka-GE', { maximumFractionDigits: 3 });
const ORDER: Tone[] = ['red', 'green', 'yellow', 'ok', 'unknown', 'none'];

/**
 * The branch's daily stock with expiry dates, as it comes by e-mail every day
 * (Giorgi, 17.12): drop the file in, see the colours and totals, save the
 * day to history. A new file for the same branch replaces yesterday's.
 * Read in the browser; only the totals are saved (and only on "save").
 */
export default function DailyView({ manager }: { manager: boolean }) {
  const [files, setFiles] = useState<DailyStock[]>([]);
  const [costs, setCosts] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [only, setOnly] = useState<Tone | null>(null);
  const [loc, setLoc] = useState<string | null>(null);
  const on = today();

  async function add(list: FileList | null) {
    if (!list?.length) return;
    setError(null);
    setBusy(true);
    const got: DailyStock[] = [];
    const bad: string[] = [];
    for (const f of Array.from(list)) {
      let found: DailyStock | null = null;
      try {
        for (const sheet of await readSheetNames(f)) {
          const rows = (await readXlsxFile(f, { sheet })) as Sheet['rows'];
          found = readDailyStock(rows, f.name);
          if (found) break;
        }
      } catch {
        found = null;
      }
      if (found) got.push(found);
      else bad.push(f.name);
    }
    if (bad.length)
      setError(
        `ვერ ვიცანი: ${bad.join(', ')}. საჭიროა სვეტები „შტრიხკოდი“, „სულ“ (ან თარიღიანი რაოდენობა) და „გასვლა“.`,
      );
    // The same branch again = today's file replaces the earlier one.
    setFiles((old) => [...old.filter((o) => !got.some((g) => g.location === o.location)), ...got]);
    const codes = got.flatMap((g) => g.lines.map((l) => l.barcode)).filter(Boolean);
    if (codes.length) {
      const c = await costsForBarcodes(codes).catch(() => ({}));
      setCosts((old) => ({ ...old, ...c }));
    }
    setBusy(false);
  }

  const batches: Batch[] = useMemo(
    () =>
      files.flatMap((f) =>
        f.lines.map((l) => {
          const unitCost = l.barcode && l.barcode in costs ? costs[l.barcode] : null;
          return {
            location: f.location,
            barcode: l.barcode,
            name: l.name,
            category: '',
            supplier: l.supplier,
            stock: l.qty,
            qty: l.qty,
            expiry: l.expiry,
            received: null,
            days: daysTo(l.expiry, on),
            band: l.noExpiry ? 'none' : l.expiry ? 'ok' : 'unknown',
            unitCost,
            value: unitCost != null ? Math.round(unitCost * l.qty * 100) / 100 : null,
            source: 'none',
            from: null,
            conflict: false,
            expiredStore: false,
          } satisfies Batch;
        }),
      ),
    [files, costs, on],
  );
  const summary = useMemo(() => summarize(batches, on), [batches, on]);
  const toneOf = (b: Batch) => tone(b.days, b.band, isOutlet(b.location));
  const shown = batches
    .filter((b) => (!loc || b.location === loc) && (!only || toneOf(b) === only))
    .sort(
      (a, b) =>
        ORDER.indexOf(toneOf(a)) - ORDER.indexOf(toneOf(b)) ||
        (a.expiry ?? '9999').localeCompare(b.expiry ?? '9999'),
    );
  const priced = batches.filter((b) => b.unitCost != null).length;
  const noCode = batches.filter((b) => !b.barcode).length;
  const label = (l: string) => `${l}${DAILY_MARK}`;
  const mine = new Set(files.map((f) => label(f.location)));

  async function excel() {
    const head = [
      'ფილიალი',
      'შტრიხკოდი',
      'დასახელება',
      'მომწოდებელი',
      'რაოდენობა',
      'გასვლა',
      'დღე',
      'ფერი',
      'ღირებულება ₾',
    ].map((value) => ({ value, fontWeight: 'bold' as const }));
    const body = shown.map((b) => {
      const t = toneOf(b);
      const fill = TONE_FILL[t];
      return [
        { value: b.location, type: String },
        { value: b.barcode, type: String },
        { value: b.name, type: String },
        { value: b.supplier, type: String },
        { value: b.qty, type: Number },
        b.expiry
          ? {
              value: new Date(`${b.expiry}T00:00:00Z`),
              type: Date,
              format: 'dd.mm.yyyy',
              backgroundColor: fill,
            }
          : { value: b.band === 'none' ? 'უვადო' : '', type: String },
        b.days != null ? { value: b.days, type: Number } : null,
        { value: TONE_SHORT[t], type: String, backgroundColor: fill },
        b.value != null ? { value: b.value, type: Number } : null,
      ];
    });
    await writeXlsxFile([head, ...body] as never, {
      fileName: `vadebi-dghiuri-${on}.xlsx`,
      sheet: 'ვადები',
      stickyRowsCount: 1,
    });
  }

  return (
    <div className="grid gap-4">
      <section className="grid gap-3 rounded-2xl bg-paper-sunk p-4">
        <p className="text-sm text-ink-soft">
          ატვირთე ფილიალის დღიური ნაშთი ვადებით — ის ფაილი, რომელიც ყოველდღე მეილზე მოდის
          (შტრიხკოდი, ნომენკლატურა, რაოდენობა, „გასვლა“). ფილიალის სახელს ფაილის სახელიდან ვიღებ
          („16.12.26_მელიქიშვილი“ → მელიქიშვილი). იმავე ფილიალის ახალი ფაილი წინას ცვლის. რამდენიმე
          ფილიალი ერთად შეიძლება.
        </p>
        <label className="w-fit cursor-pointer rounded-full bg-[#1f7a4d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#155c39]">
          {busy ? 'ვკითხულობ…' : '📥 დღიური ფაილის ატვირთვა (.xlsx)'}
          <input
            type="file"
            accept=".xlsx"
            multiple
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              add(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
        {error && <p className="text-sm text-mismatch">{error}</p>}
        {files.length > 0 && (
          <ul className="grid gap-1 text-sm">
            {files.map((f) => (
              <li key={f.location} className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{f.location}</span>
                <span className="text-ink-soft">
                  ნაშთი {dmy(f.date)} · {f.lines.length} პოზიცია
                  {f.skipped > 0 && ` · ${f.skipped} რაოდენობის გარეშე გამოტოვდა`}
                </span>
                <button
                  type="button"
                  className="text-xs text-ink-faint underline"
                  onClick={() => setFiles((o) => o.filter((x) => x.location !== f.location))}
                >
                  მოხსნა
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {files.length > 0 && (
        <>
          <ExpiryAnalytics
            summary={summary}
            outlet={false}
            on={on}
            label={label}
            manager={manager}
            history={(l) => isDaily(l) && mine.has(l)}
          />
          {summary.some((s) => s.outlet) && (
            <ExpiryAnalytics
              summary={summary}
              outlet
              on={on}
              label={label}
              manager={false}
              history={(l) => isDaily(l) && mine.has(l)}
            />
          )}
          <p className="text-xs text-ink-faint">
            ღირებულება აპის წიგნებიდან: ფასი აქვს {priced} პოზიციას {batches.length}-დან
            {noCode > 0 && ` · ${noCode} პოზიციას შტრიხკოდი არ აქვს`}. ფასის გარეშე პოზიციები
            რაოდენობაში ითვლება, ლარში — არა.
          </p>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            {files.length > 1 &&
              [null, ...files.map((f) => f.location)].map((l) => (
                <button
                  key={l ?? 'all'}
                  type="button"
                  onClick={() => setLoc(l)}
                  className={`rounded-full border px-3 py-1 ${loc === l ? 'border-ink bg-ink text-paper' : 'border-rule-strong'}`}
                >
                  {l ?? 'ყველა ფილიალი'}
                </button>
              ))}
            {[null, ...ORDER].map((t) => (
              <button
                key={t ?? 'all'}
                type="button"
                onClick={() => setOnly(t)}
                className="rounded-full border-2 px-3 py-1"
                style={{
                  background: t ? TONE_FILL[t] : undefined,
                  color: t ? TONE_TEXT[t] : undefined,
                  borderColor: only === t ? '#111827' : 'transparent',
                }}
              >
                {t ? TONE_SHORT[t] : 'ყველა'}
              </button>
            ))}
            <button
              type="button"
              onClick={excel}
              className="ml-auto rounded-full border border-rule-strong px-3 py-1"
            >
              ⬇ Excel
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-rule">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-paper-sunk text-left text-xs text-ink-soft">
                <tr>
                  {files.length > 1 && <th className="px-3 py-2">ფილიალი</th>}
                  <th className="px-3 py-2">დასახელება</th>
                  <th className="px-3 py-2">შტრიხკოდი</th>
                  <th className="px-3 py-2 text-right">რაოდ.</th>
                  <th className="px-3 py-2">გასვლა</th>
                  <th className="px-3 py-2 text-right">დღე</th>
                  <th className="px-3 py-2 text-right">₾</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((b, i) => {
                  const t = toneOf(b);
                  return (
                    <tr key={i} className="border-t border-rule/60">
                      {files.length > 1 && <td className="px-3 py-1.5">{b.location}</td>}
                      <td className="px-3 py-1.5">
                        {b.name}
                        {b.supplier && (
                          <span className="block text-xs text-ink-faint">{b.supplier}</span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 tabular-nums">
                        {b.barcode || <span className="text-mismatch">შტრიხკოდი არ აქვს</span>}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{n(b.qty)}</td>
                      <td
                        className="px-3 py-1.5 font-medium tabular-nums"
                        style={{ background: TONE_FILL[t], color: TONE_TEXT[t] }}
                      >
                        {b.band === 'none' ? 'უვადო' : dmy(b.expiry)}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{b.days ?? ''}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">
                        {b.value != null ? n(b.value) : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
