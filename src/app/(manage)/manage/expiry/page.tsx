import { requireSession } from '@/lib/session';
import ExpiryTabs from './expiry-tabs';

export const metadata = { title: 'ვადების პროგნოზი' };

/**
 * Expiry forecast from the books: receipts with expiry dates + stock on hand
 * → what is on the shelves now and when it expires, before anyone counts.
 * Worked out in the browser; the files never reach the server.
 */
export default async function ExpiryForecastPage() {
  const { profile } = await requireSession();
  return (
    <div className="grid gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">⏳ ვადები</h1>
      <ExpiryTabs manager={profile.role === 'owner' || profile.role === 'admin'} />
    </div>
  );
}
