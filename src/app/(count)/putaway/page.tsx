import PutawayView from './putaway-view';

export const metadata = { title: 'დადება' };

/** 📥 Putaway, from the menu. */
export default function PutawayPage({
  searchParams,
}: {
  searchParams: Promise<{ site?: string; days?: string }>;
}) {
  return <PutawayView searchParams={searchParams} />;
}
