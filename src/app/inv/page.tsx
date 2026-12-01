import Link from 'next/link';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { loadRegistry } from '@/lib/registry';
import RegistryList from './registry-list';

export const metadata = { title: 'ძირითადი საშუალებების რეესტრი' };

/**
 * The company's fixed-asset register as its people see it after a count:
 * totals, search, a room filter, and every asset with its photo, room,
 * responsible person and condition. Each one opens its card (/inv/{number}),
 * the same page the sticker's QR opens. Signed-in users of the company only;
 * every read goes through row-level security and an explicit company filter.
 */
export default async function RegistryPage({ searchParams }: PageProps<'/inv'>) {
  const sp = await searchParams;
  const { company } = await requireSession();
  const supabase = await createClient();

  const { data: sts } = await supabase
    .from('stocktakes')
    .select('id, number, branch, client_name, count_date, status')
    .eq('company_id', company.id)
    .eq('kind', 'assets')
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .limit(50)
    .returns<
      {
        id: string;
        number: string;
        branch: string | null;
        client_name: string | null;
        count_date: string;
        status: string;
      }[]
    >();
  const list = sts ?? [];
  const st = list.find((s) => s.id === sp.st) ?? list[0];
  if (!st)
    return (
      <main className="theme-light grid min-h-dvh content-start gap-3 bg-paper p-6 text-ink">
        <h1 className="text-2xl font-semibold">რეესტრი</h1>
        <p className="text-ink-soft">ძირითადი საშუალებების აღწერა ჯერ არ ჩატარებულა.</p>
        <Link href="/count" className="text-sm underline">
          აპში დაბრუნება
        </Link>
      </main>
    );

  const items = await loadRegistry(supabase, company.id, st.id);
  const closed = st.status === 'closed';
  const date = new Date(st.count_date).toLocaleDateString('ka-GE');

  return (
    <main className="theme-light grid min-h-dvh content-start gap-4 bg-paper p-4 text-ink sm:p-6 lg:p-8">
      <header className="flex flex-wrap items-center gap-3 rounded-2xl bg-paper-sunk px-6 py-5">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-ink-faint">{company.name} · ძირითადი საშუალებები</p>
          <h1 className="text-2xl font-semibold">რეესტრი{st.branch ? ` · ${st.branch}` : ''}</h1>
          <p className="text-sm text-ink-soft">
            {closed ? 'ბოლო დათვლა' : 'მიმდინარე დათვლა'} {date} · {st.number}
          </p>
        </div>
        <Link
          href="/count"
          className="rounded-full border border-rule-strong px-4 py-2 text-sm font-medium hover:bg-paper"
        >
          ← აპში
        </Link>
      </header>

      {list.length > 1 && (
        <nav className="flex flex-wrap gap-2 text-sm">
          {list.map((s) => (
            <Link
              key={s.id}
              href={`/inv?st=${s.id}`}
              className={`rounded-full border px-3 py-1 ${s.id === st.id ? 'border-ink bg-ink text-paper' : 'border-rule-strong'}`}
            >
              {s.branch ?? s.client_name ?? s.number} · {s.number}
            </Link>
          ))}
        </nav>
      )}

      <RegistryList
        items={items}
        closed={closed}
        fileName={`რეესტრი-${st.branch ?? st.client_name ?? st.number}`}
      />
    </main>
  );
}
