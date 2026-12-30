'use client';

import { useState } from 'react';
import { setStocktakeArchived, setStocktakeStatus } from '@/app/(count)/count/actions';
import type { StageState } from '@/lib/stage';

const btn =
  'inline-flex items-center justify-center rounded-full border border-rule-strong bg-paper px-4 py-2 text-sm font-medium text-ink';

/** Close / open again, and the archive: only what this stage still allows (0113). */
export default function CloseButtons({
  id,
  open,
  archived,
  stage,
  boxed = false,
}: {
  id: string;
  open: boolean;
  archived: boolean;
  stage: StageState;
  /** Among other buttons in a narrow box: the question opens over the page. */
  boxed?: boolean;
}) {
  const [ask, setAsk] = useState(false);
  const question = (
    <div className="grid max-w-xl gap-3 rounded-2xl border-2 border-review bg-paper-sunk p-4">
      <p className="font-semibold">
        ამ გადასამოწმებლის დახურვით მთელი აღწერა საბოლოოდ დაიხურება და ვეღარავინ გახსნის.
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => setAsk(false)} className={btn}>
          არა, უკან
        </button>
        <form action={setStocktakeStatus.bind(null, id, 'closed')}>
          <button
            type="submit"
            className="rounded-full bg-review px-4 py-2 text-sm font-semibold text-white"
          >
            🔒 დიახ, საბოლოოდ დახურვა
          </button>
        </form>
      </div>
    </div>
  );
  if (ask && !boxed) return question;
  const canReopen = !stage.final && !(stage.locked && !stage.archive_alone);
  return (
    <div className={boxed ? 'contents' : 'flex flex-wrap items-center justify-end gap-2'}>
      {ask && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          {question}
        </div>
      )}
      {stage.final && (
        <span className="text-sm font-semibold text-match">✓ აღწერა საბოლოოდ დახურულია</span>
      )}
      {open && stage.ends_count ? (
        <button type="button" onClick={() => setAsk(true)} className={btn}>
          🔒 დახურვა
        </button>
      ) : (
        (open || (canReopen && !archived)) && (
          <form action={setStocktakeStatus.bind(null, id, open ? 'closed' : 'open')}>
            <button type="submit" className={btn}>
              {open ? '🔒 დახურვა' : '↺ ხელახლა გახსნა'}
            </button>
          </form>
        )
      )}
      {stage.archive_alone && (
        <form action={setStocktakeArchived.bind(null, id, !archived)}>
          <button type="submit" className={btn}>
            {archived ? '↩ არქივიდან დაბრუნება' : '🗄 არქივში გადატანა'}
          </button>
        </form>
      )}
    </div>
  );
}
