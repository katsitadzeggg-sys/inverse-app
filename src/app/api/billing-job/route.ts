import type { Invoice } from '@/lib/billing';
import { bogReady, settleOrder } from '@/lib/bog';
import { mailInvoice } from '@/lib/invoice-mail';
import { mailReady } from '@/lib/mail';
import { anonClient, isCron, serverKey } from '@/lib/server-key';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * Every morning (vercel.json, 09:12 in Tbilisi): issues the month's invoices,
 * mails those not mailed yet and asks the bank about unanswered payments. Both
 * switches are in პლატფორმა → ინვოისები; running it twice repeats nothing (0118).
 */
export async function GET(request: Request) {
  if (!isCron(request)) return new Response('Unauthorized', { status: 401 });
  const key = serverKey()!;
  const db = anonClient();

  const issued = await db.rpc('billing_job_issue', { p_key: key });
  if (issued.error) {
    console.error('billing job: issue failed', issued.error.message);
    return Response.json({ ok: false }, { status: 500 });
  }

  let mailed = 0;
  let failed = 0;
  // Without the mailbox's password nothing is taken, so no try is used up.
  if (mailReady()) {
    const { data, error } = await db.rpc('billing_job_mail', { p_key: key });
    if (error) console.error('billing job: mail list failed', error.message);
    for (const { invoice, email } of (data ?? []) as { invoice: Invoice; email: string }[]) {
      if (!(await mailInvoice(invoice, email))) {
        failed += 1;
        continue;
      }
      mailed += 1;
      const done = await db.rpc('billing_job_mailed', {
        p_key: key,
        p_invoice: invoice.id,
        p_to: email,
      });
      if (done.error) console.error('billing job: mark failed', invoice.number, done.error.message);
    }
  }

  let payments = 0;
  if (bogReady()) {
    const { data } = await db.rpc('payments_open', { p_key: key });
    for (const order of (data ?? []) as string[])
      try {
        await settleOrder(db, order);
        payments += 1;
      } catch (e) {
        console.error('billing job: payment check failed', e);
      }
  }
  return Response.json({ ok: true, issued: issued.data, mailed, failed, payments });
}
