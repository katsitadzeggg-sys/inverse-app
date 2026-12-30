'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { inputClass } from '@/components/ui';
import ComboInput from '@/components/combo-input';
import { useMissed } from '@/components/use-missed';
import { barcodeVariants, normKey } from '@/lib/text';
import { tidyShelf } from '@/lib/shelf-code';
import { createClient } from '@/lib/supabase/client';
import { shrink } from '@/lib/shrink-photo';
import { MAX_LINE_PHOTOS } from '@/lib/line-photos';
import { countableUnit, type PhotoAdvice } from '@/lib/photo-advice';
import { isOffline, queueEntry } from '@/lib/outbox';
import { reviewMatch, totalWith } from '@/lib/review-match';
import type { Guess } from '@/lib/shelf-guess';
import Scanner from '../scanner';
import { findProducts } from '../actions';
import { countByPhoto } from '../ai-actions';
import { writeMissed, type ListKind, type MissedItem } from '../missed-actions';

const NO_GROUP = 'ჯგუფის გარეშე';
const groupOf = (i: MissedItem) => i.group?.trim() || NO_GROUP;
/** By the alphabet; what has no group goes last. */
const byGroup = (a: string, b: string) =>
  a === NO_GROUP ? 1 : b === NO_GROUP ? -1 : a.localeCompare(b, 'ka');

type Shelf = { id: string; code: string };
type Shot = { file: File; url: string };
const dataUrl = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(r.error);
    r.readAsDataURL(b);
  });

/** A re-check (0102): what differs by 10 GEL and more, one tap away. */
const FIRST = '⭐ პირველ რიგში';
/** It was counted on several shelves: these are still to be counted again. */
const shelvesLeft = (i: MissedItem) =>
  i.found && (i.shelves?.length ?? 0) > 1
    ? i.shelves!.filter((s) => !i.at?.some((a) => normKey(a) === normKey(s)))
    : [];
/** What is written against the balance; null while the balance is hidden. */
const matchOf = (i: MissedItem) =>
  i.found ? reviewMatch(i.qty, i.book, shelvesLeft(i).length) : null;
const signed = (d: number) => `${d > 0 ? '+' : '−'}${n(Math.abs(d))}`;
/** Written, and on every shelf where it stood before. */
const isDone = (i: MissedItem) => i.found && shelvesLeft(i).length === 0;
/** Eight digits and more: a product's barcode, never a shelf. */
const isBarcode = (c: string) => /^\d{8,}$/.test(c.trim());
const n = (v: number) => v.toLocaleString('ka-GE', { maximumFractionDigits: 3 });

function Photo({ url, big = false }: { url?: string; big?: boolean }) {
  const [bad, setBad] = useState(false);
  const box = big ? 'h-44 w-full' : 'h-20 w-20 shrink-0';
  if (!url || bad)
    return big ? null : (
      <span
        className={`${box} grid place-items-center rounded-control bg-paper-sunk text-center text-[11px] leading-tight text-ink-faint`}
      >
        ფოტო
        <br />
        არ არის
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setBad(true)}
      className={`${box} rounded-control bg-white object-contain`}
    />
  );
}

/** The product just scanned (or tapped): how many, and on which shelf it stands. */
function WriteCard({
  review,
  manager,
  stocktakeId,
  companyId,
  item,
  url,
  guess,
  shelf,
  setShelf,
  shelves,
  onDone,
  onClose,
}: {
  review: boolean;
  /** Counting by photo is tried by managers first. */
  manager: boolean;
  stocktakeId: string;
  companyId: string;
  item: MissedItem;
  url?: string;
  guess?: Guess;
  shelf: string;
  setShelf: (v: string) => void;
  shelves: Shelf[];
  /** `photo`: the picture just taken; `waiting`: kept on the phone until there is a connection. */
  onDone: (qty: number, shelf: string, photo?: string, waiting?: boolean) => void;
  onClose: () => void;
}) {
  const [qty, setQty] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unknown, setUnknown] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ move?: boolean; add?: boolean }>({}); // answered before
  const [other, setOther] = useState(false); // written on another shelf already
  // Another counter wrote it while this card was open.
  const [already, setAlready] = useState<{
    qty: number;
    at: string[];
    by: string[];
    mine: boolean;
  } | null>(null);
  // Taken before saving, required (Giorgi, 23.12); kept with the line. Only a
  // correction of what is written already may go without a new one.
  // More than one when it does not fit into a picture (Giorgi, 31.12).
  const [photos, setPhotos] = useState<Shot[]>([]);
  const photo = photos[0];
  const [advice, setAdvice] = useState<PhotoAdvice | null>(null);
  const [looking, setLooking] = useState(false);
  // One key per card: a slow save tapped twice is still one line.
  const [clientKey] = useState(() => crypto.randomUUID());
  // Photos sent already: address on the phone → path in the store.
  const sent = useRef(new Map<string, string>());
  const newPath = () => `${companyId}/${stocktakeId}/missed/${crypto.randomUUID()}.jpg`;
  const codes = useMemo(() => shelves.map((s) => s.code), [shelves]);
  const value = Number(qty.replace(',', '.'));
  const none = review && qty.trim() !== '' && value === 0; // "there is none": nothing to photograph
  const needPhoto = !photo && !item.found && !none;
  const ready =
    qty.trim() !== '' && Number.isFinite(value) && (value > 0 || none) && shelf.trim() !== '';
  const left = shelvesLeft(item);
  // Red or green while typing, before it is saved.
  const same = (a: string, b: string) => normKey(a) === normKey(b);
  const others = item.found ? left : (item.shelves?.length ?? 0) > 1 ? item.shelves! : [];
  const live =
    qty.trim() !== '' && Number.isFinite(value)
      ? reviewMatch(
          totalWith(value, shelf, item, same),
          item.book,
          others.filter((x) => !same(x, shelf)).length,
        )
      : null;

  async function save(opt: { create?: boolean; move?: boolean; add?: boolean } = {}) {
    if (!ready || busy) return;
    // The other shelf where it stood before: it is added, nothing to ask.
    if (left.some((s) => normKey(s) === normKey(shelf))) opt = { ...opt, add: true };
    if (!photo && !none && (!item.found || opt.add)) return setError('ჯერ ფოტო გადაიღე.');
    if (isBarcode(shelf)) return setError('თაროს ველში შტრიხკოდი წერია — ჩაწერე თარო, მაგ. AB2.');
    const known = shelves.find((s) => normKey(s.code) === normKey(shelf));
    if (item.at?.length && !item.at.some((s) => normKey(s) === normKey(shelf)))
      if (!opt.move && !opt.add) return setOther(true);
    setBusy(true);
    setError(null);
    try {
      const paths: string[] = [];
      for (const s of photos) {
        if (!sent.current.has(s.url)) {
          const path = newPath();
          const { error: up } = await createClient()
            .storage.from('stocktake-media')
            .upload(path, await shrink(s.file), { contentType: 'image/jpeg' });
          if (up) {
            if (isOffline(up)) throw up;
            return setError('ფოტო ვერ აიტვირთა. სცადე თავიდან ან წაშალე ფოტო და ჩაწერე.');
          }
          // Sent once, also when the shelf still has to be confirmed.
          sent.current.set(s.url, path);
        }
        paths.push(sent.current.get(s.url)!);
      }
      const r = await writeMissed(stocktakeId, {
        productId: item.id,
        quantity: value,
        shelf,
        create: opt.create,
        move: opt.move,
        add: opt.add,
        clientKey,
        photo: paths[0],
        morePhotos: paths.slice(1),
        photoQty: advice?.qty,
      });
      if (r.unknownShelf) {
        setAsked({ move: opt.move, add: opt.add });
        return setUnknown(r.unknownShelf);
      }
      if (r.already) {
        setOther(false);
        setUnknown(null);
        return setAlready(r.already);
      }
      if (r.error) return setError(r.error);
      onDone(value, r.shelf ?? shelf, photo?.url);
    } catch (e) {
      // No connection: a first line for a known shelf waits on the phone.
      if (isOffline(e) && known && !item.found) {
        await queueEntry(
          stocktakeId,
          known.id,
          {
            productId: item.id,
            unknownLabel: null,
            quantity: value,
            boxes: null,
            perBox: null,
            clientKey,
            newPhoto: photo ? newPath() : null,
            morePhotos: photos.slice(1).map(newPath),
            photoQty: advice?.qty,
          },
          `${item.name} · ${item.code}`,
          photo ? await shrink(photo.file) : undefined,
          await Promise.all(photos.slice(1).map((s) => shrink(s.file))),
        );
        return onDone(value, known.code, photo?.url, !!photo);
      }
      setError('ვერ ჩაიწერა — ქსელი არ არის. სცადე თავიდან.');
    } finally {
      setBusy(false);
    }
  }

  // A photo added or taken away: what the earlier ones showed no longer holds.
  function change(next: Shot[]) {
    setPhotos(next);
    setAdvice(null);
    setError(null);
  }

  async function look() {
    if (looking || !photos.length) return;
    setLooking(true);
    setAdvice(null);
    setError(null);
    try {
      const r = await countByPhoto(
        stocktakeId,
        item.id,
        await Promise.all(photos.map(async (s) => dataUrl(await shrink(s.file)))),
      );
      if ('error' in r) setError(r.error);
      else setAdvice(r);
    } catch (e) {
      setError(
        isOffline(e)
          ? 'ფოტოთი დათვლას ინტერნეტი სჭირდება — დათვალე ხელით.'
          : 'ფოტოთი დათვლა ვერ მოხერხდა — დათვალე ხელით.',
      );
    } finally {
      setLooking(false);
    }
  }

  function shelfRead(raw: string) {
    const code = raw.trim();
    if (!code) return;
    // A product's barcode caught by the camera is not a shelf.
    if (isBarcode(code)) return setError('ეს პროდუქტის შტრიხკოდია — თაროს QR დაასკანერე.');
    setError(null);
    setUnknown(null);
    setOther(false);
    setAlready(null);
    setShelf(shelves.find((s) => normKey(s.code) === normKey(code))?.code ?? tidyShelf(code));
  }

  const big = 'rounded-control px-4 py-4 text-lg font-semibold disabled:opacity-50';
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      className="fixed inset-0 z-50 overflow-y-auto bg-paper p-4"
    >
      <div className="mx-auto grid max-w-md gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-lg font-semibold leading-tight">{item.name}</p>
            <p className="text-sm text-ink-soft">
              {item.code}
              {item.unit ? ` · ${item.unit}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="დახურვა"
            className="h-11 w-11 shrink-0 rounded-full border border-rule-strong text-lg"
          >
            ✕
          </button>
        </div>
        <Photo url={url} big />
        {item.found && (
          <p className="rounded-control bg-match/10 px-3 py-2 text-sm font-semibold text-match">
            ✓ უკვე ჩაწერილია{item.qty != null ? `: ${n(item.qty)}` : ''}
            {item.at?.length ? ` · თარო ${item.at.join(', ')}` : ''}
            {item.by?.length ? ` · ${item.by.join(', ')}` : ''}. იმავე თაროზე ახალი რიცხვი ძველს
            ჩაანაცვლებს.
          </p>
        )}
        {item.book != null && (
          <p className="text-xl font-semibold">
            ნაშთი: {n(item.book)} {item.unit ?? ''}
          </p>
        )}
        {review && !!item.shelves?.length && (
          <div
            className={`rounded-control px-3 py-2 font-semibold ${item.shelves.length > 1 && (left.length || !item.found) ? 'border-2 border-review bg-review/10 text-review' : 'bg-paper-sunk text-sm text-ink'}`}
          >
            {item.shelves.length > 1 ? (
              <>
                <p className="text-lg">
                  📍 {item.shelves.length} თაროზე დევს —{' '}
                  {item.shelves.length === 2 ? 'ორივე' : 'ყველა'} დათვალე
                </p>
                <p className="mt-1 flex flex-wrap gap-x-4">
                  {item.shelves.map((s) => {
                    const written = item.at?.some((a) => same(a, s));
                    return (
                      <span key={s} className={written ? 'text-match' : ''}>
                        {written ? '✓' : '○'} {s}
                      </span>
                    );
                  })}
                </p>
              </>
            ) : (
              `ადრე დაითვალა თაროზე: ${item.shelves[0]}`
            )}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="grid gap-3"
        >
          <label className="grid gap-1 text-sm text-ink-soft">
            რამდენი დევს
            <input
              autoFocus
              value={qty}
              onChange={(e) => setQty(e.target.value.replace(/[^0-9.,]/g, ''))}
              inputMode="decimal"
              placeholder="რაოდენობა"
              className={`${inputClass} py-4 text-center text-2xl font-semibold text-ink`}
              // Inline: the field's own green focus ring must not win over red.
              style={
                live
                  ? {
                      color: live.ok ? '#15803d' : '#dc2626',
                      boxShadow: `0 0 0 4px ${live.ok ? '#22c55e' : '#ef4444'}`,
                    }
                  : undefined
              }
            />
          </label>
          {live && (
            <p
              role="status"
              className={`rounded-control px-3 py-2 text-center text-lg font-semibold ${live.ok ? 'bg-match/15 text-match' : 'bg-mismatch/15 text-mismatch'}`}
            >
              {live.ok ? '✓ ემთხვევა ნაშთს' : `✗ არ ემთხვევა: ${signed(live.diff)}`}
            </p>
          )}
          {review && (
            <button
              type="button"
              onClick={() => setQty('0')}
              className="rounded-control border border-rule-strong px-4 py-3 text-base font-medium"
            >
              ამ თაროზე აღარ არის — 0
            </button>
          )}
          <div className="grid gap-1 text-sm text-ink-soft">
            რომელ თაროზე
            <ComboInput
              value={shelf}
              onChange={(v) => {
                setShelf(v);
                setUnknown(null);
                setOther(false);
                setAlready(null);
              }}
              options={codes}
              placeholder="თარო, მაგ. AB2"
              selectOnFocus
              className={`${inputClass} py-3 text-center text-xl font-semibold text-ink`}
            />
            {/* The shelf's own QR, right here (Giorgi, 23.12). */}
            <Scanner
              label="თაროს QR"
              onCode={shelfRead}
              fullscreen
              closeOnCode
              shape="square"
              confirm={false}
            />
            {!!guess?.shelves.length && (
              <span className="flex flex-wrap items-center gap-2 pt-1">
                მსგავსი დევს:
                {guess.shelves.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setShelf(s);
                      setUnknown(null);
                      setOther(false);
                      setAlready(null);
                    }}
                    className="rounded-full border border-rule-strong px-3 py-1.5 font-semibold text-ink"
                  >
                    {s}
                  </button>
                ))}
              </span>
            )}
          </div>
          {photos.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {photos.map((s, i) => (
                <li key={s.url} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={s.url}
                    alt={`ფოტო ${i + 1}`}
                    className="h-20 w-20 rounded-control object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => change(photos.filter((x) => x !== s))}
                    aria-label={`ფოტო ${i + 1} — წაშლა`}
                    className="absolute -right-1 -top-1 h-8 w-8 rounded-full border border-rule-strong bg-paper text-sm font-semibold"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          {photos.length < MAX_LINE_PHOTOS && (
            <label
              className={`flex cursor-pointer items-center justify-center gap-2 rounded-control border-2 px-4 py-4 text-base font-semibold ${needPhoto ? 'border-review text-review' : 'border-rule-strong'}`}
            >
              📷 {photo ? '+ კიდევ ერთი ფოტო' : 'ფოტოს გადაღება'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) change([...photos, { file: f, url: URL.createObjectURL(f) }]);
                }}
              />
            </label>
          )}
          {manager && photo && countableUnit(item.unit) && (
            <button
              type="button"
              disabled={looking}
              onClick={() => void look()}
              className="rounded-control border-2 border-[#1f7a4d] px-4 py-3 text-base font-semibold text-[#155c39] disabled:opacity-60"
            >
              {looking ? 'ვითვლი…' : '🔢 დათვალე ფოტოთი'}
            </button>
          )}
          {advice && (
            <div
              role="status"
              className={`grid gap-2 rounded-control p-3 text-center ${advice.tone === 'ok' ? 'bg-match/10' : 'bg-review/10'}`}
            >
              <p className="text-base font-semibold">{advice.text}</p>
              {advice.qty !== null && (
                <button
                  type="button"
                  onClick={() => setQty(String(advice.qty))}
                  className="rounded-control border border-rule-strong bg-paper px-4 py-3 text-base font-semibold"
                >
                  ჩასვი რაოდენობაში: {advice.qty}
                </button>
              )}
            </div>
          )}
          {error && <p className="text-sm font-semibold text-mismatch">{error}</p>}
          {unknown ? (
            <div className="grid gap-2 rounded-control border-2 border-review p-3">
              <p className="text-center">
                თარო <b>{unknown}</b> სიაში არ არის. დავამატო?
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save({ ...asked, create: true })}
                className={`${big} bg-match text-white`}
              >
                ✓ დამატება და ჩაწერა
              </button>
            </div>
          ) : already ? (
            <div className="grid gap-2 rounded-control border-2 border-review p-3">
              <p className="text-center">
                უკვე ჩაწერა <b>{already.by.join(', ') || 'სხვამ'}</b>: {n(already.qty)} · თარო{' '}
                <b>{already.at.join(', ')}</b>.
              </p>
              {!already.at.some((s) => normKey(s) === normKey(shelf)) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void save({ add: true })}
                  className={`${big} bg-match text-white`}
                >
                  ამ თაროზეც დევს — დაემატოს
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className={`${big} border border-rule-strong`}
              >
                უკვე დათვლილია — გამოტოვება
              </button>
            </div>
          ) : other ? (
            <div className="grid gap-2 rounded-control border-2 border-review p-3">
              <p className="text-center">
                უკვე ჩაწერილია თაროზე <b>{item.at?.join(', ')}</b>.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save({ add: true })}
                className={`${big} bg-match text-white`}
              >
                ორივე თაროზე დევს — დაემატოს
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save({ move: true })}
                className={`${big} border border-rule-strong`}
              >
                თარო შემეშალა — შეიცვალოს
              </button>
            </div>
          ) : (
            <button
              type="submit"
              disabled={!ready || needPhoto || busy}
              className={`${big} bg-match py-5 text-xl text-white`}
            >
              {busy ? '…' : needPhoto && ready ? 'ჯერ ფოტო გადაიღე' : '✓ ჩაწერა'}
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

/**
 * A "missed" form on the counter's phone: one list — photo, name, barcode —
 * and one camera button. A scan (or a tap on a line) opens the product; the
 * quantity and the shelf are written there, with no shelf to open or close
 * (Giorgi, 23.12). The balance's quantity is shown while the
 * manager's switch and the employee's right allow it (0104).
 *
 * A "review" form (24.12) is the same list of what was counted and does not
 * agree, with the balance's quantity and the shelf where it was counted
 * (Giorgi, 24.12: the counter sees the balance). The earlier count is not shown.
 */
export default function MissedList({
  kind = 'missed',
  manager = false,
  stocktakeId,
  companyId,
  shelves,
}: {
  kind?: ListKind;
  manager?: boolean;
  stocktakeId: string;
  companyId: string;
  shelves: Shelf[];
}) {
  const review = kind === 'review';
  const { items, guesses, photos, state, reload, mark } = useMissed(stocktakeId, true, kind);
  // Pictures just taken, for products that have none of their own.
  const [taken, setTaken] = useState<Record<string, string>>({});
  const [find, setFind] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  // The shelf stays from one product to the next, and after the app is closed.
  const shelfKey = `missed-shelf:${stocktakeId}`;
  const [shelf, setShelf] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setShelf(localStorage.getItem(shelfKey) ?? '');
      } catch {
        /* no storage: typed again */
      }
    }, 0);
    return () => clearTimeout(t);
  }, [shelfKey]);
  const keepShelf = (s: string) => {
    setShelf(s);
    try {
      localStorage.setItem(shelfKey, s);
    } catch {
      /* no storage */
    }
  };

  const all = useMemo(() => items ?? [], [items]);
  const left = all.filter((i) => !isDone(i)).length;
  // By group (Giorgi, 23.12): what stands together is looked for together.
  const [group, setGroup] = useState<string | null>(null);
  const groups = useMemo(() => {
    const m = new Map<string, number>();
    let first = 0;
    for (const i of all)
      if (!isDone(i)) {
        m.set(groupOf(i), (m.get(groupOf(i)) ?? 0) + 1);
        if (i.step === 1) first++;
      }
    const list = [...m].sort(([a], [b]) => byGroup(a, b));
    return first ? [[FIRST, first] as [string, number], ...list] : list;
  }, [all]);
  // The chosen group is finished: the whole list again.
  const only = group && groups.some(([g]) => g === group) ? group : null;
  const sections = useMemo(() => {
    const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const m = new Map<string, MissedItem[]>();
    const done: MissedItem[] = [];
    const wrong: MissedItem[] = [];
    for (const i of all) {
      const text =
        `${i.name} ${i.code} ${i.group ?? ''} ${i.at?.join(' ') ?? ''} ${i.shelves?.join(' ') ?? ''}`.toLowerCase();
      if (
        !words.every((w) => text.includes(w)) ||
        (only && !(only === FIRST ? i.step === 1 : groupOf(i) === only))
      )
        continue;
      if (isDone(i)) (matchOf(i)?.ok === false ? wrong : done).push(i);
      else m.set(groupOf(i), [...(m.get(groupOf(i)) ?? []), i]);
    }
    const byName = (a: MissedItem, b: MissedItem) => a.name.localeCompare(b.name, 'ka');
    const out = [...m]
      .sort(([a], [b]) => byGroup(a, b))
      .map(([title, list]) => ({
        title,
        // A re-check: what matters most is on top of its group.
        list: list.sort((a, b) => (a.step ?? 0) - (b.step ?? 0) || byName(a, b)),
      }));
    // Written ones stay on the list, at the end.
    if (wrong.length) out.push({ title: '✗ არ ემთხვევა ნაშთს', list: wrong.sort(byName) });
    if (done.length) out.push({ title: '✓ ჩაწერილი', list: done.sort(byName) });
    return out;
  }, [all, find, only]);
  const item = chosen ? all.find((i) => i.id === chosen) : undefined;

  function choose(i: MissedItem) {
    // Re-check: the shelf where it was counted is offered at once.
    const at = shelvesLeft(i)[0] ?? (i.found ? i.at?.[0] : i.shelves?.[0]);
    if (review && at) setShelf(at);
    setChosen(i.id);
  }

  async function scanned(raw: string) {
    const code = raw.trim();
    if (!code) return;
    setNote(null);
    const same = new Set(barcodeVariants(code));
    const hit = all.find((i) => barcodeVariants(i.code).some((c) => same.has(c)));
    if (hit) return choose(hit);
    // A shelf's QR read here: the next products stand on it.
    const s = shelves.find((x) => normKey(x.code) === normKey(code));
    if (s) {
      keepShelf(s.code);
      return setNote({ ok: true, text: `თარო ${s.code} — ახლა პროდუქტი დაასკანერე.` });
    }
    try {
      // Another barcode of a product on the list.
      const found = await findProducts(code, { partial: false });
      const listed = all.find((i) => found.some((p) => p.id === i.id));
      if (listed) return choose(listed);
      setNote({
        ok: false,
        text: found[0]
          ? review
            ? `„${found[0].name}“ გადასამოწმებელი არ არის. არაფერი ჩაწერო.`
            : `„${found[0].name}“ სიაში არ არის: უკვე დათვლილია ან დღეს ნაშთში არ არის. არაფერი ჩაწერო.`
          : `კოდი ${code} ვერ მოიძებნა.`,
      });
    } catch {
      setNote({ ok: false, text: `კოდი ${code} სიაში ვერ ვიპოვე. სცადე სახელით ძებნა.` });
    }
  }

  if (!items)
    return (
      <p className="rounded-control border border-rule px-4 py-3 text-sm text-ink-soft">
        {state === 'failed' ? 'სია ვერ ჩაიტვირთა. განაახლე გვერდი.' : 'სია იტვირთება…'}
      </p>
    );
  return (
    <section className="grid gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {review ? '🔎 გადასამოწმებელია' : '⏳ საძებნია'}: {left}
        </h2>
        <span className="text-sm font-semibold text-match">✓ {all.length - left}</span>
      </div>
      <Scanner
        label="პროდუქტის სკანირება"
        onCode={(c) => void scanned(c)}
        variant="big"
        fullscreen
        closeOnCode
        shape="wide"
        confirm={false}
      />
      {shelf && (
        <p className="text-sm text-ink-soft">
          თარო: <b className="text-ink">{shelf}</b> — სხვა თაროსთან მისი QR დაასკანერე ან პროდუქტთან
          შეცვალე.
        </p>
      )}
      {note && (
        <p
          role="status"
          className={`rounded-control border px-4 py-3 text-sm font-semibold ${note.ok ? 'border-match/60 bg-match/5 text-match' : 'border-review/60 bg-review/5 text-review'}`}
        >
          {note.text}
        </p>
      )}
      {state === 'failed' && (
        <p className="text-sm text-review">📴 შენახული სიაა — ქსელი რომ იქნება, განახლდება.</p>
      )}
      <input
        value={find}
        onChange={(e) => setFind(e.target.value)}
        placeholder="ძებნა: დასახელება ან შტრიხკოდი"
        className={inputClass}
      />
      {groups.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="ჯგუფები">
          {[[null, left] as const, ...groups].map(([g, count]) => (
            <button
              key={g ?? 'all'}
              type="button"
              aria-pressed={g === only}
              onClick={() => setGroup(g)}
              className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-2 text-sm font-semibold ${g === only ? 'border-match bg-match text-white' : 'border-rule-strong text-ink'}`}
            >
              {g ?? 'ყველა'} {count}
            </button>
          ))}
        </div>
      )}
      {sections.length === 0 && (
        <p className="text-sm text-ink-soft">
          {all.length
            ? 'ვერაფერი მოიძებნა.'
            : review
              ? 'გადასამოწმებელი არ არის.'
              : 'გამორჩენილი არ არის.'}
        </p>
      )}
      {sections.map(({ title, list }) => (
        <div key={title} className="grid gap-2">
          <h3 className="mt-2 flex justify-between gap-3 text-base font-semibold">
            <span>{title}</span>
            <span className="tabular-nums text-ink-soft">{list.length}</span>
          </h3>
          <ul className="grid gap-2">
            {list.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => {
                    setNote(null);
                    choose(i);
                  }}
                  className={`flex w-full items-center gap-3 rounded-control border p-2 text-left ${matchOf(i)?.ok === false ? 'border-mismatch bg-mismatch/10' : isDone(i) ? 'border-match/50 bg-match/5' : 'border-rule/70'}`}
                >
                  <Photo url={photos[i.id] ?? taken[i.id]} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium leading-tight">{i.name}</span>
                    <span className="mt-1 block text-sm tabular-nums text-ink-soft">{i.code}</span>
                    {(review || i.book != null) && (
                      <span className="mt-1 block text-sm font-semibold">
                        {i.book != null && <>ნაშთი: {n(i.book)}</>}
                        {i.book != null && i.shelves?.length === 1 && ' · '}
                        {i.shelves?.length === 1 && <>თარო {i.shelves[0]}</>}
                      </span>
                    )}
                    {review && !i.found && (i.shelves?.length ?? 0) > 1 && (
                      <span className="mt-1 block w-fit rounded-control bg-review/20 px-2 py-1 text-sm font-semibold text-review">
                        📍 {i.shelves!.length} თაროზე დევს: {i.shelves!.join(' + ')}
                      </span>
                    )}
                    {shelvesLeft(i).length > 0 && (
                      <span className="mt-1 block text-sm font-semibold text-review">
                        კიდევ დასათვლელია: {shelvesLeft(i).join(', ')}
                      </span>
                    )}
                    {i.found && (
                      <span
                        className={`mt-1 block text-sm font-semibold ${matchOf(i)?.ok === false ? 'text-mismatch' : 'text-match'}`}
                      >
                        {matchOf(i)?.ok === false ? '✗' : '✓'}{' '}
                        {i.qty != null ? n(i.qty) : 'ჩაწერილია'}
                        {matchOf(i)?.ok === false ? ` (${signed(matchOf(i)!.diff)})` : ''}
                        {i.at?.length ? ` · თარო ${i.at.join(', ')}` : ''}
                        {i.by?.length ? ` · ${i.by.join(', ')}` : ''}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {item && (
        <WriteCard
          key={item.id}
          review={review}
          manager={manager}
          stocktakeId={stocktakeId}
          item={item}
          companyId={companyId}
          url={photos[item.id] ?? taken[item.id]}
          guess={guesses[item.id]}
          shelf={shelf}
          setShelf={setShelf}
          shelves={shelves}
          onClose={() => setChosen(null)}
          onDone={(qty, s, photo, waiting) => {
            if (photo) setTaken((t) => ({ ...t, [item.id]: photo }));
            keepShelf(s);
            mark(item.id, qty, s);
            setNote({
              ok: true,
              text: `✓ ${item.name}: ${n(qty)} · თარო ${s}${waiting ? ' — ქსელი არ არის, ტელეფონშია შენახული და თავისით გაიგზავნება.' : ''}`,
            });
            setChosen(null);
            void reload();
          }}
        />
      )}
    </section>
  );
}
