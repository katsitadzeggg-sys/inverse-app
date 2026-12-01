'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { CONDITION, CONDITION_TONE, type AssetStatus } from '@/lib/assets-result';
import { normKey } from '@/lib/text';

export type RegistryItem = {
  invNo: string;
  name: string;
  room: string | null;
  /** Moved: the room the register had it in. */
  fromRoom: string | null;
  responsible: string | null;
  status: AssetStatus;
  condition: string | null;
  photo: string | null;
};

const STATUS_TONE: Record<AssetStatus, string> = {
  found: 'text-match',
  moved: 'text-review',
  missing: 'text-mismatch',
  surplus: 'text-[#1d4ed8]',
};

/** Totals, search, a room filter and the list; each asset opens its card. */
export default function RegistryList({
  items,
  closed,
}: {
  items: RegistryItem[];
  closed: boolean;
}) {
  const [q, setQ] = useState('');
  const [room, setRoom] = useState<string | null>(null);
  const [status, setStatus] = useState<AssetStatus | null>(null);

  const rooms = useMemo(
    () =>
      [...new Set(items.map((i) => i.room).filter((r): r is string => !!r))].sort((a, b) =>
        a.localeCompare(b, 'ka', { numeric: true }),
      ),
    [items],
  );
  const count = (s: AssetStatus) => items.filter((i) => i.status === s).length;
  const missingWord = closed ? 'ვერ მოიძებნა' : 'ჯერ არ დათვლილა';
  const tiles: [AssetStatus | null, string, number, string][] = [
    [null, 'სულ', items.filter((i) => i.status !== 'surplus').length, ''],
    ['found', 'ნაპოვნი', count('found'), STATUS_TONE.found],
    ['moved', 'გადაადგილებული', count('moved'), STATUS_TONE.moved],
    ['missing', missingWord, count('missing'), STATUS_TONE.missing],
    ['surplus', 'რეესტრის გარეშე', count('surplus'), STATUS_TONE.surplus],
  ];

  const shown = useMemo(() => {
    const k = normKey(q);
    return items.filter(
      (i) =>
        (!room || i.room === room) &&
        (!status || i.status === status) &&
        (!k || normKey(`${i.invNo} ${i.name} ${i.room ?? ''} ${i.responsible ?? ''}`).includes(k)),
    );
  }, [items, q, room, status]);

  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-sm ${on ? 'border-ink bg-ink text-paper' : 'border-rule-strong'}`;

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {tiles
          .filter(([s, , n]) => s !== 'surplus' || n > 0)
          .map(([s, label, n, tone]) => (
            <button
              key={label}
              type="button"
              onClick={() => setStatus(s === status ? null : s)}
              className={`rounded-xl bg-paper-sunk p-3 text-left ${s && s === status ? 'ring-2 ring-ink' : ''}`}
            >
              <span className="block text-xs text-ink-faint">{label}</span>
              <span className={`text-2xl font-semibold tabular-nums ${tone}`}>{n}</span>
            </button>
          ))}
      </div>

      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="ძებნა: ნომერი, დასახელება, ოთახი, პასუხისმგებელი"
        className="rounded-control border border-rule-strong bg-paper px-3 py-2.5 text-base"
      />
      {rooms.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => setRoom(null)} className={chip(!room)}>
            ყველა ოთახი
          </button>
          {rooms.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRoom(r === room ? null : r)}
              className={chip(r === room)}
            >
              {r}
            </button>
          ))}
        </div>
      )}

      <p className="text-sm text-ink-soft">{shown.length} საშუალება</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {shown.map((i) => (
          <li key={`${i.status}-${i.invNo}`}>
            <Link
              href={`/inv/${encodeURIComponent(i.invNo)}`}
              className="flex gap-3 rounded-xl border border-rule/70 bg-paper p-2.5"
            >
              {i.photo ? (
                // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                <img
                  src={i.photo}
                  alt=""
                  loading="lazy"
                  className="h-16 w-16 shrink-0 rounded-lg object-cover"
                />
              ) : (
                <span className="grid h-16 w-16 shrink-0 place-items-center rounded-lg bg-paper-sunk text-xl text-ink-faint">
                  📷
                </span>
              )}
              <span className="grid min-w-0 content-start gap-0.5">
                <span className="truncate font-semibold">{i.name}</span>
                <span className="truncate text-xs text-ink-soft">
                  {i.invNo}
                  {i.room ? ` · ${i.room}` : ''}
                  {i.responsible ? ` · ${i.responsible}` : ''}
                </span>
                <span className="text-xs">
                  {i.status === 'moved' ? (
                    <span className={STATUS_TONE.moved}>
                      გადაადგილებული{i.fromRoom ? ` (${i.fromRoom}-დან)` : ''}
                    </span>
                  ) : i.status === 'missing' ? (
                    <span className={STATUS_TONE.missing}>{missingWord}</span>
                  ) : i.status === 'surplus' ? (
                    <span className={STATUS_TONE.surplus}>რეესტრის გარეშე</span>
                  ) : null}
                  {i.condition && (
                    <span
                      className={`${i.status !== 'found' ? 'ml-2 ' : ''}${CONDITION_TONE[i.condition] ?? ''}`}
                    >
                      {CONDITION[i.condition] ?? i.condition}
                    </span>
                  )}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
