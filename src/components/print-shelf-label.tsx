'use client';

import { useState } from 'react';
import {
  DEFAULT_LOOK,
  canPrintBluetooth,
  labelsToZpl,
  printZplBluetooth,
  type LabelLook,
} from '@/lib/zebra';

const SIZES: Record<string, { w: number; h: number }> = {
  '58x40': { w: 58, h: 40 },
  '50x30': { w: 50, h: 30 },
  '38x38': { w: 38, h: 38 },
  '70x50': { w: 70, h: 50 },
};

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * A small "print this shelf's label" button for the counter: the shelf code
 * typed or scanned, the stocktake's warehouse and company beside the QR,
 * printed at once over Bluetooth on the size and printer set on this phone
 * (counter label screen, /count/print). The QR holds only the shelf code.
 */
export default function PrintShelfLabel({
  code,
  branch,
  company,
  owner,
}: {
  code: string;
  branch: string | null;
  company: string | null;
  /** The signed-in company's name: key of the label style kept on this phone. */
  owner: string;
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'ok' | 'err'>('idle');
  const [hint, setHint] = useState<string | null>(null);
  const shelf = code.trim().toUpperCase();

  async function print() {
    if (!shelf) return;
    if (!canPrintBluetooth()) {
      setState('err');
      setHint('iPhone-ზე ბეჭდვა მხოლოდ Bluefy-ში მუშაობს — იხ. „🏷 თაროების ეტიკეტები“.');
      return;
    }
    setState('busy');
    setHint(null);
    try {
      let look: LabelLook = DEFAULT_LOOK;
      try {
        const l = load(`label-look-${owner}`);
        if (l) look = { ...DEFAULT_LOOK, ...(JSON.parse(l) as LabelLook) };
      } catch {}
      const size = SIZES[load('label-size-counter') ?? ''] ?? SIZES['58x40'];
      await printZplBluetooth(
        labelsToZpl(size, [
          {
            code: shelf,
            title: branch?.trim() ?? '',
            footer: company?.trim() || undefined,
            mode: 'qr',
            look,
          },
        ]),
      );
      setState('ok');
      setTimeout(() => setState('idle'), 2500);
    } catch (e) {
      setState('err');
      setHint(
        /cancel|chosen|NotFound/i.test(String(e))
          ? 'პრინტერი არ აირჩიე.'
          : 'ვერ დაიბეჭდა — პრინტერი ჩართულია? USB კაბელი ამოიღე და სცადე ხელახლა.',
      );
    }
  }

  return (
    <div className="grid gap-1">
      <button
        type="button"
        onClick={print}
        disabled={!shelf || state === 'busy'}
        title="ამ თაროს ეტიკეტის დაბეჭდვა"
        className="justify-self-end rounded-control border border-rule-strong bg-paper px-3 py-2 text-sm font-medium text-ink disabled:opacity-40"
      >
        {state === 'busy'
          ? '…'
          : state === 'ok'
            ? '✓ დაიბეჭდა'
            : `🏷 ეტიკეტი${shelf ? ` ${shelf}` : ''}`}
      </button>
      {hint && <p className="text-right text-xs text-review">{hint}</p>}
    </div>
  );
}
