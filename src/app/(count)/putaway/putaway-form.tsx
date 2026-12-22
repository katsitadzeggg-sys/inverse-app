'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import Scanner from '../count/scanner';
import { ddmmyyyy } from '@/lib/putaway';
import type { ProductHit } from '../count/actions';
import Link from 'next/link';
import {
  estimatePutawayFill,
  putawayHints,
  putawayProduct,
  savePutaway,
  type PutawayHints,
  type Site,
} from './actions';
import { FILL_STEPS, fillColor } from './fill';

const SITE_KEY = 'inv_putaway_site';

/** Today in Tbilisi as YYYY-MM-DD — what the date wheel opens on. */
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Tbilisi' });

/** Expiry-goods warehouses ("საბურთალო — ვადაგასული"): goods are not put away there. */
const isExpiredSite = (name: string) => /ვადაგასულ/.test(name);

const MONTHS = [
  'იანვარი',
  'თებერვალი',
  'მარტი',
  'აპრილი',
  'მაისი',
  'ივნისი',
  'ივლისი',
  'აგვისტო',
  'სექტემბერი',
  'ოქტომბერი',
  'ნოემბერი',
  'დეკემბერი',
];
const pad = (n: number) => String(n).padStart(2, '0');
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * Expiry as three wheels — day, then month, then year (Giorgi, 22.12: the
 * phone's calendar made him swipe month by month). Value is YYYY-MM-DD.
 */
function DatePick({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (iso: string) => void;
  className: string;
}) {
  const [y, m, d] = (value || today()).split('-').map(Number) as [number, number, number];
  const thisYear = Number(today().slice(0, 4));
  const years = Array.from({ length: 11 }, (_, i) => thisYear - 1 + i);
  const set = (yy: number, mm: number, dd: number) =>
    onChange(`${yy}-${pad(mm)}-${pad(Math.min(dd, daysIn(yy, mm)))}`);
  const cls = `${className} px-2`;
  return (
    <div className="grid gap-1 text-sm font-semibold">
      ვადის თარიღი
      <div className="grid grid-cols-[1fr_2fr_1.4fr] gap-2">
        <select
          aria-label="დღე"
          className={cls}
          value={d}
          onChange={(e) => set(y, m, +e.target.value)}
        >
          {Array.from({ length: daysIn(y, m) }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {pad(n)}
            </option>
          ))}
        </select>
        <select
          aria-label="თვე"
          className={cls}
          value={m}
          onChange={(e) => set(y, +e.target.value, d)}
        >
          {MONTHS.map((name, i) => (
            <option key={i} value={i + 1}>
              {pad(i + 1)} {name}
            </option>
          ))}
        </select>
        <select
          aria-label="წელი"
          className={cls}
          value={y}
          onChange={(e) => set(+e.target.value, m, d)}
        >
          {years.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** A phone photo made smaller (long side 1600 px, JPEG) before upload. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, no) =>
      c.toBlob((b) => (b ? ok(b) : no(new Error('photo'))), 'image/jpeg', 0.82),
    );
  } catch {
    return file;
  }
}

/**
 * Step by step on one screen: warehouse → product (scan) → quantity, expiry →
 * shelf (scan) → photo → save. After saving, the warehouse and shelf stay for
 * the next product on the same shelf.
 */
export default function PutawayForm({ companyId, sites }: { companyId: string; sites: Site[] }) {
  const router = useRouter();
  const [siteId, setSiteId] = useState('');
  const [code, setCode] = useState('');
  const [product, setProduct] = useState<ProductHit | null | undefined>(undefined); // undefined: not looked up
  const [qty, setQty] = useState('');
  const [hasExpiry, setHasExpiry] = useState(false); // false: „უვადო“
  const [expiry, setExpiry] = useState('');
  const [changeSite, setChangeSite] = useState(false);
  const [hints, setHints] = useState<PutawayHints | null>(null);
  const [fill, setFill] = useState<number | null>(null); // how full the shelf is now, tapped
  const [shelf, setShelf] = useState('');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; warn?: string | null; error?: string } | null>(
    null,
  );
  const [busy, start] = useTransition();
  const qtyRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let saved = '';
    try {
      saved = localStorage.getItem(SITE_KEY) ?? '';
    } catch {}
    // Giorgi, 22.12: a counter's branch is filled in by itself (its expiry warehouse aside).
    const branches = sites.filter((s) => !isExpiredSite(s.name));
    const pick =
      branches.length === 1
        ? branches[0]!.id
        : (sites.find((s) => s.id === saved)?.id ?? (sites.length === 1 ? sites[0]!.id : ''));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser
    if (pick) setSiteId(pick);
  }, [sites]);

  function choosePhoto(file: File | null) {
    setPhoto(file);
    setPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
  }

  function chooseSite(id: string) {
    setSiteId(id);
    try {
      localStorage.setItem(SITE_KEY, id);
    } catch {}
  }

  function lookup(text: string) {
    const c = text.trim();
    setCode(c);
    setProduct(undefined);
    setHints(null);
    if (!c) return;
    start(async () => {
      const p = await putawayProduct(c);
      setProduct(p);
      qtyRef.current?.focus();
      // Where it usually sits, and whether it carries an expiry (Giorgi, 22.12).
      const h = await putawayHints({
        siteId,
        productId: p?.id ?? null,
        codes: [c, p?.barcode ?? '', ...(p?.codes ?? [])],
      }).catch(() => null);
      setHints(h);
      if (h?.expiry === 'dated') {
        setHasExpiry(true);
        setExpiry((e) => e || today());
        navigator.vibrate?.([80, 60, 80]);
      }
    });
  }

  function save() {
    setMsg(null);
    start(async () => {
      let photoPath: string | null = null;
      if (photo) {
        const path = `${companyId}/putaway/${crypto.randomUUID()}.jpg`;
        const { error } = await createClient()
          .storage.from('stocktake-media')
          .upload(path, await shrink(photo), { contentType: 'image/jpeg' });
        if (error) return setMsg({ error: `ფოტო ვერ აიტვირთა: ${error.message}` });
        photoPath = path;
      }
      const r = await savePutaway({
        siteId,
        barcode: code,
        productId: product?.id ?? null,
        productName: product ? [product.name, product.variant].filter(Boolean).join(' ') : null,
        qty: Number(qty.replace(',', '.')),
        noExpiry: !hasExpiry,
        expiry: hasExpiry ? expiry : '',
        shelf,
        photoPath,
        note,
        fill,
      });
      if (r.error) return setMsg({ error: r.error });
      // No reading tapped: estimate it from the photo, without waiting.
      if (fill == null && photoPath && r.id) void estimatePutawayFill(r.id);
      navigator.vibrate?.(60);
      setMsg({ ok: `✓ დადებულია თაროზე ${r.shelf}`, warn: r.fifo });
      setCode('');
      setProduct(undefined);
      setHints(null);
      setQty('');
      setFill(null);
      setHasExpiry(false);
      setExpiry('');
      setNote('');
      choosePhoto(null);
      router.refresh();
    });
  }

  const input =
    'w-full rounded-control border border-rule-strong bg-paper px-3 py-3 text-lg outline-none focus:border-match';
  const ready =
    siteId && code && Number(qty.replace(',', '.')) > 0 && shelf.trim() && (!hasExpiry || expiry);
  const branches = sites.filter((s) => !isExpiredSite(s.name));
  const fixedSite = branches.length === 1 && siteId === branches[0]!.id && !changeSite;

  return (
    <div className="grid gap-4 rounded-control border border-rule/70 bg-paper-sunk p-3">
      {fixedSite ? (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>
            საწყობი: <b className="text-base">{branches[0]!.name}</b>
          </span>
          <button
            type="button"
            className="text-xs text-ink-soft underline"
            onClick={() => setChangeSite(true)}
          >
            შეცვლა
          </button>
        </div>
      ) : (
        <label className="grid gap-1 text-sm font-semibold">
          საწყობი
          <select className={input} value={siteId} onChange={(e) => chooseSite(e.target.value)}>
            <option value="">— აირჩიე —</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="grid gap-2">
        <span className="text-sm font-semibold">1. პროდუქტი</span>
        <Scanner label="📷 შტრიხკოდი" onCode={lookup} fullscreen closeOnCode />
        <input
          className={input}
          inputMode="numeric"
          placeholder="ან ჩაწერე შტრიხკოდი"
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setProduct(undefined);
            setHints(null);
          }}
          onBlur={() => code && product === undefined && lookup(code)}
          onKeyDown={(e) => e.key === 'Enter' && lookup(code)}
        />
        {code && product !== undefined && (
          <p className={`text-sm ${product ? 'font-semibold' : 'text-ink-soft'}`}>
            {product
              ? [product.name, product.variant].filter(Boolean).join(' ')
              : '⚠ კატალოგში არ არის — ჩაიწერება ახალ პროდუქტად, სახელს მენეჯერი დაადასტურებს.'}
          </p>
        )}
        {hints?.expiry === 'dated' && (
          <p className="rounded-control border-2 border-mismatch px-3 py-2 font-semibold text-mismatch">
            ⏳ ვადიანი პროდუქტია — ვადა არ დაგავიწყდეს!
          </p>
        )}
        {hints?.expiry === 'none' && <p className="text-sm text-ink-soft">უვადო პროდუქტია.</p>}
        {hints && (
          <div className="rounded-control border border-rule-strong bg-paper px-3 py-2 text-sm">
            {hints.shelves.length ? (
              <>
                <span className="font-semibold">📍 მისი ადგილი:</span>
                <span className="mt-1 flex flex-wrap gap-2">
                  {hints.shelves.map((t) => (
                    <button
                      key={t.shelf}
                      type="button"
                      onClick={() => setShelf(t.shelf)}
                      className={`rounded-control border px-3 py-1.5 text-base font-semibold ${
                        shelf.trim().toUpperCase() === t.shelf
                          ? 'border-match bg-match text-white'
                          : 'border-rule-strong bg-paper-sunk'
                      }`}
                    >
                      {t.shelf}
                      <span className="ml-1 text-xs font-normal opacity-70">
                        {t.from === 'putaway' ? 'დადება' : 'დათვლა'} {ddmmyyyy(t.last)}
                      </span>
                      {t.fill != null && (
                        <span
                          className="ml-1 rounded px-1 text-xs font-semibold text-white"
                          style={{ background: fillColor(t.fill) }}
                        >
                          {t.fill}%
                        </span>
                      )}
                    </button>
                  ))}
                </span>
              </>
            ) : (
              <span className="text-ink-soft">📍 ამ საწყობში მისი თარო ჯერ არ ვიცით.</span>
            )}
            {hints.roomy && (
              <button
                type="button"
                onClick={() => setShelf(hints.roomy!.shelf)}
                className="mt-2 block text-left font-semibold"
              >
                ჩვეული თაროები სავსეა — ახლოს თავისუფალია{' '}
                <span className="underline">{hints.roomy.shelf}</span> ({hints.roomy.fill}%)
              </button>
            )}
            {siteId && (
              <Link
                href={`/putaway/map?${new URLSearchParams({
                  site: siteId,
                  tips: hints.shelves.map((t) => t.shelf).join(','),
                })}`}
                className="mt-2 block text-xs text-ink-soft underline"
              >
                🗺 3D რუკაზე ნახვა
              </Link>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1 text-sm font-semibold">
          2. რაოდენობა
          <input
            ref={qtyRef}
            className={input}
            inputMode="decimal"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </label>
        <div className="grid gap-1 text-sm font-semibold">
          ვადა
          <select
            className={input}
            value={hasExpiry ? 'date' : 'none'}
            onChange={(e) => {
              const on = e.target.value === 'date';
              setHasExpiry(on);
              setExpiry(on ? today() : '');
            }}
          >
            <option value="none">უვადო</option>
            <option value="date">თარიღით…</option>
          </select>
        </div>
      </div>

      {hasExpiry && <DatePick value={expiry} onChange={setExpiry} className={input} />}

      <div className="grid gap-2">
        <span className="text-sm font-semibold">3. თარო</span>
        <Scanner
          label="📷 თაროს QR"
          onCode={(c) => setShelf(c.trim())}
          fullscreen
          closeOnCode
          shape="square"
        />
        <input
          className={input}
          placeholder="ან ჩაწერე, მაგ. CF3"
          value={shelf}
          onChange={(e) => setShelf(e.target.value)}
        />
      </div>

      <div className="grid gap-2">
        <span className="text-sm font-semibold">4. ფოტო</span>
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-control border border-rule-strong bg-paper px-4 py-3 font-semibold">
          📷 {photo ? 'ფოტოს შეცვლა' : 'ფოტოს გადაღება'}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => choosePhoto(e.target.files?.[0] ?? null)}
          />
        </label>
        {preview && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" className="max-h-48 w-full rounded-control object-contain" />
        )}
      </div>

      <div className="grid gap-1 text-sm font-semibold">
        <span>
          თარო ახლა რამდენად სავსეა?{' '}
          <span className="font-normal text-ink-soft">(თუ არ აირჩევ, ფოტოდან დადგინდება)</span>
        </span>
        <div className="grid grid-cols-5 gap-1.5">
          {FILL_STEPS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setFill(fill === n ? null : n)}
              className={`rounded-control border px-1 py-2 text-base font-semibold ${
                fill === n ? 'text-white' : 'border-rule-strong bg-paper'
              }`}
              style={
                fill === n ? { background: fillColor(n), borderColor: fillColor(n) } : undefined
              }
            >
              {n}%
            </button>
          ))}
        </div>
      </div>

      <input
        className={input}
        placeholder="შენიშვნა (სურვილისამებრ)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />

      {msg?.error && <p className="text-sm font-semibold text-mismatch">{msg.error}</p>}
      {msg?.ok && (
        <p className="rounded-control border-2 border-match px-3 py-2 font-semibold">{msg.ok}</p>
      )}
      {msg?.warn && (
        <p className="rounded-control border-2 border-review px-3 py-2 font-semibold text-review">
          ⚠ {msg.warn}
        </p>
      )}

      <button
        type="button"
        disabled={!ready || busy}
        onClick={save}
        className="rounded-control bg-match px-4 py-4 text-xl font-semibold text-white disabled:opacity-40"
      >
        {busy ? 'ინახება…' : '✓ დადებულია'}
      </button>
    </div>
  );
}
