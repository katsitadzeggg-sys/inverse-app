'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  flushOutbox,
  isSyncing,
  onOutbox,
  pendingJobs,
  removeJob,
  retryRefused,
  type Job,
} from '@/lib/outbox';

const what = (j: Job) =>
  j.type === 'entry'
    ? `${j.label || j.input.newBarcode || j.input.unknownLabel || 'პროდუქტი'} — ${j.input.quantity}`
    : j.type === 'check'
      ? 'ძირითადი საშუალების ჩანაწერი'
      : 'ფოტო ან ვიდეო';

/** Lines the server refused: shown with the reason until sent again or removed. */
function Refused({ jobs }: { jobs: Job[] }) {
  const [sure, setSure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div
      className="border-b border-mismatch/40 bg-mismatch/10 px-4 py-3 text-sm text-ink"
      role="alert"
    >
      <p className="font-semibold text-mismatch">
        ⚠ ვერ ჩაიწერა: {jobs.length}. ტელეფონში ინახება — უთხარი მენეჯერს.
      </p>
      <ul className="mt-2 grid max-h-48 gap-2 overflow-y-auto">
        {jobs.map((j) => (
          <li key={j.key} className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block truncate font-medium">{what(j)}</span>
              <span className="block text-xs text-ink-soft">{j.refused}</span>
            </span>
            <button
              type="button"
              onClick={() => (sure === j.key ? removeJob(j.key) : setSure(j.key))}
              className="shrink-0 rounded-control border border-mismatch/40 px-3 py-2 text-mismatch"
            >
              {sure === j.key ? 'ნამდვილად წავშალო?' : 'წაშლა'}
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await retryRefused().finally(() => setBusy(false));
        }}
        className="mt-3 w-full rounded-control bg-ink px-4 py-2.5 font-semibold text-white disabled:opacity-60"
      >
        {busy ? 'იგზავნება…' : 'თავიდან გაგზავნა'}
      </button>
    </div>
  );
}

/**
 * A strip under the header on the counter's phone: no connection, or saved
 * work still waiting to be sent. Sends the queue whenever the connection
 * returns, the app comes back to the front, and every 30 seconds.
 */
export default function OutboxStatus() {
  const router = useRouter();
  const [online, setOnline] = useState(true);
  const [waiting, setWaiting] = useState(0);
  const [refused, setRefused] = useState<Job[]>([]);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let last = 0;
    const update = async () => {
      const jobs = await pendingJobs();
      const no = jobs.filter((j) => j.refused);
      setRefused(no);
      const n = jobs.length - no.length;
      setWaiting(n);
      setSending(isSyncing());
      // Everything went through: refresh the counts on screen.
      if (last > 0 && n === 0 && !isSyncing()) router.refresh();
      last = n;
    };
    const net = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine) flushOutbox();
    };
    const front = () => document.visibilityState === 'visible' && flushOutbox();
    const t0 = setTimeout(() => {
      net();
      update();
    }, 0);
    const off = onOutbox(update);
    window.addEventListener('online', net);
    window.addEventListener('offline', net);
    document.addEventListener('visibilitychange', front);
    const timer = setInterval(() => flushOutbox(), 30_000);
    return () => {
      clearTimeout(t0);
      off();
      window.removeEventListener('online', net);
      window.removeEventListener('offline', net);
      document.removeEventListener('visibilitychange', front);
      clearInterval(timer);
    };
  }, [router]);

  const strip = !(online && waiting === 0);
  if (!strip && !refused.length) return null;
  return (
    <>
      {refused.length > 0 && <Refused jobs={refused} />}
      {strip && (
        <div
          className={`px-4 py-2 text-center text-sm font-semibold ${online ? 'bg-review/20 text-ink' : 'bg-mismatch text-white'}`}
        >
          {!online
            ? `📴 ინტერნეტი არ არის — ვინახავ ტელეფონში${waiting ? ` (${waiting})` : ''}`
            : sending
              ? `⏳ იგზავნება… (${waiting})`
              : `⏳ გასაგზავნია ${waiting} — ქსელს ველოდები`}
        </div>
      )}
    </>
  );
}
