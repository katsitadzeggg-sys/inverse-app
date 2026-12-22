'use client';

import { useEffect } from 'react';

/**
 * A figure that did not load is said out loud: the page used to show a short
 * list or a zero as if it were the whole result (23.12).
 */
export default function ManageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto grid max-w-md gap-4 p-8 text-center">
      <p className="text-lg font-semibold text-ink">მონაცემები ბოლომდე ვერ ჩაიტვირთა</p>
      <p className="text-sm text-ink-soft">
        არასრულ ციფრს არ ვაჩვენებთ. ჩანაწერები ბაზაში უცვლელია — სცადეთ თავიდან.
      </p>
      <button
        type="button"
        onClick={() => retry()}
        className="rounded-control bg-ink px-4 py-2.5 font-semibold text-white"
      >
        თავიდან ჩატვირთვა
      </button>
    </div>
  );
}
