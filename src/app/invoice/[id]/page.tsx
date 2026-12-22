import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { SELLER, STATUS, monthName, money, vatSplit, type Invoice } from '@/lib/billing';
import PrintButton from './print-button';

export const metadata = { title: 'ინვოისი' };

const day = (d: string) => {
  const x = new Date(d);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(x.getDate())}.${p(x.getMonth() + 1)}.${x.getFullYear()}`;
};

/**
 * One invoice, A4, to print or save as PDF (Giorgi, 22.12). Its own company's
 * owner/admin or Inverse may open it; row-level security returns nothing to
 * anyone else, so a foreign id is a 404.
 */
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { profile } = await requireSession();
  const supabase = await createClient();
  const { data: inv } = await supabase
    .from('invoices')
    .select('*')
    .eq('id', id)
    .maybeSingle<Invoice>();
  if (!inv) notFound();

  const { net, vat } = vatSplit(Number(inv.total));
  const rows = [
    {
      label: `Inverse აპის გამოწერა — ${monthName(inv.period)} (${inv.included_users} მომხმარებელი)`,
      qty: 1,
      price: Number(inv.base_price),
    },
    ...(inv.extra_users > 0
      ? [
          {
            label: `დამატებითი მთვლელი — ${monthName(inv.period)}`,
            qty: inv.extra_users,
            price: Number(inv.per_user_price),
          },
        ]
      : []),
  ];
  const back = profile.role === 'owner' || profile.role === 'admin' ? '/manage/billing' : '/count';

  return (
    <main className="mx-auto max-w-[210mm] bg-white p-6 text-[#17251e] print:p-0">
      <div className="no-print mb-4 flex items-center justify-between gap-3">
        <Link href={back} className="text-sm underline">
          ← უკან
        </Link>
        <PrintButton />
      </div>

      <header className="flex items-start justify-between gap-6 border-b-2 border-[#1f7a4d] pb-4">
        <div>
          <p className="text-2xl font-bold tracking-wide">INVERSE</p>
          <p className="text-sm">{SELLER.name}</p>
        </div>
        <div className="text-right">
          <p className="text-xl font-bold">ინვოისი {inv.number}</p>
          <p className="text-sm">თარიღი: {day(inv.issued_at)}</p>
          <p className="text-sm">გადახდის ვადა: {day(inv.due_date)}</p>
          {inv.status !== 'issued' && (
            <p className="mt-1 text-sm font-semibold text-[#1f7a4d]">{STATUS[inv.status]}</p>
          )}
        </div>
      </header>

      <section className="mt-5 grid grid-cols-2 gap-6 text-sm">
        <div>
          <p className="mb-1 font-semibold">გამყიდველი</p>
          <p>{SELLER.name}</p>
          <p>ს/კ {SELLER.taxId}</p>
          <p>{SELLER.address}</p>
          <p>
            {SELLER.phone} · {SELLER.email}
          </p>
        </div>
        <div>
          <p className="mb-1 font-semibold">მყიდველი</p>
          <p>{inv.buyer_name ?? '—'}</p>
          <p>ს/კ {inv.buyer_tax_id ?? '—'}</p>
          {inv.buyer_address && <p>{inv.buyer_address}</p>}
        </div>
      </section>

      <table className="mt-6 w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-[#9aa4b2] text-left">
            <th className="py-2 pr-2">მომსახურება</th>
            <th className="py-2 pr-2 text-right">რაოდ.</th>
            <th className="py-2 pr-2 text-right">ფასი</th>
            <th className="py-2 text-right">თანხა</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-[#e2e6ea]">
              <td className="py-2 pr-2">{r.label}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{r.qty}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{money(r.price)}</td>
              <td className="py-2 text-right tabular-nums">{money(r.qty * r.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 ml-auto w-64 text-sm">
        <div className="flex justify-between py-1">
          <span>დღგ-ის გარეშე</span>
          <span className="tabular-nums">{money(net)}</span>
        </div>
        <div className="flex justify-between py-1">
          <span>დღგ 18%</span>
          <span className="tabular-nums">{money(vat)}</span>
        </div>
        <div className="flex justify-between border-t-2 border-[#17251e] py-2 text-base font-bold">
          <span>სულ გადასახდელი</span>
          <span className="tabular-nums">{money(Number(inv.total))}</span>
        </div>
      </div>

      <section className="mt-8 rounded border border-[#e2e6ea] p-4 text-sm">
        <p className="mb-1 font-semibold">საბანკო რეკვიზიტები</p>
        <p>
          მიმღები: {SELLER.name} · ს/კ {SELLER.taxId}
        </p>
        <p>
          ბანკი: {SELLER.bank} · SWIFT {SELLER.swift}
        </p>
        <p>
          ანგარიში (IBAN): <span className="font-semibold">{SELLER.iban}</span>
        </p>
        <p className="mt-2">დანიშნულებაში მიუთითეთ ინვოისის ნომერი: {inv.number}</p>
      </section>
    </main>
  );
}
