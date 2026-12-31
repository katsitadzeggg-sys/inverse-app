import { cycleCode, cycleName } from '@/lib/cycles';
import { loadRegistry } from '@/lib/registry';
import RegistryList from '@/app/inv/registry-list';
import { loadDuplicates } from '@/lib/asset-duplicates';
import SelfCheck from './self-check';
import Link from 'next/link';
import TopbarSlot from '@/components/topbar-slot';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireSession } from '@/lib/session';
import type { Stocktake, StocktakeZone } from '@/types/database';
import { mapsLink } from '@/lib/geo';
import ButtonGroup from './button-group';
import ExportBox from './export-box';
import CountDate from './count-date';
import MembersBox from './members-box';
import { stockActData } from '@/lib/stock-act';
import { readAll } from '@/lib/read-all';
import { shelfName } from '@/lib/shelf-name';
import ShelvesView, { type ShelfRow } from './shelves-view';
import ReviewPage from './review-page';
import CloseButtons from './close-buttons';
import BookSwitch from './book-switch';
import BookWindow from './book-window';
import { tile, TileFace } from './tile';
import { FEATURES } from '@/lib/features';
import { reviewNumber } from '@/lib/review-number';
import { closeFirst, stageState, stocktakeFamily } from '@/lib/stage';

type ZoneRow = StocktakeZone & {
  locations: { code: string } | null;
  user_profiles: { full_name: string | null; email: string } | null;
};

const stampOf = (t: string) =>
  new Date(t).toLocaleString('ka-GE', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Tbilisi',
  });

/**
 * Everything the manager receives from one stocktake: details, book import,
 * differences, downloads, and every shelf with who counted it, when, where,
 * how many lines, open differences, notes and photos.
 */
export default async function ManageStocktake({ params, searchParams }: PageProps<'/manage/[id]'>) {
  const { id } = await params;
  const { view } = await searchParams;
  const { company } = await requireSession();
  const supabase = await createClient();

  const { data: st } = await supabase
    .from('stocktakes')
    .select('*')
    .eq('id', id)
    .maybeSingle<Stocktake>();
  if (!st) notFound();
  // A missed / re-check form follows the switch of its warehouse's stocktake (0104).
  if (st.form_kind && st.cycle_id) {
    const { data: main } = await supabase
      .from('stocktakes')
      .select('show_book')
      .eq('cycle_id', st.cycle_id)
      .eq('kind', st.kind)
      .is('form_kind', null)
      .is('archived_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ show_book: boolean }>();
    if (main) st.show_book = main.show_book;
  }
  // Its cycle, shown beside the number ("· C4 2026 წლის ბოლო აღწერა").
  const { data: cy } = st.cycle_id
    ? await supabase
        .from('count_cycles')
        .select('name, code, started_at')
        .eq('id', st.cycle_id)
        .maybeSingle<{ name: string | null; code: number | null; started_at: string }>()
    : { data: null };

  const { data: zones } = await supabase
    .from('stocktake_zones')
    .select('*, locations (code), user_profiles (full_name, email)')
    .eq('stocktake_id', id)
    .order('started_at')
    .returns<ZoneRow[]>();
  const list = zones ?? [];
  // Who may count here (per branch / warehouse).
  const [{ data: teamRows }, { data: memberRows }] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('id, full_name, email, role')
      .eq('company_id', company.id)
      .is('disabled_at', null)
      .returns<{ id: string; full_name: string | null; email: string; role: string }[]>(),
    supabase
      .from('stocktake_members')
      .select('user_id')
      .eq('stocktake_id', id)
      .returns<{ user_id: string }[]>(),
  ]);
  // A re-check form is a document of its own; by shelves on request (Giorgi, 24.12).
  if (st.form_kind === 'review' && view !== 'shelves')
    return (
      <ReviewPage
        supabase={supabase}
        st={st}
        members={
          <MembersBox
            stocktakeId={id}
            team={(teamRows ?? []).map((p) => ({
              id: p.id,
              name: p.full_name || p.email,
              role: p.role,
            }))}
            members={(memberRows ?? []).map((m) => m.user_id)}
            compact
          />
        }
      />
    );
  const done = list.filter((z) => z.status === 'done').length;
  // Fixed assets: the register table with photos (same as /inv).
  const registry = st.kind === 'assets' ? await loadRegistry(supabase, company.id, id) : null;
  // Same code, serial or photo on two records: shown before the act is closed.
  const dups = st.kind === 'assets' ? await loadDuplicates(supabase, company.id, id) : [];
  // Stock: what was counted, in Balance's table layout (counted lines only;
  // the act page has every line of the book).
  // The photo check's match probability per product (none until a shelf is checked).
  const { data: aiRows } = await supabase.rpc('stocktake_ai_lines', { p_stocktake: id });
  const aiLines = Object.fromEntries(
    (
      (aiRows ?? []) as {
        product_id: string;
        confidence: number;
        status: string;
        detected: number;
      }[]
    ).map((r) => [
      r.product_id,
      { confidence: Number(r.confidence), status: r.status, detected: Number(r.detected) },
    ]),
  );
  // Nothing counted yet: the page says so instead of an empty table.
  const { count: bookCount } = await supabase
    .from('stocktake_book')
    .select('id', { count: 'exact', head: true })
    .eq('stocktake_id', id);
  const balance =
    st.kind === 'assets'
      ? null
      : await stockActData(supabase, id).then((d) => ({
          hasCost: d.hasCost,
          final: d.final,
          // The time is written here: the browser's own format may differ.
          forms: d.forms.map((f) => ({ ...f, at: f.at && stampOf(f.at) })),
          // Counted lines; while open also the shortages of closed shelves.
          lines: d.lines
            .filter((l) => l.shelves.length > 0 || l.counted !== 0 || (!d.final && l.diff !== 0))
            .map((l, i) => ({
              ...l,
              n: i + 1,
              shelves: l.shelves.map((s) => ({ ...s, code: shelfName(st.branch, s.code) })),
            })),
        }));
  // The shelves: who counted, when closed, lines, open differences, photos.
  // Added up in the database: read as rows, they stopped at the first 1000.
  const tally = new Map(
    (
      await readAll<{
        location_id: string;
        entries: number;
        qty: number;
        diffs: number;
        shots: number;
      }>((a, b) => supabase.rpc('stocktake_shelf_tally', { p_stocktake: id }).range(a, b))
    ).map((r) => [r.location_id, r]),
  );
  // Products of each shelf whose quantity differs from the balance. The shelf
  // check's own figure was shown before; with a balance that has no shelves
  // (the whole warehouse's) it was always 0 (Giorgi, 24.12).
  const differ = new Map<string, number>();
  for (const l of balance?.lines ?? [])
    if (l.diff !== 0)
      for (const sid of new Set(l.shelves.filter((s) => !s.form).map((s) => s.id)))
        differ.set(sid, (differ.get(sid) ?? 0) + 1);
  const shelfRows: ShelfRow[] = list
    .map((z) => ({
      locationId: z.location_id,
      code: shelfName(st.branch, z.locations?.code),
      counter: z.user_profiles?.full_name ?? '',
      email: z.user_profiles?.email ?? '',
      done: z.status === 'done',
      atMs: new Date(z.done_at ?? z.started_at).getTime(),
      at: stampOf(z.done_at ?? z.started_at),
      entries: Number(tally.get(z.location_id)?.entries ?? 0),
      qty: Number(tally.get(z.location_id)?.qty ?? 0),
      diffs: differ.get(z.location_id) ?? 0,
      shots: Number(tally.get(z.location_id)?.shots ?? 0),
      note: z.note,
    }))
    .sort((a, b) => a.code.localeCompare(b.code, 'ka', { numeric: true }));

  // Action buttons: solid green, clearly different from the info tiles.
  // Actions: one green main action, the rest light — less heavy than five green blocks.
  const btn =
    'inline-flex items-center justify-center gap-1.5 rounded-full border border-rule-strong bg-paper px-4 py-2 text-sm font-medium text-ink transition hover:border-[#1f7a4d] hover:text-[#155c39]';
  const main =
    'inline-flex items-center justify-center gap-1.5 rounded-full bg-[#1f7a4d] px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#155c39]';

  const members = (compact: boolean, tiled = false) => (
    <MembersBox
      stocktakeId={id}
      team={(teamRows ?? []).map((p) => ({ id: p.id, name: p.full_name || p.email, role: p.role }))}
      members={(memberRows ?? []).map((m) => m.user_id)}
      compact={compact}
      tiled={tiled}
    />
  );
  // The lists of what is missed and what to re-check: from the row of the
  // stocktakes list to here (Giorgi, 30.12).
  const family =
    !FEATURES.rowButtons && st.kind !== 'assets' && !st.form_kind
      ? await stocktakeFamily(supabase, id)
      : [];
  const pool = st.status === 'open' ? family.map((s) => s.id).join(',') : '';
  const forms = family.filter((s) => s.form_kind);
  // Stock: the pages of this stocktake, two rows of three (Giorgi, 24.12).
  const framed = st.kind === 'expiry' || FEATURES.countPanels;
  const pages =
    st.kind === 'assets' || !framed ? null : (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Link href={`/count/${id}/report`} className={main}>
          {st.kind === 'expiry' ? '📊 სხვაობები / ვადები' : '📊 სხვაობები'}
        </Link>
        <Link href={`/count/${id}/book`} className={btn}>
          📄 ნაშთი
        </Link>
        {st.status !== 'closed' && (
          <Link href={`/count/${id}?m=stock`} className={btn}>
            📱 დათვლაში შესვლა
          </Link>
        )}
        <Link href={`/manage/${id}/act`} className={btn}>
          🖨 აქტი
        </Link>
        {/* The app's own map: shelves, what is left to count, what to re-check. */}
        <Link href={`/manage/${id}/map?view=3d`} className={btn}>
          🏗 3D რუკა
        </Link>
        {st.status !== 'closed' && members(true)}
        {pool && (
          <>
            <Link
              href={`/manage/stocktakes/pool?kind=missed&ids=${pool}`}
              prefetch={false}
              className={btn}
            >
              ⏳ რა გამოგვრჩა
            </Link>
            <Link
              href={`/manage/stocktakes/pool?kind=review&ids=${pool}`}
              prefetch={false}
              className={btn}
            >
              🔎 რა არის გადასამოწმებელი
            </Link>
          </>
        )}
        {/* Its forms, closed ones too: they stood in the stocktakes list before. */}
        {forms.map((f) => {
          const nth = reviewNumber(forms, f.id);
          return (
            <Link key={f.id} href={`/manage/${f.id}`} className={btn}>
              {f.form_kind === 'missed' ? '⏳ გამორჩენილი' : '🔎 გადასამოწმებელი'}
              {nth ? ` ${nth}` : ''} {f.number.replace(/^INV-\d{4}-/, '№')}
              {f.status === 'open' ? '' : ' ✓'}
            </Link>
          );
        })}
      </div>
    );

  const stage = await stageState(supabase, id);
  // A form is closed after the count it belongs to.
  const first =
    st.form_kind && st.cycle_id && st.status === 'open'
      ? closeFirst(await stocktakeFamily(supabase, id), id)
      : null;
  // Stock: in one row with the view and the photos (Giorgi, 30.12).
  const oneRow = !!balance && !framed && list.length > 0;
  // What the ZIP holds, on its button.
  const countOf = async (kind: 'photo' | 'video') =>
    (
      await supabase
        .from('stocktake_media')
        .select('id', { count: 'exact', head: true })
        .eq('stocktake_id', id)
        .eq('kind', kind)
    ).count ?? 0;
  const [photos, videos] = oneRow
    ? await Promise.all([countOf('photo'), countOf('video')])
    : [0, 0];
  const shots = { photos, videos };
  // The act and Excel, as on the re-check's page and the same document: the
  // newest re-check speaks of the whole count. Before one, the count's own.
  const review = forms
    .filter((f) => f.form_kind === 'review')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const papers = st.form_kind ? undefined : (
    <>
      <Link href={`/manage/${review?.id ?? id}/act`} prefetch={false} className={tile}>
        <TileFace sign="🖨">
          აქტი და
          <br />
          ხელმოწერა
        </TileFace>
      </Link>
      <a
        href={review ? `/manage/${review.id}/act/xlsx?only=full` : `/manage/${id}/act/xlsx`}
        className={tile}
      >
        <TileFace sign="📊">
          ექსპორტი
          <br />
          ექსელი
        </TileFace>
      </a>
    </>
  );
  const actions = (
    <>
      {st.kind === 'stock' && !framed && (
        <>
          {/* While it goes on: who counts it, and what is still missed. */}
          {st.status !== 'closed' && members(true, true)}
          {pool && (
            <Link
              href={`/manage/stocktakes/pool?kind=missed&ids=${pool}`}
              prefetch={false}
              className={tile}
            >
              <TileFace sign="⏳">
                რა
                <br />
                გამოგვრჩა
              </TileFace>
            </Link>
          )}
          <BookWindow id={id} open={st.status === 'open'} place={st.branch ?? st.name} />
          <Link href={`/manage/${id}/map?view=3d`} className={tile}>
            <TileFace sign="🏗">3D რუკა</TileFace>
          </Link>
        </>
      )}
      <CloseButtons
        id={id}
        open={st.status === 'open'}
        archived={!!st.archived_at}
        stage={stage}
        first={first}
        boxed={st.kind === 'stock' && !framed}
        tile={st.kind === 'stock' && !framed}
      />
    </>
  );
  return (
    <div className="grid gap-3">
      {/* Header: back, name; below it number · date · cycle · address; the book switch right. */}
      <TopbarSlot>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2">
          <Link
            href={
              st.form_kind === 'review' ? `/manage/${id}` : `/manage/stocktakes?kind=${st.kind}`
            }
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-rule-strong text-lg text-ink hover:bg-paper"
            aria-label="დაბრუნება"
            title="დაბრუნება"
          >
            ←
          </Link>
          <div className="min-w-0 flex-1 max-sm:basis-0">
            <h1 className="text-2xl font-semibold leading-tight max-sm:text-xl">
              {st.branch ?? st.client_name ?? st.name}
              {st.branch && st.client_name && (
                <span className="text-base font-normal text-ink-faint"> · {st.client_name}</span>
              )}
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-ink-faint">
              <span>
                {st.kind === 'expiry' ? '⏳' : st.kind === 'assets' ? '🏷' : '📦'} {st.number}
              </span>
              <CountDate id={id} date={String(st.count_date).slice(0, 10)} />
              {cy && (
                <Link href="/manage/cycles" className="hover:underline">
                  <span className="max-sm:hidden">· </span>
                  {cycleCode(cy.code)} {cycleName(cy, company.cycle_period)}
                </Link>
              )}
              {(st.address || st.lat != null) &&
                (st.lat != null && st.lng != null ? (
                  <a
                    href={mapsLink(st.lat, st.lng)}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:underline"
                  >
                    <span className="max-sm:hidden">· </span>📍 {st.address || 'რუკაზე'}
                  </a>
                ) : (
                  <span>
                    <span className="max-sm:hidden">· </span>📍 {st.address}
                  </span>
                ))}
            </p>
          </div>
          {st.kind !== 'assets' && <BookSwitch id={id} on={st.show_book} />}
        </div>
      </TopbarSlot>
      {/* On top: under the long list of shelves they were not found (Giorgi, 30.12). */}
      {!oneRow && <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}

      {st.kind === 'assets' && (
        <div className="flex flex-wrap items-center gap-2">
          {st.status !== 'closed' && (
            <Link href={`/count/${id}?m=assets`} className={btn}>
              📱 დათვლაში შესვლა
            </Link>
          )}
          <span className="ml-auto text-sm text-ink-soft">
            ოთახი დასრულდა:{' '}
            <b className="tabular-nums">
              {done}/{list.length}
            </b>
          </span>
        </div>
      )}
      {pages && list.length === 0 && (
        <div className="w-fit">
          <ButtonGroup title="ინვენტარიზაცია">{pages}</ButtonGroup>
        </div>
      )}

      {st.kind === 'assets' && st.status !== 'closed' && (
        <SelfCheck supabase={supabase} stocktakeId={id} />
      )}

      {dups.length > 0 && (
        <details className="rounded-xl border border-[#f0c36d] bg-[#fff8e6] px-4 py-3 text-sm">
          <summary className="cursor-pointer font-semibold text-[#8a5a00]">
            ⚠ შესაძლო დუბლიკატები: {dups.length} — გადახედეთ აქტის დახურვამდე
          </summary>
          <ul className="mt-2 grid gap-1">
            {dups.map((d) => (
              <li key={`${d.kind}-${d.value}`}>
                <b>
                  {d.kind === 'code'
                    ? `ეტიკეტის კოდი ${d.value}`
                    : d.kind === 'serial'
                      ? `სერიული ${d.value}`
                      : 'ერთი და იგივე ფოტო'}
                </b>
                {' — '}
                {d.checks
                  .map((c) => `${c.inv_no ?? '—'} ${c.name ?? ''}${c.room ? ` (${c.room})` : ''}`)
                  .join(' · ')}
              </li>
            ))}
          </ul>
        </details>
      )}

      {registry && (
        <RegistryList
          items={registry}
          closed={st.status === 'closed'}
          fileName={`რეესტრი-${st.branch ?? st.client_name ?? st.number}`}
          actions={
            <>
              <Link href={`/count/${id}/register`} className={btn}>
                📄 რეესტრის ატვირთვა
              </Link>
              <Link href={`/manage/${id}/act`} className={btn}>
                🖨 აქტი
              </Link>
            </>
          }
        />
      )}

      {st.kind === 'assets' && st.status !== 'closed' && members(false)}

      {st.kind === 'assets' && list.length > 0 && (
        <ExportBox
          stocktakeId={id}
          number={st.number}
          shelves={list.map((z) => ({ id: z.location_id, code: z.locations?.code ?? '' }))}
          rooms
        />
      )}

      {balance && list.length === 0 && (
        <p className="rounded-2xl border border-rule/70 bg-paper-sunk/60 px-5 py-4 text-sm text-ink-soft">
          დათვლა ჯერ არ დაწყებულა.{' '}
          {bookCount ? (
            <>
              ნაშთი ჩატვირთულია —{' '}
              <b className="tabular-nums">{bookCount.toLocaleString('ka-GE')}</b> პოზიცია.{' '}
            </>
          ) : (
            <>
              ჯერ ჩატვირთე{' '}
              <Link href={`/count/${id}/book`} className="underline">
                ნაშთი
              </Link>
              .{' '}
            </>
          )}
          თაროები და სხვაობები აქ გამოჩნდება, როცა თვლა დაიწყება.
        </p>
      )}

      {balance && list.length > 0 && (
        <ShelvesView
          id={id}
          shelves={shelfRows}
          lines={balance.lines}
          forms={balance.forms}
          hasCost={balance.hasCost}
          fileName={st.number}
          ai={aiLines}
          pages={pages}
          actions={oneRow ? actions : undefined}
          middle={oneRow ? papers : undefined}
          shots={shots}
          act={st.kind === 'stock' ? `/manage/${id}/act/xlsx` : undefined}
        />
      )}

      {!balance && list.length > 0 && (
        <details className="rounded-control border border-rule/70">
          <summary className="px-3 py-2 text-sm font-semibold">
            🗂 {st.kind === 'assets' ? 'ოთახები' : 'თაროები'} ({list.length})
          </summary>
          <div className="max-h-[45vh] overflow-auto border-t border-rule/60">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-paper-sunk text-left text-xs text-ink-faint">
                <tr>
                  <th className="px-2 py-1">{st.kind === 'assets' ? 'ოთახი' : 'თარო'}</th>
                  <th className="px-2 py-1">თანამშრომელი</th>
                  <th className="px-2 py-1">ელფოსტა</th>
                  <th className="px-2 py-1">სტატუსი</th>
                  <th className="px-2 py-1 text-right">ჩანაწ.</th>
                  <th className="px-2 py-1 text-right">სხვაობა</th>
                  <th className="px-2 py-1 text-right">📷</th>
                  <th className="px-2 py-1">კომენტარი</th>
                </tr>
              </thead>
              <tbody>
                {list.map((z) => (
                  <tr key={z.id} className="border-t border-rule/60 align-top">
                    <td className="px-2 py-1 font-semibold">
                      <Link href={`/manage/${id}/shelf/${z.location_id}`} className="underline">
                        {z.locations?.code}
                      </Link>
                    </td>
                    <td className="px-2 py-1">{z.user_profiles?.full_name ?? '—'}</td>
                    <td className="px-2 py-1 text-ink-soft">{z.user_profiles?.email}</td>
                    <td
                      className={`px-2 py-1 ${z.status === 'done' ? 'text-match' : 'text-review'}`}
                    >
                      {z.status === 'done'
                        ? `✓ ${new Date(z.done_at ?? z.started_at).toLocaleString('ka-GE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tbilisi' })}`
                        : 'ითვლება'}
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums">
                      {Number(tally.get(z.location_id)?.entries ?? 0)}
                    </td>
                    <td
                      className={`px-2 py-1 text-right tabular-nums ${Number(tally.get(z.location_id)?.diffs ?? 0) ? 'font-semibold text-mismatch' : ''}`}
                    >
                      {Number(tally.get(z.location_id)?.diffs ?? 0)}
                    </td>
                    <td className="px-2 py-1 text-right">
                      {Number(tally.get(z.location_id)?.shots ?? 0) || ''}
                    </td>
                    <td className="px-2 py-1 text-ink-soft">{z.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
