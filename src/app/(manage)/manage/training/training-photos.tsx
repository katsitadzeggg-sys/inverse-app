'use client';

import PhotoTabs from '@/components/photo-tabs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { zip } from 'fflate';
import { chosenFrom, TRAINING_SIZE, type ShelfPhoto } from '@/lib/training-pick';

const KEY = 'inverse-training-out';
const PAGE = 60;
/** Below this a small copy has no clear edges: worth a look. */
const BLURRED = 1.2;
const src = (id: string, size: 'small' | 'large') => `/api/training-photo?id=${id}&size=${size}`;

/** One photo of the list, loaded when it comes near the screen. */
function Tile({
  photo,
  out,
  onToggle,
  onBad,
}: {
  photo: ShelfPhoto;
  out: boolean;
  onToggle: (id: string) => void;
  onBad: (id: string) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [img, setImg] = useState<{ url: string; blurred: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url = '';
    let gone = false;
    const seen = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        seen.disconnect();
        void (async () => {
          try {
            const res = await fetch(src(photo.id, 'small'));
            // Black or wholly blurred: out by itself, the next one steps in.
            if (res.status === 422 && !gone) return onBad(photo.id);
            if (!res.ok) throw new Error('no photo');
            const blob = await res.blob();
            if (gone) return;
            url = URL.createObjectURL(blob);
            setImg({ url, blurred: Number(res.headers.get('X-Sharpness')) < BLURRED });
          } catch {
            if (!gone) setFailed(true);
          }
        })();
      },
      { rootMargin: '300px' },
    );
    if (ref.current) seen.observe(ref.current);
    return () => {
      gone = true;
      seen.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo.id, onBad]);
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={!out}
      onClick={() => onToggle(photo.id)}
      className={`relative aspect-[3/4] overflow-hidden rounded-xl bg-paper-sunk text-left ${out ? 'opacity-35' : ''}`}
    >
      {img ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img.url} alt="" className="h-full w-full object-cover" />
      ) : (
        <span className="grid h-full place-items-center text-xs text-ink-soft">
          {failed ? 'ვერ გაიხსნა' : '…'}
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1 text-xs text-white">
        {photo.site} · {photo.shelf}
        {img?.blurred && <b className="block text-amber-300">ბუნდოვანი?</b>}
      </span>
      {out && (
        <span className="absolute inset-0 grid place-items-center text-4xl font-bold text-mismatch">
          ✕
        </span>
      )}
    </button>
  );
}

/**
 * The app chooses the photos; the manager only taps out the bad ones (blurred,
 * a person in it) and the next ones step in. What was tapped out is remembered
 * on this device. Nothing is sent anywhere: the ZIP is saved to the device.
 */
export default function TrainingPhotos({ photos }: { photos: ShelfPhoto[] }) {
  const [out, setOut] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[];
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (Array.isArray(kept)) setOut(new Set(kept));
    } catch {}
  }, []);

  const toggle = useCallback((id: string) => {
    setOut((o) => {
      const next = new Set(o);
      if (!next.delete(id)) next.add(id);
      try {
        localStorage.setItem(KEY, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  }, []);

  const drop = useCallback((id: string) => {
    setOut((o) => {
      if (o.has(id)) return o;
      const next = new Set(o).add(id);
      try {
        localStorage.setItem(KEY, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  }, []);

  const chosen = useMemo(() => chosenFrom(photos, out), [photos, out]);
  // Shown: the chosen ones and, in their places, those tapped out.
  const last = chosen.length ? photos.indexOf(chosen[chosen.length - 1]!) : -1;
  const shown = chosen.length < TRAINING_SIZE ? photos : photos.slice(0, last + 1);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const here = Math.min(page, pages - 1);
  const sites = [...new Set(photos.map((p) => p.site))].flatMap((s) => {
    const n = chosen.filter((p) => p.site === s).length;
    return n ? [`${s} ${n}`] : [];
  });

  async function download() {
    if (busy) return;
    const parts: Record<string, Uint8Array> = {};
    let done = 0;
    let missing = 0;
    setBusy(`0 / ${chosen.length}`);
    // Numbers only: neither the client nor the shelf is in a file's name.
    const queue = chosen.map((p, i) => ({
      p,
      name: `shelf_${String(i + 1).padStart(3, '0')}.jpg`,
    }));
    const spare = photos.filter((p) => !out.has(p.id) && !chosen.includes(p));
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let j = queue.shift(); j; j = queue.shift()) {
          try {
            let res = await fetch(src(j.p.id, 'large'), { cache: 'no-store' });
            while (res.status === 422 && spare.length)
              res = await fetch(src(spare.shift()!.id, 'large'), { cache: 'no-store' });
            if (!res.ok) throw new Error('no photo');
            parts[j.name] = new Uint8Array(await res.arrayBuffer());
          } catch {
            missing++;
          }
          setBusy(`${++done} / ${chosen.length}`);
        }
      }),
    );
    try {
      setBusy('ვკრავ ZIP-ს…');
      const data = await new Promise<Uint8Array>((resolve, reject) =>
        zip(parts, { level: 0 }, (err, z) => (err ? reject(err) : resolve(z))),
      );
      const url = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/zip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'shelf-photos.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setBusy(null);
      if (missing) setBusy(`${missing} ფოტო ვერ ჩამოიტვირთა`);
    } catch {
      setBusy('ვერ ჩამოიტვირთა, სცადეთ თავიდან');
    }
    setTimeout(() => setBusy(null), 4000);
  }

  const turn = (to: number) => {
    setPage(to);
    window.scrollTo({ top: 0 });
  };
  const key =
    'rounded-control border border-rule-strong bg-paper-sunk px-4 py-3 text-sm font-semibold disabled:opacity-40';

  return (
    <div className="mx-auto grid w-full max-w-5xl content-start gap-4">
      <PhotoTabs at="training" />
      <section className="grid gap-3 rounded-2xl bg-paper-sunk p-4">
        <h1 className="text-xl font-semibold">🧠 ფოტოები გაწვრთნისთვის</h1>
        <p className="text-sm text-ink-soft">
          აპმა თაროს {photos.length} ფოტოდან {chosen.length} თვითონ შეარჩია. შეეხეთ ფოტოს, რომელიც
          არ ვარგა: ბუნდოვანია ან ადამიანი ჩანს. მის ადგილს სხვა დაიკავებს.
        </p>
        <p className="text-base font-semibold">
          არჩეულია {chosen.length} · {sites.join(' · ')}
          {out.size > 0 && ` · ამოღებულია ${out.size}`}
        </p>
        <button
          type="button"
          onClick={() => void download()}
          disabled={!!busy || !chosen.length}
          className="btn-primary rounded-control px-4 py-3 text-base disabled:opacity-60"
        >
          {busy ?? `⬇ ${chosen.length} ფოტოს ჩამოტვირთვა (ZIP)`}
        </button>
        <p className="text-xs text-ink-soft">
          ფოტოს ქვედა წარწერა (თარიღი, სახელი, თარო, GPS) იჭრება. ფოტოები არსად იგზავნება.
          ჩამოტვირთვა კომპიუტერიდან ჯობია.
        </p>
      </section>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {shown.slice(here * PAGE, (here + 1) * PAGE).map((p) => (
          <Tile key={p.id} photo={p} out={out.has(p.id)} onToggle={toggle} onBad={drop} />
        ))}
      </div>
      <nav className="flex items-center justify-between gap-3">
        <button type="button" className={key} disabled={!here} onClick={() => turn(here - 1)}>
          ← წინა
        </button>
        <span className="text-sm text-ink-soft">
          {here + 1} / {pages}
        </span>
        <button
          type="button"
          className={key}
          disabled={here >= pages - 1}
          onClick={() => turn(here + 1)}
        >
          შემდეგი →
        </button>
      </nav>
    </div>
  );
}
