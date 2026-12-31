'use client';

import PhotoTabs from '@/components/photo-tabs';
import { useState } from 'react';
import { score, type PhotoTestLine, type PhotoTestResult } from '@/lib/photo-test';
import { testPhoto } from './actions';

type Got = PhotoTestResult | { error: string };

/** One press: every photo is counted, three at a time, beside what was written by hand. */
export default function PhotoTest({ lines }: { lines: PhotoTestLine[] }) {
  const [got, setGot] = useState<Record<string, Got>>({});
  const [busy, setBusy] = useState(false);

  async function run() {
    if (busy) return;
    setBusy(true);
    setGot({});
    const queue = [...lines];
    let stop = false;
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        for (let l = queue.shift(); l && !stop; l = queue.shift()) {
          const line = l;
          const r = await testPhoto(line.id).catch((): Got => ({ error: 'ვერ გაიგზავნა.' }));
          // The service is not answering: do not send the rest.
          if ('error' in r && r.error.includes('მიუწვდომელია')) stop = true;
          setGot((g) => ({ ...g, [line.id]: r }));
        }
      }),
    );
    setBusy(false);
  }

  const done = lines.flatMap((l) => {
    const r = got[l.id];
    return r && !('error' in r) ? [{ qty: l.qty, seen: r.seen, usd: r.usd }] : [];
  });
  const s = score(done);
  const usd = done.reduce((t, r) => t + r.usd, 0);

  return (
    <div className="mx-auto grid w-full max-w-2xl content-start gap-4">
      <PhotoTabs at="photo-test" />
      <section className="grid gap-3 rounded-2xl bg-paper-sunk p-4">
        <h1 className="text-xl font-semibold">🔢 ფოტოთი დათვლის ტესტი</h1>
        <p className="text-sm text-ink-soft">
          უკვე გადაღებული {lines.length} ფოტო: აპი თავიდან დათვლის და ხელით ჩაწერილს შეადარებს.
          აღწერაში არაფერი იცვლება.
        </p>
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy || !lines.length}
          className="btn-primary rounded-control px-4 py-3 text-base disabled:opacity-60"
        >
          {busy ? `ვითვლი… ${Object.keys(got).length} / ${lines.length}` : 'ტესტის დაწყება'}
        </button>
        {done.length > 0 && (
          <p role="status" className="text-base font-semibold">
            ზუსტად {s.exact} / {s.all} · ახლოს {s.near} · ნაკლები {s.less} · მეტი {s.more} · ვერ
            დათვალა {s.none} · ${usd.toFixed(2)}
          </p>
        )}
      </section>
      <ul className="grid gap-2">
        {lines.map((l) => {
          const r = got[l.id];
          return (
            <li key={l.id} className="flex items-center gap-3 rounded-2xl bg-paper-sunk p-3">
              {l.url && (
                <a href={l.url} target="_blank" rel="noreferrer" className="shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={l.url}
                    alt=""
                    loading="lazy"
                    className="h-16 w-16 rounded-control object-cover"
                  />
                </a>
              )}
              <span className="min-w-0 flex-1 text-sm">
                <span className="line-clamp-2 font-medium">{l.name}</span>
                <span className="text-ink-soft">ხელით: {l.qty}</span>
              </span>
              <span className="shrink-0 text-right text-sm">
                {!r ? (
                  '—'
                ) : 'error' in r ? (
                  <span className="text-mismatch">{r.error}</span>
                ) : (
                  <>
                    <b
                      className={`text-lg tabular-nums ${r.seen === l.qty ? 'text-match' : 'text-mismatch'}`}
                    >
                      {r.seen ?? 'ვერ დათვალა'}
                    </b>
                    {r.hidden && (
                      <span className="block text-xs text-ink-soft">უკან შეიძლება იყოს</span>
                    )}
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
