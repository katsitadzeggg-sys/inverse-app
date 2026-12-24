import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { Card, EmptyState, Stat } from '@/components/ui';
import { STATUS, monthName, money, type Invoice } from '@/lib/billing';
import { when } from '@/lib/when';
import DetailsForm from './details-form';

export const metadata = { title: 'გამოწერა' };

type MyBilling = {
  active: boolean;
  base_price: number;
  per_user_price: number;
  included_users: number;
  users: number;
  extra_users: number;
  monthly_total: number;
  buyer_name: string | null;
  buyer_tax_id: string | null;
  buyer_address: string | null;
  buyer_email: string | null;
};

const day = (d: string) => when(d, { day: '2-digit', month: '2-digit', year: 'numeric' });

/**
 * The client's subscription (Giorgi, 22.12): the plan and what this month
 * costs, its buyer details for invoices, and its invoices to print. Only its
 * own company: row-level security and my_billing() keep it so.
 */
export default async function BillingPage() {
  await requireSession();
  const supabase = await createClient();
  const [{ data: b, error: planError }, { data: inv, error: invError }] = await Promise.all([
    supabase.rpc('my_billing').maybeSingle<MyBilling>(),
    supabase
      .from('invoices')
      .select('id, number, period, total, status, due_date, issued_at')
      .order('period', { ascending: false })
      .limit(60)
      .returns<
        Pick<Invoice, 'id' | 'number' | 'period' | 'total' | 'status' | 'due_date' | 'issued_at'>[]
      >(),
  ]);
  // Not loaded is an error page, never a default price shown as the real one.
  if (planError || invError) throw new Error('billing: could not load');
  const plan = b ?? {
    active: false,
    base_price: 99,
    per_user_price: 39,
    included_users: 1,
    users: 0,
    extra_users: 0,
    monthly_total: 99,
    buyer_name: null,
    buyer_tax_id: null,
    buyer_address: null,
    buyer_email: null,
  };
  const invoices = inv ?? [];

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-ink">გამოწერა</h1>
        <p className="mt-1 text-sm text-ink-soft">
          {plan.active
            ? 'აპის ყოველთვიური გამოწერა. ინვოისი ყოველი თვის დასაწყისში გამოიწერება.'
            : 'გამოწერა ჯერ არ არის ჩართული — ინვოისები Inverse-თან შეთანხმების შემდეგ დაიწყება.'}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat featured label="თვის ჯამი" value={money(plan.monthly_total)} hint="დღგ-ის ჩათვლით" />
        <Stat
          label="მომხმარებლები"
          value={plan.users}
          hint={`${plan.included_users} შედის ფასში · დამატებით ${plan.extra_users}`}
        />
        <Stat
          label="ფასი"
          value={money(plan.base_price)}
          hint={`+ ${money(plan.per_user_price)} ყოველ შემდეგ მთვლელზე`}
        />
      </div>
      <p className="text-xs text-ink-faint">
        ითვლება გუნდის აქტიური წევრები (მენეჯერი და მთვლელები); „მხოლოდ ნახვის“ უფლების მქონე არა.
        წევრის წაშლის შემდეგ ის მომდევნო თვის ინვოისში აღარ ჩაითვლება.
      </p>

      <Card title="ინვოისის მონაცემები (მყიდველი)">
        {(!plan.buyer_name || !plan.buyer_tax_id) && (
          <p className="mb-3 text-sm text-ink-soft">
            შეავსეთ სახელი და საიდენტიფიკაციო კოდი — ინვოისი ამ მონაცემებით გამოიწერება.
          </p>
        )}
        <DetailsForm
          name={plan.buyer_name}
          taxId={plan.buyer_tax_id}
          address={plan.buyer_address}
          email={plan.buyer_email}
        />
      </Card>

      <Card title="ინვოისები">
        {invoices.length === 0 ? (
          <EmptyState title="ინვოისი ჯერ არ არის" description="პირველი ინვოისი აქ გამოჩნდება." />
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-ink-faint">
              <tr>
                <th className="py-2 pr-2 font-medium">ნომერი</th>
                <th className="py-2 pr-2 font-medium">თვე</th>
                <th className="py-2 pr-2 text-right font-medium">თანხა</th>
                <th className="py-2 pr-2 font-medium">სტატუსი</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.id} className="border-t border-rule/60">
                  <td className="py-2 pr-2">
                    <Link href={`/invoice/${i.id}`} className="font-semibold text-ink underline">
                      {i.number}
                    </Link>
                  </td>
                  <td className="py-2 pr-2">{monthName(i.period)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{money(i.total)}</td>
                  <td className="py-2 pr-2">
                    {STATUS[i.status]}
                    {i.status === 'issued' && (
                      <span className="text-ink-faint"> · ვადა {day(i.due_date)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
