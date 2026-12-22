'use client';

import { photoQuality } from '@/lib/photo-quality';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { LIVE_KEY } from './live-camera';

function readLive() {
  try {
    return localStorage.getItem(LIVE_KEY) === '1';
  } catch {
    return false;
  }
}
function subscribeLive(cb: () => void) {
  window.addEventListener(LIVE_KEY, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(LIVE_KEY, cb);
    window.removeEventListener('storage', cb);
  };
}

// Loaded only when opened: the model is heavy.
const LiveCamera = dynamic(() => import('./live-camera'), { ssr: false });
// The counter's camera with a green aiming frame (16.12).
const GuideCamera = dynamic(() => import('./guide-camera'), { ssr: false });
import { createClient } from '@/lib/supabase/client';
import { currentPosition } from '@/lib/geo';
import { captionLines, captionPhoto, videoPoster } from '@/lib/caption';
import { MAX_UPLOAD_MB, resumableUpload } from '@/lib/resumable-upload';
import { isOffline, queueMedia } from '@/lib/outbox';

type Item = {
  id: string;
  path: string;
  kind: 'photo' | 'video';
  url: string;
  poster: string | null;
};

/**
 * Photos and videos of the shelf, captured live with the phone camera only
 * (no gallery). Each photo gets a caption strip burned in: date and time, who
 * shot it, company / branch, shelf and GPS. A video goes up as the camera
 * recorded it, with a captioned poster frame next to it. The same details are
 * stored on the row.
 */
export default function MediaUpload({
  stocktakeId,
  locationId,
  companyId,
  userId,
  author,
  company,
  branch,
  shelf,
  items,
  assetCheckId = null,
  extra = null,
  compact = false,
  showItems = true,
  onUploaded,
  liveAllowed = false,
  initialFiles,
  shelfCounted = null,
}: {
  /** What the counter counted on this shelf; the live camera checks against it. */
  shelfCounted?: number | null;
  stocktakeId: string;
  locationId: string;
  companyId: string;
  userId: string;
  /** The AI live camera: managers only until the model is retrained (Giorgi, 04.12). */
  liveAllowed?: boolean;
  author: string;
  company: string;
  branch: string | null;
  shelf: string;
  items: Item[];
  /** Fixed assets: the media belong to this asset record. */
  assetCheckId?: string | null;
  /** One more caption line, e.g. the inventory number and name. */
  extra?: string | null;
  compact?: boolean;
  /** false: only the buttons and a count, no thumbnails (the close page). */
  showItems?: boolean;
  /** Called after each file is saved. */
  onUploaded?: () => void;
  /** Photos taken before the record existed (the serial plate): saved on mount. */
  initialFiles?: File[];
}) {
  const router = useRouter();
  // Shown right away from the phone, before the page reloads.
  const [added, setAdded] = useState<Item[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  // Shots in flight: the buttons stay open, each shot uploads on its own and
  // the page reloads once, after the last (Giorgi, 03.12: "the next photo
  // waits until the first is uploaded").
  const inFlight = useRef(0);
  const [uploading, setUploading] = useState(0);
  // The live camera: on/off per phone, one tap back to the phone's own camera.
  const liveOn = useSyncExternalStore(subscribeLive, readLive, () => false);
  const live = liveAllowed && liveOn;
  const [liveOpen, setLiveOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const phoneCam = useRef<HTMLInputElement>(null);
  function toggleLive() {
    try {
      localStorage.setItem(LIVE_KEY, live ? '0' : '1');
    } catch {}
    window.dispatchEvent(new Event(LIVE_KEY));
  }
  const [error, setError] = useState<string | null>(null);
  // The last saved shot: a green frame and a line confirm it (Giorgi, 16.12).
  const [saved, setSaved] = useState<{
    path: string;
    kind: 'photo' | 'video';
    queued: boolean;
  } | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function confirmSaved(path: string, kind: 'photo' | 'video', queued: boolean) {
    setSaved({ path, kind, queued });
    try {
      navigator.vibrate?.(60);
    } catch {}
    if (savedTimer.current) clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaved(null), 4000);
  }
  useEffect(
    () => () => {
      if (savedTimer.current) clearTimeout(savedTimer.current);
    },
    [],
  );
  // A photo that looks too blurred / dark: retake, or keep it anyway.
  const [weak, setWeak] = useState<{ file: File; reason: string } | null>(null);

  async function takePhoto(file: File) {
    setWeak(null);
    setBusy('ვამოწმებ ფოტოს ხარისხს…');
    const q = await photoQuality(file);
    setBusy(null);
    if (!q.ok) return setWeak({ file, reason: q.reason });
    upload(file, 'photo');
  }

  const sentInitial = useRef(false);
  useEffect(() => {
    if (sentInitial.current || !initialFiles?.length) return;
    sentInitial.current = true;
    for (const f of initialFiles) void upload(f, 'photo');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function upload(file: File, kind: 'photo' | 'video') {
    setError(null);
    inFlight.current += 1;
    setUploading(inFlight.current);
    try {
      setBusy('ვიღებ მდებარეობას…');
      const pos = await currentPosition(6000);
      const when = new Date();
      const lines = captionLines({
        when,
        author,
        company,
        branch,
        shelf: assetCheckId ? `ოთახი ${shelf}` : `თარო ${shelf}`,
        pos,
        extra,
      });
      const base = `${companyId}/${stocktakeId}/${locationId}/${crypto.randomUUID()}`;
      let blob: Blob = file;
      let preview: Blob = file;
      let path: string;
      let contentType: string;
      let poster: Blob | null = null;

      if (kind === 'photo') {
        setBusy('ვაწერ თარიღს და ლოკაციას…');
        blob = preview = await captionPhoto(file, lines);
        path = `${base}.jpg`;
        contentType = 'image/jpeg';
      } else {
        const mb = Math.round(file.size / 1048576);
        if (file.size > MAX_UPLOAD_MB * 1048576) throw new Error(`size: ${mb} MB`);
        const ext = (file.name.split('.').pop() || 'mp4').toLowerCase();
        path = `${base}.${ext}`;
        contentType = file.type || 'video/mp4';
        try {
          setBusy('ვამზადებ ვიდეოს გარეკანს…');
          poster = await videoPoster(file, lines);
        } catch {
          poster = null; // The video itself is what matters; the poster is a bonus.
        }
      }
      const posterPath = poster ? `${base}.poster.jpg` : null;
      const row = {
        company_id: companyId,
        stocktake_id: stocktakeId,
        location_id: locationId,
        path,
        kind,
        created_by: userId,
        caption: lines.join('\n'),
        taken_at: when.toISOString(),
        lat: pos?.lat ?? null,
        lng: pos?.lng ?? null,
        accuracy_m: pos?.accuracy ?? null,
      };
      const keep = async () => {
        // No connection (or the asset itself is still waiting): keep it on the phone.
        await queueMedia({
          checkId: assetCheckId ?? '',
          path,
          posterPath,
          blob,
          poster,
          contentType,
          row,
        });
        setAdded((a) => [
          ...a,
          { id: path, path, kind, url: URL.createObjectURL(preview), poster: null },
        ]);
        confirmSaved(path, kind, true);
        onUploaded?.();
      };

      if (assetCheckId?.startsWith('local:') || isOffline()) {
        await keep();
      } else {
        try {
          const supabase = createClient();
          const mb = Math.round(blob.size / 1048576);
          if (kind === 'video' && blob.size > 6 * 1048576) {
            // Large video: in parts, resumes after a dropped connection.
            await resumableUpload(supabase, 'stocktake-media', path, file, (p) =>
              setBusy(`ვიდეო იტვირთება: ${p}% (${mb} MB)`),
            );
          } else {
            setBusy(kind === 'video' ? `ვიდეო იტვირთება (${mb} MB)…` : 'იტვირთება…');
            const { error: e } = await supabase.storage
              .from('stocktake-media')
              .upload(path, blob, { contentType });
            if (e) throw e;
          }
          let savedPoster = posterPath;
          if (poster && posterPath) {
            const { error: pe } = await supabase.storage
              .from('stocktake-media')
              .upload(posterPath, poster, { contentType: 'image/jpeg' });
            if (pe) savedPoster = null;
          }
          const { error: rowErr } = await supabase
            .from('stocktake_media')
            .insert({ ...row, poster_path: savedPoster, asset_check_id: assetCheckId });
          if (rowErr) throw rowErr;
          setAdded((a) => [
            ...a,
            { id: path, path, kind, url: URL.createObjectURL(preview), poster: null },
          ]);
          confirmSaved(path, kind, false);
          onUploaded?.();
        } catch (e) {
          if (!isOffline(e)) throw e;
          await keep();
        }
      }
    } catch (e) {
      const msg =
        e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
      setError(
        msg.includes('size') || msg.includes('large') || msg.includes('413')
          ? `ვიდეო ძალიან დიდია (მაქს. ${MAX_UPLOAD_MB} MB). გადაიღე უფრო მოკლე, 20–30 წამი, ან კამერაში დააყენე 1080p.`
          : `ვერ აიტვირთა: ${msg}`,
      );
    }
    inFlight.current -= 1;
    setUploading(inFlight.current);
    if (inFlight.current === 0) {
      setBusy(null);
      if (!isOffline()) router.refresh();
    }
  }

  const button =
    'cursor-pointer rounded-control border border-rule-strong bg-paper-sunk px-4 py-3 text-center text-base font-semibold';

  return (
    <section className="grid gap-2">
      <div className="grid grid-cols-2 gap-2">
        {live ? (
          <button type="button" className={button} onClick={() => setLiveOpen(true)}>
            🟩 ფოტო
          </button>
        ) : (
          <button type="button" className={button} onClick={() => setGuideOpen(true)}>
            📷 ფოტო
          </button>
        )}
        {/* The phone's own camera: when the in-app one cannot open. */}
        <input
          ref={phoneCam}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) takePhoto(f);
          }}
        />
        <label className={button}>
          🎥 ვიდეო
          <input
            type="file"
            accept="video/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) upload(f, 'video');
            }}
          />
        </label>
      </div>
      {liveAllowed && (
        <button
          type="button"
          onClick={toggleLive}
          className="justify-self-center text-xs text-ink-soft underline underline-offset-2"
        >
          {live
            ? '🟩 ცოცხალი კამერა ჩართულია · გამორთვა'
            : 'ცოცხალი კამერის ჩართვა (ჩარჩოები ეკრანზე)'}
        </button>
      )}
      {guideOpen && (
        <GuideCamera
          asset={!!assetCheckId}
          onShot={(f) => upload(f, 'photo')}
          onClose={() => setGuideOpen(false)}
          onFallback={() => {
            setGuideOpen(false);
            phoneCam.current?.click();
          }}
        />
      )}
      {liveOpen && (
        <LiveCamera
          expected={shelfCounted}
          onShot={(f) => upload(f, 'photo')}
          onClose={() => setLiveOpen(false)}
        />
      )}
      {weak && (
        <div className="grid gap-2 rounded-control border-2 border-review p-3 text-center">
          <p className="font-semibold text-review">
            ⚠ {weak.reason} — ასეთ ფოტოზე Inverse პროდუქტს ვერ გაარჩევს.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <label className={`${button} border-review`}>
              📷 თავიდან გადაღება
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) takePhoto(f);
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                const f = weak.file;
                setWeak(null);
                upload(f, 'photo');
              }}
              className="rounded-control border border-rule-strong px-3 py-3 text-sm"
            >
              მაინც შენახვა
            </button>
          </div>
        </div>
      )}
      {(busy || uploading > 0) && (
        <p className="text-center text-sm text-ink-soft">
          {uploading > 1 ? `იტვირთება ${uploading} ფაილი… შეგიძლია გადაიღო შემდეგი.` : busy}
        </p>
      )}
      {error && <p className="text-sm text-mismatch">{error}</p>}
      {saved && (
        <p
          role="status"
          className="rounded-control border-2 border-match bg-match/10 px-3 py-2 text-center font-semibold text-match"
        >
          ✓ {saved.kind === 'video' ? 'ვიდეო' : 'ფოტო'}{' '}
          {saved.queued ? 'შენახულია ტელეფონზე — ატვირთება კავშირისას' : 'შენახულია'}
        </p>
      )}
      {!showItems && compact && items.length + added.length > 0 && (
        <p className="text-center text-sm text-match">
          ✓ ატვირთულია:{' '}
          {items.length + added.filter((a) => !items.some((i) => i.path === a.path)).length}
        </p>
      )}
      {showItems && items.length + added.length > 0 && (
        // Two per row, the whole photo shown (not cropped to a square), so the
        // counter sees on the phone what was really taken (Giorgi, 10.12).
        <div className="grid grid-cols-2 gap-2">
          {[...items, ...added.filter((a) => !items.some((i) => i.path === a.path))].map((m) =>
            m.kind === 'video' ? (
              <video
                key={m.id}
                src={m.url}
                poster={m.poster ?? undefined}
                controls
                playsInline
                preload="none"
                className={`aspect-[4/3] w-full rounded-control bg-black object-contain ${saved?.path === m.path ? 'ring-4 ring-match' : ''}`}
              />
            ) : (
              <a key={m.id} href={m.url} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={m.url}
                  alt=""
                  className={`aspect-[4/3] w-full rounded-control bg-black object-contain ${saved?.path === m.path ? 'ring-4 ring-match' : ''}`}
                />
              </a>
            ),
          )}
        </div>
      )}
    </section>
  );
}
