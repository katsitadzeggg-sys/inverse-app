import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Stocktake } from '@/types/database';
import { loadReview } from '@/lib/review-doc';
import { reviewTotals } from '@/lib/review-lines';
import { loadFullAct, type FullGroup } from '@/lib/full-act';
import { unitWord } from '@/lib/stock-act';
import { reviewStamp } from '../review-page';
import ActSignatures from './act-signatures';
import PrintButton from './print-button';

const q = (v: number | null) =>
  v == null
    ? '—'
    : Number(v).toLocaleString('en-US', { maximumFractionDigits: 3, useGrouping: false });
const money = (v: number) =>
  v.toLocaleString('ka-GE', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('ka-GE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'Asia/Tbilisi',
      })
    : '—';

type Row = {
  id: string;
  code: string;
  name: string;
  unit: string;
  shelves: string[];
  book: number;
  fact: number | null;
  diff: number | null;
  cost: number | null;
  at: string | null;
  again: boolean;
  missed: boolean;
  partly?: boolean;
  group: FullGroup;
};
export type ActViewKind = 'diff' | 'all' | 'full';

/** The parts of the longer lists, in this order (Giorgi, 30.12). */
const GROUPS: [FullGroup, string][] = [
  ['none', 'ჯერ არ გადათვლილა'],
  ['diff', 'სხვაობები'],
  ['again', 'გადამოწმდა და სიზუსტე დადასტურდა'],
  ['ok', 'თავიდანვე სწორი იყო'],
];

/**
 * The re-check act in three lengths: only the differences, the whole re-check
 * list, or the full count with the differences on top. Signed below.
 */
export default async function ReviewActView({
  supabase,
  st,
  view,
}: {
  supabase: SupabaseClient;
  st: Stocktake;
  view: ActViewKind;
}) {
  const [lines, full] = await Promise.all([
    loadReview(supabase, st),
    view === 'full' ? loadFullAct(supabase, st, unitWord) : null,
  ]);
  const t = reviewTotals(lines);
  const rows: Row[] = full
    ? full.map((r) => ({ ...r, id: r.pid }))
    : lines
        .filter((l) => view === 'all' || l.status === 'diff')
        .map((l) => ({
          id: l.id,
          code: l.code,
          name: l.name,
          unit: l.unit,
          shelves: l.shelves2.length ? l.shelves2 : l.shelves1,
          book: l.book,
          fact: l.second,
          diff: l.partly ? null : l.diff,
          cost: l.cost,
          at: l.at2,
          again: l.second !== null,
          missed: !!l.missed,
          partly: l.partly,
          group: l.status === 'todo' ? 'none' : l.status === 'diff' ? 'diff' : 'again',
        }));
  // One numbering through all the parts.
  const parts = GROUPS.map(([key, title]) => ({
    key,
    title,
    rows: rows.filter((r) => r.group === key),
  })).filter((p) => p.rows.length);
  const from = parts.map((_, i) => parts.slice(0, i).reduce((n, p) => n + p.rows.length, 0));
  const differ = rows.filter((r) => r.diff);
  const sum = (sign: 1 | -1) =>
    differ.reduce((s, r) => (r.diff! * sign > 0 ? s + r.diff! * (r.cost ?? 0) : s), 0);
  const noCost = differ.filter((r) => !r.cost).length;
  const moved = full?.filter((r) => r.moved).length ?? 0;
  const n = (g: FullGroup) => parts.find((p) => p.key === g)?.rows.length ?? 0;

  const th = 'border border-[#c5ccd6] px-2 py-1 text-left font-semibold';
  const td = 'border border-[#c5ccd6] px-2 py-1';
  const tab = (on: boolean) =>
    `rounded-control border px-4 py-2 text-base font-medium ${on ? 'border-ink bg-ink text-paper' : 'border-rule-strong'}`;
  return (
    <div className="grid gap-4">
      <div className="no-print flex flex-wrap items-center gap-2 print:hidden">
        <Link
          href={`/manage/${st.id}`}
          className="rounded-control border border-rule-strong px-4 py-2 text-base font-medium"
        >
          ← დაბრუნება
        </Link>
        <PrintButton />
        <Link href={`/manage/${st.id}/act`} className={tab(view === 'diff')}>
          მხოლოდ სხვაობები ({t.diff})
        </Link>
        <Link href={`/manage/${st.id}/act?only=all`} className={tab(view === 'all')}>
          გადათვლილი სხვაობები (გადასამოწმებელი) ({t.all})
        </Link>
        <Link
          href={`/manage/${st.id}/act?only=full`}
          prefetch={false}
          className={tab(view === 'full')}
        >
          სრული აღწერა{full && ` (${full.length})`}
        </Link>
      </div>
      <article
        id="stock-act"
        className="mx-auto w-full max-w-6xl overflow-hidden rounded-md border border-[#c5ccd6] bg-white text-[13px] text-[#1a202c] print:rounded-none print:border-0"
      >
        <div className="grid gap-1 border-b border-[#c5ccd6] px-4 py-3">
          <h1 className="text-lg font-semibold">
            {full ? 'სრული აღწერის აქტი' : 'გადამოწმების აქტი'} {st.number}
          </h1>
          <p>
            საწყობი: <b>{st.branch ?? st.client_name ?? st.name}</b> · ორგანიზაცია:{' '}
            <b>{st.client_name ?? st.name}</b>
          </p>
          <p>
            შეიქმნა {reviewStamp(st.created_at)}
            {st.closed_at && ` · დასრულდა ${reviewStamp(st.closed_at)}`}
          </p>
          {full ? (
            <p>
              სულ: <b>{full.length}</b> · სხვაობა: <b>{n('diff')}</b> · გადამოწმდა და დადასტურდა:{' '}
              <b>{n('again')}</b> · თავიდანვე სწორი: <b>{n('ok')}</b>
              {n('none') > 0 && (
                <>
                  {' '}
                  · არ გადათვლილა: <b>{n('none')}</b>
                </>
              )}
            </p>
          ) : (
            <p>
              სულ: <b>{t.all}</b> · დაემთხვა: <b>{t.ok}</b> · დადასტურებული სხვაობა: <b>{t.diff}</b>{' '}
              · არ გადათვლილა: <b>{t.todo}</b>
            </p>
          )}
        </div>
        {(full ? n('none') : t.todo) > 0 && (
          <p className="mx-4 mt-3 rounded-[4px] border border-[#f6ad55] bg-[#fffaf0] px-3 py-1.5 text-[#9c4221]">
            {full ? n('none') : t.todo} პროდუქტი ჯერ ბოლომდე არ გადათვლილა. მათი სხვაობა ჯამში არ
            შედის.
          </p>
        )}
        <div className="overflow-x-auto px-4 py-3">
          <table className="w-full border-collapse">
            <thead className="bg-[#eef1f5]">
              <tr>
                {[
                  'N',
                  'ნომენკლატურა',
                  'ბარკოდი',
                  'ერთ.',
                  'თარო',
                  'თარიღი',
                  'ბუღალტრული ნაშთი',
                  'ფაქტიური ნაშთი',
                  'სხვაობა',
                  'თანხა ₾',
                ].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            {parts.map((p, k) => (
              <tbody key={p.key}>
                {view !== 'diff' && (
                  <tr className="break-after-avoid bg-[#e6efe9]">
                    <td colSpan={10} className={`${td} font-semibold`}>
                      {p.title} ({p.rows.length})
                    </td>
                  </tr>
                )}
                {p.rows.map((r, i) => (
                  <tr key={r.id} className="break-inside-avoid">
                    <td className={td}>{from[k] + i + 1}</td>
                    <td className={td}>
                      {r.name}
                      {(r.missed || r.again) && (
                        <sup className="ml-0.5 font-semibold">
                          {[r.missed && '1', r.again && '2'].filter(Boolean).join(', ')}
                        </sup>
                      )}
                    </td>
                    <td className={td}>{r.code}</td>
                    <td className={td}>{r.unit}</td>
                    <td className={td}>{r.shelves.join(', ') || '—'}</td>
                    <td className={`${td} whitespace-nowrap`}>{day(r.at)}</td>
                    <td className={`${td} text-right`}>{q(r.book)}</td>
                    <td className={`${td} text-right font-semibold`}>{q(r.fact)}</td>
                    <td
                      className={`${td} text-right font-semibold ${(r.diff ?? 0) < 0 ? 'text-[#c53030]' : (r.diff ?? 0) > 0 ? 'text-[#2b6cb0]' : ''}`}
                    >
                      {r.partly ? 'ნაწილობრივ' : q(r.diff)}
                    </td>
                    <td className={`${td} text-right`}>
                      {r.diff && r.cost ? money(r.diff * r.cost) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
          {!rows.length && <p className="py-3">დადასტურებული სხვაობა არ არის.</p>}
        </div>
        <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-1 px-4 pb-2">
          <div className="grid max-w-3xl gap-0.5 text-[#4a5568]">
            {rows.some((r) => r.missed) && (
              <p>
                <sup>1</sup> გამორჩენილების ძებნისას დათვლილი
              </p>
            )}
            {rows.some((r) => r.again) && (
              <p>
                <sup>2</sup> მეორედ დათვლილი (გადამოწმებული)
              </p>
            )}
            {moved > 0 && (
              <p>
                {moved} პროდუქტს ბუღალტრული ნაშთი დათვლის დროისთვის უწერია: მაშინ დაემთხვა, ნაშთი
                მხოლოდ შემდეგ შეიცვალა.
              </p>
            )}
          </div>
          <p className="ml-auto text-right">
            მეტობა <b className="text-[#2b6cb0]">{money(sum(1))} ₾</b> · დანაკლისი{' '}
            <b className="text-[#c53030]">{money(sum(-1))} ₾</b>
            {noCost > 0 && ` · ${noCost} პროდუქტს ფასი არ აქვს, თანხაში არ არის`}
          </p>
        </div>
        <ActSignatures supabase={supabase} st={st} />
      </article>
    </div>
  );
}
