import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Stocktake } from '@/types/database';
import { loadReview } from '@/lib/review-doc';
import { reviewTotals } from '@/lib/review-lines';
import { reviewStamp } from '../review-page';
import ActSignatures from './act-signatures';
import PrintButton from './print-button';

const q = (v: number | null) =>
  v == null
    ? '—'
    : Number(v).toLocaleString('en-US', { maximumFractionDigits: 3, useGrouping: false });
const money = (v: number) =>
  v.toLocaleString('ka-GE', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

/** The re-check act: confirmed differences by default, every line on request; signed below. */
export default async function ReviewActView({
  supabase,
  st,
  all,
}: {
  supabase: SupabaseClient;
  st: Stocktake;
  all: boolean;
}) {
  const lines = await loadReview(supabase, st);
  const t = reviewTotals(lines);
  const shown = all ? lines : lines.filter((l) => l.status === 'diff');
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
        <Link href={`/manage/${st.id}/act`} className={tab(!all)}>
          სხვაობები ({t.diff})
        </Link>
        <Link href={`/manage/${st.id}/act?only=all`} className={tab(all)}>
          ყველა ({t.all})
        </Link>
      </div>
      <article
        id="stock-act"
        className="mx-auto w-full max-w-6xl overflow-hidden rounded-md border border-[#c5ccd6] bg-white text-[13px] text-[#1a202c] print:rounded-none print:border-0"
      >
        <div className="grid gap-1 border-b border-[#c5ccd6] px-4 py-3">
          <h1 className="text-lg font-semibold">გადამოწმების აქტი {st.number}</h1>
          <p>
            საწყობი: <b>{st.branch ?? st.client_name ?? st.name}</b> · ორგანიზაცია:{' '}
            <b>{st.client_name ?? st.name}</b>
          </p>
          <p>
            შეიქმნა {reviewStamp(st.created_at)}
            {st.closed_at && ` · დასრულდა ${reviewStamp(st.closed_at)}`}
          </p>
          <p>
            სულ: <b>{t.all}</b> · დაემთხვა: <b>{t.ok}</b> · დადასტურებული სხვაობა: <b>{t.diff}</b> ·
            არ გადათვლილა: <b>{t.todo}</b>
          </p>
        </div>
        {t.todo > 0 && (
          <p className="mx-4 mt-3 rounded-[4px] border border-[#f6ad55] bg-[#fffaf0] px-3 py-1.5 text-[#9c4221]">
            {t.todo} პროდუქტი ჯერ ბოლომდე არ გადათვლილა. მათი სხვაობა ჯამში არ შედის.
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
                  'ნაშთი',
                  'I დათვლა',
                  'II დათვლა',
                  'სხვაობა',
                  'თანხა ₾',
                  'ვინ გადათვალა',
                ].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((l, i) => (
                <tr key={l.id} className="break-inside-avoid">
                  <td className={td}>{i + 1}</td>
                  <td className={td}>{l.name}</td>
                  <td className={td}>{l.code}</td>
                  <td className={td}>{l.unit}</td>
                  <td className={td}>{(l.shelves2.length ? l.shelves2 : l.shelves1).join(', ')}</td>
                  <td className={`${td} text-right`}>{q(l.book)}</td>
                  <td className={`${td} text-right`}>{q(l.first)}</td>
                  <td className={`${td} text-right font-semibold`}>{q(l.second)}</td>
                  <td
                    className={`${td} text-right font-semibold ${(l.diff ?? 0) < 0 ? 'text-[#c53030]' : 'text-[#2b6cb0]'}`}
                  >
                    {l.partly ? 'ნაწილობრივ' : q(l.diff)}
                  </td>
                  <td className={`${td} text-right`}>
                    {l.status === 'diff' && l.diff && l.cost ? money(l.diff * l.cost) : ''}
                  </td>
                  <td className={td}>{l.by2.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && <p className="py-3">დადასტურებული სხვაობა არ არის.</p>}
        </div>
        <p className="px-4 pb-2 text-right">
          მეტობა <b className="text-[#2b6cb0]">{money(t.plusSum)} ₾</b> · დანაკლისი{' '}
          <b className="text-[#c53030]">{money(t.minusSum)} ₾</b>
          {t.noCost > 0 && ` · ${t.noCost} პროდუქტს ფასი არ აქვს, თანხაში არ არის`}
        </p>
        <ActSignatures supabase={supabase} st={st} />
      </article>
    </div>
  );
}
