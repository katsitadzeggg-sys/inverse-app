'use client';

import { useActionState, useEffect, useState } from 'react';
import { currentPosition } from '@/lib/geo';
import { Alert } from '@/components/ui';
import LocationStatus from '@/components/location-status';
import ComboInput from '@/components/combo-input';
import { openZone, type FormState } from '../actions';

const EMPTY: FormState = {};

/**
 * Fixed assets: start a room by typing its name — "302", "A-302", "პირველი
 * მარჯვენა". No QR needed. A room the system does not know yet is added on
 * the spot. Rooms from the register are offered as one-tap choices.
 */
export default function RoomOpener({
  stocktakeId,
  suggestions,
  close,
}: {
  stocktakeId: string;
  suggestions: string[];
  /** On a room page: this room is closed when the next one opens. */
  close?: string;
}) {
  const [state, action, pending] = useActionState(openZone.bind(null, stocktakeId), EMPTY);
  const [room, setRoom] = useState('');
  const [pos, setPos] = useState<{ lat: number; lng: number; accuracy: number } | null | undefined>(
    undefined,
  );
  useEffect(() => {
    currentPosition().then(setPos);
  }, []);

  return (
    <form action={action} className="grid gap-3 rounded-control border border-rule/70 p-4">
      <input type="hidden" name="create" value="1" />
      {close && <input type="hidden" name="close" value={close} />}
      <input type="hidden" name="name" value={room.trim()} />
      {pos && (
        <>
          <input type="hidden" name="lat" value={pos.lat} />
          <input type="hidden" name="lng" value={pos.lng} />
          <input type="hidden" name="acc" value={Math.round(pos.accuracy)} />
        </>
      )}
      <input type="hidden" name="code" value={room.trim()} />
      {/* Type a room: the register's rooms drop down and narrow as you type. */}
      <ComboInput
        value={room}
        onChange={setRoom}
        options={suggestions}
        placeholder={close ? 'შემდეგი ოთახი' : 'ოთახი: 302, A-302, პირველი მარჯვენა'}
        className="w-full rounded-control border-2 border-white bg-white px-4 py-4 text-xl text-black caret-black placeholder:text-gray-400 focus:outline-none focus:ring-4 focus:ring-match/40"
      />
      {/* The whole list stays folded: one tap opens it when needed. */}
      {suggestions.length > 0 && (
        <details className="rounded-control border border-rule/70">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm text-ink-soft [&::-webkit-details-marker]:hidden">
            ▾ რეესტრის ოთახები ({suggestions.length})
          </summary>
          <ul className="grid max-h-72 overflow-y-auto border-t border-rule/70">
            {suggestions.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onClick={(e) => {
                    setRoom(s);
                    e.currentTarget.closest('details')?.removeAttribute('open');
                  }}
                  className={`w-full px-4 py-3 text-left text-base ${room === s ? 'bg-ink text-paper' : ''}`}
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <button
        type="submit"
        disabled={pending || !room.trim()}
        className="rounded-control bg-match px-4 py-4 text-xl font-semibold text-white disabled:opacity-50"
      >
        {pending ? '…' : close ? '▶ შემდეგი ოთახი' : '▶ აღწერის დაწყება'}
      </button>
      {/* Only a problem is worth a line: location switched off. */}
      {pos === null && (
        <LocationStatus pos={pos} onRetry={async () => setPos(await currentPosition(8000))} />
      )}
      {state.error && <Alert>{state.error}</Alert>}
    </form>
  );
}
