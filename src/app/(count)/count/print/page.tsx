import { requireSession } from '@/lib/session';
import CounterLabels from './counter-labels';

export const metadata = { title: 'ეტიკეტები' };

/**
 * Shelf labels from the counter's phone: shelves as from/to pairs, printed
 * straight to the Zebra over Bluetooth. Nothing is read from the database
 * but the user's own company name, so no other company's data is involved.
 */
export default async function CounterPrintPage() {
  const { company } = await requireSession();
  return <CounterLabels owner={company.name} />;
}
