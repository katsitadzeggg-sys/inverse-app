'use client';

import { useState } from 'react';
import { setShowBook } from '@/app/(count)/count/actions';

/**
 * What was switched here and the page's own value then: coming back to the page
 * with the browser's Back must not show the value from before the switch.
 */
const switched = new Map<string, { page: boolean; now: boolean }>();

/**
 * Counters see the book quantity while counting (on), or count blind (off).
 * It turns at once and only the switch is saved: loading the whole page again,
 * with every line of the act, took seconds (Giorgi, 30.12).
 */
export default function BookSwitch({ id, on: page }: { id: string; on: boolean }) {
  const [on, setOn] = useState(() => {
    const s = switched.get(id);
    return s && s.page === page ? s.now : page;
  });
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const turn = async () => {
    const want = !on;
    setOn(want);
    setSaving(true);
    setFailed(false);
    const ok = await setShowBook(id, want).catch(() => false);
    if (ok) switched.set(id, { page, now: want });
    else {
      setOn(!want);
      setFailed(true);
    }
    setSaving(false);
  };
  return (
    <span className="ml-auto grid justify-items-end gap-1 max-sm:w-full max-sm:justify-items-stretch">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-busy={saving}
        disabled={saving}
        onClick={turn}
        title={
          on
            ? 'დააჭირე — ბრმა დათვლა: პირველ დათვლაში, გამორჩენილსა და გადასამოწმებელში ნაშთი დაიმალება'
            : 'დააჭირე — ნაშთი გამოჩნდება პირველ დათვლაში, გამორჩენილსა და გადასამოწმებელში. თანამშრომელს „👁 ნაშთის ხედვაც“ უნდა ჰქონდეს ჩართული (გუნდი და როლები)'
        }
        className="flex items-center gap-2 whitespace-nowrap rounded-full border border-rule px-3 py-1.5 text-sm text-ink-soft hover:bg-paper"
      >
        <span className="max-sm:mr-auto">👁 ნაშთი აღმწერს</span>
        <span
          className={`relative inline-block h-5 w-9 shrink-0 rounded-full transition ${on ? 'bg-[#16a34a]' : 'bg-[#cbd5d0]'}`}
        >
          <span
            className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`}
          />
        </span>
        <b className={on ? 'text-[#1f9d5c]' : 'text-ink-faint'}>{on ? 'უჩანს' : 'არ უჩანს'}</b>
      </button>
      {failed && (
        <span role="alert" className="text-xs text-mismatch">
          ვერ შეინახა. სცადე თავიდან.
        </span>
      )}
    </span>
  );
}
