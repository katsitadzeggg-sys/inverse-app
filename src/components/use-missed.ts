'use client';

import { useEffect, useState } from 'react';
import { missedGuesses, missedItems, type MissedItem } from '@/app/(count)/count/missed-actions';
import type { Guess } from '@/lib/shelf-guess';

type Kept = { at: number; items: MissedItem[]; guesses: Record<string, Guess> };

/** How long the shelves guessed earlier are good enough; the list itself is always asked again. */
const GUESS_MS = 2 * 60 * 60 * 1000;

function read(key: string): Kept | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as Kept | null;
  } catch {
    return null;
  }
}

/**
 * The missed list, kept on the phone: it opens at once and without a
 * connection too, then the fresh one takes its place.
 */
export function useMissed(stocktakeId: string) {
  const [data, setData] = useState<Kept | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading');

  useEffect(() => {
    let off = false;
    const key = `missed2:${stocktakeId}`;
    (async () => {
      const kept = read(key);
      if (kept && !off) setData(kept);
      const items = await missedItems(stocktakeId).catch(() => null);
      if (off) return;
      if (!items) return setState('failed');
      let next: Kept = { at: kept?.at ?? 0, items, guesses: kept?.guesses ?? {} };
      setData(next);
      setState('ok');
      if (Date.now() - next.at > GUESS_MS) {
        const guesses = await missedGuesses(stocktakeId).catch(() => null);
        if (off) return;
        if (guesses) next = { at: Date.now(), items, guesses };
        setData(next);
      }
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* the phone's storage is full: the list still works online */
      }
    })();
    return () => {
      off = true;
    };
  }, [stocktakeId]);

  return { items: data?.items ?? null, guesses: data?.guesses ?? {}, state };
}
