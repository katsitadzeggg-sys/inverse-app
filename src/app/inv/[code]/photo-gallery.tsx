'use client';

import { useEffect, useState } from 'react';

export type GalleryItem = { src: string; poster?: string; video: boolean; caption: string };

/**
 * The asset's photos: a large first picture and small ones under it. A tap
 * opens it full screen; arrows (or the keyboard) go to the next one, Esc or
 * a tap outside closes.
 */
export default function PhotoGallery({ items }: { items: GalleryItem[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [main, setMain] = useState(0);

  useEffect(() => {
    if (open == null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
      if (e.key === 'ArrowRight') setOpen((i) => (i == null ? i : (i + 1) % items.length));
      if (e.key === 'ArrowLeft')
        setOpen((i) => (i == null ? i : (i - 1 + items.length) % items.length));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, items.length]);

  if (!items.length)
    return (
      <div className="grid aspect-[4/3] place-items-center rounded-2xl border border-dashed border-rule-strong bg-paper-sunk text-center text-sm text-ink-soft">
        <span>
          <span className="block text-4xl">📷</span>
          ფოტო ჯერ არ არის — დათვლისას გადაიღება.
        </span>
      </div>
    );

  const cur = items[main] ?? items[0];
  const thumb = (it: GalleryItem) => (it.video ? it.poster : it.src);

  return (
    <div className="grid gap-2">
      <button
        type="button"
        onClick={() => setOpen(main)}
        className="relative overflow-hidden rounded-2xl bg-black"
        aria-label="გადიდება"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
        <img
          src={thumb(cur) ?? cur.src}
          alt={cur.caption}
          className="aspect-[4/3] w-full object-cover"
        />
        {cur.video && (
          <span className="absolute inset-0 grid place-items-center text-5xl text-white/90">▶</span>
        )}
        <span className="absolute bottom-2 left-2 rounded-full bg-black/55 px-2.5 py-1 text-xs text-white">
          {cur.caption}
        </span>
        <span className="absolute bottom-2 right-2 rounded-full bg-black/55 px-2.5 py-1 text-xs text-white">
          ⤢ გადიდება
        </span>
      </button>
      {items.length > 1 && (
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-6">
          {items.map((it, i) => (
            <button
              key={it.src}
              type="button"
              onClick={() => setMain(i)}
              className={`relative overflow-hidden rounded-lg border-2 ${i === main ? 'border-[#1f7a4d]' : 'border-transparent'}`}
            >
              {thumb(it) ? (
                // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                <img src={thumb(it)} alt="" className="aspect-square w-full object-cover" />
              ) : (
                <span className="grid aspect-square w-full place-items-center bg-black text-white">
                  ▶
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {open != null && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setOpen(null)}
          className="fixed inset-0 z-50 grid place-items-center bg-black/90 p-3"
        >
          <div className="relative max-h-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            {items[open].video ? (
              <video
                src={items[open].src}
                poster={items[open].poster}
                controls
                autoPlay
                playsInline
                className="max-h-[85dvh] max-w-full rounded-xl"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
              <img
                src={items[open].src}
                alt={items[open].caption}
                className="max-h-[85dvh] max-w-full rounded-xl object-contain"
              />
            )}
            <p className="mt-2 text-center text-sm text-white/80">
              {items[open].caption} · {open + 1} / {items.length}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(null)}
            aria-label="დახურვა"
            className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-2xl text-white"
          >
            ✕
          </button>
          {items.length > 1 && (
            <>
              <button
                type="button"
                aria-label="წინა"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen((open - 1 + items.length) % items.length);
                }}
                className="absolute left-3 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-2xl text-white"
              >
                ‹
              </button>
              <button
                type="button"
                aria-label="შემდეგი"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen((open + 1) % items.length);
                }}
                className="absolute right-3 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-2xl text-white"
              >
                ›
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
