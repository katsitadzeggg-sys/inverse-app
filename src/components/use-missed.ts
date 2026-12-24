'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  missedGuesses,
  missedItems,
  missedPhotos,
  type ListKind,
  type MissedItem,
} from '@/app/(count)/count/missed-actions';
import { pendingJobs } from '@/lib/outbox';
import type { Guess } from '@/lib/shelf-guess';

type Kept = {
  at: number;
  items: MissedItem[];
  guesses: Record<string, Guess>;
  photos?: Record<string, string>;
};

/** How long the shelves guessed (and photos read) earlier are good enough; the list is always asked again. */
const GUESS_MS = 2 * 60 * 60 * 1000;

function read(key: string): Kept | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as Kept | null;
  } catch {
    return null;
  }
}

function keep(key: string, value: Kept) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* the phone's storage is full: the list still works online */
  }
}

const written = (i: MissedItem, qty: number, shelf: string): MissedItem => ({
  ...i,
  found: true,
  qty,
  at: i.at?.includes(shelf) ? i.at : [...(i.at ?? []), shelf],
});

/**
 * The missed list, kept on the phone: it opens at once and without a
 * connection too, then the fresh one takes its place.
 */
export function useMissed(stocktakeId: string, withPhotos = false, kind: ListKind = 'missed') {
  const [data, setData] = useState<Kept | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading');
  const key = `missed3:${stocktakeId}`;
  const latest = useRef<Kept | null>(null);
  const put = useCallback((v: Kept) => {
    latest.current = v;
    setData(v);
  }, []);

  /** Asks the server again (after a line was written). */
  const reload = useCallback(async () => {
    let items = await missedItems(stocktakeId, kind).catch(() => null);
    if (!items) return false;
    // Written without a connection and still on the phone: written all the same.
    const waiting = (await pendingJobs().catch(() => [])).filter(
      (j) => j.type === 'entry' && j.stocktakeId === stocktakeId && !j.refused,
    );
    for (const j of waiting)
      if (j.type === 'entry')
        items = items.map((i) =>
          i.id === j.input.productId && !i.found ? { ...i, found: true, qty: j.input.quantity } : i,
        );
    const was = latest.current;
    const next = { ...was, at: was?.at ?? 0, items, guesses: was?.guesses ?? {} };
    put(next);
    keep(key, next);
    return true;
  }, [stocktakeId, kind, key, put]);

  useEffect(() => {
    let off = false;
    (async () => {
      const kept = read(key);
      if (kept && !off) put(kept);
      const ok = await reload();
      if (off) return;
      setState(ok ? 'ok' : 'failed');
      const now = latest.current;
      if (!ok || !now) return;
      const old = Date.now() - now.at > GUESS_MS;
      if (!old && (!withPhotos || now.photos)) return;
      const [guesses, photos] = await Promise.all([
        // Re-check: the shelves are known, there is nothing to guess.
        kind === 'review' ? {} : old ? missedGuesses(stocktakeId).catch(() => null) : now.guesses,
        withPhotos
          ? missedPhotos(
              stocktakeId,
              now.items.map((i) => i.id),
            ).catch(() => null)
          : now.photos,
      ]);
      if (off) return;
      const cur = latest.current ?? now;
      const next: Kept = {
        ...cur,
        at: guesses ? Date.now() : cur.at,
        guesses: guesses ?? cur.guesses,
        photos: photos ?? cur.photos,
      };
      put(next);
      keep(key, next);
    })();
    return () => {
      off = true;
    };
  }, [stocktakeId, kind, key, withPhotos, reload, put]);

  // Several people look through one list: what the others wrote comes in by
  // itself, every half minute and when the app is opened again.
  useEffect(() => {
    if (!withPhotos) return;
    const ask = () => {
      if (document.visibilityState === 'visible') void reload().then((ok) => ok && setState('ok'));
    };
    const t = setInterval(ask, 30_000);
    document.addEventListener('visibilitychange', ask);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [withPhotos, reload]);

  /** Shows a line as written at once, before the server's list comes. */
  const mark = useCallback(
    (id: string, qty: number, shelf: string) => {
      const was = latest.current;
      if (!was) return;
      const next = {
        ...was,
        items: was.items.map((i) => (i.id === id ? written(i, qty, shelf) : i)),
      };
      put(next);
      keep(key, next);
    },
    [key, put],
  );

  return {
    items: data?.items ?? null,
    guesses: data?.guesses ?? {},
    photos: data?.photos ?? {},
    state,
    reload,
    mark,
  };
}
