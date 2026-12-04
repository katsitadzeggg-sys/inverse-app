'use client';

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
}: {
  stocktakeId: string;
  team: Person[];
  members: string[];
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set(members));
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const counters = team.filter((p) => p.role !== 'owner' && p.role !== 'admin');

  return (
    <details className="rounded-xl border border-rule/70 px-4 py-2.5">
      <summary className="cursor-pointer text-sm font-semibold">
        👥 ვინ ითვლის აქ:{' '}
        {picked.size
          ? counters
              .filter((p) => picked.has(p.id))
              .map((p) => p.name)
              .join(', ')
          : 'მთელი გუნდი'}
      </summary>
      <div className="mt-3 grid gap-2">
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
