import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Stocktake } from '@/types/database';
import { loadReview } from '@/lib/review-doc';
import { reviewTotals } from '@/lib/review-lines';
import { actFigures, loadFullAct, type FullGroup } from '@/lib/full-act';
import { hasSalePrices } from '@/lib/features';
import { unitWord } from '@/lib/stock-act';
import { actPeople, peopleToChoose } from '@/lib/act-people';
import { actWork } from '@/lib/act-summary';
import { stocktakeFamily } from '@/lib/stage';
import ActPeopleForm from './act-people-form';
import PageCount from './page-count';
import ActSignatures from './act-signatures';
import PrintButton from './print-button';

const q = (v: number | null) =>
  v == null
    ? '—'
    : Number(v).toLocaleString('en-US', { maximumFractionDigits: 3, useGrouping: false });
const money = (v: number) =>
  v.toLocaleString('ka-GE', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

const count = (v: number) =>
  v.toLocaleString('ka-GE', { maximumFractionDigits: 3 }).replace(/\u00a0/g, ' ');
/** The automatic date for the calendar: closed that day, else today, in Tbilisi. */
const isoDay = (t: string | null) =>
  (t ? new Date(t) : new Date()).toLocaleDateString('sv-SE', { timeZone: 'Asia/Tbilisi' });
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

/** The longer lists come in this order (Giorgi, 30.12): differences, proved right, right at once. */
const GROUPS: FullGroup[] = ['none', 'diff', 'again', 'ok'];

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
  const [lines, full, people, choose, work] = await Promise.all([
    loadReview(supabase, st),
    // Every list is a part of the whole count: the text speaks of all of it.
    loadFullAct(supabase, st, unitWord),
    actPeople(supabase, st.id),
    peopleToChoose(supabase, st.company_id, st.client_name),
    // From the first line of the whole count to the last one of its forms.
    stocktakeFamily(supabase, st.id).then((f) => {
      const root = f.find((s) => !s.form_kind)?.id ?? st.id;
      return actWork(
        supabase,
        root,
        f.filter((s) => s.id !== root),
      );
    }),
  ]);
  const org = people?.org || choose.last?.org || st.client_name || st.name;
  const address = people?.address || st.address || '';
  const place = [st.branch, address].filter(Boolean).join(', ');
  const t = reviewTotals(lines);
  const f = actFigures(full);
  const none = f.checked - f.found - f.missing;
  const net = f.plus.sum + f.minus.sum;
  const whole = view === 'full';
  const rows: Row[] = whole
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
  const parts = GROUPS.map((key) => ({
    key,
    rows: rows.filter((r) => r.group === key),
  })).filter((p) => p.rows.length);
  const from = parts.map((_, i) => parts.slice(0, i).reduce((n, p) => n + p.rows.length, 0));
  const todo = parts.find((p) => p.key === 'none')?.rows.length ?? 0;

  const th = 'border border-[#c5ccd6] px-2 py-1 text-left font-semibold';
  const td = 'border border-[#c5ccd6] px-2 py-1';
  const tab = (on: boolean) =>
    `whitespace-nowrap rounded-control border px-3 py-2 text-sm font-medium ${on ? 'border-ink bg-ink text-paper' : 'border-rule-strong'}`;
  return (
    <div className="grid gap-4">
      {/* Above everything: without the names the act is not ready (Giorgi, 30.12). */}
      <ActPeopleForm
        key={JSON.stringify(people)}
        stocktakeId={st.id}
        start={{
          org,
          address,
          names: people?.names ?? choose.last?.names ?? [],
          // The calendar opens on the date the act shows.
          act_date: people?.act_date ?? isoDay(st.closed_at),
        }}
        team={choose.team}
        filled={!!people?.names.some(Boolean)}
      />
      <div className="no-print flex flex-wrap items-center gap-2 print:hidden">
        <Link
          href={`/manage/${st.id}`}
          className="whitespace-nowrap rounded-control border border-rule-strong px-3 py-2 text-sm font-medium"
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
          სრული აღწერა ({full.length})
        </Link>
      </div>
      <article
        id="stock-act"
        className="mx-auto w-full max-w-6xl overflow-hidden rounded-md border border-[#c5ccd6] bg-white text-[13px] text-[#1a202c] print:rounded-none print:border-0"
      >
        <div className="grid gap-1 border-b border-[#c5ccd6] px-4 py-3">
          <h1 className="text-center text-lg font-semibold">ინვენტარიზაციის აქტი № {st.number}</h1>
          {/* The words of the act (Giorgi, 30.12), after the official results act (form INV-2). */}
          <ol className="grid list-decimal gap-1 pl-5 text-[14px] leading-relaxed print:text-[9pt] print:leading-snug">
            <li>
              აღწერა ჩატარდა კომპანიაში <b>{org}</b>
              {place && (
                <>
                  , ობიექტზე: <b>{place}</b>
                </>
              )}
              .{' '}
              {work.from && work.to && (
                <>
                  აღწერა მიმდინარეობდა <b>{day(work.from)}</b>-დან <b>{day(work.to)}</b>-მდე.
                </>
              )}
            </li>
            <li>
              აქტი შედგენილია <PageCount of={`${view} ${rows.length} ${JSON.stringify(people)}`} />{' '}
              გვერდზე.
            </li>
            <li>
              დანართში მოყვანილია პროდუქტების ბუღალტრული და ფაქტიური ნაშთი, სხვაობა, დათვლის თარიღი
              და ადგილმდებარეობა. დანართი აქტის განუყოფელი ნაწილია.
            </li>
            <li>
              აღწერაში მონაწილე პირები გაეცნენ აქტსა და დანართს, ეთანხმებიან აღწერის შედეგებს და
              ამას ხელმოწერით ადასტურებენ.
            </li>
            <li>
              აღწერის შედეგი: შემოწმდა <b>{count(f.checked)}</b> SKU, ადგილზე დაითვალა{' '}
              <b>{count(f.found)}</b> SKU,{' '}
              {f.units.map(([u, v], i) => (
                <span key={u}>
                  {i > 0 && ' და '}
                  <b>{count(v)}</b> {u}
                </span>
              ))}
              , ღირებულებით <b>{money(f.value)} ₾</b>.{' '}
              {f.missing > 0 && (
                <>
                  ადგილზე ვერ მოიძებნა <b>{count(f.missing)}</b> SKU, რომელიც ბუღალტრულ ნაშთში
                  ირიცხებოდა.{' '}
                </>
              )}
              {none > 0 && (
                <>
                  <b>{count(none)}</b> SKU-ს ნაშთი ნული იყო და ადგილზეც არ აღმოჩნდა.{' '}
                </>
              )}
              სხვაობა დაფიქსირდა <b>{count(f.plus.n + f.minus.n)}</b> SKU-ზე: მეტობა{' '}
              <b>{count(f.plus.n)}</b> SKU, <b className="text-[#2b6cb0]">{money(f.plus.sum)} ₾</b>;
              დანაკლისი <b>{count(f.minus.n)}</b> SKU,{' '}
              <b className="text-[#c53030]">{money(f.minus.sum)} ₾</b>; საბოლოო სხვაობა{' '}
              <b>{money(net)} ₾</b>.
              {f.noCost > 0 && ` ${count(f.noCost)} SKU-ს ფასი არ აქვს და თანხებში არ შედის.`}
              <br />
              ფაქტიური ნაშთი არის 1-ელ პუნქტში მითითებულ თარიღებში ადგილზე დათვლილი რაოდენობა.
              ბუღალტრული ნაშთი და ფასები მიღებულია კომპანიის ბუღალტერიისგან. სხვაობა ამ ორი ნაშთის
              შედარებით დადგინდა.
              {hasSalePrices(st.company_id) &&
                ' თანხები გაანგარიშებულია საქონლის გასაყიდი ფასებით და თვითღირებულებით განსაზღვრულ ზარალს არ წარმოადგენს.'}
            </li>
          </ol>
        </div>
        {(whole ? todo : t.todo) > 0 && (
          <p className="mx-4 mt-3 rounded-[4px] border border-[#f6ad55] bg-[#fffaf0] px-3 py-1.5 text-[#9c4221]">
            {whole ? todo : t.todo} პროდუქტი ჯერ ბოლომდე არ გადათვლილა. მათი სხვაობა ჯამში არ შედის.
          </p>
        )}
        <div className="overflow-x-auto px-4 py-3">
          <p className="pb-1 text-right font-semibold">დანართი</p>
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
                    <td className={td}>
                      {r.shelves.map((v, i) => (
                        <span key={v}>
                          {i > 0 && ', '}
                          <span className="whitespace-nowrap">{v}</span>
                        </span>
                      ))}
                      {!r.shelves.length && '—'}
                    </td>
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
        {/* One block that no page break divides. */}
        <div className="inline-block w-full break-inside-avoid">
          <ActSignatures supabase={supabase} st={st} people={people} />
        </div>
      </article>
    </div>
  );
}
