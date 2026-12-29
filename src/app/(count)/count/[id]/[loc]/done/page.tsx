import { shelfName } from '@/lib/shelf-name';
import Link from 'next/link';
import ShelfSummaryForm from './summary-form';
import MediaUpload from './media-upload';
import AiCheck from './ai-check';
import AutoCheck from './auto-check';
import ReopenButton from './reopen-button';
import DiffList from './diff-list';
import CountedLines from './counted-lines';
import { notFound } from 'next/navigation';
import { when } from '@/lib/when';
import { readAll } from '@/lib/read-all';
import { loadShelf, shortHome } from './load';
import { createClient } from '@/lib/supabase/server';
import { CONDITION, CONDITION_TONE } from '@/lib/assets-result';
import { normKey } from '@/lib/text';
import { stageState } from '@/lib/stage';

// The photo check waits for the vision model.
export const maxDuration = 120;
/** More products than this on one shelf: no automatic photo check. */
const CROWDED = 40;
import { mapsLink } from '@/lib/geo';

/**
 * Shelf summary after closing: one generated statement (who, when, where,
 * which shelf, how many differences remain) plus a free comment, photos and
 * videos of the shelf, then Close or open the next shelf.
 */
export default async function ShelfDonePage({ params }: PageProps<'/count/[id]/[loc]/done'>) {
  const { id, loc } = await params;
  const {
    userId,
    profile,
    company,
    st,
    location,
    zone,
    differences,
    isAssets,
    statement,
    here,
    away,
    far,
    isManager,
    lastAi,
    frameUrls,
    shelfShots,
    productShots,
    diffs,
    moved,
    canEdit,
    counter,
  } = await loadShelf(id, loc);

  // Another counter's shelf: to look at only, in one's own warehouses, and not
  // while counting the same shelf a second time (that count is blind).
  const looking = !canEdit;
  const canFix =
    canEdit &&
    st.status === 'open' &&
    (isAssets || !(await stageState(await createClient(), id)).locked);
  let blind = false;
  if (looking) {
    const sb = await createClient();
    const [{ data: allowed }, { data: second }] = await Promise.all([
      sb.rpc('can_count_in', { p_stocktake: id }),
      sb
        .from('stocktake_second_zones')
        .select('status')
        .eq('stocktake_id', id)
        .eq('location_id', loc)
        .eq('counter_id', userId)
        .maybeSingle<{ status: string }>(),
    ]);
    if (allowed === false || zone.status !== 'done') notFound();
    blind = !!second && second.status !== 'done';
  }
  const by = counter?.full_name ?? counter?.email;

  // A shelf of very many products: the photos cannot tell them apart, and one
  // check costs about ten times more (115 products, 25.12). It does not run by
  // itself; the shelf is to be photographed part by part.
  let products = 0;
  if (canEdit && !isAssets && shelfShots.length > 0) {
    const lines = await readAll<{ product_id: string | null }>(async (a, b) =>
      (await createClient())
        .from('stocktake_entries')
        .select('product_id')
        .eq('stocktake_id', id)
        .eq('location_id', loc)
        .order('id')
        .range(a, b)
        .returns<{ product_id: string | null }[]>(),
    );
    products = new Set(lines.map((l) => l.product_id)).size;
  }
  const crowded = products > CROWDED;

  // A closed room: what was written in it, each opening its card.
  type RoomAsset = {
    id: string;
    inv_no: string;
    name: string;
    condition: string;
    responsible: string | null;
    needs_label: boolean;
    asset_register: { room: string | null } | null;
  };
  let roomAssets: (RoomAsset & { media: number })[] = [];
  if (isAssets) {
    const supabase = await createClient();
    const { data } = await supabase
      .from('asset_checks')
      .select('id, inv_no, name, condition, responsible, needs_label, asset_register (room)')
      .eq('stocktake_id', id)
      .eq('location_id', loc)
      .order('checked_at', { ascending: false })
      .returns<RoomAsset[]>();
    const ids = (data ?? []).map((a) => a.id);
    const { data: media } = ids.length
      ? await supabase.from('stocktake_media').select('asset_check_id').in('asset_check_id', ids)
      : { data: [] };
    const n = new Map<string, number>();
    for (const m of (media ?? []) as { asset_check_id: string }[])
      n.set(m.asset_check_id, (n.get(m.asset_check_id) ?? 0) + 1);
    roomAssets = (data ?? []).map((a) => ({ ...a, media: n.get(a.id) ?? 0 }));
  }

  return (
    <div className="grid gap-5">
      <div>
        <Link
          href={`/count/${id}`}
          className="inline-flex w-fit items-center gap-2 rounded-control border border-rule-strong px-4 py-2 text-base font-medium text-ink"
        >
          ← დაბრუნება
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{shelfName(st.branch, location.code)}</h1>
        {by && (
          <p className="text-sm text-ink-soft">
            დათვალა: <b className="text-ink">{by}</b> ·{' '}
            {when(zone.done_at ?? zone.started_at, { dateStyle: 'short', timeStyle: 'short' })}
          </p>
        )}
      </div>
      {looking && !isAssets && blind && (
        <p className="rounded-control border border-review/60 bg-review/10 px-3 py-2 text-sm">
          ამ თაროს მეორედ ითვლი, ამიტომ პირველი დათვლა დასრულებამდე არ ჩანს.
        </p>
      )}
      {looking && !isAssets && !blind && (
        <>
          <CountedLines id={id} loc={loc} />
          {shelfShots.length > 0 && (
            <ul className="grid grid-cols-2 gap-2">
              {shelfShots.map((m) => (
                <li key={m.id}>
                  {m.kind === 'video' ? (
                    <video
                      src={m.url}
                      poster={m.poster ?? undefined}
                      controls
                      playsInline
                      preload="none"
                      className="aspect-square w-full rounded-control bg-black object-cover"
                    />
                  ) : (
                    <a href={m.url} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={m.url}
                        alt=""
                        className="aspect-square w-full rounded-control object-cover"
                      />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {isAssets ? (
        <div
          className={`rounded-control border-2 p-4 ${differences && !isAssets ? 'border-mismatch/50' : 'border-match/50'}`}
        >
          <p className="text-base leading-relaxed">{statement}</p>
          <p className="mt-2 text-sm text-ink-soft">
            {st.address && <>მისამართი: {st.address}. </>}
            {here ? (
              <>
                📍{' '}
                <a
                  href={mapsLink(here.lat, here.lng)}
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  აღწერის ადგილი რუკაზე
                </a>
                {zone.accuracy_m != null && <> (±{Math.round(zone.accuracy_m)} მ)</>}
                {away != null && (
                  <span className={far ? ' font-semibold text-mismatch' : ''}>
                    {' '}
                    · საწყობიდან {away >= 1000 ? `${(away / 1000).toFixed(1)} კმ` : `${away} მ`}
                    {far ? ' ⚠' : ''}
                  </span>
                )}
              </>
            ) : (
              'მდებარეობა არ ჩაწერილა.'
            )}
          </p>
        </div>
      ) : null}

      {isAssets && (
        <section className="grid gap-2 rounded-control border border-rule/70 p-3">
          <p className="text-base font-semibold">ჩაწერილი: {roomAssets.length}</p>
          {roomAssets.length === 0 ? (
            <p className="text-sm text-ink-soft">ამ ოთახში ჯერ არაფერი ჩაწერილა.</p>
          ) : (
            <ul className="grid gap-1.5">
              {roomAssets.map((a) => {
                const from = a.asset_register?.room;
                const moved = from && normKey(from) !== normKey(location.code);
                return (
                  <li key={a.id}>
                    <Link
                      href={`/inv/${encodeURIComponent(a.inv_no)}`}
                      className="flex items-center justify-between gap-3 rounded-control border border-rule/60 px-3 py-2"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{a.name}</span>
                        <span className="block text-xs text-ink-faint">
                          {a.inv_no}
                          {a.responsible ? ` · ${a.responsible}` : ''}
                          {moved ? ` · გადაადგილებული (${from}-დან)` : ''}
                          {a.needs_label ? ' · 🏷 ეტიკეტი აკლია' : ''}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-xs">
                        <span
                          className={`block font-semibold ${CONDITION_TONE[a.condition] ?? ''}`}
                        >
                          {CONDITION[a.condition] ?? a.condition}
                        </span>
                        <span className="text-ink-faint">📷 {a.media}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {isAssets || looking ? null : diffs.length === 0 ? (
        <>
          <p className="rounded-control border-2 border-match/60 p-4 text-center text-xl font-semibold text-match">
            ✓ სხვაობა არ არის
          </p>
          <MovedList moved={moved} />
        </>
      ) : (
        <>
          <section className="grid gap-2 rounded-control border-2 border-mismatch/50 p-3">
            <p className="text-lg font-semibold">სხვაობები: {diffs.length}</p>
            <DiffList diffs={diffs} stocktakeId={id} locationId={loc} canFix={canFix} />
          </section>
          <MovedList moved={moved} />
        </>
      )}

      {canEdit && !isAssets && shelfShots.length === 0 && (
        <p className="rounded-control border-2 border-[#f6ad55] bg-[#fffaf0] px-4 py-3 text-base font-semibold text-[#9c4221]">
          📷 გადაიღე თარო — ფოტოს გარეშე შემდეგ თაროს ვერ გახსნი.
        </p>
      )}
      {/* Managers first: how to shoot a shelf for the photo check (10.12). */}
      {canEdit && !isAssets && (
        <MediaUpload
          liveAllowed={profile.role === 'owner' || profile.role === 'admin'}
          stocktakeId={id}
          locationId={loc}
          companyId={company.id}
          userId={userId}
          author={profile.full_name ?? profile.email}
          company={st.client_name ?? st.name}
          branch={st.branch}
          shelf={location.code}
          items={shelfShots}
        />
      )}

      {/* Counter: the automatic check, when the company has it on. */}
      {!isManager &&
        !isAssets &&
        !crowded &&
        company.ai_shelf_check &&
        zone.counter_id === userId && (
          <AutoCheck
            stocktakeId={id}
            locationId={loc}
            photos={shelfShots.filter((m) => m.kind === 'photo').length}
            videos={shelfShots.filter((m) => m.kind === 'video').map((m) => m.url)}
            lastShotAt={shelfShots.reduce((a, m) => (m.at > a ? m.at : a), '')}
          />
        )}

      {crowded && (
        <p className="rounded-control border border-review/60 bg-[#fff7e6] px-4 py-3 text-sm">
          ამ თაროზე {products} პროდუქტია. საერთო ფოტოთი მათი გარჩევა რთულია: გადაიღე ცალ-ცალკე,
          ახლოდან, რომ ეტიკეტები იკითხებოდეს.
          {isManager && ' შემოწმებაც ჩვეულებრივ თაროზე გაცილებით ძვირია, ამიტომ თავისით არ ეშვება.'}
        </p>
      )}
      {(isManager || zone.counter_id === userId) && !isAssets && shelfShots.length > 0 && (
        <AiCheck
          stocktakeId={id}
          locationId={loc}
          photos={shelfShots.filter((m) => m.kind === 'photo').length}
          videos={shelfShots.filter((m) => m.kind === 'video').map((m) => m.url)}
          last={lastAi}
          urls={{
            ...frameUrls,
            ...Object.fromEntries(
              shelfShots.flatMap((m) => [
                [m.path, m.url],
                ...(m.posterPath && m.poster ? [[m.posterPath, m.poster]] : []),
              ]),
            ),
          }}
        />
      )}

      {/* Photos taken for single lines (new products), each with its line. */}
      {productShots.length > 0 && !blind && (
        <section className="grid gap-2 rounded-control border border-rule/70 p-3">
          <p className="font-semibold">🆕 პოზიციების ფოტოები ({productShots.length})</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {productShots.map((m) => (
              <li key={m.id} className="grid grid-cols-[5rem_1fr] items-center gap-3">
                {m.kind === 'video' ? (
                  <video
                    src={m.url}
                    poster={m.poster ?? undefined}
                    controls
                    playsInline
                    preload="none"
                    className="aspect-square w-20 rounded-control bg-black object-cover"
                  />
                ) : (
                  <a href={m.url} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={m.url}
                      alt=""
                      className="aspect-square w-20 rounded-control object-cover"
                    />
                  </a>
                )}
                <span className="text-sm">
                  {(m.caption ?? '').replace(/^ახალი პროდუქტი:\s*/, '')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canFix && <ReopenButton stocktakeId={id} locationId={loc} />}

      {canEdit ? (
        <ShelfSummaryForm
          stocktakeId={id}
          locationId={loc}
          note={zone.note ?? ''}
          rooms={isAssets}
        />
      ) : (
        zone.note && <p className="rounded-control border border-rule/70 p-3">💬 {zone.note}</p>
      )}
    </div>
  );
}

/** Found here, booked on another shelf, whole quantity right: only to move. */
function MovedList({ moved }: { moved: { name: string; code: string; home?: string | null }[] }) {
  if (!moved.length) return null;
  return (
    <section className="grid gap-1.5 rounded-control border border-review/50 p-3">
      <p className="text-sm font-semibold text-review">📦 სხვა თაროზეა ჩაწერილი — გადმოსატანი</p>
      <ul className="grid gap-1">
        {moved.map((d, i) => (
          <li key={i} className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">
              {d.name} <span className="text-xs text-ink-faint">{d.code}</span>
            </span>
            <span className="shrink-0 text-xs text-review">{shortHome(d.home ?? '')}-დან</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
