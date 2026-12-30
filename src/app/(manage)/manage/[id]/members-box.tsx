'use client';

import { tile, TileFace } from './tile';
import { useState, useTransition } from 'react';
import { setStocktakeMembers } from '@/app/(count)/count/actions';

type Person = { id: string; name: string; role: string };

/**
 * Who may count in this stocktake (one branch / warehouse). Nobody ticked =
 * the whole team; ticked = only them (managers always can).
 */
export default function MembersBox({
  stocktakeId,
  team,
  members,
  compact = false,
  tiled = false,
}: {
  stocktakeId: string;
  team: Person[];
  members: string[];
  /** One button among the others; the list opens under it. */
  compact?: boolean;
  /** With compact: a tile, the sign above the word. */
  tiled?: boolean;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set(members));
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const counters = team.filter((p) => p.role !== 'owner' && p.role !== 'admin');

  const names = counters
    .filter((p) => picked.has(p.id))
    .map((p) => p.name)
    .join(', ');

  return (
    <details
      className={compact ? 'group relative' : 'rounded-xl border border-rule/70 px-4 py-2.5'}
    >
      <summary
        className={
          compact
            ? tiled
              ? `${tile} cursor-pointer list-none [&::-webkit-details-marker]:hidden`
              : 'flex w-full cursor-pointer list-none items-center justify-center gap-1.5 rounded-full border border-rule-strong bg-paper px-4 py-2 text-sm font-medium text-ink transition hover:border-[#1f7a4d] hover:text-[#155c39] [&::-webkit-details-marker]:hidden'
            : 'cursor-pointer text-sm font-semibold'
        }
        title={compact ? `ვინ ითვლის აქ: ${names || 'მთელი გუნდი'}` : undefined}
      >
        {tiled ? (
          <TileFace sign="👥">
            ვინ ითვლის
            <br />
            {picked.size || 'ყველა'}
          </TileFace>
        ) : compact ? (
          <>
            <span className="truncate">
              👥 {picked.size ? `ითვლის ${picked.size}` : 'მთელი გუნდი'}
            </span>
            <span className="text-xs text-ink-faint transition group-open:rotate-180">▾</span>
          </>
        ) : (
          <>👥 ვინ ითვლის აქ: {names || 'მთელი გუნდი'}</>
        )}
      </summary>
      <div
        className={
          compact
            ? 'absolute right-0 max-lg:left-0 max-lg:right-auto top-full z-30 mt-2 grid max-h-[60vh] w-80 max-w-[85vw] gap-2 overflow-auto rounded-2xl border border-rule-strong bg-paper p-4 shadow-xl'
            : 'mt-3 grid gap-2'
        }
      >
        <p className="text-xs text-ink-faint">
          მონიშნულები ხედავენ და ითვლიან მხოლოდ ამ საწყობში. არავინ მონიშნული — ყველა თანამშრომელი.
          მენეჯერს ყოველთვის შეუძლია.
        </p>
        {counters.length === 0 && <p className="text-sm">თანამშრომლები ჯერ არ არიან.</p>}
        {counters.map((p) => (
          <label key={p.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={picked.has(p.id)}
              disabled={pending}
              onChange={(e) => {
                const next = new Set(picked);
                if (e.target.checked) next.add(p.id);
                else next.delete(p.id);
                setPicked(next);
                setSaved(null);
              }}
            />
            {p.name}
          </label>
        ))}
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await setStocktakeMembers(stocktakeId, [...picked]);
                setSaved(r.error ? `ვერ შეინახა: ${r.error}` : '✓ შენახულია');
              })
            }
            className="rounded-control bg-accent px-4 py-2 text-sm font-semibold text-white"
          >
            {pending ? 'ინახება…' : 'შენახვა'}
          </button>
          {saved && <span className="text-sm">{saved}</span>}
        </div>
      </div>
    </details>
  );
}
