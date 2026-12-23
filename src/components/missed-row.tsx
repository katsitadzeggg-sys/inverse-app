import type { MissedItem } from '@/app/(count)/count/missed-actions';
import type { Guess } from '@/lib/shelf-guess';

const n = (v: number) => v.toLocaleString('ka-GE', { maximumFractionDigits: 3 });

/** "3 / 8 ✓" — how much of a group is written. */
export function Progress({ done, of }: { done: number; of: number }) {
  return (
    <span
      className={`shrink-0 text-sm tabular-nums ${done === of ? 'font-semibold text-match' : 'text-ink-soft'}`}
    >
      {done > 0 ? `✓ ${done} / ${of}` : of}
    </span>
  );
}

/**
 * One product to find. Not found yet: the shelves to try and, for each, the
 * product that stands there and looks like it. Found: what was written, where.
 */
export function MissedRow({ item, guess }: { item: MissedItem; guess?: Guess }) {
  return (
    <li
      className={`border-b border-rule/40 px-4 py-2.5 last:border-0 ${item.found ? 'bg-match/5' : ''}`}
    >
      <span className="block text-sm font-medium">{item.name}</span>
      <span className="block text-xs text-ink-soft">
        {item.code}
        {item.unit ? ` · ${item.unit}` : ''}
      </span>
      {item.found ? (
        <span className="mt-1 block text-sm font-semibold text-match">
          ✓ ჩაწერილია{item.qty != null ? `: ${n(item.qty)}` : ''}
          {item.at?.length ? ` · თარო ${item.at.join(', ')}` : ''}
        </span>
      ) : (
        guess && (
          <span className="mt-1 grid gap-0.5 text-xs text-ink-soft">
            {guess.shelves.map((s, i) => (
              <span key={s} className="flex gap-1.5">
                <b className="shrink-0 text-ink">
                  {guess.sure ? '📍' : '❔'} {s}
                </b>
                <span className="min-w-0 truncate">იქ დგას: {guess.like?.[i]}</span>
              </span>
            ))}
          </span>
        )
      )}
    </li>
  );
}
