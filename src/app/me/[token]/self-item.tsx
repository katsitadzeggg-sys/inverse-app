'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { answerSelfCheck } from './actions';

type Item = {
  id: string;
  invNo: string;
  name: string;
  room: string | null;
  detail: string;
  answer: 'here' | 'not_here' | null;
  note: string | null;
  hasPhoto: boolean;
};

/** A phone photo made small (≤ 1000 px, JPEG) so it fits the answer. */
async function shrink(file: File): Promise<string | null> {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return null;
  for (const [max, q] of [
    [1000, 0.7],
    [700, 0.6],
  ] as const) {
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', q);
    if (url.length < 390000) return url;
  }
  return null;
}

export default function SelfItem({ token, item }: { token: string; item: Item }) {
  const [answer, setAnswer] = useState(item.answer);
  const [note, setNote] = useState(item.note ?? '');
  const [photo, setPhoto] = useState<string | null>(null);
  const [hasPhoto, setHasPhoto] = useState(item.hasPhoto);
  const [askNote, setAskNote] = useState(false);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const router = useRouter();

  const send = (a: 'here' | 'not_here', p: string | null = photo) => {
    setError('');
    start(async () => {
      const res = await answerSelfCheck(token, item.id, a, note, p);
      if (!res.ok) setError('ვერ შეინახა — სცადეთ ხელახლა');
      else {
        setAnswer(a);
        if (p) setHasPhoto(true);
        setPhoto(null);
        setAskNote(false);
        setSaved(true);
        setTimeout(() => setSaved(false), 4000);
        router.refresh();
      }
    });
  };

  const tone =
    answer === 'here'
      ? 'border-match bg-[#f0faf4]'
      : answer === 'not_here'
        ? 'border-mismatch bg-[#fdf2f2]'
        : 'border-rule bg-white';

  return (
    <li className={`grid gap-2 rounded-xl border p-3 ${tone}`}>
      <div>
        <p className="font-medium">{item.name}</p>
        <p className="text-sm text-ink-faint">
          № {item.invNo}
          {item.room && ` · ${item.room}`}
          {item.detail && ` · ${item.detail}`}
        </p>
        {answer && (
          <p
            className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-sm font-semibold text-white ${answer === 'here' ? 'bg-match' : 'bg-mismatch'}`}
          >
            {answer === 'here' ? '✓ ჩემთანაა' : '✗ ჩემთან არ არის'}
            {hasPhoto && ' · 📷'}
          </p>
        )}
      </div>
      {askNote && (
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="სად შეიძლება იყოს? (არასავალდებულო)"
          rows={2}
          className="rounded-control border border-rule-strong px-3 py-2 text-base"
        />
      )}
      {error && <p className="text-sm text-mismatch">{error}</p>}
      {pending && (
        <p className="rounded-md bg-paper-sunk px-3 py-2 text-base font-medium">
          ⏳ ინახება… {photo && 'ფოტო იგზავნება, დაელოდეთ'}
        </p>
      )}
      {saved && !pending && (
        <p className="rounded-md bg-match px-3 py-2 text-base font-semibold text-white">
          ✓ შენახულია — {answer === 'here' ? 'ჩემთანაა' : 'ჩემთან არ არის'}
          {hasPhoto && ' · ფოტოთი'}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => send('here')}
          className="rounded-control bg-match px-4 py-2 text-base font-semibold text-white disabled:opacity-50"
        >
          ✓ ჩემთანაა
        </button>
        <label
          className={`cursor-pointer rounded-control ${pending ? 'pointer-events-none opacity-50' : ''} border border-rule-strong bg-white px-4 py-2 text-base`}
        >
          📷 ფოტო (გადაღება ან გალერეა)
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const p = await shrink(f);
              if (!p) return setError('ფოტო ვერ წაიკითხა');
              setPhoto(p);
              send('here', p);
            }}
          />
        </label>
        <button
          type="button"
          disabled={pending}
          onClick={() => (askNote ? send('not_here') : setAskNote(true))}
          className="rounded-control border border-mismatch px-4 py-2 text-base text-mismatch disabled:opacity-50"
        >
          {askNote ? 'შენახვა: არ არის' : '✗ არ არის'}
        </button>
      </div>
    </li>
  );
}
