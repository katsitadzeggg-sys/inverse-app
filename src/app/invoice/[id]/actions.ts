'use server';

import { redirect } from 'next/navigation';
import { bogReady, createOrder } from '@/lib/bog';
import { requireSession } from '@/lib/session';
import { serverKey } from '@/lib/server-key';
import { createClient } from '@/lib/supabase/server';

/**
 * Sends the client to the bank's page for its own unpaid invoice. The sum
 * comes from the invoice, never from the form.
 */
export async function payInvoice(form: FormData): Promise<void> {
  const { profile, company } = await requireSession();
  const id = String(form.get('invoice') ?? '');
  if (!/^[0-9a-f-]{36}$/.test(id)) return;
  if (!bogReady() || (profile.role !== 'owner' && profile.role !== 'admin')) return;
  const supabase = await createClient();
  const { data: inv } = await supabase
    .from('invoices')
    .select('id, number, total')
    .eq('id', id)
    .eq('company_id', company.id)
    .eq('status', 'issued')
    .maybeSingle<{ id: string; number: string; total: number }>();
  let to = `/invoice/${id}?pay=error`;
  if (inv)
    try {
      const { order, url } = await createOrder({ ...inv, total: Number(inv.total) });
      const { error } = await supabase.rpc('payment_started', {
        p_key: serverKey(),
        p_invoice: inv.id,
        p_order: order,
      });
      // An order we could not write down must not be paid: nobody would match it.
      if (error) throw new Error(error.message);
      to = url;
    } catch (e) {
      console.error('payment not started', inv.number, e);
    }
  redirect(to);
}
