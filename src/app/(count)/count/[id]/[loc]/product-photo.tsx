'use client';

import { useState, useTransition } from 'react';
import { flagProductName, productPhoto } from '../../actions';

/** "🖼 ფოტოს ჩვენება": the product's own photo, to compare with what is on the shelf. */
export default function ProductPhoto({
  productId,
  stocktakeId,
  locationId,
}: {
  productId: string;
  stocktakeId?: string;
  locationId?: string;
}) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  // "The name is not this item" → the managers' list of names to fix (16.12).
  const [flag, setFlag] = useState<'idle' | 'sent' | string>('idle');
  const [flagging, startFlag] = useTransition();

  function show() {
    if (open) return setOpen(false);
    setOpen(true);
    if (url !== undefined) return;
    start(async () => setUrl(await productPhoto(productId).catch(() => null)));
  }

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={show}
          className="w-fit rounded-control border border-rule-strong px-3 py-1.5 text-sm font-medium"
        >
          🖼 {open ? 'ფოტოს დამალვა' : 'ფოტოს ჩვენება'}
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
          className={`w-fit rounded-control border px-3 py-1.5 text-sm font-medium ${flag === 'sent' ? 'border-match text-match' : 'border-review/70 text-review'}`}
        >
          {flag === 'sent' ? '✓ მენეჯერს ეცნობა' : flagging ? '…' : '⚠ სახელი არ ემთხვევა'}
        </button>
      </div>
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
