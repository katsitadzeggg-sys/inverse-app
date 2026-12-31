import { bogReady, settleOrder } from '@/lib/bog';
import { anonClient } from '@/lib/server-key';

export const dynamic = 'force-dynamic';

/**
 * The bank says an order changed. Anyone can call this address, so nothing in
 * the message is believed: only the order's id is taken, and the bank itself is
 * asked about it. An order that is not ours changes nothing.
 */
export async function POST(request: Request) {
  if (!bogReady()) return new Response('off', { status: 503 });
  const body = (await request.json().catch(() => null)) as { body?: { order_id?: unknown } } | null;
  const order = body?.body?.order_id;
  if (typeof order !== 'string' || !/^[\w-]{8,64}$/.test(order))
    return new Response('bad request', { status: 400 });
  try {
    await settleOrder(anonClient(), order);
  } catch (e) {
    // Not 200: unanswered, and the nightly job asks again.
    console.error('bog callback failed', e);
    return new Response('retry', { status: 502 });
  }
  return new Response('ok');
}
