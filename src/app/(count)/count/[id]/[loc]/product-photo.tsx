'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { PHOTOS_WANTED, productPhotoPath } from '@/lib/product-photo';
import { shrink } from '@/lib/shrink-photo';
import { createClient } from '@/lib/supabase/client';
import { flagProductName, productPhoto } from '../../actions';

/** One line of small buttons: the screen is for the quantity (Giorgi, 31.12). */
const small =
  'min-w-0 flex-auto rounded-control border px-2 py-1.5 text-sm font-medium whitespace-nowrap';

/** "🖼 ნახვა": the product's own photo, to compare with what is on the shelf. */
export default function ProductPhoto({
  productId,
  stocktakeId,
  locationId,
  companyId,
}: {
  productId: string;
  companyId: string;
  stocktakeId?: string;
  locationId?: string;
}) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  // "The name is not this item" → the managers' list of names to fix (16.12).
  const [flag, setFlag] = useState<'idle' | 'sent' | string>('idle');
  const [flagging, startFlag] = useTransition();

  // Too few photos of this product: the counter is asked for one more (Giorgi, 31.12).
  // Never required, and apart from the line: the count goes on whatever happens here.
  const [have, setHave] = useState<number | null>(null);
  const [shot, setShot] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    createClient()
      .rpc('product_photo_count', { p_product: productId })
      .then(({ data, error }) => {
        if (live && !error && typeof data === 'number') setHave(data);
      });
    return () => {
      live = false;
    };
  }, [productId]);

  async function take(file: File) {
    setShot('sending');
    try {
      const supabase = createClient();
      const path = productPhotoPath(companyId, productId, crypto.randomUUID());
      const { error: up } = await supabase.storage
        .from('stocktake-media')
        .upload(path, await shrink(file), { contentType: 'image/jpeg' });
      if (up) throw up;
      const { error } = await supabase
        .from('product_photos')
        .insert({ company_id: companyId, product_id: productId, path });
      if (error) throw error;
      setHave((n) => (n ?? 0) + 1);
      setShot('sent');
    } catch {
      setShot('failed');
    }
  }

  function show() {
    if (open) return setOpen(false);
    setOpen(true);
    if (url !== undefined) return;
    start(async () => setUrl(await productPhoto(productId).catch(() => null)));
  }

  return (
    <div className="grid gap-2">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={show}
          aria-expanded={open}
          aria-label={open ? 'ფოტოს დამალვა' : 'ფოტოს ჩვენება'}
          className={`${small} border-rule-strong`}
        >
          🖼 {open ? 'დამალვა' : 'ნახვა'}
        </button>
        <button
          type="button"
          disabled={flagging || flag === 'sent'}
          onClick={() =>
            startFlag(async () => {
              const r = await flagProductName(productId, stocktakeId, locationId);
              setFlag(r.error ?? 'sent');
            })
          }
          aria-label="სახელი არ ემთხვევა"
          className={`${small} ${flag === 'sent' ? 'border-match text-match' : 'border-review/70 text-review'}`}
        >
          {flag === 'sent' ? '✓ გაიგზავნა' : flagging ? '…' : '⚠ სახელი'}
        </button>
        {have !== null && (have < PHOTOS_WANTED || shot !== 'idle') && (
          <button
            type="button"
            disabled={shot === 'sending' || have >= PHOTOS_WANTED}
            onClick={() => input.current?.click()}
            aria-label="პროდუქტის ფოტოს გადაღება"
            className={`${small} ${have >= PHOTOS_WANTED ? 'border-match text-match' : 'border-rule-strong'}`}
          >
            {shot === 'sending'
              ? '📷 …'
              : have >= PHOTOS_WANTED
                ? `✓ ${have}/${PHOTOS_WANTED}`
                : `📷 ფოტო ${have}/${PHOTOS_WANTED}`}
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void take(f);
          }}
        />
      </div>
      {shot === 'failed' && (
        <p className="text-sm text-mismatch">
          ფოტო ვერ გაიგზავნა. დათვლა გააგრძელე, ფოტო მერეც შეგიძლია.
        </p>
      )}
      {flag !== 'idle' && flag !== 'sent' && <p className="text-sm text-mismatch">{flag}</p>}
      {open &&
        (pending || url === undefined ? (
          <p className="text-sm text-ink-soft">…</p>
        ) : url ? (
          <a href={url} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" className="max-h-72 w-full rounded-control object-contain" />
          </a>
        ) : (
          <p className="text-sm text-ink-soft">ამ პროდუქტს ფოტო არ აქვს.</p>
        ))}
    </div>
  );
}
