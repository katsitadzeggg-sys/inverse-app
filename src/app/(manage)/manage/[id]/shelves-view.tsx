'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { ActForm, ActLine } from '@/lib/stock-act';
import ButtonGroup from './button-group';
import ExportBox from './export-box';
import LinesGrid, { type AiLine } from './lines-grid';
import { ShelfMediaLinks } from './media-links';
import WhenSeen from './when-seen';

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
 * differences, photo check), opened into its products. "სრული სია" shows the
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
  pages,
}: {
  id: string;
  shelves: ShelfRow[];
  lines: ActLine[];
  /** Missed forms: each one document in the list, with its own shelves and counters. */
  forms?: ActForm[];
  hasCost: boolean;
  fileName: string;
  ai: Record<string, AiLine>;
  /** The buttons of the stocktake's pages (differences, book, act…). */
  pages: React.ReactNode;
}) {
  const [mode, setMode] = useState<'shelves' | 'all'>('shelves');
  const [open, setOpen] = useState<Set<string>>(new Set());
  // Newest first by default; a header click sorts by it, a second click reverses (16.12).
  type SortKey = 'at' | 'code' | 'counter' | 'entries' | 'qty' | 'diffs';
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'at', desc: true });
  const sorted = useMemo(() => {
    const v = (s: ShelfRow): number | string =>
      sort.key === 'at'
        ? s.atMs
        : sort.key === 'code'
          ? s.code
          : sort.key === 'counter'
            ? s.counter
            : s[sort.key];
    return [...shelves].sort((a, b) => {
      const x = v(a);
      const y = v(b);
      const c =
        typeof x === 'number' && typeof y === 'number'
          ? x - y
          : String(x).localeCompare(String(y), 'ka', { numeric: true });
      return sort.desc ? -c : c;
    });
  }, [shelves, sort]);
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

  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  const tab = (on: boolean) =>
    `rounded-full px-3 py-1.5 text-sm font-medium whitespace-nowrap ${
      on ? 'bg-ink text-paper' : 'text-ink-soft hover:bg-ink/5'
    }`;
  const totals = {
    qty: shelves.reduce((t, s) => t + s.qty, 0) + forms.reduce((t, f) => t + f.qty, 0),
    // A product on two shelves is one difference.
    diffs: lines.filter((l) => l.diff !== 0).length,
  };

  return (
    <section className="@container grid gap-2">
      {/* What opens the stocktake's pages on the left; downloads and the view on the right. */}
      <div className="grid gap-3 @min-[1080px]:grid-cols-[auto_auto] @min-[1080px]:justify-between">
        <ButtonGroup title="ინვენტარიზაცია">{pages}</ButtonGroup>
        <ButtonGroup title="ჩამოტვირთვა და ხედი">
          <ExportBox
            stocktakeId={id}
            number={fileName}
            shelves={shelves.map((s) => ({ id: s.locationId, code: s.code }))}
            view={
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
            }
          />
        </ButtonGroup>
      </div>
      {/* "Open all" is gone: 321 shelves at once froze the page (Giorgi, 24.12). */}
      {mode === 'shelves' && open.size > 1 && (
        <button
          type="button"
          className="justify-self-end text-xs text-ink-soft underline"
          onClick={() => setOpen(new Set())}
        >
          ყველას დახურვა ({open.size})
        </button>
      )}

      {mode === 'all' ? (
        lines.length ? (
          <LinesGrid id={id} ai={ai} lines={lines} hasCost={hasCost} fileName={fileName} />
        ) : (
          <p className="text-sm text-ink-soft">ჯერ არაფერი დათვლილა.</p>
        )
      ) : (
        <div className="overflow-clip rounded-control border border-rule/70">
          <div className="grid grid-cols-[1.5rem_10rem_1fr_7rem_4rem_5rem_5rem_4.5rem_4rem] gap-2 bg-paper-sunk px-3 py-2 text-xs text-ink-faint max-md:hidden">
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
          {forms
            .filter((f) => f.products > 0)
            .map((f) => {
              const ls = lines.filter((l) => l.missed?.[f.id] != null);
              const isOpen = open.has(f.id);
              return (
                <div
                  key={f.id}
                  className={
                    isOpen
                      ? 'my-2 overflow-clip rounded-xl border-[3px] border-[#5b21b6]'
                      : 'border-t border-rule/60 bg-[#ece5ff]/50'
                  }
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggle(f.id)}
                    className={`grid w-full grid-cols-[1.5rem_10rem_1fr_7rem_4rem_5rem_5rem_4.5rem_4rem] items-center gap-2 px-3 py-2.5 text-left text-sm max-md:grid-cols-[1.5rem_8rem_1fr_4rem] ${isOpen ? 'sticky top-0 z-20 bg-[#5b21b6] text-white [&_span]:text-white!' : 'hover:bg-[#ece5ff]'}`}
                  >
                    <span className="text-ink-faint">{isOpen ? '▾' : '▸'}</span>
                    <span className="font-semibold text-[#5b21b6]">
                      ⏳ გამორჩენილი
                      <span className="block text-xs font-normal">
                        {f.number.replace(/^INV-\d{4}-/, '№')} · {f.shelves} თარო
                      </span>
                    </span>
                    <span className="truncate" title={f.counters.join(', ')}>
                      {f.counters.join(', ') || '—'}
                    </span>
                    <span className={`max-md:hidden ${f.done ? 'text-match' : 'text-review'}`}>
                      {f.done ? `✓ ${f.at ?? ''}` : 'ითვლება'}
                      {!f.done && f.at && <span className="block text-xs">ბოლო: {f.at}</span>}
                    </span>
                    <span className="text-right tabular-nums max-md:hidden">{f.products}</span>
                    <span className="text-right tabular-nums">{q(f.qty)}</span>
                    <span
                      className={`text-right tabular-nums max-md:hidden ${ls.some((l) => l.diff !== 0) ? 'font-semibold text-mismatch' : 'text-ink-faint'}`}
                    >
                      {ls.filter((l) => l.diff !== 0).length}
                    </span>
                    <span className="text-right text-ink-faint max-md:hidden">—</span>
                    <span className="text-right text-ink-soft max-md:hidden">
                      {f.photos ? `📷 ${f.photos}` : ''}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="grid gap-2 bg-[#5b21b6]/8 p-2">
                      <Link href={`/manage/${f.id}`} className="text-xs font-semibold underline">
                        დოკუმენტის გვერდი: ვინ ითვლის, დახურვა →
                      </Link>
                      <LinesGrid
                        id={id}
                        ai={ai}
                        lines={ls}
                        hasCost={hasCost}
                        fileName={`${fileName}-${f.number}`}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          {sorted.map((s) => {
            const ls = byShelf.m.get(s.locationId) ?? [];
            const a = aiOf(ls);
            const isOpen = open.has(s.locationId);
            return (
              // An open shelf stands out: a green bar that stays on top while its
              // products are scrolled, and a green frame around them (24.12).
              <div
                key={s.locationId}
                className={
                  isOpen
                    ? 'my-2 overflow-clip rounded-xl border-[3px] border-[#1f7a4d]'
                    : 'border-t border-rule/60'
                }
              >
                <div className={isOpen ? 'sticky top-0 z-20' : 'relative'}>
                  <button
                    type="button"
                    onClick={() => toggle(s.locationId)}
                    aria-expanded={isOpen}
                    className={`grid w-full grid-cols-[1.5rem_10rem_1fr_7rem_4rem_5rem_5rem_4.5rem_4rem] items-center gap-2 px-3 py-2.5 text-left text-sm max-md:grid-cols-[1.5rem_8rem_1fr_4rem] ${isOpen ? 'bg-[#1f7a4d] text-white [&_span]:text-white!' : 'hover:bg-ink/5'}`}
                  >
                    <span className="text-ink-faint">{isOpen ? '▾' : '▸'}</span>
                    <span className={isOpen ? 'text-lg font-bold' : 'font-semibold'}>{s.code}</span>
                    <span className="truncate" title={s.email}>
                      {s.counter || '—'}
                      {s.note && (
                        <span className="block truncate text-xs text-ink-soft">{s.note}</span>
                      )}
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
                        <span className={a.ok === a.n ? 'text-match' : 'text-review'}>
                          {a.pct}%
                        </span>
                      ) : (
                        <span className="text-ink-faint">—</span>
                      )}
                    </span>
                    <span />
                  </button>
                  {s.shots > 0 && (
                    // Beside the row's own button, not inside it: opens the photos.
                    <span
                      className={`absolute inset-y-0 right-3 flex items-center text-sm max-md:hidden ${isOpen ? '[&_button]:text-white!' : ''}`}
                    >
                      <ShelfMediaLinks
                        stocktakeId={id}
                        shelves={[{ id: s.locationId, code: s.code, photos: s.shots, videos: 0 }]}
                        compact
                      />
                    </span>
                  )}
                </div>
                {isOpen && (
                  <div className="grid gap-2 bg-[#1f7a4d]/8 p-2">
                    <div className="flex flex-wrap gap-3 text-xs">
                      <Link
                        href={`/manage/${id}/shelf/${s.locationId}`}
                        className="font-semibold underline"
                      >
                        თაროს გვერდი: ფოტოები და Inverse შემოწმება →
                      </Link>
                      {ls.some((l) => l.shelves.length > 1) && (
                        <span className="text-ink-soft">
                          რამდენიმე თაროზე დათვლილ პროდუქტს მთელი აღწერის ჯამი უჩანს.
                        </span>
                      )}
                    </div>
                    {ls.length ? (
                      // Drawn when it comes into view: "open all" of 300 shelves
                      // would otherwise draw 300 tables at once.
                      <WhenSeen height={Math.min(640, 150 + ls.length * 40) + 50}>
                        <LinesGrid
                          id={id}
                          ai={ai}
                          lines={ls}
                          hasCost={hasCost}
                          fileName={`${fileName}-${s.code}`}
                        />
                      </WhenSeen>
                    ) : (
                      <p className="px-1 text-sm text-ink-soft">ამ თაროზე პროდუქტი არ ჩაწერილა.</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {byShelf.none.length > 0 && (
            <div className="border-t border-rule/60">
              <button
                type="button"
                onClick={() => toggle('none')}
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-ink/5"
              >
                <span className="w-4 text-ink-faint">{open.has('none') ? '▾' : '▸'}</span>
                <span className="font-semibold text-review">
                  თაროს გარეშე: {byShelf.none.length} პოზიცია (ნაშთში არის, არ დათვლილა)
                </span>
              </button>
              {open.has('none') && (
                <div className="border-t border-rule/60 p-2">
                  <LinesGrid
                    id={id}
                    ai={ai}
                    lines={byShelf.none}
                    hasCost={hasCost}
                    fileName={`${fileName}-no-shelf`}
                  />
                </div>
              )}
            </div>
          )}
          <div className="grid grid-cols-[1.5rem_10rem_1fr_7rem_4rem_5rem_5rem_4.5rem_4rem] gap-2 border-t border-rule bg-paper-sunk px-3 py-2 text-sm font-semibold max-md:hidden">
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
    </section>
  );
}
