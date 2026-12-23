'use client';

import { useMemo, useState } from 'react';
import { inputClass } from '@/components/ui';
import { useMissed } from '@/components/use-missed';
import { MissedRow, Progress } from '@/components/missed-row';

const byCode = (a: string, b: string) => a.localeCompare(b, 'ka', { numeric: true });

/**
 * A "missed" form on the counter's phone: what is still to be found, by the
 * shelf it most likely stands on or by group (Giorgi, 23.12). The balance's
 * quantity is not here: the counter writes what they see.
 */
export default function MissedList({ stocktakeId }: { stocktakeId: string }) {
  const { items, guesses, state } = useMissed(stocktakeId);
  const [by, setBy] = useState<'shelf' | 'group'>('shelf');
  const [find, setFind] = useState('');

  const all = useMemo(() => items ?? [], [items]);
  const left = all.filter((i) => !i.found).length;
  const groups = useMemo(() => {
    const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const m = new Map<string, typeof all>();
    for (const i of all) {
      const g = guesses[i.id];
      const text =
        `${i.name} ${i.code} ${g?.shelves.join(' ') ?? ''} ${i.at?.join(' ') ?? ''}`.toLowerCase();
      if (!words.every((w) => text.includes(w))) continue;
      const k = by === 'shelf' ? (g?.sure ? g.shelves[0]! : '') : (i.group ?? '');
      const list = m.get(k);
      if (list) list.push(i);
      else m.set(k, [i]);
    }
    // Written ones stay, below what is still to be found.
    for (const list of m.values()) list.sort((a, b) => Number(a.found) - Number(b.found));
    // What has no shelf (or no group) goes last.
    return [...m].sort(([a], [b]) => (a && b ? byCode(a, b) : a ? -1 : 1));
  }, [all, guesses, by, find]);

  if (!items)
    return (
      <p className="rounded-control border border-rule px-4 py-3 text-sm text-ink-soft">
        {state === 'failed'
          ? 'გამორჩენილების სია ვერ ჩაიტვირთა. განაახლე გვერდი.'
          : 'გამორჩენილების სია იტვირთება…'}
      </p>
    );
  const tab = (on: boolean) =>
    `flex-1 rounded-control px-3 py-2.5 text-sm font-semibold ${on ? 'bg-ink text-white' : 'border border-rule-strong text-ink'}`;
  return (
    <section className="grid gap-3">
      <div>
        <h2 className="text-lg font-semibold">⏳ საძებნია: {left}</h2>
        <p className="text-sm text-ink-soft">
          ✓ ჩაწერილია: {all.length - left}. იპოვე, დაასკანერე თარო, სადაც ნახე, მერე პროდუქტი. ვერ
          ნახე — არაფერი ჩაწერო.
        </p>
        {state === 'failed' && (
          <p className="mt-1 text-sm text-review">
            📴 შენახული სიაა — ქსელი რომ იქნება, განახლდება.
          </p>
        )}
      </div>
      <div className="flex gap-2">
        <button type="button" className={tab(by === 'shelf')} onClick={() => setBy('shelf')}>
          თაროებით
        </button>
        <button type="button" className={tab(by === 'group')} onClick={() => setBy('group')}>
          ჯგუფებით
        </button>
      </div>
      <input
        value={find}
        onChange={(e) => setFind(e.target.value)}
        placeholder="ძებნა: დასახელება, შტრიხკოდი, თარო"
        className={inputClass}
      />
      {groups.length === 0 && (
        <p className="text-sm text-ink-soft">
          {all.length ? 'ვერაფერი მოიძებნა.' : 'გამორჩენილი არ არის.'}
        </p>
      )}
      <ul className="grid gap-2">
        {groups.map(([k, list]) => (
          <li key={k || '-'}>
            <details open={!!find.trim()} className="rounded-control border border-rule/70">
              <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
                <span className="font-semibold">
                  {k || (by === 'shelf' ? 'თარო უცნობია' : 'ჯგუფის გარეშე')}
                </span>
                <Progress done={list.filter((i) => i.found).length} of={list.length} />
              </summary>
              <ul className="border-t border-rule/60">
                {list.map((i) => (
                  <MissedRow key={i.id} item={i} guess={guesses[i.id]} />
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
      <p className="text-xs text-ink-faint">
        📍 სავარაუდო ადგილია: პროდუქტს თარო ჯერ არ აქვს მინიჭებული, იქ მსგავსი დაითვალა. სხვაგან თუ
        ნახე, იმ თაროზე ჩაწერე — ამის მერე აპს მისი ადგილი ეცოდინება.
      </p>
    </section>
  );
}
