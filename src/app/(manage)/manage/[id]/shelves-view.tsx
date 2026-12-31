'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { ActForm, ActLine } from '@/lib/stock-act';
import ButtonGroup from './button-group';
import { findShelves } from '@/lib/shelf-find';
import ExportBox from './export-box';
import LinesGrid, { type AiLine } from './lines-grid';
import ListWindow from './list-window';
import { ShelfMediaLinks } from './media-links';

/** One shelf of the stocktake, as the manager's first level. */
export type ShelfRow = {
  locationId: string;
  code: string;
  counter: string;
  email: string;
  done: boolean;
  at: string;
  /** When the shelf was closed (or started), for sorting by date. */
  atMs: number;
  entries: number;
  qty: number;
  diffs: number;
  shots: number;
  note: string | null;
};

const q = (v: number) =>
  Number(v).toLocaleString('en-US', { maximumFractionDigits: 3, useGrouping: false });

/**
 * The stocktake as shelves first: each shelf a row (who, when, how much,
 * differences, photo check), opened into its products in a window. "სრული სია" shows the
 * whole stocktake's products at once, as before.
 */
export default function ShelvesView({
  id,
  shelves,
  lines,
  forms = [],
  hasCost,
  fileName,
  ai,
  act,
  pages,
  actions,
  shots,
  middle,
}: {
  id: string;
  shelves: ShelfRow[];
  lines: ActLine[];
  /** Missed forms: each one document in the list, with its own shelves and counters. */
  forms?: ActForm[];
  hasCost: boolean;
  fileName: string;
  ai: Record<string, AiLine>;
  /** The act's Excel (not for expiry: its act has the dates). */
  act?: string;
  /** The buttons of the stocktake's pages in frames; without them only photos and the view. */
  pages?: React.ReactNode;
  /** Without frames: the book, the map and closing, at the end of the same row. */
  actions?: React.ReactNode;
  shots?: { photos: number; videos: number };
  /** The act and Excel, in the middle of the row. */
  middle?: React.ReactNode;
}) {
  const [mode, setMode] = useState<'shelves' | 'all'>('shelves');
  // What stands open in the window; the last one stays marked in the list.
  const [open, setOpen] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const show = (k: string) => {
    setOpen(k);
    setLast(k);
  };
  // Newest first by default; a header click sorts by it, a second click reverses (16.12).
  type SortKey = 'at' | 'code' | 'counter' | 'entries' | 'qty' | 'diffs';
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'at', desc: true });
  // Typed in the box above: only the shelves (or counter) that match stay in the list.
  const [text, setText] = useState('');
  const finding = !!text.trim();
  const found = useMemo(
    () =>
      findShelves(
        shelves.map((s) => ({ id: s.locationId, code: s.code, who: s.counter })),
        text,
      ),
    [shelves, text],
  );
  const sorted = useMemo(() => {
    const v = (s: ShelfRow): number | string =>
      sort.key === 'at'
        ? s.atMs
        : sort.key === 'code'
          ? s.code
          : sort.key === 'counter'
            ? s.counter
            : s[sort.key];
    return shelves
      .filter((s) => found.ids.has(s.locationId))
      .sort((a, b) => {
        const x = v(a);
        const y = v(b);
        const c =
          typeof x === 'number' && typeof y === 'number'
            ? x - y
            : String(x).localeCompare(String(y), 'ka', { numeric: true });
        return sort.desc ? -c : c;
      });
  }, [shelves, sort, found]);
  const head = (key: SortKey, label: string, right = false) => (
    <button
      type="button"
      onClick={() =>
        setSort((s) =>
          s.key === key ? { key, desc: !s.desc } : { key, desc: key === 'at' || key === 'diffs' },
        )
      }
      className={`${right ? 'text-right' : 'text-left'} hover:text-ink ${sort.key === key ? 'font-semibold text-ink' : ''}`}
    >
      {label}
      {sort.key === key ? (sort.desc ? ' ↓' : ' ↑') : ''}
    </button>
  );

  const byShelf = useMemo(() => {
    const m = new Map<string, ActLine[]>();
    const codeOf = new Map(shelves.map((s) => [s.code, s.locationId]));
    const none: ActLine[] = [];
    for (const l of lines) {
      const ids = new Set(
        // What only a missed form wrote is listed under the form, not the shelf.
        l.shelves
          .filter((s) => !s.form)
          .map((s) => (s.code ? s.id : (codeOf.get(s.id) ?? s.id)))
          .filter(Boolean),
      );
      if (!ids.size && !l.missed) none.push(l);
      for (const sid of ids) m.set(sid, [...(m.get(sid) ?? []), l]);
    }
    return { m, none };
  }, [lines, shelves]);

  const aiOf = (ls: ActLine[]) => {
    const v = ls
      .map((l) => (l.productId ? ai[l.productId] : undefined))
      .filter((x): x is AiLine => !!x);
    if (!v.length) return null;
    return {
      pct: Math.round((v.reduce((a, x) => a + x.confidence, 0) / v.length) * 100),
      ok: v.filter((x) => x.status === 'match').length,
      n: v.length,
    };
  };

  const tab = (on: boolean) =>
    `rounded-full px-3 py-1.5 text-sm font-medium whitespace-nowrap ${
      on ? 'bg-ink text-paper' : 'text-ink-soft hover:bg-ink/5'
    }`;
  const totals = {
    qty: shelves.reduce((t, s) => t + s.qty, 0) + forms.reduce((t, f) => t + f.qty, 0),
    // A product on two shelves is one difference.
    diffs: lines.filter((l) => l.diff !== 0).length,
  };

  const row =
    'grid w-full grid-cols-[1rem_10rem_1fr_7rem_4rem_5rem_5rem_4.5rem_4rem] items-center gap-2 px-3 py-px text-left text-xs leading-5 max-md:py-1.5 max-md:grid-cols-[1rem_1.4fr_1fr_4rem]';
  const docs = finding ? [] : forms.filter((f) => f.products > 0);
  const formLines = (fid: string) => lines.filter((l) => l.missed?.[fid] != null);

  // The window's line, and the ones before and after it in the list's order.
  const keys = [...docs.map((f) => f.id), ...sorted.map((s) => s.locationId)];
  const pos = open ? keys.indexOf(open) : -1;
  const shelf = sorted.find((s) => s.locationId === open);
  const doc = docs.find((f) => f.id === open);
  const inside = shelf
    ? (byShelf.m.get(shelf.locationId) ?? [])
    : doc
      ? formLines(doc.id)
      : open === 'none'
        ? byShelf.none
        : [];
  const facts = (n: number, qty: number, wrong: number) =>
    `${n} პოზიცია · ${q(qty)} ერთ. · სხვაობა ${wrong}`;
  const opened = open && (shelf || doc || open === 'none') && (
    <ListWindow
      title={shelf ? shelf.code : doc ? `⏳ გამორჩენილი ${doc.number}` : 'თაროს გარეშე'}
      color={doc ? '#5b21b6' : '#1f7a4d'}
      sub={
        shelf
          ? `${shelf.counter || '—'} · ${shelf.done ? `✓ ${shelf.at}` : 'ითვლება'} · ${facts(inside.length, shelf.qty, shelf.diffs)}`
          : doc
            ? `${doc.counters.join(', ')} · ${facts(doc.products, doc.qty, inside.filter((l) => l.diff !== 0).length)}`
            : `${inside.length} პოზიცია: ნაშთში არის, არ დათვლილა`
      }
      place={pos >= 0 ? `${pos + 1} / ${keys.length}` : undefined}
      onPrev={pos > 0 ? () => show(keys[pos - 1]) : undefined}
      onNext={pos >= 0 && pos < keys.length - 1 ? () => show(keys[pos + 1]) : undefined}
      onClose={() => setOpen(null)}
    >
      {(shelf || doc) && (
        <div className="flex flex-wrap gap-3 text-xs">
          <Link
            href={doc ? `/manage/${doc.id}` : `/manage/${id}/shelf/${shelf!.locationId}`}
            className="font-semibold underline"
          >
            {doc
              ? 'დოკუმენტის გვერდი: ვინ ითვლის, დახურვა →'
              : 'თაროს გვერდი: ფოტოები და Inverse შემოწმება →'}
          </Link>
          {shelf && inside.some((l) => l.shelves.length > 1) && (
            <span className="text-ink-soft">
              რამდენიმე თაროზე დათვლილ პროდუქტს მთელი აღწერის ჯამი უჩანს.
            </span>
          )}
        </div>
      )}
      {inside.length ? (
        <LinesGrid
          key={open}
          id={id}
          ai={ai}
          lines={inside}
          hasCost={hasCost}
          fileName={`${fileName}-${shelf ? shelf.code : doc ? doc.number : 'no-shelf'}`}
        />
      ) : (
        <p className="px-1 text-sm text-ink-soft">ამ თაროზე პროდუქტი არ ჩაწერილა.</p>
      )}
    </ListWindow>
  );

  const pills = (
    <span className="inline-flex rounded-full border border-ink/40 bg-paper p-0.5">
      <button
        type="button"
        aria-pressed={mode === 'shelves'}
        className={tab(mode === 'shelves')}
        onClick={() => setMode('shelves')}
      >
        🗂 თაროებით ({shelves.length})
      </button>
      <button
        type="button"
        aria-pressed={mode === 'all'}
        className={tab(mode === 'all')}
        onClick={() => setMode('all')}
        title={`${lines.length} პოზიცია`}
      >
        📋 სრული სია ({lines.length})
      </button>
    </span>
  );
  // Without frames: two joined keys, the name above and the number below.
  const half = (key: 'shelves' | 'all', name: string, count: number) => (
    <button
      type="button"
      aria-pressed={mode === key}
      onClick={() => setMode(key)}
      className={`grid min-w-[6rem] content-center gap-1 px-3 text-center transition ${
        mode === key ? 'bg-[#1f7a4d] text-white' : 'bg-paper-sunk text-ink hover:bg-[#1f7a4d]/10'
      }`}
    >
      <span className="text-xs font-semibold leading-none">{name}</span>
      <span className="text-xl font-bold leading-none tabular-nums">{count}</span>
    </button>
  );
  const switcher = pages ? (
    pills
  ) : (
    <span className="inline-flex h-[4.5rem] overflow-hidden rounded-xl max-lg:col-span-2 max-lg:grid max-lg:grid-cols-2 border-[1.5px] border-[#1f7a4d] shadow-sm">
      {half('shelves', '🗂 თაროები', shelves.length)}
      {half('all', '📋 სრული სია', lines.length)}
    </span>
  );
  return (
    <section className="@container grid gap-4">
      {/* What opens the stocktake's pages on the left; downloads and the view on the right. */}
      {pages ? (
        <div className="grid gap-3 @min-[1080px]:grid-cols-[auto_auto] @min-[1080px]:justify-between">
          <ButtonGroup title="ინვენტარიზაცია">{pages}</ButtonGroup>
          <ButtonGroup title="ჩამოტვირთვა და ხედი" tone="blue">
            <ExportBox
              stocktakeId={id}
              number={fileName}
              act={act}
              shelves={shelves.map((s) => ({ id: s.locationId, code: s.code }))}
              find={{
                text,
                onText: (v) => {
                  setText(v);
                  if (v.trim()) setMode('shelves');
                },
                onEnter: () => found.one && show(found.one.id),
                one: found.one?.id,
              }}
              view={switcher}
            />
          </ButtonGroup>
        </div>
      ) : (
        <ExportBox
          stocktakeId={id}
          number={fileName}
          shelves={shelves.map((s) => ({ id: s.locationId, code: s.code }))}
          view={switcher}
          mediaOnly
          actions={actions}
          shots={shots}
          middle={middle}
        />
      )}
      {mode === 'all' ? (
        lines.length ? (
          <LinesGrid id={id} ai={ai} lines={lines} hasCost={hasCost} fileName={fileName} />
        ) : (
          <p className="text-sm text-ink-soft">ჯერ არაფერი დათვლილა.</p>
        )
      ) : (
        <div className="overflow-clip rounded-control border-[1.5px] border-rule-strong bg-paper-sunk">
          <div className="grid grid-cols-[1rem_10rem_1fr_7rem_4rem_5rem_5rem_4.5rem_4rem] gap-2 border-b border-rule-strong bg-[var(--grid-head)] px-3 py-1.5 text-xs font-semibold text-ink-soft max-md:hidden">
            <span />
            {head('code', 'თარო')}
            {head('counter', 'თანამშრომელი')}
            {head('at', 'სტატუსი / დრო')}
            {head('entries', 'პოზ.', true)}
            {head('qty', 'რაოდ.', true)}
            <span
              className="text-right"
              title="ამ თაროს რამდენ პროდუქტს აქვს სხვაობა მთელი საწყობის ნაშთთან"
            >
              {head('diffs', 'სხვაობა', true)}
            </span>
            <span
              className="text-right"
              title="დამთხვევის ალბათობა. ჩანს მხოლოდ იმ თაროებზე, რომელთა ფოტოები შემოწმდა"
            >
              ფოტო %
            </span>
            <span className="text-right" title="თაროს ფოტოები — დააჭირე და გაიხსნება">
              📷
            </span>
          </div>
          {docs.map((f) => {
            const ls = formLines(f.id);
            const wrong = ls.filter((l) => l.diff !== 0).length;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => show(f.id)}
                className={`${row} border-t border-rule/60 ${last === f.id ? 'bg-[#d9ccfb]' : 'bg-[#ece5ff]/50 hover:bg-[#ece5ff]'}`}
              >
                <span className="text-ink-faint">▸</span>
                <span className="truncate font-semibold text-[#5b21b6]">
                  ⏳ გამორჩენილი {f.number.replace(/^INV-\d{4}-/, '№')}
                </span>
                <span className="truncate" title={f.counters.join(', ')}>
                  {f.counters.join(', ') || '—'}
                  <span className="text-ink-faint"> · {f.shelves} თარო</span>
                </span>
                <span
                  className={`max-md:hidden ${f.done ? 'text-match' : 'text-review'}`}
                  title={f.done ? 'დახურული' : 'ითვლება'}
                >
                  {f.done ? '✓' : '…'} {f.at}
                </span>
                <span className="text-right tabular-nums max-md:hidden">{f.products}</span>
                <span className="text-right tabular-nums">{q(f.qty)}</span>
                <span
                  className={`text-right tabular-nums max-md:hidden ${wrong ? 'font-semibold text-mismatch' : 'text-ink-faint'}`}
                >
                  {wrong}
                </span>
                <span className="text-right text-ink-faint max-md:hidden">—</span>
                <span className="text-right text-ink-soft max-md:hidden">
                  {f.photos ? `📷 ${f.photos}` : ''}
                </span>
              </button>
            );
          })}
          {sorted.map((s) => {
            const ls = byShelf.m.get(s.locationId) ?? [];
            const a = aiOf(ls);
            return (
              <div key={s.locationId} className="relative border-t border-rule/60">
                <button
                  type="button"
                  onClick={() => show(s.locationId)}
                  className={`${row} ${last === s.locationId ? 'bg-[#1f7a4d]/20' : 'hover:bg-ink/5'}`}
                >
                  <span className="text-ink-faint">▸</span>
                  <span className="truncate font-semibold max-md:whitespace-normal">{s.code}</span>
                  <span className="truncate" title={[s.email, s.note].filter(Boolean).join(' · ')}>
                    {s.counter || '—'}
                    {s.note && <span className="text-xs text-ink-soft"> · {s.note}</span>}
                  </span>
                  <span className={`max-md:hidden ${s.done ? 'text-match' : 'text-review'}`}>
                    {s.done ? `✓ ${s.at}` : 'ითვლება'}
                  </span>
                  <span className="text-right tabular-nums max-md:hidden">{ls.length}</span>
                  <span className="text-right tabular-nums">{q(s.qty)}</span>
                  <span
                    className={`text-right tabular-nums max-md:hidden ${s.diffs ? 'font-semibold text-mismatch' : 'text-ink-faint'}`}
                  >
                    {s.diffs}
                  </span>
                  <span
                    className="text-right tabular-nums max-md:hidden"
                    title={a ? `${a.ok} / ${a.n} ემთხვევა` : 'ფოტოებით არ შემოწმებულა'}
                  >
                    {a ? (
                      <span className={a.ok === a.n ? 'text-match' : 'text-review'}>{a.pct}%</span>
                    ) : (
                      <span className="text-ink-faint">—</span>
                    )}
                  </span>
                  <span />
                </button>
                {s.shots > 0 && (
                  // Beside the row's own button, not inside it: opens the photos.
                  <span className="absolute inset-y-0 right-3 flex items-center text-xs max-md:hidden">
                    <ShelfMediaLinks
                      stocktakeId={id}
                      shelves={[{ id: s.locationId, code: s.code, photos: s.shots, videos: 0 }]}
                      compact
                    />
                  </span>
                )}
              </div>
            );
          })}
          {finding && (
            <p className="border-t border-rule bg-paper-sunk px-3 py-1.5 text-xs font-semibold text-ink-soft">
              {sorted.length ? `ნაპოვნია ${sorted.length} თარო` : 'ასეთი თარო ვერ მოიძებნა'} ·{' '}
              <button type="button" onClick={() => setText('')} className="underline">
                ყველას ჩვენება
              </button>
            </p>
          )}
          {!finding && byShelf.none.length > 0 && (
            <button
              type="button"
              onClick={() => show('none')}
              className="flex w-full items-center gap-2 border-t border-rule/60 px-3 py-px text-left text-xs leading-5 hover:bg-ink/5"
            >
              <span className="w-4 text-ink-faint">▸</span>
              <span className="font-semibold text-review">
                თაროს გარეშე: {byShelf.none.length} პოზიცია (ნაშთში არის, არ დათვლილა)
              </span>
            </button>
          )}
          <div
            className={`grid grid-cols-[1rem_10rem_1fr_7rem_4rem_5rem_5rem_4.5rem_4rem] gap-2 border-t border-rule bg-paper-sunk px-3 py-1 text-xs font-semibold max-md:hidden ${finding ? 'hidden' : ''}`}
          >
            <span />
            <span>სულ</span>
            <span />
            <span />
            <span className="text-right tabular-nums">{lines.length}</span>
            <span className="text-right tabular-nums">{q(totals.qty)}</span>
            <span className="text-right tabular-nums">{totals.diffs}</span>
            <span />
            <span />
          </div>
        </div>
      )}
      {opened}
    </section>
  );
}
