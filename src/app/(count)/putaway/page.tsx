import { requireSession } from '@/lib/session';
import { listPutaways, putawaySites } from './actions';
import TopbarSlot from '@/components/topbar-slot';
import PutawayForm from './putaway-form';
import PutawayList from './putaway-list';

export const metadata = { title: 'დადება' };

/**
 * 📥 Putaway (Giorgi, 19.12): goods that arrived are put on a shelf and
 * recorded — product, quantity, expiry, shelf, photo. A module of its own:
 * the stocktakes' book and counts are not touched.
 */
export default async function PutawayPage({
  searchParams,
}: {
  searchParams: Promise<{ site?: string; days?: string }>;
}) {
  const { site, days } = await searchParams;
  const { profile, company, canWrite } = await requireSession();
  const manager = profile.role === 'owner' || profile.role === 'admin';
  const sites = await putawaySites();
  const nDays = [1, 7, 30].includes(Number(days)) ? Number(days) : 1;
  const list = await listPutaways({ siteId: site || undefined, days: nDays });

  return (
    // A manager on a computer: the form on the left, what was put away on the right.
    <div
      data-wide={manager ? '' : undefined}
      className={`grid gap-5 ${manager ? 'mx-auto w-full max-w-xl lg:max-w-none lg:grid-cols-2 lg:items-start' : ''}`}
    >
      {manager && (
        <TopbarSlot>
          <h1 className="text-2xl font-semibold">📥 თაროზე დადება</h1>
        </TopbarSlot>
      )}
      <h1 className={`text-xl font-semibold ${manager ? 'lg:hidden' : ''}`}>📥 თაროზე დადება</h1>
      {list.error ? (
        <p className="rounded-control border border-rule/70 bg-paper-sunk px-3 py-3 text-sm">
          {list.error}
        </p>
      ) : (
        <>
          {canWrite && <PutawayForm companyId={company.id} sites={sites} />}
          <PutawayList
            lines={list.lines}
            manager={list.manager}
            sites={sites}
            site={site ?? ''}
            days={nDays}
          />
        </>
      )}
    </div>
  );
}
