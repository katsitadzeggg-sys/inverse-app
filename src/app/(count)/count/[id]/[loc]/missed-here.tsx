'use client';

import { useMissed } from '@/components/use-missed';
import { MissedRow, Progress } from '@/components/missed-row';

/** A "missed" form, a shelf open: what may be standing right here, and what is written. */
export default function MissedHere({
  stocktakeId,
  shelf,
  written,
}: {
  stocktakeId: string;
  shelf: string;
  /** Product → quantity written on this shelf, fresh with every save. */
  written: Record<string, number>;
}) {
  const { items, guesses } = useMissed(stocktakeId);
  const code = shelf.trim().toUpperCase();
  const same = (s: string) => s.trim().toUpperCase() === code;
  const here = (items ?? [])
    .map((i) =>
      written[i.id] != null ? { ...i, found: true, qty: written[i.id], at: [shelf] } : i,
    )
    .filter((i) => (i.found ? i.at?.some(same) : guesses[i.id]?.shelves.some(same)))
    .sort((a, b) => Number(a.found) - Number(b.found));
  if (!here.length) return null;
  const done = here.filter((i) => i.found).length;
  return (
    <details className="rounded-control border border-review/60 bg-review/5">
      <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 font-semibold text-review">
        <span>⏳ შეიძლება აქ იდგეს</span>
        <Progress done={done} of={here.length} />
      </summary>
      <ul className="max-h-80 overflow-y-auto border-t border-rule/60 bg-paper">
        {here.map((i) => (
          <MissedRow key={i.id} item={i} guess={guesses[i.id]} />
        ))}
      </ul>
    </details>
  );
}
