import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import { cleanLayout, placeShelves } from '@/lib/rack-layout';
import LayoutEditor, { type EditRack } from './layout-editor';

export const metadata = { title: 'საწყობის გეგმა' };

/**
 * The warehouse's plan: where each rack really stands, drawn from above. The
 * racks come from the shelves of the warehouse's stocktakes (balance and
 * counts); the 3D map then puts them in their places.
 */
export default async function SiteLayoutPage({
  params,
}: PageProps<'/manage/sites/[siteId]/layout'>) {
  const { siteId } = await params;
  const { company, profile } = await requireSession();
  if (profile.role !== 'owner' && profile.role !== 'admin') redirect('/manage/sites');
  const supabase = await createClient();
  const { data: site } = await supabase
    .from('sites')
    .select('*')
    .eq('id', siteId)
    .eq('company_id', company.id)
    .maybeSingle<{ id: string; name: string; address: string | null; layout?: unknown }>();
  if (!site) notFound();

  // The warehouse's open stocktakes (not fixed assets): their shelves.
  const { data: sts } = await supabase
    .from('stocktakes')
    .select('id, branch, client_name, name, created_at')
    .eq('company_id', company.id)
    .neq('kind', 'assets')
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .limit(500)
    .returns<{ id: string; branch: string | null; client_name: string | null; name: string }[]>();
  const ids = (sts ?? [])
    .filter((s) => (s.branch || s.client_name || s.name) === site.name)
    .map((s) => s.id);
  const codes = new Set<string>();
  for (const st of ids) {
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase
        .from('stocktake_book')
        .select('locations (code)')
        .eq('stocktake_id', st)
        .not('location_id', 'is', null)
        .order('id')
        .range(from, from + 999)
        .returns<{ locations: { code: string } | null }[]>();
      for (const r of data ?? []) if (r.locations) codes.add(r.locations.code);
      if (!data || data.length < 1000) break;
    }
    const { data: zones } = await supabase
      .from('stocktake_zones')
      .select('locations (code)')
      .eq('stocktake_id', st)
      .limit(20000)
      .returns<{ locations: { code: string } | null }[]>();
    for (const z of zones ?? []) if (z.locations) codes.add(z.locations.code);
  }

  // Each rack and how many sections it has; where it stands now.
  const saved = cleanLayout(site.layout);
  const { placed, W, D } = placeShelves(
    [...codes].map((code) => ({ code })),
    saved,
  );
  const racks: EditRack[] = [];
  for (const p of placed) {
    const r = racks.find((x) => x.k === p.rack);
    if (r) r.n += 1;
    else
      racks.push({
        k: p.rack,
        n: 1,
        x: p.x,
        z: p.z,
        rot: (p.rot as EditRack['rot']) ?? 0,
        saved: !!saved?.racks[p.rack],
      });
  }

  return (
    <div className="grid gap-4 rounded-2xl bg-paper-sunk p-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/manage/sites"
          className="rounded-control border border-rule-strong px-4 py-2 text-base font-medium"
        >
          ← ობიექტები
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">საწყობის გეგმა · {site.name}</h1>
      </div>
      {racks.length === 0 ? (
        <p className="text-sm text-ink-faint">
          ამ ობიექტს ჯერ თაროები არ აქვს: ნაშთში თაროების სვეტი არ იყო და დათვლა არ დაწყებულა.
          თაროები რომ გამოჩნდება, აქ სტელაჟები გამოჩნდება.
        </p>
      ) : (
        <LayoutEditor
          siteId={site.id}
          racks={racks}
          room={{ w: Math.ceil(saved?.w ?? W + 2), d: Math.ceil(saved?.d ?? D + 2) }}
          hasSaved={!!saved}
          blocks={saved?.blocks ?? []}
        />
      )}
    </div>
  );
}
