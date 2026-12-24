'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';

export type Details = { name: string; taxId: string; address: string; email: string };
/** `values` is what was typed: the form resets after an action, so it is given back. */
export type DetailsState = { error?: string; notice?: string; values?: Details };

/** The client's own buyer details for its invoices (owner/admin). */
export async function saveDetails(_prev: DetailsState, form: FormData): Promise<DetailsState> {
  const { profile } = await requireSession();
  if (profile.role !== 'owner' && profile.role !== 'admin')
    return { error: 'მხოლოდ მენეჯერს შეუძლია.' };
  const get = (k: string) =>
    String(form.get(k) ?? '')
      .trim()
      .slice(0, 300);
  const taxId = get('tax_id').replace(/\s/g, '');
  const email = get('email');
  const values = { name: get('name'), taxId, address: get('address'), email };
  if (!values.name || !taxId)
    return { error: 'სახელი და საიდენტიფიკაციო კოდი აუცილებელია.', values };
  if (!/^\d{9}$|^\d{11}$/.test(taxId))
    return { error: 'საიდენტიფიკაციო კოდი 9 ციფრია (პირადი ნომერი — 11).', values };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { error: 'მეილი არასწორია.', values };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_billing_details', {
    p_name: values.name,
    p_tax_id: taxId,
    p_address: values.address,
    p_email: email,
  });
  if (error) return { error: 'ვერ შეინახა. სცადეთ თავიდან.', values };
  revalidatePath('/manage/billing');
  return { notice: 'შენახულია. შემდეგი ინვოისი ამ მონაცემებით გამოიწერება.', values };
}
