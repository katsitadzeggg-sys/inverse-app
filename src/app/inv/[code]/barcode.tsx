'use client';

import { useMemo } from 'react';
import { barcodeBits } from '@/lib/zebra';

/** The inventory number as the same line barcode the sticker carries. */
export default function Barcode({ code }: { code: string }) {
  const bits = useMemo(() => barcodeBits(code), [code]);
  if (!bits) return null;
  return (
    <div className="grid justify-items-start gap-1">
      <svg
        viewBox={`0 0 ${bits.length} 40`}
        preserveAspectRatio="none"
        className="h-14 w-full max-w-xs"
        role="img"
        aria-label={`შტრიხკოდი ${code}`}
      >
        {[...bits].map((b, i) =>
          b === '1' ? <rect key={i} x={i} y={0} width={1} height={40} fill="currentColor" /> : null,
        )}
      </svg>
      <span className="font-mono text-sm tracking-[0.3em]">{code}</span>
    </div>
  );
}
