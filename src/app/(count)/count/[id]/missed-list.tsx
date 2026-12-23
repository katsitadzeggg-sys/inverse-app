'use client';

import { useEffect, useMemo, useState } from 'react';
import { inputClass } from '@/components/ui';
import ComboInput from '@/components/combo-input';
import { useMissed } from '@/components/use-missed';
import { barcodeVariants, normKey } from '@/lib/text';
import { isOffline, queueEntry } from '@/lib/outbox';
import type { Guess } from '@/lib/shelf-guess';
import Scanner from '../scanner';
import { findProducts } from '../actions';
import { writeMissed, type MissedItem } from '../missed-actions';

type Shelf = { id: string; code: string };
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
  stocktakeId,
  item,
  url,
  guess,
  shelf,
  setShelf,
  shelves,
  onDone,
  onClose,
}: {
  stocktakeId: string;
  item: MissedItem;
  url?: string;
  guess?: Guess;
  shelf: string;
  setShelf: (v: string) => void;
  shelves: Shelf[];
  onDone: (qty: number, shelf: string) => void;
  onClose: () => void;
}) {
  const [qty, setQty] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unknown, setUnknown] = useState<string | null>(null);
  const [other, setOther] = useState(false); // written on another shelf already
  // One key per card: a slow save tapped twice is still one line.
  const [clientKey] = useState(() => crypto.randomUUID());
  const codes = useMemo(() => shelves.map((s) => s.code), [shelves]);
  const value = Number(qty.replace(',', '.'));
  const ready = qty.trim() !== '' && Number.isFinite(value) && value > 0 && shelf.trim() !== '';

  async function save(opt: { create?: boolean; move?: boolean; add?: boolean } = {}) {
    if (!ready || busy) return;
    const known = shelves.find((s) => normKey(s.code) === normKey(shelf));
    if (item.at?.length && !item.at.some((s) => normKey(s) === normKey(shelf)))
      if (!opt.move && !opt.add) return setOther(true);
    setBusy(true);
    setError(null);
    try {
      const r = await writeMissed(stocktakeId, {
        productId: item.id,
        quantity: value,
        shelf,
        create: opt.create,
        move: opt.move,
        clientKey,
      });
      if (r.unknownShelf) return setUnknown(r.unknownShelf);
      if (r.error) return setError(r.error);
      onDone(value, r.shelf ?? shelf);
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
          },
          `${item.name} · ${item.code}`,
        );
        return onDone(value, known.code);
      }
      setError('ვერ ჩაიწერა — ქსელი არ არის. სცადე თავიდან.');
    } finally {
      setBusy(false);
    }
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
            {item.at?.length ? ` · თარო ${item.at.join(', ')}` : ''}. იმავე თაროზე ახალი რიცხვი
            ძველს ჩაანაცვლებს.
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="grid gap-3"
        >
          <label className="grid gap-1 text-sm text-ink-soft">
            რამდენი დგას
            <input
              autoFocus
              value={qty}
              onChange={(e) => setQty(e.target.value.replace(/[^0-9.,]/g, ''))}
              inputMode="decimal"
              placeholder="რაოდენობა"
              className={`${inputClass} py-4 text-center text-2xl font-semibold text-ink`}
            />
          </label>
          <div className="grid gap-1 text-sm text-ink-soft">
            რომელ თაროზე
            <ComboInput
              value={shelf}
              onChange={(v) => {
                setShelf(v);
                setUnknown(null);
                setOther(false);
              }}
              options={codes}
              placeholder="თარო, მაგ. AB2"
              selectOnFocus
              className={`${inputClass} py-3 text-center text-xl font-semibold text-ink`}
            />
            {!!guess?.shelves.length && (
              <span className="flex flex-wrap items-center gap-2 pt-1">
                მსგავსი დგას:
                {guess.shelves.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setShelf(s);
                      setUnknown(null);
                      setOther(false);
                    }}
                    className="rounded-full border border-rule-strong px-3 py-1.5 font-semibold text-ink"
                  >
                    {s}
                  </button>
                ))}
              </span>
            )}
          </div>
          {error && <p className="text-sm font-semibold text-mismatch">{error}</p>}
          {unknown ? (
            <div className="grid gap-2 rounded-control border-2 border-review p-3">
              <p className="text-center">
                თარო <b>{unknown}</b> სიაში არ არის. დავამატო?
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save({ create: true, add: true })}
                className={`${big} bg-match text-white`}
              >
                ✓ დამატება და ჩაწერა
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
                ორივე თაროზე დგას — დაემატოს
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
              disabled={!ready || busy}
              className={`${big} bg-match py-5 text-xl text-white`}
            >
              {busy ? '…' : '✓ ჩაწერა'}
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
 * (Giorgi, 23.12). The balance's quantity is never shown.
 */
export default function MissedList({
  stocktakeId,
  shelves,
}: {
  stocktakeId: string;
  shelves: Shelf[];
}) {
  const { items, guesses, photos, state, reload, mark } = useMissed(stocktakeId, true);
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
  const left = all.filter((i) => !i.found).length;
  const shown = useMemo(() => {
    const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return all
      .filter((i) => {
        const text = `${i.name} ${i.code} ${i.group ?? ''} ${i.at?.join(' ') ?? ''}`.toLowerCase();
        return words.every((w) => text.includes(w));
      })
      .sort((a, b) => Number(a.found) - Number(b.found) || a.name.localeCompare(b.name, 'ka'));
  }, [all, find]);
  const item = chosen ? all.find((i) => i.id === chosen) : undefined;

  async function scanned(raw: string) {
    const code = raw.trim();
    if (!code) return;
    setNote(null);
    const same = new Set(barcodeVariants(code));
    const hit = all.find((i) => barcodeVariants(i.code).some((c) => same.has(c)));
    if (hit) return setChosen(hit.id);
    // A shelf's QR read here: the next products stand on it.
    const s = shelves.find((x) => normKey(x.code) === normKey(code));
    if (s) {
      keepShelf(s.code);
      return setNote({ ok: true, text: `თარო ${s.code} — ახლა პროდუქტი დაასკანერე.` });
    }
    try {
      // Another barcode of a product on the list.
      const found = await findProducts(code, { partial: false });
      const listed = found.find((p) => all.some((i) => i.id === p.id));
      if (listed) return setChosen(listed.id);
      setNote({
        ok: false,
        text: found[0]
          ? `„${found[0].name}“ სიაში არ არის: უკვე დათვლილია ან დღეს ნაშთში არ არის. არაფერი ჩაწერო.`
          : `კოდი ${code} ვერ მოიძებნა.`,
      });
    } catch {
      setNote({ ok: false, text: `კოდი ${code} სიაში ვერ ვიპოვე. სცადე სახელით ძებნა.` });
    }
  }

  if (!items)
    return (
      <p className="rounded-control border border-rule px-4 py-3 text-sm text-ink-soft">
        {state === 'failed'
          ? 'გამორჩენილების სია ვერ ჩაიტვირთა. განაახლე გვერდი.'
          : 'გამორჩენილების სია იტვირთება…'}
      </p>
    );
  return (
    <section className="grid gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">⏳ საძებნია: {left}</h2>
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
      {shown.length === 0 && (
        <p className="text-sm text-ink-soft">
          {all.length ? 'ვერაფერი მოიძებნა.' : 'გამორჩენილი არ არის.'}
        </p>
      )}
      <ul className="grid gap-2">
        {shown.map((i) => (
          <li key={i.id}>
            <button
              type="button"
              onClick={() => {
                setNote(null);
                setChosen(i.id);
              }}
              className={`flex w-full items-center gap-3 rounded-control border p-2 text-left ${i.found ? 'border-match/50 bg-match/5' : 'border-rule/70'}`}
            >
              <Photo url={photos[i.id]} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium leading-tight">{i.name}</span>
                <span className="mt-1 block text-sm tabular-nums text-ink-soft">{i.code}</span>
                {i.found && (
                  <span className="mt-1 block text-sm font-semibold text-match">
                    ✓ {i.qty != null ? n(i.qty) : 'ჩაწერილია'}
                    {i.at?.length ? ` · თარო ${i.at.join(', ')}` : ''}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {item && (
        <WriteCard
          key={item.id}
          stocktakeId={stocktakeId}
          item={item}
          url={photos[item.id]}
          guess={guesses[item.id]}
          shelf={shelf}
          setShelf={setShelf}
          shelves={shelves}
          onClose={() => setChosen(null)}
          onDone={(qty, s) => {
            keepShelf(s);
            mark(item.id, qty, s);
            setNote({ ok: true, text: `✓ ${item.name}: ${n(qty)} · თარო ${s}` });
            setChosen(null);
            void reload();
          }}
        />
      )}
    </section>
  );
}
