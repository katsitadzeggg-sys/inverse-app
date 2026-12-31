'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { foundFeedback, primeAudio, scanFeedback } from '@/lib/haptic';
import { report } from '@/lib/report';

/**
 * The camera is what empties the phone (Giorgi, 31.12: "ძალიან მალე სვავს ბატარეას"):
 * it stayed open for a whole shift. With no code read for this long it closes by
 * itself; one tap opens it again.
 */
const IDLE_MS = 60_000;
/** Looks at the picture: every so often, and rarer while a product is open below it. */
const LOOK_MS = 300;
const LOOK_BUSY_MS = 700;

type Detector = { detect: (s: ImageBitmapSource) => Promise<{ rawValue: string }[]> };

/**
 * Picks the reader once per page: the browser's own BarcodeDetector where it
 * exists (Chrome on Android), otherwise the ZXing WebAssembly ponyfill
 * (Safari on iPhone has no BarcodeDetector). The .wasm file is served from
 * this app (public/zxing), not a CDN, so it loads wherever the app loads.
 */
let detectorPromise: Promise<Detector> | null = null;
function getDetector(): Promise<Detector> {
  detectorPromise ??= (async () => {
    const Native = (globalThis as { BarcodeDetector?: new () => Detector }).BarcodeDetector;
    if (Native) return new Native();
    const mod = await import('barcode-detector/ponyfill');
    mod.setZXingModuleOverrides({
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? '/zxing/zxing_reader.wasm' : prefix + path,
    });
    return new mod.BarcodeDetector({
      formats: [
        'ean_13',
        'ean_8',
        'upc_a',
        'upc_e',
        'code_128',
        'code_39',
        'qr_code',
        'data_matrix',
        'itf',
      ],
    }) as unknown as Detector;
  })();
  detectorPromise.catch(() => (detectorPromise = null));
  return detectorPromise;
}

/**
 * Camera barcode/QR reader. Reads the middle band of the picture (where the
 * guide box is) at full camera resolution, which is what small codes such as
 * EAN-8 on a cigarette pack need. Calls onCode once per new code; the same
 * code is ignored for 2 s so one item is not counted twice.
 */
export default function Scanner({
  onCode,
  label = 'კამერა',
  overlay,
  onOpenChange,
  variant = 'default',
  fullscreen = false,
  closeOnCode = false,
  closeKey = 0,
  shape = 'wide',
  compact = false,
  confirm = true,
}: {
  onCode: (code: string) => void;
  label?: string;
  /** Shown on the camera picture itself, at the bottom (e.g. the product just read). */
  overlay?: ReactNode;
  onOpenChange?: (open: boolean) => void;
  /** 'big': large green button with a barcode picture (fixed-asset screen). */
  variant?: 'default' | 'big';
  /** Stock app: iPhone code-scanner look — corner marks, a torch and ✕; what was read shows under the picture. */
  fullscreen?: boolean;
  /** Close the camera as soon as a code is read (shelf QR). */
  closeOnCode?: boolean;
  /** Changing this number closes the camera (e.g. the product was not found and its form must show). */
  closeKey?: number;
  /** Aiming marks: 'square' for a shelf QR, 'wide' for a product barcode. */
  shape?: 'square' | 'wide';
  /** A low picture (a product is open below it): the buttons stay on screen. */
  compact?: boolean;
  /**
   * Counting: a code in view is only shown (green marks + OK on the picture);
   * it is taken when OK is tapped, and each tap is one more. Stops the camera
   * from counting whatever else passes through the picture.
   */
  confirm?: boolean;
}) {
  const [candidate, setCandidate] = useState<string | null>(null);
  const candRef = useRef<string | null>(null);
  const lastSeen = useRef(0);
  const confirmRef = useRef(confirm);
  useEffect(() => {
    confirmRef.current = confirm;
  }, [confirm]);
  const [on, setOn] = useState(false);
  /** It closed by itself: said on the page, so nobody thinks it broke. */
  const [slept, setSlept] = useState(false);
  const onOpenRef = useRef(onOpenChange);
  useEffect(() => {
    onOpenRef.current = onOpenChange;
  }, [onOpenChange]);
  useEffect(() => {
    onOpenRef.current?.(on);
  }, [on]);
  const [status, setStatus] = useState<string | null>(null);
  // Torch, where the phone lets a web page switch it (not on every iPhone).
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const [torchable, setTorchable] = useState(false);
  const [torch, setTorch] = useState(false);
  useEffect(() => {
    if (!closeKey) return;
    const t = setTimeout(() => setOn(false), 0);
    return () => clearTimeout(t);
  }, [closeKey]);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  // Every code seen lately → when it was last in the picture.
  const seen = useRef<Map<string, number>>(new Map());
  const closeOnRef = useRef(closeOnCode);
  useEffect(() => {
    closeOnRef.current = closeOnCode;
  }, [closeOnCode]);
  // The drawn frame's shape, for reading only what is inside it.
  const geomRef = useRef({ fullscreen, shape, compact });
  useEffect(() => {
    geomRef.current = { fullscreen, shape, compact };
  }, [fullscreen, shape, compact]);
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            // Enough to aim; 30 a second only warms the phone.
            frameRate: { ideal: 15, max: 30 },
          },
          audio: false,
        });
      } catch (e) {
        const name = (e as { name?: string })?.name;
        // A permission the counter refused is not a fault.
        if (name !== 'NotAllowedError') report('Camera did not open', e);
        setError(
          name === 'NotAllowedError'
            ? 'კამერაზე წვდომა არ არის დაშვებული. Safari: aA → ვებგვერდის პარამეტრები → კამერა → დაშვება.'
            : name === 'NotReadableError' || name === 'AbortError'
              ? 'კამერა დაკავებულია. დახურე სხვა აპი, რომელიც კამერას იყენებს, ან განაახლე გვერდი და სცადე ისევ.'
              : 'კამერა ვერ გაიხსნა. გახსენი გვერდი პირდაპირ Safari-ში ან Chrome-ში, ან ჩაწერე კოდი ხელით.',
        );
        setOn(false);
        return;
      }
      const video = videoRef.current;
      // Closed while the camera was opening (a shelf QR closes the scanner):
      // let the camera go, or the next scanner finds it busy and won't open.
      if (!video || stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => {});
      const track = stream.getVideoTracks()[0];
      trackRef.current = track ?? null;
      const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
      setTorchable(!!caps.torch);
      // Continuous focus where the phone supports it; ignored elsewhere.
      track
        ?.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] })
        .catch(() => {});

      setStatus('ვამზადებ წამკითხველს…');
      let detector: Detector;
      try {
        detector = await getDetector();
      } catch (e) {
        report('Barcode reader did not load', e);
        setError('ბარკოდის წამკითხველი ვერ ჩაიტვირთა. შეამოწმე ინტერნეტი ან ჩაწერე კოდი ხელით.');
        setOn(false);
        return;
      }
      setStatus('მიიტანე ბარკოდი ჩარჩოში, 10–20 სმ-ზე');

      let active = Date.now();
      const tick = async () => {
        if (stopped) return;
        if (Date.now() - active > IDLE_MS) {
          setSlept(true);
          setOn(false);
          return;
        }
        try {
          const w = video.videoWidth;
          const h = video.videoHeight;
          if (w && h && ctx) {
            // Only what is inside the drawn frame (a little margin around it):
            // the frame's place on screen, mapped back onto the camera picture
            // (shown with object-cover, so the picture's edges are cut off).
            const W = video.clientWidth || w;
            const H = video.clientHeight || h;
            const g = geomRef.current;
            let fw: number, fh: number;
            if (!g.fullscreen) [fw, fh] = [W * 0.9, H * 0.45];
            else if (g.shape === 'square') fw = fh = H * 0.72;
            else if (g.compact) [fh, fw] = [H * 0.8, H * 1.6];
            else [fw, fh] = [W * 0.86, W * 0.43];
            const sc = Math.max(W / w, H / h);
            const ox = (W - w * sc) / 2;
            const oy = (H - h * sc) / 2;
            const pad = 0.08;
            const x0 = Math.max(0, ((W - fw) / 2 - fw * pad - ox) / sc);
            const y0 = Math.max(0, ((H - fh) / 2 - fh * pad - oy) / sc);
            const x1 = Math.min(w, ((W + fw) / 2 + fw * pad - ox) / sc);
            const y1 = Math.min(h, ((H + fh) / 2 + fh * pad - oy) / sc);
            const cw = Math.max(1, Math.round(x1 - x0));
            const ch = Math.max(1, Math.round(y1 - y0));
            canvas.width = cw;
            canvas.height = ch;
            ctx.drawImage(video, x0, y0, cw, ch, 0, 0, cw, ch);
            const codes = await detector.detect(ctx.getImageData(0, 0, cw, ch));
            const code = codes[0]?.rawValue?.trim();
            const now = Date.now();
            // A code that stays in view is read once, even when two codes in the
            // picture take turns; it counts again only after 1.5 s out of view.
            const prev = code ? seen.current.get(code) : undefined;
            if (code) {
              seen.current.set(code, now);
              active = now;
            }
            if (confirmRef.current) {
              // Only offered: the counter taps OK to take it.
              if (code) {
                lastSeen.current = now;
                if (candRef.current !== code) {
                  candRef.current = code;
                  setCandidate(code);
                  setStatus(null);
                  foundFeedback();
                }
              } else if (candRef.current && now - lastSeen.current > 1500) {
                candRef.current = null;
                setCandidate(null);
              }
            } else if (code && (prev === undefined || now - prev > 1500)) {
              navigator.vibrate?.(60);
              // The result is shown on the picture (overlay), not as a text line.
              setStatus(null);
              onCodeRef.current(code);
              if (closeOnRef.current) setOn(false);
            }
          }
        } catch {
          // A frame that cannot be read is skipped.
        }
        timer = window.setTimeout(tick, geomRef.current.compact ? LOOK_BUSY_MS : LOOK_MS);
      };
      tick();
    })();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      trackRef.current = null;
      candRef.current = null;
      setCandidate(null);
      setTorch(false);
    };
  }, [on]);

  // Another app or a locked screen: the camera is not left working behind it.
  useEffect(() => {
    if (!on) return;
    const away = () => {
      if (document.visibilityState === 'hidden') {
        setSlept(true);
        setOn(false);
      }
    };
    document.addEventListener('visibilitychange', away);
    return () => document.removeEventListener('visibilitychange', away);
  }, [on]);

  const okButton = confirm && candidate && (
    <button
      type="button"
      onClick={() => {
        scanFeedback();
        onCodeRef.current(candidate);
        if (closeOnRef.current) setOn(false);
      }}
      className="absolute bottom-2 right-2 flex max-w-[70%] items-center gap-2 rounded-full bg-match px-5 py-3 text-lg font-bold text-white shadow-lg active:scale-95"
    >
      OK
      <span className="truncate text-xs font-medium tabular-nums opacity-85">{candidate}</span>
    </button>
  );
  const marks = confirm && candidate ? '#22c55e' : 'white';

  function toggleTorch() {
    const next = !torch;
    trackRef.current
      ?.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] })
      .then(() => setTorch(next))
      .catch(() => setTorchable(false));
  }

  return (
    <div className="grid gap-2">
      {!(on && fullscreen) && (
        <button
          type="button"
          onClick={() => {
            setError(null);
            setStatus(null);
            setSlept(false);
            primeAudio();
            setOn((v) => !v);
          }}
          className={
            variant === 'big'
              ? `flex items-center justify-center gap-3 rounded-control px-4 py-5 text-xl font-semibold ${on ? 'border border-rule-strong bg-paper-sunk' : 'bg-match text-white'}`
              : 'rounded-control border border-rule-strong bg-paper-sunk px-4 py-3 text-base font-semibold'
          }
        >
          {variant === 'big' && !on && (
            // A barcode picture, so the button is recognised at a glance.
            <svg viewBox="0 0 48 32" className="h-8 w-12" aria-hidden="true" fill="currentColor">
              {[0, 4, 7, 12, 15, 18, 23, 27, 30, 35, 38, 42, 45].map((x, i) => (
                <rect
                  key={x}
                  x={x}
                  y="0"
                  width={i % 3 === 0 ? 3 : i % 3 === 1 ? 1.5 : 2.2}
                  height="32"
                />
              ))}
            </svg>
          )}
          {on ? 'კამერის დახურვა' : variant === 'big' ? label : `📷 ${label}`}
        </button>
      )}
      {on && fullscreen && (
        // iPhone code-scanner look, inside the page: corner marks, ✕, torch.
        <div className="grid gap-2">
          <div
            className={`relative overflow-hidden rounded-2xl bg-black transition-[aspect-ratio] ${compact ? 'aspect-[5/2]' : 'aspect-[4/3]'}`}
          >
            <video
              ref={videoRef}
              muted
              playsInline
              autoPlay
              className="absolute inset-0 h-full w-full object-cover"
            />
            {shape === 'square' ? (
              <svg
                viewBox="0 0 100 100"
                className="pointer-events-none absolute left-1/2 top-1/2 h-[72%] -translate-x-1/2 -translate-y-1/2"
                fill="none"
                stroke={marks}
                strokeWidth="3.2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 22 V12 A8 8 0 0 1 12 4 H22" />
                <path d="M78 4 H88 A8 8 0 0 1 96 12 V22" />
                <path d="M96 78 V88 A8 8 0 0 1 88 96 H78" />
                <path d="M22 96 H12 A8 8 0 0 1 4 88 V78" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 200 100"
                className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 ${compact ? 'h-[80%]' : 'w-[86%]'}`}
                fill="none"
                stroke={marks}
                strokeWidth="3.2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 26 V12 A8 8 0 0 1 12 4 H30" />
                <path d="M170 4 H188 A8 8 0 0 1 196 12 V26" />
                <path d="M196 74 V88 A8 8 0 0 1 188 96 H170" />
                <path d="M30 96 H12 A8 8 0 0 1 4 88 V74" />
              </svg>
            )}
            <button
              type="button"
              onClick={() => setOn(false)}
              aria-label="დახურვა"
              className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-xl text-white"
            >
              ✕
            </button>
            {torchable && (
              <button
                type="button"
                onClick={toggleTorch}
                aria-label="ფანარი"
                className={`absolute bottom-2 flex h-11 w-11 items-center ${confirm ? 'left-2' : 'left-1/2 -translate-x-1/2'} justify-center rounded-full text-xl ${torch ? 'bg-white text-black' : 'bg-black/60 text-white'}`}
              >
                🔦
              </button>
            )}
            {okButton}
            {status && (
              <p className="pointer-events-none absolute inset-x-0 top-2 px-14 text-center text-xs text-white/85">
                {status}
              </p>
            )}
          </div>
          {overlay && <div className="rounded-2xl bg-black/80 p-3 text-white">{overlay}</div>}
        </div>
      )}
      {on && !fullscreen && (
        <div className="relative overflow-hidden rounded-control bg-black">
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            className="aspect-[4/3] w-full object-cover"
          />
          {/* Guide: the band the reader looks at. */}
          <div
            className={`pointer-events-none absolute inset-x-[5%] top-1/2 h-[45%] -translate-y-1/2 scan-frame rounded-md border-2 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] ${confirm && candidate ? 'border-green-500' : 'border-white/80'}`}
          />
          {status && (
            <p className="pointer-events-none absolute inset-x-0 top-0 bg-black/40 px-3 py-1.5 text-center text-xs text-white">
              {status}
            </p>
          )}
          {overlay && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/60 to-transparent px-3 pb-2 pt-6 text-white">
              {overlay}
            </div>
          )}
          {okButton}
        </div>
      )}
      {slept && !on && !error && (
        <p role="status" className="text-center text-sm text-ink-soft">
          კამერა დაიხურა ბატარეის დასაზოგად. დააჭირე და ისევ გაიხსნება.
        </p>
      )}
      {error && <p className="text-sm text-mismatch">{error}</p>}
    </div>
  );
}
