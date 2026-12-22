'use client';

import { sharpness } from '@/lib/sharpness';
import { Tracker, thresholdFrom, type Track } from '@/lib/live-track';

import { useEffect, useRef, useState } from 'react';

/** Whether the live camera is on, per phone; one tap turns it back off. */
export const LIVE_KEY = 'inverse-live-camera';

/** What the general model calls the goods on a shelf. */
const GOODS = new Set(['bottle', 'cup', 'wine glass', 'vase', 'bowl', 'book', 'suitcase']);

type Box = { x: number; y: number; w: number; h: number; score: number };
type Detect = (v: HTMLVideoElement) => Promise<Box[]>;

/** Gives up after `ms`: on the iPhone the phone model can hang without an error (22.12). */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, no) => setTimeout(() => no(new Error(`timeout ${ms} ms`)), ms)),
  ]);
}

/** A small JPEG of the frame, for the server. */
async function smallJpeg(v: HTMLVideoElement, k: number): Promise<string> {
  const c = document.createElement('canvas');
  c.width = Math.round(v.videoWidth * k);
  c.height = Math.round(v.videoHeight * k);
  c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

/**
 * Our own shelf model. First on the phone (fast, nothing leaves it); if the
 * phone's graphics cannot run it — the iPhone said "Failed to compile fragment
 * shader" (22.12) — the same model on Roboflow's servers through
 * /api/live-detect, about one frame a second; the general model only if both
 * fail. Each is tried on a test frame before it is used, so a failure shows
 * here and not as an empty camera. `name` says which one runs.
 */
async function loadDetector(
  v: HTMLVideoElement,
  say: (s: string) => void,
): Promise<{ detect: Detect; name: string }> {
  const modelId = process.env.NEXT_PUBLIC_SHELF_MODEL_ID;
  const key = process.env.NEXT_PUBLIC_ROBOFLOW_PUBLISHABLE_KEY;
  // The camera gives up to 4K; the model works on a small picture anyway.
  const scale = (max: number) => Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
  if (modelId && key) {
    say('მოდელს ვტვირთავ ტელეფონზე…');
    try {
      // Loading, the first frame included: 10 s, then the server.
      const started = Date.now();
      const { InferenceEngine } = await import('inferencejs');
      const engine = new InferenceEngine();
      const worker = await within(
        engine.startWorkerByModelId(modelId, key, [{ scoreThreshold: 0.4, maxNumBoxes: 300 }]),
        10_000,
      );
      const detect: Detect = async (vv) => {
        const k = scale(1280);
        const frame = await createImageBitmap(vv, {
          resizeWidth: Math.round(vv.videoWidth * k),
          resizeHeight: Math.round(vv.videoHeight * k),
          resizeQuality: 'medium',
        });
        let found: {
          class?: string;
          confidence?: number;
          bbox?: { x: number; y: number; width: number; height: number };
        }[];
        try {
          found = (await engine.infer(worker, frame)) as typeof found;
        } finally {
          frame.close();
        }
        return (
          found
            // The model also has a placeholder background class: products only.
            .filter((d) => d.bbox && !/^background/.test(d.class ?? ''))
            .map((d) => ({
              // Roboflow gives the centre of the box.
              x: (d.bbox!.x - d.bbox!.width / 2) / k,
              y: (d.bbox!.y - d.bbox!.height / 2) / k,
              w: d.bbox!.width / k,
              h: d.bbox!.height / k,
              score: d.confidence ?? 0,
            }))
        );
      };
      await within(detect(v), Math.max(2_000, 10_000 - (Date.now() - started)));
      return { detect, name: 'ტელეფონზე' };
    } catch (e) {
      console.warn('Shelf model did not run on the phone; trying the server.', e);
    }
  }
  if (modelId) {
    const detect: Detect = async (vv) => {
      const k = scale(640);
      const res = await fetch('/api/live-detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: await smallJpeg(vv, k) }),
      });
      if (!res.ok) throw new Error(`live-detect ${res.status}`);
      const { boxes } = (await res.json()) as { boxes: Box[] };
      return boxes.map((b) => ({ x: b.x / k, y: b.y / k, w: b.w / k, h: b.h / k, score: b.score }));
    };
    say('მოდელს ვრთავ სერვერზე…');
    try {
      await within(detect(v), 15_000);
      return { detect, name: 'სერვერზე' };
    } catch (e) {
      console.warn('Shelf model on the server failed; using the general one.', e);
    }
  }
  say('ზოგად მოდელს ვტვირთავ…');
  const tf = await import('@tensorflow/tfjs');
  try {
    await tf.ready();
  } catch {
    await tf.setBackend('cpu');
  }
  const cocoSsd = await import('@tensorflow-models/coco-ssd');
  const model = await cocoSsd.load({ base: 'mobilenet_v2' });
  return {
    detect: async (vv) =>
      (await model.detect(vv, 100, 0.3))
        .filter((d) => GOODS.has(d.class))
        .map((d) => ({ x: d.bbox[0], y: d.bbox[1], w: d.bbox[2], h: d.bbox[3], score: d.score })),
    name: 'ზოგადი მოდელი',
  };
}

/**
 * The shelf camera with live frames (Giorgi, 03.12). Opens the phone's back
 * camera inside the app; a small model running on the phone itself (no
 * internet, nothing sent anywhere) draws a green frame round every bottle,
 * can or box it sees and counts them. It tells shapes, not products: the
 * name and quantity per product still come from the photo check after the
 * shot. 📸 takes a photo and hands it to the usual upload (caption, place,
 * time), and the camera stays open for the next one.
 */
export default function LiveCamera({
  expected = null,
  onShot,
  onClose,
}: {
  /** What the counter counted on this shelf; frames go green only when the camera agrees. */
  expected?: number | null;
  onShot: (file: File) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [count, setCount] = useState<number | null>(null);
  const [, setSeen] = useState(0);
  const [status, setStatus] = useState('კამერას ვრთავ…');
  const [flash, setFlash] = useState(0);
  const [engine, setEngine] = useState('');
  // Read inside the drawing loop, which is set up once.
  const expectedRef = useRef(expected);
  useEffect(() => {
    expectedRef.current = expected;
  }, [expected]);
  const restart = useRef<() => void>(() => {});

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    let last = 0;
    let busy = false;
    // Tracking (22.12): one ID per item while it stays in view, counted once
    // when seen at or above the threshold (70% unless set otherwise).
    const tracker = new Tracker({
      threshold: thresholdFrom(process.env.NEXT_PUBLIC_LIVE_THRESHOLD),
    });
    let tracks: Track[] = [];
    restart.current = () => {
      tracker.reset();
      tracks = [];
      setCount(0);
      setSeen(0);
    };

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
        // Closed while the camera was opening: let the camera go, or the next
        // scanner finds it busy ("კამერა ვერ გაიხსნა").
        if (stopped) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        setStatus('მოდელს ვტვირთავ…');
        const { detect, name } = await loadDetector(v, setStatus);
        setEngine(name);
        if (stopped) return;
        setStatus('');

        const draw = () => {
          const c = canvas.current;
          if (!c || !v.videoWidth) return;
          const w = c.clientWidth;
          const h = c.clientHeight;
          if (c.width !== w) c.width = w;
          if (c.height !== h) c.height = h;
          // The video is drawn "cover": work out the same crop for the boxes.
          const s = Math.max(w / v.videoWidth, h / v.videoHeight);
          const ox = (w - v.videoWidth * s) / 2;
          const oy = (h - v.videoHeight * s) / 2;
          const g = c.getContext('2d')!;
          g.clearRect(0, 0, w, h);
          for (const tr of tracks) {
            const b = tr.box;
            const x = ox + b.x * s;
            const y = oy + b.y * s;
            const bw = b.w * s;
            const bh = b.h * s;
            // Green only when the camera's count agrees with the counter's
            // (Giorgi, 22.12). White: sure of it, counts don't agree (yet).
            // Yellow: seen, not sure enough.
            const exp = expectedRef.current;
            const agree = exp != null && exp > 0 && tracker.count === exp;
            const rgb = !tr.confirmed ? '240,180,41' : agree ? '47,191,113' : '255,255,255';
            g.strokeStyle = `rgba(${rgb},0.95)`;
            g.lineWidth = 2;
            g.strokeRect(x, y, bw, bh);
            g.fillStyle = `rgba(${rgb},0.12)`;
            g.fillRect(x, y, bw, bh);
            // Pixel corners, the Inverse mark.
            g.fillStyle = `rgb(${rgb})`;
            const k = Math.max(4, Math.min(8, bw / 6));
            g.fillRect(x - 1, y - 1, k, k);
            g.fillRect(x + bw - k + 1, y - 1, k, k);
            g.fillRect(x - 1, y + bh - k + 1, k, k);
            g.fillRect(x + bw - k + 1, y + bh - k + 1, k, k);
          }
        };

        const tick = async (t: number) => {
          raf = requestAnimationFrame(tick);
          draw();
          // Frames close together keep each item's box overlapping the last one.
          if (busy || t - last < 250 || v.readyState < 2) return;
          busy = true;
          last = t;
          try {
            const r = tracker.update(await detect(v));
            tracks = r.tracks;
            setSeen(tracks.length);
            setCount(tracker.count);
          } catch {
            // A dropped frame: the next one is tried.
          }
          busy = false;
        };
        raf = requestAnimationFrame(tick);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setStatus(
          /permission|denied|notallowed/i.test(msg)
            ? 'კამერაზე წვდომა არ არის. ჩართეთ ბრაუზერის პარამეტრებში, ან გამორთეთ ცოცხალი კამერა.'
            : `კამერა ვერ ჩაირთო: ${msg.slice(0, 120)}`,
        );
      }
    })();

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const agree = expected != null && expected > 0 && count === expected;

  // A frame grabbed from moving video can be blurred (Vera BB1, 03.12: 2 of 5):
  // several frames are taken a moment apart and the sharpest one is kept.
  async function shoot() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    setFlash((n) => n + 1);
    let best: HTMLCanvasElement | null = null;
    let bestScore = -1;
    for (let i = 0; i < 4; i++) {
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
    best?.toBlob(
      (blob) => {
        if (blob) onShot(new File([blob], `shelf-${Date.now()}.jpg`, { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.92,
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-black">
      <div className="relative flex-1 overflow-hidden">
        <video
          ref={video}
          playsInline
          muted
          className="absolute inset-0 h-full w-full object-cover"
        />
        <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" />
        {flash > 0 && (
          <div
            key={flash}
            className="pointer-events-none absolute inset-0 animate-[ping_0.4s_ease-out_1] bg-white/40"
          />
        )}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/70 to-transparent p-3 text-white">
          <span
            className={`min-w-0 truncate rounded-full px-3 py-1.5 text-sm font-semibold ${
              agree ? 'bg-[#2fbf71] text-white' : 'bg-black/60'
            }`}
          >
            {count == null
              ? '…'
              : agree
                ? `✓ ემთხვევა: ${count}`
                : expected != null
                  ? `კამერა ${count} · აღმწერი ${expected}`
                  : `კამერა ${count}`}
          </span>
          <button
            type="button"
            onClick={() => restart.current()}
            aria-label="თავიდან"
            className="ml-auto shrink-0 rounded-full bg-black/60 px-3 py-1.5 text-base font-semibold"
          >
            ↺
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="დახურვა"
            className="shrink-0 rounded-full bg-black/60 px-3 py-1.5 text-base font-semibold"
          >
            ✕
          </button>
        </div>
        {status && (
          <p className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-control bg-black/70 p-3 text-center text-sm text-white">
            {status}
          </p>
        )}
      </div>
      <div className="flex items-center justify-center gap-6 bg-black p-5 pb-8">
        <button
          type="button"
          onClick={shoot}
          aria-label="გადაღება"
          className="h-18 w-18 rounded-full border-4 border-white bg-white/20 active:bg-white/60"
          style={{ width: '4.5rem', height: '4.5rem' }}
        />
      </div>
      <p className="bg-black px-4 pb-4 text-center text-xs break-words text-white/60">
        🟢 ემთხვევა · ⚪ არ ემთხვევა · 🟡 არ არის დარწმუნებული · ↺ თავიდან
        {engine && ` · მოდელი ${engine}`}
      </p>
    </div>
  );
}
