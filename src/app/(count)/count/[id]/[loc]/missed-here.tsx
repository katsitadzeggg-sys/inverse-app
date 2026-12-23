'use client';

import { useMissed } from '@/components/use-missed';

/** A "missed" form, a shelf open: what may be standing right here. */
export default function MissedHere({
  stocktakeId,
  shelf,
  done,
}: {
  stocktakeId: string;
  shelf: string;
  /** Products already written in this form, fresh with every save. */
  done: string[];
}) {
  const { items, guesses } = useMissed(stocktakeId);
  const code = shelf.trim().toUpperCase();
  const written = new Set(done);
  const here = (items ?? []).filter(
    (i) =>
      !i.found &&
      !written.has(i.id) &&
      guesses[i.id]?.shelves.some((s) => s.trim().toUpperCase() === code),
  );
  if (!here.length) return null;
  return (
    <details className="rounded-control border border-review/60 bg-review/5 px-4 py-3">
      <summary className="cursor-pointer font-semibold text-review">
        ⏳ შეიძლება აქ იდგეს: {here.length}
      </summary>
      <ul className="mt-2 grid max-h-64 gap-2 overflow-y-auto">
        {here.map((i) => (
          <li key={i.id} className="text-sm">
            <span className="block font-medium">{i.name}</span>
            <span className="block text-xs text-ink-soft">{i.code}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
