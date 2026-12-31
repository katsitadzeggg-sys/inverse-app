'use client';

import { useState } from 'react';
import { setStocktakeArchived, setStocktakeStatus } from '@/app/(count)/count/actions';
import Link from 'next/link';
import { stageName, type FamilyRow, type StageState } from '@/lib/stage';
import { tile as tileKey, TileFace } from './tile';

const btn =
  'inline-flex items-center justify-center rounded-full border border-rule-strong bg-paper px-4 py-2 text-sm font-medium text-ink';

/** Close / open again, and the archive: only what this stage still allows (0113). */
export default function CloseButtons({
  id,
  open,
  archived,
  stage,
  first = null,
  boxed = false,
  square = false,
  tile = false,
}: {
  id: string;
  open: boolean;
  archived: boolean;
  stage: StageState;
  /** An earlier stage still open: that one is closed first (Giorgi, 31.12). */
  first?: FamilyRow | null;
  /** Among other buttons in a narrow box: the question opens over the page. */
  boxed?: boolean;
  /** A tall square beside two rows of buttons: the sign above, the word below. */
  square?: boolean;
  /** In the count's row of tiles: a switch, open or closed (Giorgi, 30.12). */
  tile?: boolean;
}) {
  const [ask, setAsk] = useState(false);
  const key = tile
    ? tileKey
    : square
      ? 'inline-flex h-[5.5rem] min-w-[5.5rem] flex-col items-center justify-center gap-1 rounded-full border border-rule-strong bg-paper px-3 text-center text-sm font-medium leading-tight text-ink'
      : btn;
  const face = (sign: string, word: string) =>
    square ? (
      <>
        <span className="text-2xl leading-none">{sign}</span>
        <span className="max-w-[6rem]">{word}</span>
      </>
    ) : (
      `${sign} ${word}`
    );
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
  // The switch shows how it stands; a press turns it over.
  const turn = (
    <>
      <span
        className={`relative inline-block h-6 w-11 rounded-full transition ${open ? 'bg-[#16a34a]' : 'bg-[#c05621]'}`}
      >
        <span
          className={`absolute top-0.5 grid h-5 w-5 place-items-center rounded-full bg-white text-[10px] leading-none shadow ${open ? 'left-[22px]' : 'left-0.5'}`}
        >
          {open ? '' : '🔒'}
        </span>
      </span>
      <span className={open ? 'text-[#15803d]' : 'text-[#9c4221]'}>
        {open ? 'ღიაა' : 'დახურულია'}
      </span>
      <span className="font-medium text-ink-soft">{open ? 'დახურვა' : 'ხელახლა გახსნა'}</span>
    </>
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
        <span className="text-sm font-semibold text-match max-lg:col-span-2">
          ✓ აღწერა საბოლოოდ დახურულია
        </span>
      )}
      {open && first ? (
        <Link
          href={`/manage/${first.id}`}
          className={boxed ? key : btn}
          title={`${first.number} ჯერ ღიაა`}
        >
          {tile ? (
            <TileFace sign="🔒">
              ჯერ დახურეთ:
              <br />
              {stageName(first)}
            </TileFace>
          ) : (
            face('🔒', square ? `ჯერ: ${stageName(first)}` : `ჯერ დახურეთ: ${stageName(first)} →`)
          )}
        </Link>
      ) : open && stage.ends_count ? (
        <button type="button" onClick={() => setAsk(true)} className={key}>
          {tile ? turn : face('🔒', 'დახურვა')}
        </button>
      ) : (
        (open || (canReopen && !archived)) && (
          <form action={setStocktakeStatus.bind(null, id, open ? 'closed' : 'open')}>
            <button type="submit" className={key}>
              {tile ? turn : open ? face('🔒', 'დახურვა') : face('↺', 'ხელახლა გახსნა')}
            </button>
          </form>
        )
      )}
      {stage.archive_alone && (
        <form action={setStocktakeArchived.bind(null, id, !archived)}>
          <button type="submit" className={key}>
            {tile ? (
              <TileFace sign={archived ? '↩' : '🗄'}>
                {archived ? 'არქივიდან' : 'არქივში'}
                <br />
                {archived ? 'დაბრუნება' : 'გადატანა'}
              </TileFace>
            ) : archived ? (
              face('↩', 'არქივიდან დაბრუნება')
            ) : (
              face('🗄', 'არქივში გადატანა')
            )}
          </button>
        </form>
      )}
    </div>
  );
}
