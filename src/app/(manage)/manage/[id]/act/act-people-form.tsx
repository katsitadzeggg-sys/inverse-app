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
  const [date, setDate] = useState(start.act_date ?? '');
  const [address, setAddress] = useState(start.address);
  const [names, setNames] = useState(ACT_ROLES.map((_, i) => start.names[i] ?? ''));
  const [error, setError] = useState('');
  const [pending, run] = useTransition();
  const field =
    'w-full rounded-full border border-rule-strong bg-paper px-4 py-2 text-base text-ink focus:border-accent focus:outline-none';
  const save = () => {
    setError('');
    run(async () => {
      const res = await saveActPeople(stocktakeId, { org, address, names, act_date: date || null });
      if (res.error) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  };
  const box = (label: string, input: React.ReactNode) => (
    <label key={label} className="grid gap-1 text-xs font-semibold text-ink-soft">
      <span className="pl-4">{label}</span>
      {input}
    </label>
  );
  return (
    <section className="no-print overflow-hidden rounded-2xl border border-[#1f7a4d]/40 bg-paper-sunk print:hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-ink/5"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1f7a4d]/15 text-lg">
          👥
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold">შესავსები მონაცემები</span>
          <span className="block truncate text-sm text-ink-soft">
            {filled
              ? [start.org, ...start.names.filter(Boolean)].join(' · ')
              : 'კომპანია, მისამართი, თანამშრომლები და თარიღი: აქტში თვითონ გადავა'}
          </span>
        </span>
        <span className="shrink-0 rounded-full border border-[#1f7a4d] px-4 py-1.5 text-sm font-semibold text-[#1f7a4d]">
          {open ? 'დახურვა' : filled ? '✎ შეცვლა' : '+ შევსება'}
        </span>
      </button>
      {open && (
        <div className="grid gap-3 border-t border-rule p-4 sm:grid-cols-2">
          {box(
            'კომპანია',
            <input
              value={org}
              onChange={(e) => setOrg(e.target.value)}
              maxLength={160}
              className={field}
            />,
          )}
          {box(
            'მისამართი',
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              maxLength={200}
              className={field}
            />,
          )}
          {ACT_ROLES.map((role, i) =>
            box(
              i > 1 ? `${role} ${i - 1}` : role,
              <input
                value={names[i]}
                onChange={(e) => setNames(names.map((n, k) => (k === i ? e.target.value : n)))}
                list="act-team"
                autoComplete="off"
                placeholder="სახელი, გვარი"
                maxLength={110}
                className={field}
              />,
            ),
          )}
          {box(
            'აქტის თარიღი',
            <input
              type="date"
              value={date}
              min="2000-01-01"
              max="2100-01-01"
              onChange={(e) => setDate(e.target.value)}
              className={field}
            />,
          )}
          <datalist id="act-team">
            {team.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <div className="flex items-center gap-3 sm:col-span-2">
            <button
              type="button"
              disabled={pending}
              onClick={save}
              className="rounded-full bg-[#1f7a4d] px-8 py-2 text-base font-semibold text-white disabled:opacity-50"
            >
              {pending ? 'ინახება…' : 'შენახვა'}
            </button>
            {error && <p className="text-sm text-mismatch">{error}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
