'use client';

import { useState, useTransition } from 'react';
import MediaGallery from '@/components/media-gallery';
import { PHOTOS_WANTED } from '@/lib/product-photo';
import { markPhoto } from './actions';

type Item = { id: string; url: string; caption: string; bad: boolean };

/** The product's photos; one tap says a photo is no good for the recognition, one takes it back. */
export default function PhotoMarks({ productId, items }: { productId: string; items: Item[] }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const good = items.filter((x) => !x.bad);
  const bad = items.filter((x) => x.bad);

  const mark = (x: { id: string }, to: boolean) => {
    setBusy(x.id);
    setError('');
    start(async () => {
      const r = await markPhoto(productId, x.id, to).catch(() => ({
        error: 'ვერ შეინახა. სცადეთ თავიდან.',
      }));
      if (r.error) setError(r.error);
    });
  };
  const row = (list: Item[], to: boolean) => (
    <MediaGallery
      items={list.map((x) => ({
        id: x.id,
        kind: 'photo' as const,
        url: x.url,
        caption: x.caption,
      }))}
      under={(x) => (
        <button
          type="button"
          disabled={pending}
          onClick={() => mark(x, to)}
          className="w-full rounded-control border border-rule-strong px-2 py-1.5 text-sm font-medium disabled:opacity-60"
        >
          {pending && busy === x.id ? '…' : to ? '✕ არ ვარგა' : '↩ დაბრუნება'}
        </button>
      )}
    />
  );

  return (
    <div className="grid gap-4">
      <p className="text-sm text-ink-soft">
        ამოცნობას ამ ფოტოებით ვასწავლით. კარგია: ახლოდან, ეტიკეტი ჩანს, კადრში მხოლოდ ეს პროდუქტია.
        ვარგისია {good.length}, საჭიროა მინიმუმ {PHOTOS_WANTED}.
      </p>
      {error && <p className="text-sm text-mismatch">{error}</p>}
      {row(good, true)}
      {bad.length > 0 && (
        <details>
          <summary className="cursor-pointer py-1 text-sm text-ink-soft">
            არ ვარგა ({bad.length})
          </summary>
          <div className="mt-2 opacity-70">{row(bad, false)}</div>
        </details>
      )}
    </div>
  );
}
