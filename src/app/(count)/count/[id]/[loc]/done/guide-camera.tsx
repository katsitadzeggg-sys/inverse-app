'use client';

import { useEffect, useRef, useState } from 'react';
import { photoQuality } from '@/lib/photo-quality';
import { sharpness } from '@/lib/sharpness';

/**
 * The counter's shelf camera (Giorgi, 16.12): a green aiming frame — the whole
 * shelf inside it, its label visible — and the frame flashes green when a
 * shot is taken. No recognition here; the photo check reads the shots later.
 * Fixed assets have no frame, and one frame per shot instead of the sharpest of
 * four: the big frames made the phone stutter (Giorgi, 26.12).
 * It stays open for the next shot. A blurred or dark shot is said at once.
 */
export default function GuideCamera({
  onShot,
  onClose,
  onFallback,
  asset = false,
}: {
  /** Fixed assets: one item, no aiming frame. */
  asset?: boolean;
  onShot: (file: File) => void;
  onClose: () => void;
  /** The camera cannot open here: use the phone's own camera instead. */
  onFallback: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState('კამერას ვრთავ…');
  const [failed, setFailed] = useState(false);
  const [shots, setShots] = useState(0);
  const [flash, setFlash] = useState(0);
  const [busy, setBusy] = useState(false);
  const [weak, setWeak] = useState<{ file: File; reason: string } | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 3840 },
            height: { ideal: 2880 },
          },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        setStatus('');
      } catch {
        setFailed(true);
        setStatus('კამერა ვერ გაიხსნა.');
      }
    })();
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function accept(file: File) {
    setWeak(null);
    setShots((n) => n + 1);
    setFlash((n) => n + 1);
    try {
      navigator.vibrate?.(60);
    } catch {}
    onShot(file);
  }

  // Shelves: several frames a moment apart; the sharpest one is kept.
  async function shoot() {
    const v = video.current;
    if (!v || !v.videoWidth || busy) return;
    setBusy(true);
    let best: HTMLCanvasElement | null = null;
    let bestScore = -1;
    for (let i = 0; i < (asset ? 1 : 4); i++) {
      if (i) await new Promise((r) => setTimeout(r, 90));
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d')!.drawImage(v, 0, 0);
      const score = sharpness(c);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    const blob = await new Promise<Blob | null>((r) =>
      best ? best.toBlob(r, 'image/jpeg', 0.92) : r(null),
    );
    if (blob) {
      const file = new File([blob], `shelf-${Date.now()}.jpg`, { type: 'image/jpeg' });
      const q = await photoQuality(file);
      if (q.ok) accept(file);
      else setWeak({ file, reason: q.reason });
    }
    setBusy(false);
  }

  const green = flash > 0 ? 'border-[#22c55e]' : 'border-[#4ade80]';
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black">
      <div className="relative flex-1 overflow-hidden">
        <video
          ref={video}
          playsInline
          muted
          className="absolute inset-0 h-full w-full object-cover"
        />
        {/* Aiming frame: corner brackets; the whole shelf goes inside. */}
        <div className="pointer-events-none absolute inset-x-[5%] bottom-[12%] top-[14%]">
          {(asset
            ? []
            : [
                'left-0 top-0 border-l-4 border-t-4 rounded-tl-lg',
                'right-0 top-0 border-r-4 border-t-4 rounded-tr-lg',
                'bottom-0 left-0 border-b-4 border-l-4 rounded-bl-lg',
                'bottom-0 right-0 border-b-4 border-r-4 rounded-br-lg',
              ]
          ).map((c) => (
            <span key={c} className={`absolute h-12 w-12 ${green} ${c}`} />
          ))}
          {flash > 0 && (
            <div
              key={flash}
              className="absolute inset-0 animate-[ping_0.5s_ease-out_1] rounded-lg border-[6px] border-[#22c55e] bg-[#22c55e]/15"
            />
          )}
        </div>
        <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 bg-gradient-to-b from-black/75 to-transparent p-3 text-white">
          <p className="text-sm font-semibold leading-snug">
            {asset ? 'ნივთი მთლიანად გადაიღე' : 'მთელი თარო ჩარჩოში მოაქციე'}
            <span className="block text-xs font-normal text-white/80">
              {asset
                ? 'კოდი / QR ან სერიული ცალკე კადრით'
                : 'თაროს ნომერი / QR უნდა ჩანდეს · ყველა სართული და სიღრმე'}
            </span>
          </p>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-full bg-black/60 px-4 py-2 text-base font-semibold"
          >
            {shots ? '✓ მზადაა' : '✕ დახურვა'}
          </button>
        </div>
        {shots > 0 && (
          <p className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-[#16a34a] px-4 py-1.5 text-sm font-semibold text-white">
            ✓ გადაღებულია: {shots}
          </p>
        )}
        {status && (
          <div className="absolute inset-x-4 top-1/2 grid -translate-y-1/2 gap-3 rounded-control bg-black/75 p-4 text-center text-sm text-white">
            <p>{status}</p>
            {failed && (
              <button
                type="button"
                onClick={onFallback}
                className="rounded-control bg-white px-4 py-3 font-semibold text-black"
              >
                📷 ტელეფონის კამერით
              </button>
            )}
          </div>
        )}
        {weak && (
          <div className="absolute inset-x-4 top-1/2 grid -translate-y-1/2 gap-3 rounded-control border-2 border-[#f6ad55] bg-black/85 p-4 text-center text-white">
            <p className="font-semibold">⚠ {weak.reason} — თავიდან გადაიღე.</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setWeak(null)}
                className="rounded-control bg-white px-3 py-3 font-semibold text-black"
              >
                თავიდან
              </button>
              <button
                type="button"
                onClick={() => accept(weak.file)}
                className="rounded-control border border-white/60 px-3 py-3 text-sm"
              >
                მაინც შენახვა
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="flex items-center justify-center bg-black p-5 pb-8">
        <button
          type="button"
          onClick={shoot}
          disabled={busy || failed || !!weak}
          aria-label="გადაღება"
          className="rounded-full border-4 border-[#4ade80] bg-white/20 active:bg-[#4ade80]/60 disabled:opacity-40"
          style={{ width: '4.5rem', height: '4.5rem' }}
        />
      </div>
    </div>
  );
}
