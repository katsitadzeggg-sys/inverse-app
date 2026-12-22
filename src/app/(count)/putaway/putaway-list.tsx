'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { ddmmyyyy } from '@/lib/putaway';
import { cancelPutaway, type ListedLine, type Site } from './actions';

const DAYS = [
  { n: 1, label: 'დღეს' },
  { n: 7, label: 'ბოლო 7 დღე' },
  { n: 30, label: 'ბოლო 30 დღე' },
];

/** What was put away: newest first; a wrong line is cancelled, not deleted. */
export default function PutawayList({
  lines,
  manager,
  sites,
  site,
  days,
}: {
  lines: ListedLine[];
  manager: boolean;
  sites: Site[];
  site: string;
  days: number;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const href = (s: string, d: number) =>
    `/putaway?${new URLSearchParams({ ...(s ? { site: s } : {}), days: String(d) })}`;
  const live = lines.filter((l) => !l.voided_at);
  const total = live.reduce((a, l) => a + l.qty, 0);

  return (
    <section className="grid gap-3">
      <div>
        <h2 className="text-lg font-semibold">📋 რა დაიდო</h2>
        <p className="text-sm text-ink-soft">
          ქვემოთ — უკვე დადებული პროდუქტები. აირჩიე პერიოდი და საწყობი.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {DAYS.map((d) => (
          <Link
            key={d.n}
            href={href(site, d.n)}
            className={`rounded-control border px-3 py-1.5 text-sm font-semibold ${
              d.n === days ? 'border-match bg-match text-white' : 'border-rule-strong bg-paper-sunk'
            }`}
          >
            {d.label}
          </Link>
        ))}
        {sites.length > 1 && (
          <select
            className="rounded-control border border-rule-strong bg-paper-sunk px-2 py-1.5 text-sm"
            value={site}
            onChange={(e) => router.push(href(e.target.value, days))}
          >
            <option value="">ყველა საწყობი</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        {manager && lines.length > 0 && (
          <a
            href={`/putaway/xlsx?${new URLSearchParams({ ...(site ? { site } : {}), days: String(days) })}`}
            className="ml-auto rounded-control border border-rule-strong bg-paper-sunk px-3 py-1.5 text-sm font-semibold"
          >
            ⬇ Excel
          </a>
        )}
      </div>
      <p className="text-sm text-ink-soft">
        {live.length} ჩანაწერი · ჯამში {total.toLocaleString('ka-GE')} ერთ.
      </p>
      {lines.length === 0 ? (
        <p className="text-center text-sm text-ink-soft">ამ პერიოდში არაფერი დადებულა.</p>
      ) : (
        <ul className="grid gap-1.5">
          {lines.map((l) => (
            <li
              key={l.id}
              className={`flex gap-3 rounded-control border border-rule/70 bg-paper-sunk p-2.5 ${
                l.voided_at ? 'opacity-50' : ''
              }`}
            >
              {l.photo_url ? (
                <a href={l.photo_url} target="_blank" rel="noreferrer" className="shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={l.photo_url} alt="" className="h-14 w-14 rounded object-cover" />
                </a>
              ) : null}
              <div className="min-w-0 flex-1">
                <p className={`truncate font-semibold ${l.voided_at ? 'line-through' : ''}`}>
                  {l.product_name ?? `ახალი პროდუქტი · ${l.barcode}`}
                </p>
                <p className="text-sm">
                  <b>{l.qty.toLocaleString('ka-GE')}</b> → თარო <b>{l.shelf}</b>
                  {l.expiry ? ` · ვადა ${ddmmyyyy(l.expiry)}` : ''}
                </p>
                <p className="text-xs text-ink-faint">
                  {l.site_name} · {l.who ?? '—'} ·{' '}
                  {new Date(l.created_at).toLocaleString('ka-GE', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'Asia/Tbilisi',
                  })}
                  {l.note ? ` · ${l.note}` : ''}
                  {l.voided_at ? ' · გაუქმებული' : ''}
                </p>
              </div>
              {!l.voided_at && (l.mine || manager) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    confirm('გავაუქმო ეს ჩანაწერი? ისტორიაში დარჩება.') &&
                    start(async () => {
                      const r = await cancelPutaway(l.id);
                      if (r.error) alert(r.error);
                      router.refresh();
                    })
                  }
                  className="shrink-0 self-start text-xs text-ink-soft underline"
                >
                  გაუქმება
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
