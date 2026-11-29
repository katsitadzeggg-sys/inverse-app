'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_LOOK,
  canPrintBluetooth,
  drawLabel,
  forgetPrinter,
  labelsToZpl,
  printZplBluetooth,
  printerName,
  type LabelData,
  type LabelLook,
  type LabelSize,
} from '@/lib/zebra';
import { parseRanges } from '@/lib/label-sources';

const SIZES: { id: string; w: number; h: number }[] = [
  { id: '58x40', w: 58, h: 40 },
  { id: '50x30', w: 50, h: 30 },
  { id: '38x38', w: 38, h: 38 },
  { id: '70x50', w: 70, h: 50 },
];
const BLUEFY = 'https://apps.apple.com/app/id1492822055';

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {}
}

/**
 * The counter's label screen: 8 "from → to" rows, the branch and company
 * (remembered on this phone, same keys as the manager's label page), a
 * preview, and one big button that prints over Bluetooth. On an iPhone,
 * where Safari has no Bluetooth, it explains the Bluefy browser in 3 steps.
 */
export default function CounterLabels({ owner }: { owner: string }) {
  const [cells, setCells] = useState<string[]>(() => Array(16).fill(''));
  const [branch, setBranch] = useState('');
  const [company, setCompany] = useState(owner);
  const [look, setLook] = useState<LabelLook>(DEFAULT_LOOK);
  const [sizeId, setSizeId] = useState('58x40');
  const [canBt, setCanBt] = useState(true);
  const [ios, setIos] = useState(false);
  const [printer, setPrinter] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const preview = useRef<HTMLDivElement>(null);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    setCanBt(canPrintBluetooth());
    setIos(/iPhone|iPad|iPod/.test(navigator.userAgent));
    setPrinter(printerName());
    const b = load(`label-warehouse-${owner}`);
    const c = load(`label-company-${owner}`);
    const l = load(`label-look-${owner}`);
    const s = load('label-size-counter');
    if (b != null) setBranch(b);
    if (c != null) setCompany(c);
    if (s && SIZES.some((x) => x.id === s)) setSizeId(s);
    if (l)
      try {
        setLook({ ...DEFAULT_LOOK, ...(JSON.parse(l) as LabelLook) });
      } catch {}
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [owner]);

  const size: LabelSize = SIZES.find((s) => s.id === sizeId) ?? SIZES[0];
  const { codes, errors } = useMemo(
    () =>
      parseRanges(
        Array.from({ length: 8 }, (_, i) => {
          const a = cells[2 * i].trim();
          const b = cells[2 * i + 1].trim();
          return a && b ? `${a}-${b}` : a || b;
        })
          .filter(Boolean)
          .join(','),
      ),
    [cells],
  );
  const items: LabelData[] = useMemo(
    () =>
      codes.map((code) => ({
        code,
        title: branch.trim(),
        footer: company.trim() || undefined,
        mode: 'qr' as const,
        look,
      })),
    [codes, branch, company, look],
  );

  // Preview of the first label.
  useEffect(() => {
    const box = preview.current;
    if (!box) return;
    box.replaceChildren();
    const first: LabelData = items[0] ?? {
      code: 'AA1',
      title: branch.trim(),
      footer: company.trim() || undefined,
      mode: 'qr',
      look,
    };
    const c = drawLabel(size, first);
    c.style.width = '100%';
    c.style.maxWidth = '18rem';
    c.className = 'rounded-lg border border-rule bg-white';
    if (!items.length) c.style.opacity = '0.35';
    box.append(c);
  }, [items, size, branch, company, look]);

  async function print() {
    if (!items.length) return;
    setBusy(true);
    setMsg('იბეჭდება…');
    try {
      await printZplBluetooth(labelsToZpl(size, items));
      setPrinter(printerName());
      setMsg(`გაიგზავნა ${items.length} სტიკერი ✓`);
    } catch (e) {
      const t = String(e);
      setMsg(
        /cancel|chosen|NotFound/i.test(t)
          ? 'პრინტერი არ აირჩიე.'
          : `ვერ დაიბეჭდა: ${t.slice(0, 120)}. ამოიღე პრინტერის USB კაბელი და სცადე ხელახლა.`,
      );
    } finally {
      setBusy(false);
    }
  }

  const field =
    'h-11 w-full rounded-xl border border-rule bg-paper px-3 text-base outline-none focus:border-ink';

  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold">🏷 თაროების ეტიკეტები</h1>

      {!canBt && (
        <div className="grid gap-2 rounded-control border-2 border-[#b45309] bg-paper-sunk p-4 text-sm">
          <b>{ios ? 'iPhone-ზე ბეჭდვა — ერთხელ მოსაწყობი:' : 'ამ ბრაუზერს Bluetooth არ აქვს.'}</b>
          {ios ? (
            <ol className="grid list-decimal gap-1 pl-5">
              <li>
                დააყენე უფასო ბრაუზერი{' '}
                <a href={BLUEFY} className="font-semibold underline">
                  Bluefy
                </a>
                .
              </li>
              <li>
                დააკოპირე ბმული და Bluefy-ში გახსენი:{' '}
                <button
                  type="button"
                  className="font-semibold underline"
                  onClick={() => {
                    void navigator.clipboard?.writeText(location.href);
                    setMsg('ბმული დაკოპირდა — ჩასვი Bluefy-ში.');
                  }}
                >
                  📋 ბმულის კოპირება
                </button>
              </li>
              <li>პრინტერის USB კაბელი ამოიღე (Bluetooth-ს ბლოკავს).</li>
            </ol>
          ) : (
            <p>გახსენი Chrome-ში (Android) ან iPhone-ზე Bluefy-ში.</p>
          )}
        </div>
      )}

      <section className="grid gap-2">
        <div className="grid grid-cols-[1.25rem_1fr_1fr] items-center gap-1.5 text-xs text-ink-faint">
          <span />
          <span>დან</span>
          <span>მდე</span>
          {Array.from({ length: 8 }, (_, r) => (
            <div key={r} className="contents">
              <span className="tabular-nums">{r + 1}</span>
              {[0, 1].map((k) => {
                const i = 2 * r + k;
                return (
                  <input
                    key={k}
                    value={cells[i]}
                    onChange={(e) =>
                      setCells((c) => c.map((x, j) => (j === i ? e.target.value : x)))
                    }
                    placeholder={r === 0 ? (k ? 'AA4' : 'AA1') : ''}
                    aria-label={`${r + 1} ${k ? 'მდე' : 'დან'}`}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    className="h-11 w-full rounded-xl border border-rule bg-paper px-2 font-mono text-base uppercase text-ink outline-none focus:border-ink"
                  />
                );
              })}
            </div>
          ))}
        </div>
        {errors.map((e) => (
          <p key={e} className="text-xs text-[#b42318]">
            {e}
          </p>
        ))}
      </section>

      <section className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs text-ink-faint">
          ფილიალი
          <input
            className={field}
            value={branch}
            placeholder="მაგ. საბურთალო"
            onChange={(e) => {
              setBranch(e.target.value);
              store(`label-warehouse-${owner}`, e.target.value);
            }}
          />
        </label>
        <label className="grid gap-1 text-xs text-ink-faint">
          კომპანია
          <input
            className={field}
            value={company}
            onChange={(e) => {
              setCompany(e.target.value);
              store(`label-company-${owner}`, e.target.value);
            }}
          />
        </label>
      </section>

      <div className="grid justify-items-center gap-1">
        <div ref={preview} className="flex w-full justify-center" />
        <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs">
          {SIZES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setSizeId(s.id);
                store('label-size-counter', s.id);
              }}
              className={`rounded-full px-2.5 py-1 ${sizeId === s.id ? 'bg-ink text-paper' : 'border border-rule'}`}
            >
              {s.w}×{s.h}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={print}
        disabled={!canBt || busy || !items.length}
        className="rounded-control bg-ink px-4 py-4 text-lg font-semibold text-paper disabled:opacity-40"
      >
        🖨 დაბეჭდვა {items.length ? `(${items.length})` : ''}
      </button>
      <p className="text-center text-xs text-ink-soft">
        {printer ? (
          <>
            პრინტერი: <b>{printer}</b> ·{' '}
            <button
              type="button"
              className="underline"
              onClick={() => {
                forgetPrinter();
                setPrinter(null);
              }}
            >
              სხვა პრინტერი
            </button>
          </>
        ) : (
          'პირველ ბეჭდვაზე აირჩიე პრინტერი სიიდან (XXRAN… / ZQ…).'
        )}
      </p>
      {msg && <p className="text-center text-sm">{msg}</p>}
      {items.length > 0 && (
        <button
          type="button"
          onClick={() => setCells(Array(16).fill(''))}
          className="justify-self-center text-xs text-ink-faint underline"
        >
          გასუფთავება
        </button>
      )}
    </div>
  );
}
