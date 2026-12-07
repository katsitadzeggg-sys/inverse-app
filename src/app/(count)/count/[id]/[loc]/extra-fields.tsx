'use client';

import { useState } from 'react';
import { inputClass } from '@/components/ui';

/** Ready names for the most asked-for extra fields (Giorgi, 07.12). */
const PRESETS = ['გარანტია (თარიღამდე)', 'მომწოდებელი', 'ინვოისი №'];

/**
 * Optional extra fields on an asset: what the register brought (warranty,
 * supplier, …) and anything the counter adds. Folded until needed.
 */
export default function ExtraFields({
  value,
  onChange,
}: {
  value: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
}) {
  const [name, setName] = useState('');
  const entries = Object.entries(value);
  const set = (k: string, v: string) => onChange({ ...value, [k]: v });
  const drop = (k: string) => {
    const next = { ...value };
    delete next[k];
    onChange(next);
  };
  const add = (k: string) => {
    const key = k.trim().slice(0, 60);
    if (!key || key in value) return;
    onChange({ ...value, [key]: '' });
    setName('');
  };

  return (
    <details className="rounded-control border border-rule/70" open={entries.length > 0}>
      <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold">
        ➕ დამატებითი ველები{entries.length ? ` (${entries.length})` : ' — არასავალდებულო'}
      </summary>
      <div className="grid gap-2 px-3 pb-3">
        {entries.map(([k, v]) => (
          <label key={k} className="grid gap-1 text-sm">
            <span className="flex items-center justify-between text-ink-soft">
              {k}
              <button type="button" onClick={() => drop(k)} className="px-1 text-ink-faint">
                ✕
              </button>
            </span>
            <input
              value={v}
              onChange={(e) => set(k, e.target.value)}
              className={`${inputClass} py-2.5 text-base`}
            />
          </label>
        ))}
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.filter((p) => !(p in value)).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => add(p)}
              className="rounded-full border border-rule-strong px-3 py-1 text-sm"
            >
              + {p}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="სხვა ველის სახელი"
            className={`${inputClass} py-2 text-sm`}
          />
          <button
            type="button"
            onClick={() => add(name)}
            disabled={!name.trim()}
            className="shrink-0 rounded-control border border-rule-strong px-3 text-sm disabled:opacity-50"
          >
            დამატება
          </button>
        </div>
      </div>
    </details>
  );
}
