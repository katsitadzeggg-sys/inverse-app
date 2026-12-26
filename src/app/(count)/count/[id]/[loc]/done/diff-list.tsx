'use client';

import { useState, useTransition } from 'react';
import OpenShelfLink from '@/components/open-shelf-link';
import { reopenShelf, type FormState } from '../../../actions';

type Diff = { name: string; code: string; diff: number; home?: string | null };

/** Same as load.ts's shortHome (that file is server-only). */
function shortHome(home: string) {
  const all = home
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return all.length > 2 ? `${all.slice(0, 2).join(', ')} +${all.length - 2}` : all.join(', ');
}

/**
 * The closed shelf's differences. Tapping one opens the shelf again and the
 * product's correction screen, with its name and barcode (Giorgi, 16.12).
 */
export default function DiffList({
  diffs,
  stocktakeId,
  locationId,
  canFix,
}: {
  diffs: Diff[];
  stocktakeId: string;
  locationId: string;
  /** The shelf's own counter or a manager, stocktake open. */
  canFix: boolean;
}) {
  const [err, setErr] = useState<FormState | null>(null);
  const [pending, start] = useTransition();
  const [which, setWhich] = useState<number | null>(null);
  return (
    <>
      <ul className="grid gap-1.5">
        {diffs.map((d, i) => {
          const body = (
            <>
              <div className="min-w-0">
                <p className="truncate text-base font-medium leading-tight">{d.name}</p>
                <p className="text-xs text-ink-faint">
                  {d.code}
                  {canFix && <span className="ml-2 text-accent">✏ ჩასწორება</span>}
                </p>
              </div>
              <p
                className={`max-w-[45%] shrink-0 text-right text-xl font-semibold tabular-nums ${d.diff > 0 ? 'text-review' : 'text-mismatch'}`}
              >
                {pending && which === i ? '…' : d.diff > 0 ? `+${d.diff}` : d.diff}
                <span className="block break-words text-xs font-normal">
                  {d.diff > 0
                    ? d.home
                      ? `${shortHome(d.home)}-დან გადმოსატანი`
                      : 'მეტობა'
                    : 'დანაკლისი'}
                </span>
              </p>
            </>
          );
          const row =
            'flex w-full items-center justify-between gap-3 border-t border-rule/60 pt-1.5';
          return (
            <li key={i}>
              {canFix ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setErr(null);
                    setWhich(i);
                    start(async () => {
                      const r = await reopenShelf(stocktakeId, locationId, undefined, d.code);
                      if (r?.error) setErr(r);
                    });
                  }}
                  className={`${row} text-left disabled:opacity-60`}
                >
                  {body}
                </button>
              ) : (
                <div className={row}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      {err && <p className="text-sm text-mismatch">{err.error}</p>}
      <OpenShelfLink open={err?.open} />
    </>
  );
}
