import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { readAll } from '@/lib/read-all';
import { when } from '@/lib/when';
import { productHistory, type HistoryRow, type HistoryStocktake } from '@/lib/product-history';
import { Card } from '@/components/ui';
import { findProducts } from '@/app/(count)/count/actions';

const WHAT: Record<HistoryRow['what'], string> = {
  count: 'აღწერა',
  review: '🔎 გადამოწმება',
  second: '🔁 მეორე დათვლა',
};
const q = (v: number) =>
  v.toLocaleString('en-US', { maximumFractionDigits: 3, useGrouping: false });
const signed = (v: number) => (v > 0 ? `+${q(v)}` : q(v));
type Line = {
  stocktake_id: string;
  quantity: number;
  created_at: string;
  locations: { code: string } | null;
  counter_id: string | null;
};

/**
 * One product's counts in every stocktake, archived or not (Giorgi, 24.12):
 * a SKU, barcode or name → when, in which warehouse, how many, the difference.
 * Read with the caller's rights: row-level security keeps it in the company.
 */
export default async function ProductHistory({ code, pid }: { code: string; pid: string }) {
  const { company } = await requireSession();
  const hits = code ? await findProducts(code) : [];
  const product = hits.find((h) => h.id === pid) ?? (hits.length === 1 ? hits[0] : undefined);
  return (
    <Card title="🔎 პროდუქტის ისტორია: ყველა დათვლა" tone="blue">
      <div className="grid gap-4">
        <form className="flex flex-wrap items-center gap-2">
          <input
            key={code}
            name="sku"
            defaultValue={code}
            placeholder="SKU, ბარკოდი ან სახელი"
            className="min-w-0 flex-1 rounded-control border border-rule-strong bg-paper-sunk px-4 py-2 text-base sm:max-w-md"
          />
          <button
            type="submit"
            className="btn-primary rounded-control px-5 py-2 text-base font-semibold"
          >
            ძებნა
          </button>
          {code && (
            <Link href="/manage/archive" className="px-2 text-sm text-ink-soft underline">
              გასუფთავება
            </Link>
          )}
        </form>
        {code && !hits.length && <p>ასეთი პროდუქტი ვერ მოიძებნა: „{code}“.</p>}
        {!product && hits.length > 1 && (
          <div className="grid gap-2">
            <p className="text-sm text-ink-soft">რამდენიმე ემთხვევა, აირჩიეთ:</p>
            <ul className="grid gap-1.5">
              {hits.map((h) => (
                <li key={h.id}>
                  <Link
                    href={`/manage/archive?${new URLSearchParams({ sku: code, pid: h.id })}`}
                    prefetch={false}
                    className="flex flex-wrap justify-between gap-x-4 rounded-control border border-rule-strong px-3 py-2"
                  >
                    <span>{[h.name, h.variant].filter(Boolean).join(' ')}</span>
                    <span className="tabular-nums text-ink-soft">{h.barcode ?? h.sku}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {product && (
          <Found
            companyId={company.id}
            id={product.id}
            name={[product.name, product.variant].filter(Boolean).join(' ')}
            codes={[...new Set([product.sku, product.barcode].filter(Boolean))].join(' · ')}
          />
        )}
      </div>
    </Card>
  );
}

/** The table of one product's counts; without a name on the product's own page. */
export async function Found({
  companyId,
  id,
  name,
  codes,
}: {
  companyId: string;
  id: string;
  name?: string;
  codes?: string;
}) {
  const supabase = await createClient();
  const lines = (table: 'stocktake_entries' | 'stocktake_second_entries') =>
    readAll<Line>((a, b) =>
      supabase
        .from(table)
        .select('stocktake_id, quantity, created_at, counter_id, locations (code)')
        .eq('company_id', companyId)
        .eq('product_id', id)
        .order('id')
        .range(a, b)
        .returns<Line[]>(),
    );
  const [stocktakes, first, second, book, people] = await Promise.all([
    readAll<HistoryStocktake & { client_name: string | null; name: string }>((a, b) =>
      supabase
        .from('stocktakes')
        .select(
          'id, number, branch, client_name, name, cycle_id, kind, form_kind, created_at, archived_at',
        )
        .eq('company_id', companyId)
        .order('id')
        .range(a, b),
    ),
    lines('stocktake_entries'),
    lines('stocktake_second_entries'),
    readAll<{ stocktake_id: string; book_qty: number; unit_cost: number | null }>((a, b) =>
      supabase
        .from('stocktake_book')
        .select('stocktake_id, book_qty, unit_cost')
        .eq('company_id', companyId)
        .eq('product_id', id)
        .order('id')
        .range(a, b),
    ),
    readAll<{ id: string; full_name: string | null; email: string }>((a, b) =>
      supabase
        .from('user_profiles')
        .select('id, full_name, email')
        .eq('company_id', companyId)
        .order('id')
        .range(a, b),
    ),
  ]);
  const who = new Map(people.map((p) => [p.id, p.full_name || p.email]));
  const entry = (second: boolean) => (l: Line) => ({
    stocktake_id: l.stocktake_id,
    quantity: Number(l.quantity),
    at: l.created_at,
    shelf: l.locations?.code ?? null,
    who: (l.counter_id && who.get(l.counter_id)) || null,
    second,
  });
  const { rows, waiting } = productHistory(
    stocktakes.map((s) => ({ ...s, branch: s.branch || s.client_name || s.name })),
    [...first.map(entry(false)), ...second.map(entry(true))],
    book.map((b) => ({
      stocktake_id: b.stocktake_id,
      qty: Number(b.book_qty),
      cost: b.unit_cost == null ? null : Number(b.unit_cost),
    })),
  );
  const th = 'border border-rule-strong px-3 py-2 text-left font-semibold';
  const td = 'border border-rule px-3 py-2 align-top';
  return (
    <div className="grid gap-3">
      <p>
        {name && (
          <>
            <b className="text-lg">{name}</b>{' '}
            <span className="tabular-nums text-ink-soft">{codes}</span>{' '}
            <Link
              href={`/manage/products?${new URLSearchParams({ sku: codes?.split(' · ')[0] ?? '', pid: id })}`}
              prefetch={false}
              className="text-sm underline"
            >
              ყველაფერი ამ პროდუქტზე →
            </Link>
          </>
        )}
        <span className="block text-sm text-ink-soft">დათვლილია {rows.length}-ჯერ</span>
      </p>
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-sm">
            <thead className="bg-[var(--grid-head)]">
              <tr>
                <th className={th}>როდის</th>
                <th className={th}>ფილიალი</th>
                <th className={th}>თარო</th>
                <th className={`${th} text-right`}>დათვლილი</th>
                <th className={`${th} text-right`}>ნაშთი</th>
                <th className={`${th} text-right`}>სხვაობა</th>
                <th className={`${th} text-right`}>თანხა ₾</th>
                <th className={th}>ვინ დათვალა</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.id}-${r.what}`}>
                  <td className={`${td} whitespace-nowrap tabular-nums`}>
                    {when(r.at, {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                  <td className={td}>
                    <Link
                      href={`/manage/${r.id}`}
                      prefetch={false}
                      className="font-semibold underline"
                    >
                      {r.warehouse}
                    </Link>
                    <span className="block text-xs text-ink-soft">
                      {WHAT[r.what]} · {r.number}
                      {r.archived && ' · არქივში'}
                    </span>
                  </td>
                  <td className={td}>{r.shelves.join(', ')}</td>
                  <td className={`${td} text-right text-base font-semibold tabular-nums`}>
                    {q(r.counted)}
                    {r.missed > 0 && (
                      <span className="block text-xs font-normal text-ink-soft">
                        გამორჩენილიდან {q(r.missed)}
                      </span>
                    )}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{q(r.book)}</td>
                  <td
                    className={`${td} text-right text-base font-semibold tabular-nums ${r.diff < 0 ? 'text-mismatch' : r.diff > 0 ? 'text-[#2563eb]' : 'text-match'}`}
                  >
                    {signed(r.diff)}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>
                    {r.diff && r.sum != null ? r.sum.toFixed(2) : ''}
                  </td>
                  <td className={td}>{r.who.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {waiting.length > 0 && (
        <p className="text-sm text-ink-soft">
          ნაშთშია, მაგრამ ჯერ არ დათვლილა:{' '}
          {waiting.map((w) => `${w.warehouse} (${q(w.book)})`).join(', ')}
        </p>
      )}
    </div>
  );
}
