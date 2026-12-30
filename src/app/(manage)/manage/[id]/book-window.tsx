'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import BookImport from '@/app/(count)/count/[id]/book/book-import';
import BookVersions from '@/app/(count)/count/[id]/book/book-versions';
import type { BookVersion } from '@/lib/book-versions';
import { bookWindowVersions } from './book-window-actions';
import ListWindow from './list-window';
import { tile, TileFace } from './tile';

/**
 * "ნაშთი" opens a window, not a page: the template, the upload and every book
 * loaded so far (Giorgi, 30.12). The page stays for photos and shelves.
 */
export default function BookWindow({
  id,
  open,
  place,
}: {
  id: string;
  /** The stocktake is open: only then its book may change. */
  open: boolean;
  place: string;
}) {
  const [shown, setShown] = useState(false);
  const [versions, setVersions] = useState<BookVersion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try {
      setVersions(await bookWindowVersions(id));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [id]);
  const show = () => {
    setShown(true);
    void load();
  };
  const step = 'grid content-start gap-3 rounded-2xl border border-rule/70 bg-paper-sunk/60 p-4';

  return (
    <>
      <button type="button" onClick={show} className={tile}>
        <TileFace sign="📄">
          ნაშთის
          <br />
          ატვირთვა
        </TileFace>
      </button>
      {shown && (
        <ListWindow
          title="📄 ნაშთის ატვირთვა"
          sub={place}
          color="#1f7a4d"
          onClose={() => setShown(false)}
        >
          <div className="grid gap-3 lg:grid-cols-3">
            <section className={step}>
              <h3 className="text-base font-semibold">1. შაბლონი</h3>
              <a
                href="/templates/nashti-shabloni.xlsx"
                download
                className="flex items-center justify-center rounded-xl border border-rule-strong bg-paper px-4 py-3 text-base font-semibold hover:border-[#1f7a4d]"
              >
                ⬇ შაბლონის გადმოწერა
              </a>
            </section>
            {open ? (
              <BookImport
                stocktakeId={id}
                cardClass={`${step} lg:col-span-2`}
                place={place}
                replace={!!versions?.some((v) => v.status === 'active')}
                template={false}
                onDone={load}
              >
                <h3 className="text-base font-semibold">2. ნაშთის შეტვირთვა</h3>
              </BookImport>
            ) : (
              <section className={`${step} lg:col-span-2`}>
                <h3 className="text-base font-semibold">2. ნაშთის შეტვირთვა</h3>
                <p className="text-sm text-ink-soft">
                  აღწერა დახურულია, ამიტომ ახალი ნაშთი აღარ შეიტვირთება.
                </p>
              </section>
            )}
          </div>
          {failed ? (
            <p className="text-sm text-mismatch">
              სია ვერ ჩაიტვირთა.{' '}
              <button type="button" onClick={load} className="underline">
                თავიდან
              </button>
            </p>
          ) : !versions ? (
            <p className="px-1 py-4 text-sm text-ink-soft">სია იტვირთება…</p>
          ) : versions.length ? (
            <BookVersions
              stocktakeId={id}
              versions={versions}
              open={open}
              title="3. შეტვირთული ნაშთები"
              onChange={load}
            />
          ) : (
            <section className={step}>
              <h3 className="text-base font-semibold">3. შეტვირთული ნაშთები</h3>
              <p className="text-sm text-ink-soft">ნაშთი ჯერ არ შეტვირთულა.</p>
            </section>
          )}
          <Link
            href={`/count/${id}/book`}
            prefetch={false}
            className="justify-self-start px-1 text-sm text-ink-soft underline decoration-dotted"
          >
            პროდუქტების ფოტოები და ნაშთის სია თაროებით →
          </Link>
        </ListWindow>
      )}
    </>
  );
}
