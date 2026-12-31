import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { APP_URL } from '@/lib/site-url';
import { serverKey } from '@/lib/server-key';

/**
 * Card payment through Bank of Georgia's payment page (Giorgi, 31.12;
 * api.bog.ge/docs/en/payments). The card is typed on the bank's page, never
 * here. Off until the owner sets BOG_CLIENT_ID and BOG_CLIENT_SECRET.
 */
const TOKEN_URL = 'https://oauth2.bog.ge/auth/realms/bog/protocol/openid-connect/token';
const API = 'https://api.bog.ge/payments/v1';

export const bogReady = () =>
  !!process.env.BOG_CLIENT_ID && !!process.env.BOG_CLIENT_SECRET && !!serverKey();

async function token(): Promise<string> {
  const basic = Buffer.from(
    `${process.env.BOG_CLIENT_ID!.trim()}:${process.env.BOG_CLIENT_SECRET!.trim()}`,
  ).toString('base64');
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`bog token ${res.status}`);
  const { access_token } = (await res.json()) as { access_token?: string };
  if (!access_token) throw new Error('bog token empty');
  return access_token;
}

/** A new order for one invoice: its id at the bank and the page to send the client to. */
export async function createOrder(inv: {
  id: string;
  number: string;
  total: number;
}): Promise<{ order: string; url: string }> {
  const back = (result: string) => `${APP_URL}/invoice/${inv.id}?pay=${result}`;
  const res = await fetch(`${API}/ecommerce/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await token()}`,
      'Content-Type': 'application/json',
      'Accept-Language': 'ka',
      'Idempotency-Key': randomUUID(),
    },
    body: JSON.stringify({
      callback_url: `${APP_URL}/api/bog/callback`,
      external_order_id: inv.id,
      purchase_units: {
        currency: 'GEL',
        total_amount: inv.total,
        basket: [
          {
            product_id: inv.number,
            description: `Inverse ${inv.number}`,
            quantity: 1,
            unit_price: inv.total,
          },
        ],
      },
      redirect_urls: { success: back('ok'), fail: back('fail') },
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`bog order ${res.status}`);
  const j = (await res.json()) as { id?: string; _links?: { redirect?: { href?: string } } };
  const url = j._links?.redirect?.href;
  if (!j.id || !url || !/(^|\.)bog\.ge$/.test(new URL(url).hostname) || !url.startsWith('https:'))
    throw new Error('bog order: bad answer');
  return { order: j.id, url };
}

/**
 * Asks the bank itself about an order and writes down what it answered. What a
 * caller says about a payment is never believed: only this answer counts, and
 * the database checks it against the invoice (payment_result, 0118).
 */
export async function settleOrder(db: SupabaseClient, order: string): Promise<string> {
  const key = serverKey();
  if (!key || !bogReady()) return 'off';
  const res = await fetch(`${API}/receipt/${encodeURIComponent(order)}`, {
    headers: { Authorization: `Bearer ${await token()}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`bog receipt ${res.status}`);
  const r = (await res.json()) as {
    order_status?: { key?: string };
    external_order_id?: string;
    purchase_units?: { transfer_amount?: string | number; currency_code?: string };
  };
  const { data, error } = await db.rpc('payment_result', {
    p_key: key,
    p_order: order,
    p_status: r.order_status?.key ?? '',
    p_invoice: r.external_order_id ?? '',
    p_amount: Number(r.purchase_units?.transfer_amount ?? 0),
    p_currency: r.purchase_units?.currency_code ?? '',
  });
  if (error) throw new Error(`payment_result: ${error.message}`);
  if (data === 'mismatch') console.error('bog: payment does not match its invoice', order);
  return String(data);
}
