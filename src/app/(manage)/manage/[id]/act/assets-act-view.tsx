import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Stocktake } from '@/types/database';
import {
  ASSET_STATUS,
  CONDITION,
  CONDITION_TONE,
  loadAssetResult,
  type AssetStatus,
} from '@/lib/assets-result';
import PrintButton from './print-button';
import ActSignatures from './act-signatures';

const money = (n: number) =>
  n.toLocaleString('ka-GE', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

const STATUS_TONE: Record<AssetStatus, string> = {
  missing: 'text-mismatch',
  moved: 'text-review',
  surplus: 'text-[#1d4ed8]',
  found: 'text-match',
};

/**
 * Fixed-asset act on the page (the same data as its Excel): the register
 * against what was found — missing first, then moved, surplus and found —
 * with condition, room, responsible person, photos; totals and signature lines.
 */
export default async function AssetsActView({
  supabase,
  st,
  onlyDiff,
}: {
  supabase: SupabaseClient;
  st: Stocktake;
  onlyDiff: boolean;
}) {
  const all = await loadAssetResult(supabase, st.id);
  const order: AssetStatus[] = ['missing', 'moved', 'surplus', 'found'];
  const rows = (onlyDiff ? all.filter((r) => r.status !== 'found') : all).sort(
    (a, b) =>
      order.indexOf(a.status) - order.indexOf(b.status) ||
      (a.group ?? '').localeCompare(b.group ?? '', 'ka') ||
      a.invNo.localeCompare(b.invNo, 'ka', { numeric: true }),
  );
  const count = (s: AssetStatus) => all.filter((r) => r.status === s).length;
  const missingValue = all
    .filter((r) => r.status === 'missing')
    .reduce((t, r) => t + Number(r.value ?? 0) * Number(r.qty ?? 1), 0);
  const conditions = ['new', 'good', 'damaged', 'writeoff'].map((c) => [
    c,
    all.filter((r) => r.condition === c).length,
  ]) as [string, number][];
  const counters = [...new Set(all.map((r) => r.counter).filter(Boolean))] as string[];
  const date = new Date(st.count_date).toLocaleDateString('ka-GE');
  const th =
    'border-b border-r border-[#c5ccd6] px-2 py-1.5 font-normal text-[#4a5568] last:border-r-0';
  const td = 'border-b border-r border-[#e2e6ec] px-2 py-1 align-top last:border-r-0';
  const tab = (on: boolean) =>
    `rounded-t-[4px] border border-b-0 px-3 py-1.5 ${on ? 'border-[#c5ccd6] bg-white font-semibold' : 'border-transparent text-[#4a5568]'}`;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Link
          href={`/manage/${st.id}`}
          className="rounded-control border border-rule-strong px-4 py-2 text-base font-medium"
        >
          ← დაბრუნება
        </Link>
        <PrintButton />
        <a
          href={`/count/${st.id}/export`}
          className="rounded-control border border-rule-strong px-4 py-3 text-base font-medium"
        >
          ⬇ Excel
        </a>
      </div>

      <article
        id="stock-act"
        className="mx-auto w-full max-w-6xl overflow-hidden rounded-md border border-[#c5ccd6] bg-[#f4f6f9] text-[13px] text-[#1a202c] print:rounded-none print:border-0 print:bg-white"
      >
        <div className="border-b border-[#c5ccd6] bg-white px-4 py-3">
          <h1 className="text-lg font-semibold">
            ძირითადი საშუალებების ინვენტარიზაციის აქტი {st.number}
          </h1>
          <p className="text-[#4a5568]">
            თარიღი: <b className="text-[#1a202c]">{date}</b> · ობიექტი:{' '}
            <b className="text-[#1a202c]">{st.branch ?? st.client_name ?? st.name}</b>
            {st.client_name && (
              <>
                {' '}
                · ორგანიზაცია: <b className="text-[#1a202c]">{st.client_name}</b>
              </>
            )}
            {st.address && <> · {st.address}</>}
          </p>
        </div>

        {/* Summary: by result, by condition */}
        <div className="flex flex-wrap gap-2 px-4 py-3">
          {order.map((s) => (
            <div
              key={s}
              className="min-w-28 rounded-[4px] border border-[#c5ccd6] bg-white px-3 py-1.5"
            >
              <p className="text-[11px] text-[#4a5568]">{ASSET_STATUS[s]}</p>
              <p className={`text-lg font-semibold tabular-nums ${STATUS_TONE[s]}`}>{count(s)}</p>
            </div>
          ))}
          {conditions.map(([c, n]) => (
            <div
              key={c}
              className="min-w-28 rounded-[4px] border border-[#c5ccd6] bg-white px-3 py-1.5"
            >
              <p className="text-[11px] text-[#4a5568]">{CONDITION[c]}</p>
              <p className={`text-lg font-semibold tabular-nums ${CONDITION_TONE[c]}`}>{n}</p>
            </div>
          ))}
          {missingValue > 0 && (
            <div className="min-w-28 rounded-[4px] border border-[#c5ccd6] bg-white px-3 py-1.5">
              <p className="text-[11px] text-[#4a5568]">დაკარგულის ღირებულება, ₾</p>
              <p className="text-lg font-semibold tabular-nums text-mismatch">
                {money(missingValue)}
              </p>
            </div>
          )}
        </div>

        <div className="flex gap-1 px-4 print:hidden">
          <Link href={`/manage/${st.id}/act`} className={tab(!onlyDiff)}>
            ყველა ({all.length})
          </Link>
          <Link href={`/manage/${st.id}/act?only=diff`} className={tab(onlyDiff)}>
            მხოლოდ სხვაობები ({all.length - count('found')})
          </Link>
        </div>

        <div className="overflow-x-auto border-y border-[#c5ccd6] bg-white">
          <table className="w-full min-w-[1000px] border-collapse">
            <thead className="bg-[#eef1f5] text-left">
              <tr>
                <th className={`${th} w-10 text-center`}>N</th>
                <th className={th}>ინვ. №</th>
                <th className={th}>დასახელება</th>
                <th className={th}>ჯგუფი</th>
                <th className={th}>ოთახი (რეესტრი → ფაქტ.)</th>
                <th className={th}>პასუხისმგებელი</th>
                <th className={th}>მდგომარეობა</th>
                <th className={`${th} text-right`}>რაოდ.</th>
                <th className={th}>შედეგი</th>
                <th className={th}>📷</th>
                <th className={th}>შენიშვნა</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={`${r.invNo}-${r.checkId ?? i}`}
                  className="break-inside-avoid even:bg-[#fafbfc]"
                >
                  <td className={`${td} text-center text-[#718096]`}>{i + 1}</td>
                  <td className={`${td} tabular-nums`}>{r.invNo}</td>
                  <td className={td}>
                    {r.name}
                    {r.serial && (
                      <span className="block text-[11px] text-[#718096]">S/N {r.serial}</span>
                    )}
                    {r.accountingNo && (
                      <span className="block text-[11px] text-[#718096]">
                        ბუღ. № {r.accountingNo}
                      </span>
                    )}
                  </td>
                  <td className={`${td} text-[#4a5568]`}>{r.group}</td>
                  <td className={td}>
                    {r.registerRoom ?? '—'}
                    {r.actualRoom && r.status === 'moved' && <> → {r.actualRoom}</>}
                  </td>
                  <td className={td}>{r.responsible}</td>
                  <td className={`${td} ${r.condition ? CONDITION_TONE[r.condition] : ''}`}>
                    {r.condition ? CONDITION[r.condition] : ''}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{r.qty ?? 1}</td>
                  <td className={`${td} font-semibold ${STATUS_TONE[r.status]}`}>
                    {ASSET_STATUS[r.status]}
                  </td>
                  <td className={`${td} text-center tabular-nums`}>
                    {r.photos + r.videos > 0 ? r.photos + r.videos : ''}
                  </td>
                  <td className={`${td} text-[#4a5568]`}>
                    {r.needsLabel && 'სტიკერი სჭირდება. '}
                    {r.note}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Signatures, as on a paper act */}
        <div className="grid gap-6 px-4 py-6 sm:grid-cols-2">
          <div className="grid gap-4">
            <p className="font-semibold">კომისია:</p>
            {[0, 1, 2].map((k) => (
              <p key={k}>______________________ / ______________________</p>
            ))}
          </div>
          <div className="grid gap-4">
            <p className="font-semibold">მატერიალურად პასუხისმგებელი პირი:</p>
            <p>______________________ / ______________________</p>
            {counters.length > 0 && (
              <p className="text-[#4a5568]">აღწერეს: {counters.join(', ')}</p>
            )}
          </div>
        </div>
        <ActSignatures supabase={supabase} st={st} />
      </article>
    </div>
  );
}
