'use client';

import { useEffect, useRef } from 'react';

/**
 * One line of a list opened in a window over it, so the list itself is not
 * torn apart (Giorgi, 24.12). ← → go to the line before or after; Esc, ✕ or a
 * click beside the window closes it.
 */
export default function ListWindow({
  title,
  sub,
  color,
  place,
  onPrev,
  onNext,
  onClose,
  children,
}: {
  title: string;
  sub?: React.ReactNode;
  color: string;
  /** "3 / 321" */
  place?: string;
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Esc closes what is on top first: a photo or a column's filter, then the window.
  const above = useRef(false);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    // The page behind stays where it was.
    const was = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = was;
      d?.close();
    };
  }, []);
  const key =
    'grid h-9 min-w-9 place-items-center rounded-full bg-white/20 px-2 text-lg leading-none text-white hover:bg-white/35 disabled:opacity-30';
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onKeyDownCapture={(e) => {
        above.current =
          e.key === 'Escape' && !!ref.current?.querySelector('.fixed.inset-0, .ag-popup-child');
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (!above.current) onClose();
        above.current = false;
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      // Always from the same height, short list or long (Giorgi, 24.12): the ← →
      // buttons stay under the mouse.
      className="mx-auto mt-[4dvh] mb-auto max-h-[92dvh] w-[min(96vw,1400px)] max-w-none overflow-hidden rounded-2xl border-0 bg-paper p-0 text-ink shadow-2xl backdrop:bg-black/50"
    >
      <div className="flex max-h-[92dvh] flex-col">
        <div
          className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-white"
          style={{ background: color }}
        >
          <h2 className="text-lg font-bold">{title}</h2>
          <div className="min-w-0 flex-1 text-sm">{sub}</div>
          <div className="flex items-center gap-2">
            {place && <span className="text-sm tabular-nums">{place}</span>}
            {(onPrev || onNext) && (
              <>
                <button
                  type="button"
                  className={key}
                  disabled={!onPrev}
                  onClick={onPrev}
                  aria-label="წინა"
                  title="წინა"
                >
                  ←
                </button>
                <button
                  type="button"
                  className={key}
                  disabled={!onNext}
                  onClick={onNext}
                  aria-label="შემდეგი"
                  title="შემდეგი"
                >
                  →
                </button>
              </>
            )}
            <button
              type="button"
              className={key}
              onClick={onClose}
              aria-label="დახურვა"
              title="დახურვა (Esc)"
            >
              ✕
            </button>
          </div>
        </div>
        <div className="grid min-h-0 gap-2 overflow-auto p-3">{children}</div>
      </div>
    </dialog>
  );
}
