'use client';

import { useRef, useState, useTransition } from 'react';
import { signAct, type SignRole } from './sign-actions';

/** Finger / mouse signature on a small canvas, with a typed full name. */
export default function SignPad({
  stocktakeId,
  role,
  label,
  name: known = '',
}: {
  stocktakeId: string;
  role: SignRole;
  label: string;
  /** Written for the act already. */
  name?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [drawn, setDrawn] = useState(false);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(known);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvas.current!;
    const r = c.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * c.width) / r.width,
      ((e.clientY - r.top) * c.height) / r.height,
    ];
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvas.current!.getContext('2d')!;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1a202c';
    const [x, y] = point(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    drawing.current = true;
    canvas.current!.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = canvas.current!.getContext('2d')!;
    const [x, y] = point(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    setDrawn(true);
  };
  const clear = () => {
    const c = canvas.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    setDrawn(false);
  };
  const save = () => {
    setError('');
    start(async () => {
      const res = await signAct(stocktakeId, role, name, canvas.current!.toDataURL('image/png'));
      if (res.error) setError(res.error);
      else setOpen(false);
    });
  };

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-control border border-rule-strong bg-white px-4 py-2 text-base font-medium print:hidden"
      >
        ✍ {label} — ხელის მოწერა
      </button>
    );

  return (
    <div className="grid gap-2 rounded-md border border-[#c5ccd6] bg-white p-3 print:hidden">
      <p className="font-semibold">{label}</p>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="სახელი, გვარი"
        className="rounded-control border border-rule-strong px-3 py-2 text-base"
      />
      <canvas
        ref={canvas}
        width={600}
        height={200}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => (drawing.current = false)}
        onPointerCancel={() => (drawing.current = false)}
        className="h-40 w-full touch-none rounded-[4px] border border-dashed border-[#9aa5b4] bg-[#fafbfc]"
      />
      <p className="text-sm text-[#4a5568]">მოაწერეთ თითით ან მაუსით ჩარჩოში.</p>
      {error && <p className="text-sm text-mismatch">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!drawn || name.trim().length < 3 || pending}
          onClick={save}
          className="rounded-control bg-match px-4 py-2 text-base font-semibold text-white disabled:opacity-50"
        >
          {pending ? 'ინახება…' : 'შენახვა'}
        </button>
        <button
          type="button"
          onClick={clear}
          className="rounded-control border border-rule-strong px-4 py-2 text-base"
        >
          გასუფთავება
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-control px-4 py-2 text-base text-[#4a5568]"
        >
          გაუქმება
        </button>
      </div>
    </div>
  );
}
