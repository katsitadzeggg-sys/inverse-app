'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ACT_ROLES, type ActPeople } from '@/lib/act-people';
import { saveActPeople } from './act-people-actions';

/** The button over the act: names are written here once and go to the signatures by themselves. */
export default function ActPeopleForm({
  stocktakeId,
  start,
  team,
  filled,
}: {
  stocktakeId: string;
  /** What is saved, else the company's last act, else the company alone. */
  start: ActPeople;
  team: string[];
  filled: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [org, setOrg] = useState(start.org);
  const [names, setNames] = useState(ACT_ROLES.map((_, i) => start.names[i] ?? ''));
  const [error, setError] = useState('');
  const [pending, run] = useTransition();
  const field =
    'w-full rounded-control border border-rule-strong bg-paper px-3 py-2 text-base text-ink';
  const save = () => {
    setError('');
    run(async () => {
      const res = await saveActPeople(stocktakeId, org, names);
      if (res.error) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  };
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`whitespace-nowrap rounded-control border px-3 py-2 text-sm font-medium ${filled ? 'border-rule-strong' : 'border-[#d98a06] bg-[#fff4d6] text-[#1a202c]'}`}
      >
        👥 კომპანია და თანამშრომლები
      </button>
      {open && (
        <div className="order-last grid w-full gap-3 rounded-xl border border-rule-strong bg-paper-sunk p-4">
          <label className="grid gap-1 text-sm font-medium sm:grid-cols-[15rem_1fr] sm:items-center">
            კომპანია
            <input
              value={org}
              onChange={(e) => setOrg(e.target.value)}
              maxLength={160}
              className={field}
            />
          </label>
          {ACT_ROLES.map((role, i) => (
            <label
              key={i}
              className="grid gap-1 text-sm font-medium sm:grid-cols-[15rem_1fr] sm:items-center"
            >
              {role}
              {i > 1 && ` ${i - 1}`}
              <input
                value={names[i]}
                onChange={(e) => setNames(names.map((n, k) => (k === i ? e.target.value : n)))}
                list="act-team"
                autoComplete="off"
                placeholder="სახელი, გვარი"
                maxLength={110}
                className={field}
              />
            </label>
          ))}
          <datalist id="act-team">
            {team.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          {error && <p className="text-sm text-mismatch">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={save}
              className="rounded-control bg-match px-5 py-2 text-base font-semibold text-white disabled:opacity-50"
            >
              {pending ? 'ინახება…' : 'შენახვა'}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-control border border-rule-strong px-4 py-2 text-base"
            >
              გაუქმება
            </button>
          </div>
        </div>
      )}
    </>
  );
}
