'use client';

import Link from 'next/link';
import { useState } from 'react';
import { normKey } from '@/lib/text';

export type CountedShelf = {
  key: string;
  code: string;
  who: string;
  mine: boolean;
  done: boolean;
  /** Where it opens; none for someone else's shelf that is still being counted. */
  href: string | null;
  second?: boolean;
};

const STEP = 60;

/**
 * Every shelf of the stocktake with the name of who counted it (Giorgi, 25.12).
 * One's own opens as before; another's, once closed, opens to look at only.
 */
export default function CountedShelves({
  shelves,
  rooms,
}: {
  shelves: CountedShelf[];
  rooms: boolean;
}) {
  const mine = shelves.filter((s) => s.mine);
  const [own, setOwn] = useState(mine.length > 0);
  const [find, setFind] = useState('');
  const [upTo, setUpTo] = useState(STEP);
  const key = normKey(find);
  const list = (own ? mine : shelves).filter(
    (s) => !key || normKey(s.code).includes(key) || normKey(s.who).includes(key),
  );
  const tab = (on: boolean) =>
    `rounded-control border px-3 py-3 text-base font-semibold ${on ? 'border-match bg-match text-white' : 'border-rule-strong bg-paper-sunk'}`;
  return (
    <section className="grid gap-2">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" aria-pressed={own} onClick={() => setOwn(true)} className={tab(own)}>
          ჩემი: {mine.length}
        </button>
        <button
          type="button"
          aria-pressed={!own}
          onClick={() => setOwn(false)}
          className={tab(!own)}
        >
          ყველა: {shelves.length}
        </button>
      </div>
      {(own ? mine : shelves).length > 12 && (
        <input
          value={find}
          onChange={(e) => {
            setFind(e.target.value);
            setUpTo(STEP);
          }}
          placeholder={rooms ? 'ოთახი ან სახელი…' : 'თარო ან სახელი…'}
          aria-label="ძებნა"
          className="w-full rounded-control border border-rule-strong bg-paper px-4 py-3 text-base"
        />
      )}
      {list.length === 0 && <p className="text-sm text-ink-soft">არაფერია.</p>}
      <ul className="grid gap-1.5">
        {list.slice(0, upTo).map((s) => {
          const body = (
            <>
              <span className="min-w-0">
                <span className="block font-semibold">
                  {s.code}
                  {s.second && ' · 🔁 მე-2'}
                </span>
                <span className="block truncate text-sm text-ink-soft">{s.who}</span>
              </span>
              <span className={`shrink-0 ${s.done ? 'text-match' : 'text-review'}`}>
                {s.done ? (s.mine && rooms ? '✓ · ↻ ხელახლა გახსნა' : '✓') : 'ითვლება'}
              </span>
            </>
          );
          const box =
            'flex items-center justify-between gap-3 rounded-control border border-rule/70 px-4 py-2.5';
          return (
            <li key={s.key}>
              {s.href ? (
                <Link href={s.href} prefetch={false} className={box}>
                  {body}
                </Link>
              ) : (
                <span className={box}>{body}</span>
              )}
            </li>
          );
        })}
      </ul>
      {list.length > upTo && (
        <button
          type="button"
          onClick={() => setUpTo((n) => n + STEP)}
          className="rounded-control border border-rule-strong px-4 py-3 text-base font-medium"
        >
          კიდევ {Math.min(STEP, list.length - upTo)}
        </button>
      )}
    </section>
  );
}
