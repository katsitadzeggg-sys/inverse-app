import Link from 'next/link';
import type { SupabaseClient } from '@supabase/supabase-js';
import TopbarSlot from '@/components/topbar-slot';
import type { Stocktake } from '@/types/database';
import { loadReview } from '@/lib/review-doc';
import { setStocktakeArchived, setStocktakeStatus } from '@/app/(count)/count/actions';
import ButtonGroup from './button-group';
import ReviewView from './review-view';

export const reviewStamp = (t: string | null) =>
  t
    ? new Date(t).toLocaleString('ka-GE', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone: 'Asia/Tbilisi',
      })
    : '';

/** A re-check form opened: a document of its own, products first (Giorgi, 24.12). */
export default async function ReviewPage({
  supabase,
  st,
  members,
}: {
  supabase: SupabaseClient;
  st: Stocktake;
  members: React.ReactNode;
}) {
  const lines = await loadReview(supabase, st, { photos: true });
  const btn =
    'inline-flex items-center justify-center gap-1.5 rounded-full border border-rule-strong bg-paper px-4 py-2 text-sm font-medium text-ink';
  const open = st.status === 'open';
  // Finished: a new list of what still differs, to make the next document from.
  const { data: sibs } =
    !open && st.cycle_id
      ? await supabase
          .from('stocktakes')
          .select('id')
          .eq('cycle_id', st.cycle_id)
          .eq('kind', st.kind)
          .is('archived_at', null)
      : { data: null };
  return (
    <div className="grid gap-4">
      <TopbarSlot>
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <Link
            href={`/manage/stocktakes?kind=${st.kind}`}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-rule-strong text-lg"
            aria-label="დაბრუნება"
          >
            ←
          </Link>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold leading-tight">
              🔎 გადასამოწმებელი · {st.branch ?? st.client_name ?? st.name}
            </h1>
            <p className="mt-0.5 text-sm text-ink-faint">
              {st.number} · შეიქმნა {reviewStamp(st.created_at)} ·{' '}
              <b className={open ? 'text-[#8a5a00]' : 'text-[#155c39]'}>
                {open ? 'მიმდინარე' : `დახურული ${reviewStamp(st.closed_at)}`}
              </b>
            </p>
          </div>
        </div>
      </TopbarSlot>
      <div className="flex flex-wrap gap-4">
        <ButtonGroup title="გადასამოწმებელი">
          <div className="flex flex-wrap items-center gap-2">
            {open && (
              <Link
                href={`/count/${st.id}?m=stock`}
                className="inline-flex items-center justify-center rounded-full bg-[#1f7a4d] px-5 py-2 text-sm font-semibold text-white"
              >
                📱 დათვლაში შესვლა
              </Link>
            )}
            {open && members}
            {!!sibs?.length && (
              <Link
                href={`/manage/stocktakes/pool?kind=review&ids=${sibs.map((s) => s.id).join(',')}`}
                prefetch={false}
                className={btn}
              >
                ➕ ახალი გადამოწმება
              </Link>
            )}
            <Link href={`/manage/${st.id}?view=shelves`} className={btn}>
              🗂 თაროებით
            </Link>
          </div>
        </ButtonGroup>
        <ButtonGroup title="დოკუმენტი" tone="blue">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/manage/${st.id}/act`} className={btn}>
              🖨 აქტი და ხელმოწერა
            </Link>
            <a href={`/manage/${st.id}/act/xlsx`} className={btn}>
              📊 Excel
            </a>
          </div>
        </ButtonGroup>
      </div>
      <ReviewView
        rows={lines.map((l) => ({ ...l, when1: reviewStamp(l.at1), when2: reviewStamp(l.at2) }))}
        fileName={`${st.number}-gadamowmeba`}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <form action={setStocktakeStatus.bind(null, st.id, open ? 'closed' : 'open')}>
          <button type="submit" className={btn}>
            {open ? '🔒 დახურვა' : '↺ ხელახლა გახსნა'}
          </button>
        </form>
        <form action={setStocktakeArchived.bind(null, st.id, !st.archived_at)}>
          <button type="submit" className={btn}>
            {st.archived_at ? '↩ არქივიდან დაბრუნება' : '🗄 არქივში გადატანა'}
          </button>
        </form>
      </div>
    </div>
  );
}
