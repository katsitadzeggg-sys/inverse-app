import { shelfName } from '@/lib/shelf-name';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import type { Stocktake } from '@/types/database';
import { stockActData } from '@/lib/stock-act';
import { actSummary, actWork } from '@/lib/act-summary';
import PrintButton from './print-button';
import AssetsActView from './assets-act-view';
import ReviewActView from './review-act-view';
import BalanceTable from '../balance-table';
import ActSignatures from './act-signatures';

const money = (n: number) =>
  n.toLocaleString('ka-GE', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

/**
 * Stock count act laid out like Balance's "ინვენტარიზაცია" document:
 * number, date, warehouse; lines N · article · name · main barcode · unit ·
 * book · difference · counted · comment; totals and amounts at the bottom.
 * Printable with signature lines; downloadable as Excel in the same columns.
 */
export default async function StockAct({ params, searchParams }: PageProps<'/manage/[id]/act'>) {
  const { id } = await params;
  const { only } = await searchParams;
  const onlyDiff = only === 'diff';
  await requireSession();
  const supabase = await createClient();
  const { data: st } = await supabase
    .from('stocktakes')
    .select('*')
    .eq('id', id)
    .maybeSingle<Stocktake>();
  if (!st) notFound();
  if (st.kind === 'assets')
    return <AssetsActView supabase={supabase} st={st} onlyDiff={onlyDiff} />;
  if (st.form_kind === 'review')
    return (
      <ReviewActView
        supabase={supabase}
        st={st}
        view={only === 'all' || only === 'full' ? only : 'diff'}
      />
    );

  const act0 = await stockActData(supabase, id);
  const { lines: act, hasCost, totals: t, left, final } = act0;
  const summary = actSummary(act0, await actWork(supabase, id, act0.forms));
  const all = act.map((l) => ({
    ...l,
    shelves: l.shelves.map((s) => ({ ...s, code: shelfName(st.branch, s.code) })),
  }));
  const diffCount = all.filter((l) => l.diff !== 0).length;
  const lines = onlyDiff ? all.filter((l) => l.diff !== 0) : all;
  const date = new Date(st.count_date).toLocaleDateString('ka-GE');
  // Closed: the date and hour it was finished, in the title.
  const stamp = (t: string) =>
    new Date(t).toLocaleString('ka-GE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Tbilisi',
    });
  const finished = st.closed_at ? stamp(st.closed_at) : null;
  const opened = stamp(st.created_at);
  const field = 'rounded-[3px] border border-[#b9c2ce] bg-white px-2 py-1';

  return (
    <div className="grid gap-4">
      <div className="no-print flex flex-wrap items-center gap-2 print:hidden">
        <Link
          href={`/manage/${id}`}
          className="rounded-control border border-rule-strong px-4 py-2 text-base font-medium"
        >
          ← დაბრუნება
        </Link>
        <PrintButton />
        <a
          href={`/manage/${id}/act/xlsx${onlyDiff ? '?only=diff' : ''}`}
          className="rounded-control border border-rule-strong px-4 py-3 text-base font-medium"
        >
          ⬇ Excel (სააღრიცხვო ფორმით)
        </a>
      </div>

      <article
        id="stock-act"
        className="w-full overflow-hidden rounded-md border border-[#c5ccd6] bg-[#f4f6f9] text-[13px] text-[#1a202c] print:rounded-none print:border-0 print:bg-white"
      >
        {/* Title bar, as in Balance */}
        <div className="flex flex-wrap items-center gap-3 border-b border-[#c5ccd6] bg-white px-4 py-3 print:border-0 print:px-1 print:py-0">
          <h1 className="text-lg font-semibold print:text-[10pt]">
            ინვენტარიზაცია {st.number} · გაიხსნა {opened}
            {finished && ` · დასრულდა ${finished}`}
          </h1>
          <span className="text-sm text-[#2f855a] print:hidden">
            {st.status === 'open' ? '● მიმდინარე' : '✓ დახურული'}
          </span>
        </div>

        {/* On paper the same in one line: the number and date are in the title. */}
        <p className="hidden px-1 pb-1 print:block">
          საწყობი: <b>{st.branch ?? st.client_name ?? st.name}</b> · თარიღი: <b>{date}</b> ·
          ორგანიზაცია: <b>{st.client_name ?? st.name}</b>
          {st.address && <> · {st.address}</>}
        </p>
        <div className="grid gap-x-6 gap-y-2 px-4 py-3 sm:grid-cols-[auto_auto_1fr] print:hidden">
          <label className="flex items-center gap-2">
            <span className="text-[#4a5568]">ნომერი:</span>
            <span className={`${field} tabular-nums`}>{st.number}</span>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-[#4a5568]">თარიღი:</span>
            <span className={`${field} tabular-nums`}>{date}</span>
          </label>
          <label className="flex min-w-0 items-center gap-2">
            <span className="text-[#4a5568]">საწყობი:</span>
            <span className={`${field} min-w-0 flex-1 truncate`}>
              {st.branch ?? st.client_name ?? st.name}
            </span>
          </label>
          <p className="text-[#4a5568] sm:col-span-3">
            ორგანიზაცია: <b className="text-[#1a202c]">{st.client_name ?? st.name}</b>
            {st.address && <> · {st.address}</>}
          </p>
        </div>

        {/* The act in words: dates, shelves, SKUs, surplus and shortage. */}
        <div className="mx-4 mb-3 grid gap-1 rounded-[4px] border border-[#c5ccd6] bg-white px-4 py-3 text-[14px] leading-relaxed print:mx-1 print:mb-2 print:gap-0.5 print:border-0 print:p-0 print:text-[9pt] print:leading-snug">
          <h2 className="font-semibold">მოკლე შინაარსი</h2>
          {summary.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>

        {/* Tabs: all lines / differences only */}
        <div className="flex gap-1 px-4 print:hidden">
          <Link
            href={`/manage/${id}/act`}
            className={`rounded-t-[4px] border border-b-0 px-3 py-1.5 ${!onlyDiff ? 'border-[#c5ccd6] bg-white font-semibold' : 'border-transparent text-[#4a5568]'}`}
          >
            საქონელი ({all.length})
          </Link>
          <Link
            href={`/manage/${id}/act?only=diff`}
            className={`rounded-t-[4px] border border-b-0 px-3 py-1.5 ${onlyDiff ? 'border-[#c5ccd6] bg-white font-semibold' : 'border-transparent text-[#4a5568]'}`}
          >
            მხოლოდ სხვაობები ({diffCount})
          </Link>
        </div>

        <BalanceTable id={id} lines={lines} hasCost={hasCost} />

        {!final && left.qty > 0 && (
          <p className="mx-4 mt-3 rounded-[4px] border border-[#a78bfa] bg-[#f5f3ff] px-3 py-1.5 text-[#5b21b6] print:hidden">
            ⏳ <b>დარჩენილი</b> — {left.shelves > 0 && <>{left.shelves} თარო ჯერ არ დახურულა · </>}
            {left.skus} SKU · {left.qty.toLocaleString('ka-GE', { maximumFractionDigits: 2 })} ერთ.
            · {money(left.sum)} ₾. აქტში მხოლოდ დახურული თაროები და უკვე ნაპოვნი პროდუქციაა;
            ინვენტარიზაციის დახურვისას ყველა ხაზი ჩაითვლება.
          </p>
        )}
        {/* Amounts at the bottom, as in Balance */}
        <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-2 px-4 py-3">
          <span className="text-[#4a5568]">
            პოზიცია: <b className="text-[#1a202c]">{all.length}</b> · ემთხვევა:{' '}
            <b className="text-[#1a202c]">{all.length - diffCount}</b> · მეტობა:{' '}
            <b className="text-[#2b6cb0]">{all.filter((l) => l.diff > 0).length}</b> · დანაკლისი:{' '}
            <b className="text-[#c53030]">{all.filter((l) => l.diff < 0).length}</b>
          </span>
          {hasCost && (
            <>
              <label className="flex items-center gap-2">
                <span className="text-[#4a5568]">თანხა:</span>
                <span className={`${field} min-w-24 text-right tabular-nums`}>
                  {money(t.countedSum)}
                </span>
              </label>
              <label className="flex items-center gap-2">
                <span className="text-[#4a5568]">აღრიცხვის თანხა:</span>
                <span className={`${field} min-w-24 text-right tabular-nums`}>
                  {money(t.bookSum)}
                </span>
              </label>
            </>
          )}
        </div>
        {hasCost && (
          <p className="px-4 pb-3 text-right text-[#4a5568]">
            მეტობა <b className="text-[#2b6cb0]">{money(t.plusSum)} ₾</b> · დანაკლისი{' '}
            <b className="text-[#c53030]">{money(t.minusSum)} ₾</b>
          </p>
        )}
        <ActSignatures supabase={supabase} st={st} />
      </article>
    </div>
  );
}
