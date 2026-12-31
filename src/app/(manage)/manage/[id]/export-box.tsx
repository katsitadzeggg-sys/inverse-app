'use client';

import { useState } from 'react';
import { zip } from 'fflate';
import { mediaForExport } from '@/app/(count)/count/actions';
import { tile, TileFace } from './tile';

/**
 * Downloads: the counted lines as Excel (every shelf or one), and the shelf
 * photos/videos as one ZIP with a folder per shelf. The ZIP is put together in
 * the browser, so large videos do not have to pass through the server.
 */
export default function ExportBox({
  stocktakeId,
  number,
  shelves,
  rooms = false,
  view,
  find,
  act,
  mediaOnly = false,
  actions,
  shots,
  middle,
}: {
  stocktakeId: string;
  number: string;
  shelves: { id: string; code: string }[];
  /** The act's Excel, given for every shelf: one act, wherever it is taken from. */
  act?: string;
  /** Only the photos and the view: no shelf search and no Excel. */
  mediaOnly?: boolean;
  /** With mediaOnly: more buttons, at the right end of the row. */
  actions?: React.ReactNode;
  /** With mediaOnly: how many photos and videos the ZIP holds. */
  shots?: { photos: number; videos: number };
  /** With mediaOnly: buttons in the middle of the row. */
  middle?: React.ReactNode;
  /** Fixed assets: rooms, not shelves. */
  rooms?: boolean;
  /** Stock: the by-shelf / full-list switch; the downloads and it make one two-row group. */
  view?: React.ReactNode;
  /** Stock: typed, it narrows the list below; the shelf it names is the one downloaded. */
  find?: { text: string; onText: (v: string) => void; onEnter: () => void; one?: string };
}) {
  const [picked, setShelf] = useState('all');
  const shelf = find ? (find.one ?? 'all') : picked;
  // Several shelves match: a download would take all of them, or one at random.
  const unclear = !!find?.text.trim() && !find.one;
  const pickOne = unclear ? 'ჩამოსატვირთად ერთი თარო ჩაწერე, მაგ. AH4' : undefined;
  const [busy, setBusy] = useState<string | null>(null);
  const unique = shelves
    .filter((s, i, a) => a.findIndex((x) => x.id === s.id) === i)
    .sort((a, b) => a.code.localeCompare(b.code));

  async function downloadMedia(training = false) {
    setBusy('ვამზადებ…');
    try {
      const files = await mediaForExport(stocktakeId, shelf, { training });
      if (!files.length) {
        setBusy('ფოტო/ვიდეო არ არის');
        setTimeout(() => setBusy(null), 2000);
        return;
      }
      const parts: Record<string, Uint8Array> = {};
      for (let i = 0; i < files.length; i++) {
        setBusy(`${i + 1} / ${files.length}`);
        const res = await fetch(files[i].url);
        parts[files[i].name] = new Uint8Array(await res.arrayBuffer());
      }
      setBusy('ვკრავ ZIP-ს…');
      // Photos and videos are already compressed: store them as they are.
      const data = await new Promise<Uint8Array>((resolve, reject) =>
        zip(parts, { level: 0 }, (err, out) => (err ? reject(err) : resolve(out))),
      );
      const shelfCode =
        shelf === 'all' ? 'ყველა' : (unique.find((s) => s.id === shelf)?.code ?? 'თარო');
      const url = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = training
        ? `${number}_${shelfCode}_გაწვრთნისთვის.zip`
        : `${number}_${shelfCode}_ფოტო.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setBusy(null);
    } catch {
      setBusy('ვერ ჩამოიტვირთა, სცადე თავიდან');
      setTimeout(() => setBusy(null), 3000);
    }
  }

  // Outlined green: downloads (the solid green ones open pages).
  const key = `${view ? 'rounded-full' : 'rounded-xl'} border border-accent bg-paper-sunk px-4 py-2 text-center text-sm font-semibold text-accent shadow-sm transition hover:bg-accent/10 active:translate-y-px disabled:opacity-60`;
  const training = !rooms && (
    <button
      type="button"
      onClick={() => downloadMedia(true)}
      disabled={!!busy || unclear}
      className={key}
      title="მხოლოდ თაროების ფოტოები, ერთ საქაღალდეში — თაროს მოდელის გასაწვრთნელად"
    >
      🧠 ფოტოები გაწვრთნისთვის
    </button>
  );
  const media = (
    <button
      type="button"
      onClick={() => downloadMedia()}
      disabled={!!busy || unclear}
      title={pickOne}
      className={key}
    >
      {busy ?? '🖼 ფოტო/ვიდეო (ZIP)'}
    </button>
  );
  if (mediaOnly)
    return (
      // A phone: two equal columns; a computer: one row.
      <div className="flex flex-wrap items-stretch gap-2 max-lg:grid max-lg:grid-cols-2">
        {view}
        <button
          type="button"
          onClick={() => downloadMedia()}
          disabled={!!busy || (!!shots && !shots.photos && !shots.videos)}
          title="ყველა ფოტო და ვიდეო ერთ ZIP ფაილში, თაროების საქაღალდეებით"
          className={tile}
        >
          <TileFace
            sign="🖼"
            note={shots && !busy ? `📷 ${shots.photos} · 🎬 ${shots.videos}` : undefined}
          >
            {busy ?? 'ფოტოების ჩამოტვირთვა'}
          </TileFace>
        </button>
        <button
          type="button"
          onClick={() => downloadMedia(true)}
          disabled={!!busy}
          title="მხოლოდ თაროების ფოტოები, ერთ საქაღალდეში — თაროს მოდელის გასაწვრთნელად"
          className={tile}
        >
          <TileFace sign="🧠">
            ფოტოები
            <br />
            გაწვრთნისთვის
          </TileFace>
        </button>
        {middle && (
          <div className="contents lg:mx-auto lg:flex lg:flex-wrap lg:items-stretch lg:gap-2">
            {middle}
          </div>
        )}
        {actions && (
          <div className="contents lg:ml-auto lg:flex lg:flex-wrap lg:items-stretch lg:gap-2">
            {actions}
          </div>
        )}
      </div>
    );
  const first = (
    <>
      {find ? (
        <span className="relative">
          <input
            value={find.text}
            onChange={(e) => find.onText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                // Or the same Enter would press the opened window's own button.
                e.preventDefault();
                find.onEnter();
              }
              if (e.key === 'Escape') find.onText('');
            }}
            placeholder="🔎 თარო, მაგ. AH4"
            aria-label="თაროს ძებნა"
            title="ჩაწერე თარო ან თანამშრომელი — სია გაიფილტრება. Enter გახსნის თაროს"
            autoComplete="off"
            spellCheck={false}
            className="w-44 rounded-full border border-rule-strong bg-paper-sunk py-2 pl-3 pr-8 text-sm focus:border-accent focus:outline-none"
          />
          {find.text && (
            <button
              type="button"
              onClick={() => find.onText('')}
              aria-label="ძებნის გასუფთავება"
              className="absolute inset-y-0 right-0 px-3 text-ink-soft hover:text-ink"
            >
              ✕
            </button>
          )}
        </span>
      ) : (
        <select
          value={shelf}
          onChange={(e) => setShelf(e.target.value)}
          className={`w-36 border border-rule-strong bg-paper-sunk py-2 text-sm ${view ? 'rounded-full px-3' : 'rounded-lg px-2'}`}
          aria-label="თარო"
        >
          <option value="all">{rooms ? 'ყველა ოთახი' : 'ყველა თარო'}</option>
          {unique.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code}
            </option>
          ))}
        </select>
      )}
      {unclear ? (
        <button type="button" disabled title={pickOne} className={key}>
          📊 Excel
        </button>
      ) : (
        <a
          href={act && shelf === 'all' ? act : `/count/${stocktakeId}/export?shelf=${shelf}`}
          className={key}
        >
          {act ? (shelf === 'all' ? '📊 აქტი Excel' : '📊 ამ თაროს Excel') : '📊 Excel'}
        </a>
      )}
      {media}
    </>
  );
  if (view)
    return (
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">{first}</div>
        <div className="flex flex-wrap items-center gap-2">
          {training}
          {view}
        </div>
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-ink-faint">⬇ ჩამოტვირთვა</span>
      {first}
      {training}
    </div>
  );
}
