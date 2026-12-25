'use client';

import { useState, useTransition } from 'react';
import type { FormState } from '@/app/(count)/count/actions';
import { Alert } from '@/components/ui';

/** Runs a server action and keeps its message. */
export function useRun() {
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();
  const run = (job: () => Promise<FormState>, after?: () => void) =>
    start(async () => {
      try {
        const r = await job();
        setState(r);
        if (!r.error) after?.();
      } catch {
        setState({ error: 'ვერ შეინახა. შეამოწმე ინტერნეტი და სცადე თავიდან.' });
      }
    });
  return { state, setState, pending, run };
}

export function Result({ state }: { state: FormState }) {
  if (state.error) return <Alert>{state.error}</Alert>;
  if (state.notice) return <p className="text-sm font-medium text-match">{state.notice}</p>;
  return null;
}

/** A small text button that asks once more before it acts. */
export function Sure({
  label,
  ask,
  pending,
  onYes,
}: {
  label: string;
  ask: string;
  pending: boolean;
  onYes: () => void;
}) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-xs text-mismatch hover:underline"
      >
        {label}
      </button>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      {ask}
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setOpen(false);
          onYes();
        }}
        className="rounded-full bg-mismatch px-2.5 py-1 font-semibold text-white"
      >
        კი
      </button>
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="rounded-full border border-rule-strong px-2.5 py-1"
      >
        არა
      </button>
    </span>
  );
}
