import { requireSession } from '@/lib/session';
import TopbarSlot from '@/components/topbar-slot';
import PutawayView from '../../putaway/putaway-view';
import CountTabs, { modsOf } from '../count-tabs';

export const metadata = { title: 'დადება' };

/** 📥 Putaway inside the counting section: the same screen under its tabs. */
export default async function CountPutaway({
  searchParams,
}: {
  searchParams: Promise<{ site?: string; days?: string }>;
}) {
  const { profile } = await requireSession();
  const manager = profile.role === 'owner' || profile.role === 'admin';
  return (
    <div className="grid gap-5">
      {manager && (
        <TopbarSlot>
          <h1 className="text-2xl font-semibold">დათვლა</h1>
        </TopbarSlot>
      )}
      <div className="mx-auto w-full max-w-xl lg:max-w-2xl">
        <CountTabs mods={modsOf(profile.modules)} current="putaway" />
      </div>
      <PutawayView searchParams={searchParams} base="/count/putaway" />
    </div>
  );
}
