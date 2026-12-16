'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { resolveNameFlag } from './actions';
import { revertNameUpload } from '../../../(count)/count/actions';

/** "Fixed" on a counter's flag, or "put the names back" on an upload. */
export default function NameActions({
  flagId,
  uploadId,
  count,
}: {
  flagId?: string;
  uploadId?: string;
  count?: number;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();
  if (flagId)
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await resolveNameFlag(flagId);
            router.refresh();
          })
        }
        className="shrink-0 rounded-control border border-match px-3 py-1.5 text-sm text-match disabled:opacity-50"
      >
        ✓ ჩასწორდა
      </button>
    );
  return (
    <span className="flex items-center gap-2">
      {msg && <span className="text-xs text-match">{msg}</span>}
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!confirm(`${count} პროდუქტს ძველი სახელი დაუბრუნდეს?`)) return;
          start(async () => {
            const r = await revertNameUpload(uploadId!);
            setMsg(r.error ?? r.notice ?? null);
            router.refresh();
          });
        }}
        className="rounded-control border border-rule-strong px-3 py-1.5 text-sm disabled:opacity-50"
      >
        ↩ ძველი სახელების დაბრუნება ({count})
      </button>
    </span>
  );
}
