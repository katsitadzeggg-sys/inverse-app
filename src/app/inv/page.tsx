import Link from 'next/link';
import { requireSession } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { loadAssetResult } from '@/lib/assets-result';
import RegistryList, { type RegistryItem } from './registry-list';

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

  const rows = await loadAssetResult(supabase, st.id);

  // One photo per asset (the latest), as short-lived signed links.
  const ids = rows.filter((r) => r.checkId && r.photos + r.videos > 0).map((r) => r.checkId!);
  const first = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase
      .from('stocktake_media')
      .select('asset_check_id, path, poster_path, kind, created_at')
      .eq('company_id', company.id)
      .in('asset_check_id', ids.slice(i, i + 200))
      .order('created_at', { ascending: false })
      .returns<
        {
          asset_check_id: string;
          path: string;
          poster_path: string | null;
          kind: string;
          created_at: string;
        }[]
      >();
    for (const m of data ?? []) {
      const p = m.kind === 'video' ? m.poster_path : m.path;
      if (p && !first.has(m.asset_check_id)) first.set(m.asset_check_id, p);
    }
  }
  const paths = [...new Set(first.values())];
  const signed = new Map<string, string>();
  for (let i = 0; i < paths.length; i += 100) {
    const { data } = await supabase.storage
      .from('stocktake-media')
      .createSignedUrls(paths.slice(i, i + 100), 60 * 60);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }

  const items: RegistryItem[] = rows.map((r) => ({
    invNo: r.invNo,
    name: r.name,
    room: r.actualRoom ?? r.registerRoom,
    fromRoom: r.status === 'moved' ? r.registerRoom : null,
    responsible: r.responsible,
    qty: r.qty,
    value: r.value,
    status: r.status,
    condition: r.condition,
    photo: r.checkId && first.has(r.checkId) ? (signed.get(first.get(r.checkId)!) ?? null) : null,
  }));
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
