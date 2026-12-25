import Link from 'next/link';
import Map3D, { type Tile } from '@/app/(manage)/manage/[id]/map/map-3d';
import { cleanLayout } from '@/lib/rack-layout';
import { shelfFillMap } from '../actions';
import { FILL_LEGEND, fillColor } from '../fill';

export const metadata = { title: 'თაროების სისავსე' };

/**
 * 📊 The warehouse in 3D coloured by how full each shelf is (Giorgi, 23.12):
 * green room, yellow little, red full, grey not known. The product's usual
 * shelves (from the putaway screen) glow. Reads only.
 */
export default async function PutawayMapPage({
  searchParams,
}: {
  searchParams: Promise<{ site?: string; tips?: string; in?: string }>;
}) {
  const { site: siteId = '', tips = '', in: from } = await searchParams;
  const tipList = tips
    .split(',')
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 10);
  const { site, shelves, layout } = await shelfFillMap(siteId, tipList);
  const back = (
    <Link
      href={from === 'count' ? '/count/putaway' : '/putaway'}
      className="text-sm text-ink-soft underline"
    >
      ← დადება
    </Link>
  );
  if (!site)
    return (
      <div className="grid gap-3">
        {back}
        <p>საწყობი ვერ მოიძებნა.</p>
      </div>
    );
  const tiles: Tile[] = shelves.map((s) => ({
    id: s.id,
    code: s.code,
    state: 'idle',
    color: fillColor(s.fill),
    note: s.fill == null ? 'სისავსე უცნობია' : `${s.fill}% სავსე`,
  }));
  const known = shelves.filter((s) => s.fill != null).length;
  const lit = shelves.filter((s) => s.tip).map((s) => s.id);

  return (
    <div data-wide className="grid gap-3">
      {back}
      <h1 className="text-xl font-semibold">📊 {site.name} — თაროების სისავსე</h1>
      <p className="text-sm text-ink-soft">
        {shelves.length} თარო · სისავსე ვიცით {known}-ზე. ცისფრად — ამ პროდუქტის ჩვეული თაროები.
      </p>
      {tiles.length ? (
        <Map3D
          rows={[{ row: site.name, tiles }]}
          lit={lit}
          target={lit[0] ?? null}
          plan={cleanLayout(layout)}
          legend={FILL_LEGEND}
        />
      ) : (
        <p className="text-sm text-ink-soft">ამ საწყობის თაროები ჯერ არ ვიცით.</p>
      )}
    </div>
  );
}
