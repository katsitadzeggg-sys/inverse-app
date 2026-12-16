'use client';

import { useEffect, useState, useTransition } from 'react';
import {
  TONE_FILL,
  TONE_SHORT,
  TONE_TEXT,
  toneLabel,
  type LocationSummary,
  type Tone,
} from '@/lib/expiry-tone';
import {
  listExpirySnapshots,
  saveExpirySnapshot,
  type Snapshot,
  type SnapshotRow,
} from './actions';

/** Saved daily-file locations carry this mark, so they are kept apart from the weekly forecast. */
export const DAILY_MARK = ' · დღიური';
export const isDaily = (location: string) => location.endsWith(DAILY_MARK);

const SHOWN: Tone[] = ['red', 'green', 'yellow', 'ok', 'unknown'];
const OUTLET_SHOWN: Tone[] = ['red', 'ok', 'unknown'];

const gel = (n: number) => `${Math.round(n).toLocaleString('ka-GE')} ₾`;
const pcs = (n: number) => `${Math.round(n).toLocaleString('ka-GE')} ც`;
const dmy = (d: string) => d.slice(0, 10).split('-').reverse().join('.');

/**
 * The forecast on screen as numbers (Giorgi, 17.12): per location and colour,
 * how many and how much; "save" keeps them, and past saves are listed with
 * the change since the one before.
 */
export default function ExpiryAnalytics({
  summary,
  outlet,
  on,
  label,
  manager,
  history: keep = (loc) => !isDaily(loc),
}: {
  summary: LocationSummary[];
  /** The outlet tab: its own single rule (red under 15 days). */
  outlet: boolean;
  on: string;
  label: (loc: string) => string;
  manager: boolean;
  /** Which saved locations this table's history shows (daily files apart). */
  history?: (location: string) => boolean;
}) {
  const tones = outlet ? OUTLET_SHOWN : SHOWN;
  const rows = summary.filter((s) => s.outlet === outlet);
  const total = Object.fromEntries(
    tones.map((t) => [
      t,
      rows.reduce((a, s) => ({ qty: a.qty + s.tones[t].qty, value: a.value + s.tones[t].value }), {
        qty: 0,
        value: 0,
      }),
    ]),
  ) as Record<Tone, { qty: number; value: number }>;

  const [history, setHistory] = useState<Snapshot[] | null>(null);
  const [histErr, setHistErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    listExpirySnapshots().then((r) => {
      setHistory(r.snapshots);
      setHistErr(r.error ?? null);
    });
  }, []);

  function save() {
    const flat: SnapshotRow[] = summary.flatMap((s) =>
      (Object.keys(s.tones) as Tone[]).map((t) => ({
        location: label(s.location),
        outlet: s.outlet,
        tone: t,
        qty: s.tones[t].qty,
        value: s.tones[t].value,
        lines: s.tones[t].lines,
      })),
    );
    start(async () => {
      const r = await saveExpirySnapshot(on, flat);
      if (r.error) return setMsg(r.error);
      setMsg('✓ შენახულია');
      const h = await listExpirySnapshots();
      setHistory(h.snapshots);
    });
  }

  // History, for this tab: per save, the colours summed over its locations.
  const past = (history ?? [])
    .map((s) => {
      const mine = s.rows.filter((r) => r.outlet === outlet && keep(r.location));
      const by = Object.fromEntries(
        tones.map((t) => [
          t,
          mine
            .filter((r) => r.tone === t)
            .reduce((a, r) => ({ qty: a.qty + r.qty, value: a.value + r.value }), {
              qty: 0,
              value: 0,
            }),
        ]),
      ) as Record<Tone, { qty: number; value: number }>;
      return { s, by, has: mine.length > 0 };
    })
    .filter((x) => x.has);

  const cell = (t: Tone, v: { qty: number; value: number }, strong = false) => (
    <td
      key={t}
      className="px-3 py-2 text-right tabular-nums"
      style={{ background: TONE_FILL[t], color: TONE_TEXT[t], fontWeight: strong ? 700 : 500 }}
    >
      <div>{gel(v.value)}</div>
      <div className="text-xs opacity-80">{pcs(v.qty)}</div>
    </td>
  );

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {tones.map((t) => (
          <span key={t} className="flex items-center gap-1.5">
            <span
              className="inline-block h-3 w-3 rounded-sm border border-rule"
              style={{ background: TONE_FILL[t] ?? '#fff' }}
            />
            {toneLabel(t, outlet)}
          </span>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-rule">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-paper-sunk text-left text-xs text-ink-soft">
            <tr>
              <th className="px-3 py-2">{dmy(on)} — ლოკაცია</th>
              {tones.map((t) => (
                <th key={t} className="px-3 py-2 text-right" style={{ color: TONE_TEXT[t] }}>
                  {TONE_SHORT[t]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.location} className="border-t border-rule/60">
                <td className="px-3 py-2 font-medium">{label(s.location)}</td>
                {tones.map((t) => cell(t, s.tones[t]))}
              </tr>
            ))}
            {rows.length > 1 && (
              <tr className="border-t-2 border-rule-strong">
                <td className="px-3 py-2 font-semibold">სულ</td>
                {tones.map((t) => cell(t, total[t], true))}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        {manager && (
          <button
            type="button"
            onClick={save}
            disabled={pending}
            className="rounded-full bg-[#1f7a4d] px-4 py-2 font-semibold text-white hover:bg-[#155c39] disabled:opacity-50"
          >
            {pending ? 'ინახება…' : '💾 შედეგის შენახვა ისტორიაში'}
          </button>
        )}
        {msg && <span className={msg.startsWith('✓') ? 'text-match' : 'text-mismatch'}>{msg}</span>}
      </div>

      <details className="rounded-xl border border-rule p-3 text-sm" open={past.length > 0}>
        <summary className="cursor-pointer font-semibold">📈 წინა შედეგები ({past.length})</summary>
        {histErr ? (
          <p className="mt-2 text-ink-soft">{histErr}</p>
        ) : past.length === 0 ? (
          <p className="mt-2 text-ink-soft">
            ჯერ არაფერია შენახული. „💾 შენახვის“ შემდეგ აქ გამოჩნდება და ყოველ კვირას შეადარებ.
          </p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs text-ink-soft">
                <tr>
                  <th className="px-3 py-1">თარიღი</th>
                  {tones.map((t) => (
                    <th key={t} className="px-3 py-1 text-right" style={{ color: TONE_TEXT[t] }}>
                      {TONE_SHORT[t]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {past.map((x, i) => {
                  const prev = past[i + 1];
                  return (
                    <tr key={x.s.id} className="border-t border-rule/60">
                      <td className="px-3 py-1.5">
                        {dmy(x.s.forecastOn)}
                        <span className="block text-xs text-ink-faint">
                          შენახულია {dmy(x.s.createdAt)}
                        </span>
                      </td>
                      {tones.map((t) => {
                        const d = prev ? x.by[t].value - prev.by[t].value : 0;
                        return (
                          <td key={t} className="px-3 py-1.5 text-right tabular-nums">
                            {gel(x.by[t].value)}
                            <span className="block text-xs text-ink-faint">
                              {pcs(x.by[t].qty)}
                              {prev && Math.abs(d) >= 1 && (
                                <span className={d > 0 ? 'ml-1 text-mismatch' : 'ml-1 text-match'}>
                                  {d > 0 ? '▲' : '▼'} {gel(Math.abs(d))}
                                </span>
                              )}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-ink-faint">
              ▲ წითლად — ზრდა წინა შენახვასთან შედარებით, ▼ მწვანედ — კლება.
            </p>
          </div>
        )}
      </details>
    </div>
  );
}
