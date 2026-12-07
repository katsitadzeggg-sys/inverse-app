'use client';

import { useState, useTransition } from 'react';
import { decodeVin, readAssetByPhoto } from '../../ai-actions';

/** A camera photo shrunk to a JPEG data URL (long side ≤ 1600 px). */
async function toJpeg(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

type Condition = 'new' | 'good' | 'damaged' | 'writeoff';
type Fill = { brand?: string; model?: string; serial?: string };
const COND: Record<Condition, string> = {
  new: 'ახალი',
  good: 'კარგი',
  damaged: 'დაზიანებული',
  writeoff: 'ჩამოსაწერი',
};

/**
 * Two helpers on the asset card: read maker / model / serial from a photo of
 * the item or its plate, and decode a vehicle's VIN. They only fill empty
 * fields; the counter checks what came back.
 */
export default function AssetAutoFill({
  brand,
  model,
  serial,
  onFill,
  onCondition,
}: {
  brand: string;
  model: string;
  serial: string;
  onFill: (f: Fill) => void;
  /** AI's view of the item's state: offered, the counter decides. */
  onCondition?: (c: Condition, note: string) => void;
}) {
  const [suggested, setSuggested] = useState<{ c: Condition; note: string } | null>(null);
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const vin = serial.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const looksVin = /^[A-HJ-NPR-Z0-9]{17}$/.test(vin);

  const fill = (f: Fill) => {
    const out: Fill = {};
    if (f.brand && !brand.trim()) out.brand = f.brand;
    if (f.model && !model.trim()) out.model = f.model;
    if (f.serial && !serial.trim()) out.serial = f.serial;
    onFill(out);
  };

  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap gap-2">
        <label
          className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-control border border-rule-strong px-3 py-2.5 text-sm font-semibold ${pending ? 'opacity-50' : ''}`}
        >
          📷 ფოტოდან: ბრენდი, მოდელი, სერიული
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            disabled={pending}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setNote(null);
              start(async () => {
                const r = await readAssetByPhoto(await toJpeg(f));
                if (r.error) return setNote({ tone: 'error', text: r.error });
                fill(r);
                setSuggested(r.condition ? { c: r.condition, note: r.damage ?? '' } : null);
                const got = [r.kind, r.brand, r.model, r.serial && `S/N ${r.serial}`]
                  .filter(Boolean)
                  .join(' · ');
                setNote(
                  got
                    ? { tone: 'ok', text: `ამოიცნო: ${got}. შეამოწმე და საჭიროებისას შეასწორე.` }
                    : { tone: 'error', text: 'ფოტოზე ბრენდი/მოდელი ვერ ამოვიკითხე.' },
                );
              });
            }}
          />
        </label>
        {looksVin && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                setNote(null);
                const r = await decodeVin(vin);
                if (r.error && !r.make) return setNote({ tone: 'error', text: r.error });
                fill({ brand: r.make, model: [r.model, r.year].filter(Boolean).join(' ') });
                setNote({
                  tone: 'ok',
                  text: `VIN: ${[r.make, r.model, r.year].filter(Boolean).join(' · ')}`,
                });
              })
            }
            className="rounded-control border border-rule-strong px-3 py-2.5 text-sm font-semibold disabled:opacity-50"
          >
            🚗 VIN-ის გაშიფვრა
          </button>
        )}
      </div>
      {pending && <p className="text-sm text-ink-soft">ვკითხულობ…</p>}
      {suggested && onCondition && (
        <div className="flex flex-wrap items-center gap-2 rounded-control border border-rule px-3 py-2 text-sm">
          <span>
            🤖 მდგომარეობა ფოტოდან: <b>{COND[suggested.c]}</b>
            {suggested.note && ` — ${suggested.note}`}
          </span>
          <button
            type="button"
            onClick={() => {
              onCondition(suggested.c, suggested.note);
              setSuggested(null);
            }}
            className="rounded-control border border-rule-strong px-2.5 py-1 font-semibold"
          >
            მიღება
          </button>
          <button type="button" onClick={() => setSuggested(null)} className="px-1 text-ink-faint">
            ✕
          </button>
        </div>
      )}
      {note && (
        <p className={`text-sm ${note.tone === 'error' ? 'text-mismatch' : 'text-ink-soft'}`}>
          {note.text}
        </p>
      )}
    </div>
  );
}
