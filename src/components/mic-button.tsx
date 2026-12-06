'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * 🎤 Speech to text in Georgian with the phone's or browser's own
 * recognition (Web Speech API: Chrome, Edge, Safari). Nothing is recorded on
 * our side. Hidden where the browser has no recognition.
 */
type Rec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
};

export default function MicButton({
  onText,
  lang = 'ka-GE',
  className = '',
}: {
  /** Called with the recognised phrase. */
  onText: (text: string) => void;
  lang?: string;
  className?: string;
}) {
  const [supported, setSupported] = useState(false);
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Rec | null>(null);

  useEffect(() => {
    const w = window as unknown as {
      SpeechRecognition?: new () => Rec;
      webkitSpeechRecognition?: new () => Rec;
    };
    // Read once after the page is on screen (the server render has no window).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(!!(w.SpeechRecognition ?? w.webkitSpeechRecognition));
    return () => rec.current?.stop();
  }, []);

  if (!supported) return null;

  function toggle() {
    if (on) {
      rec.current?.stop();
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => Rec;
      webkitSpeechRecognition?: new () => Rec;
    };
    const R = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!R) return;
    const r = new R();
    r.lang = lang;
    r.interimResults = false;
    r.continuous = false;
    r.onresult = (e) => {
      const text = Array.from(e.results)
        .map((x) => x[0]?.transcript ?? '')
        .join(' ')
        .trim();
      if (text) onText(text);
    };
    r.onerror = (e) =>
      setError(e.error === 'not-allowed' ? 'მიკროფონზე წვდომა არ არის ნებადართული.' : null);
    r.onend = () => setOn(false);
    rec.current = r;
    setError(null);
    setOn(true);
    r.start();
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={error ?? (on ? 'გაჩერება' : 'ხმით (ქართულად)')}
      aria-label={on ? 'ხმის ჩაწერის გაჩერება' : 'ხმით შეყვანა'}
      className={`rounded-full border px-3 py-2.5 text-sm ${on ? 'animate-pulse border-[#d64545] bg-[#fde8e8] text-[#b42318]' : 'border-rule-strong'} ${className}`}
    >
      {on ? '⏺' : '🎤'}
    </button>
  );
}
