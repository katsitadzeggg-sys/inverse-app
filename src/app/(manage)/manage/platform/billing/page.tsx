import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { Card } from '@/components/ui';
import { STATUS, monthName, monthStart, money, type Invoice } from '@/lib/billing';
import { aiMonths, type AiCostRow } from '@/lib/ai-costs';
import { IssueForm, PlanForm } from './forms';
import { setStatus } from './actions';

export const metadata = { title: 'ინვოისები' };

type Row = {
  company_id: string;
  name: string;
  active: boolean;
  base_price: number;
  per_user_price: number;
  included_users: number;
  users: number;
  monthly_total: number;
  buyer_name: string | null;
  buyer_tax_id: string | null;
};

const usd = (v: number) => `$${v.toFixed(2)}`;
const monthsAgo = (n: number) => {
  const [y, m] = monthStart(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1 - n, 1)).toISOString().slice(0, 10);
};

/**
 * Inverse's billing console (platform admins only): which clients pay and
 * how much, issuing the month's invoices, marking them paid or cancelled.
 */
export default async function PlatformBillingPage() {
  await requireSession();
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc('is_platform_admin');
  if (!isAdmin) redirect('/manage');
  const [{ data: list }, { data: inv }, { data: ai }] = await Promise.all([
    supabase.rpc('platform_billing'),
    supabase
      .from('invoices')
      .select('id, company_id, number, period, total, status, buyer_name')
      .order('issued_at', { ascending: false })
      .limit(200)
      .returns<
        Pick<
          Invoice,
          'id' | 'company_id' | 'number' | 'period' | 'total' | 'status' | 'buyer_name'
        >[]
      >(),
    // The last six months; null until migration 0107 is applied.
    supabase.rpc('platform_ai_costs', { p_from: monthsAgo(5) }),
  ]);
  const costs = ai ? aiMonths(ai as AiCostRow[]) : null;
  const rows = (list ?? []) as Row[];
  const names = new Map(rows.map((r) => [r.company_id, r.name]));
  const invoices = inv ?? [];
  const period = monthStart(new Date());
  const unpaid = invoices.filter((i) => i.status === 'issued');

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-ink">ინვოისები</h1>
        <p className="mt-1 text-sm text-ink-soft">
          გადაუხდელი: {unpaid.length} · {money(unpaid.reduce((s, i) => s + Number(i.total), 0))}
        </p>
      </div>

      <Card title="თვის ინვოისები">
        <IssueForm period={period} />
        <p className="mt-2 text-xs text-ink-faint">
          გამოიწერება ყველა კლიენტზე, ვისაც გამოწერა ჩართული აქვს. იმავე თვეს მეორედ არ გამოიწერება.
        </p>
      </Card>

      <Card title="კლიენტები და ფასი">
        <div className="grid gap-4">
          {rows.map((r) => (
            <div key={r.company_id} className="grid gap-1 border-b border-rule/60 pb-3">
              <p className="font-semibold text-ink">
                {r.name}{' '}
                <span className="font-normal text-ink-faint">
                  · {r.users} მომხმ. · {money(r.monthly_total)}/თვე
                  {r.buyer_tax_id ? ` · ს/კ ${r.buyer_tax_id}` : ' · მყიდველის მონაცემები არ არის'}
                </span>
              </p>
              <PlanForm
                company={r.company_id}
                active={r.active}
                base={Number(r.base_price)}
                perUser={Number(r.per_user_price)}
                included={r.included_users}
              />
            </div>
          ))}
        </div>
      </Card>

      {costs && (
        <Card title="ავტომატური ამოცნობის ხარჯი">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="text-left text-ink-soft">
                <tr>
                  <th className="py-1 pr-2 font-medium">თვე</th>
                  <th className="py-1 pr-2 font-medium">კლიენტი</th>
                  <th className="py-1 pr-2 text-right font-medium">თარო</th>
                  <th className="py-1 pr-2 text-right font-medium">პროდუქტი</th>
                  <th className="py-1 pr-2 text-right font-medium">ფოტოთი შემოწმება</th>
                  <th className="py-1 pr-2 text-right font-medium">1 თარო</th>
                  <th className="py-1 pr-2 text-right font-medium">სხვა</th>
                  <th className="py-1 text-right font-medium">სულ</th>
                </tr>
              </thead>
              <tbody>
                {costs.map((c) => (
                  <tr
                    key={`${c.month}|${c.company_id}`}
                    className="border-t border-rule/60 tabular-nums"
                  >
                    <td className="py-2 pr-2">{monthName(c.month)}</td>
                    <td className="py-2 pr-2">{names.get(c.company_id) ?? '—'}</td>
                    <td className="py-2 pr-2 text-right">{c.checks}</td>
                    <td className="py-2 pr-2 text-right">{c.products}</td>
                    <td className="py-2 pr-2 text-right">{usd(c.checkUsd)}</td>
                    <td className="py-2 pr-2 text-right">
                      {c.checks ? usd(c.checkUsd / c.checks) : '—'}
                    </td>
                    <td className="py-2 pr-2 text-right">{usd(c.otherUsd)}</td>
                    <td className="py-2 text-right font-semibold">
                      {usd(c.checkUsd + c.otherUsd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-ink-faint">
            დოლარში, გამოყენებული მოცულობიდან გამოთვლილი; ზუსტი თანხა მომწოდებლის ანგარიშშია. „სხვა“
            — ასისტენტი და პროდუქტის ამოცნობა ფოტოთი. კლიენტი ამ ცხრილს ვერ ხედავს.
          </p>
        </Card>
      )}

      <Card title="გამოწერილი ინვოისები">
        <table className="w-full text-sm">
          <tbody>
            {invoices.map((i) => (
              <tr key={i.id} className="border-t border-rule/60">
                <td className="py-2 pr-2">
                  <Link href={`/invoice/${i.id}`} className="font-semibold underline">
                    {i.number}
                  </Link>
                </td>
                <td className="py-2 pr-2">{i.buyer_name ?? names.get(i.company_id)}</td>
                <td className="py-2 pr-2">{monthName(i.period)}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{money(Number(i.total))}</td>
                <td className="py-2 pr-2">{STATUS[i.status]}</td>
                <td className="py-2 text-right">
                  {i.status !== 'cancelled' && (
                    <form action={setStatus} className="inline-flex gap-1">
                      <input type="hidden" name="invoice" value={i.id} />
                      {i.status === 'issued' ? (
                        <button name="status" value="paid" className="underline">
                          ✓ გადახდილია
                        </button>
                      ) : (
                        <button name="status" value="issued" className="underline">
                          ↶ გადაუხდელად
                        </button>
                      )}
                      {i.status === 'issued' && (
                        <button
                          name="status"
                          value="cancelled"
                          className="ml-2 text-mismatch underline"
                        >
                          გაუქმება
                        </button>
                      )}
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
