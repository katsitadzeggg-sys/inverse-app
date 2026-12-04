'use client';

import { useMemo, useRef, useState } from 'react';
import { DEP, SEC, dirOf, type FloorBlock } from '@/lib/rack-layout';
import { saveLayout } from './actions';

export type EditRack = {
  k: string;
  /** Sections in the rack. */
  n: number;
  /** Centre of its first section, metres. */
  x: number;
  z: number;
  rot: 0 | 90 | 180 | 270;
  saved: boolean;
};

const SNAP = 0.25;
const snap = (v: number) => Math.round(v / SNAP) * SNAP;

/** The rectangle a rack covers on the floor, from above. */
function rectOf(r: EditRack) {
  const [ux, uz] = dirOf(r.rot);
  const len = r.n * SEC;
  const x0 = r.x - (ux * SEC) / 2;
  const z0 = r.z - (uz * SEC) / 2;
  const x1 = x0 + ux * len;
  const z1 = z0 + uz * len;
  if (ux !== 0) return { x: Math.min(x0, x1), y: r.z - DEP / 2, w: len, h: DEP };
  return { x: r.x - DEP / 2, y: Math.min(z0, z1), w: DEP, h: len };
}

/**
 * The warehouse from above: the floor in metres, each rack a block you drag
 * to where it stands and turn with ↻. A photo or drawing of the real plan can
 * be laid under it to trace (it stays on this computer, it is not saved).
 */
export default function LayoutEditor({
  siteId,
  racks: initial,
  room: initialRoom,
  hasSaved,
  blocks: initialBlocks = [],
}: {
  siteId: string;
  racks: EditRack[];
  room: { w: number; d: number };
  hasSaved: boolean;
  /** The warehouse's own drawing: numbered racks to drag letters onto, moved on site. */
  blocks?: FloorBlock[];
}) {
  const [racks, setRacks] = useState(initial);
  const [blocks, setBlocks] = useState(initialBlocks);
  // With a drawing, the letter racks start hidden: the drawing is placed first.
  const [showRacks, setShowRacks] = useState(initialBlocks.length === 0);
  const bdrag = useRef<{ no: number; dx: number; dz: number } | null>(null);
  const [room, setRoom] = useState(initialRoom);
  const [sel, setSel] = useState<string | null>(initial[0]?.k ?? null);
  const [under, setUnder] = useState<string | null>(null);
  const [fade, setFade] = useState(0.5);
  const [msg, setMsg] = useState<{ error?: string; notice?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ k: string; dx: number; dz: number } | null>(null);

  const cur = racks.find((r) => r.k === sel) ?? null;
  const set = (k: string, p: Partial<EditRack>) =>
    setRacks((rs) => rs.map((r) => (r.k === k ? { ...r, ...p } : r)));

  const toFloor = (ev: React.PointerEvent) => {
    const el = svg.current!;
    const pt = el.createSVGPoint();
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    const m = el.getScreenCTM();
    const p = m ? pt.matrixTransform(m.inverse()) : pt;
    return { x: p.x, z: p.y };
  };

  // Turn round the middle of the rack, so it stays where it is.
  const turn = (r: EditRack, by: number) => {
    const [ux, uz] = dirOf(r.rot);
    const half = ((r.n - 1) * SEC) / 2;
    const cx = r.x + ux * half;
    const cz = r.z + uz * half;
    const rot = ((((r.rot + by) % 360) + 360) % 360) as EditRack['rot'];
    const [vx, vz] = dirOf(rot);
    set(r.k, { rot, x: snap(cx - vx * half), z: snap(cz - vz * half) });
  };

  const grid = useMemo(() => {
    const lines: React.ReactNode[] = [];
    for (let x = 0; x <= room.w; x++)
      lines.push(
        <line
          key={`x${x}`}
          x1={x}
          y1={0}
          x2={x}
          y2={room.d}
          stroke={x % 5 ? '#e4e7ec' : '#c4cad3'}
          strokeWidth={0.03}
        />,
      );
    for (let z = 0; z <= room.d; z++)
      lines.push(
        <line
          key={`z${z}`}
          x1={0}
          y1={z}
          x2={room.w}
          y2={z}
          stroke={z % 5 ? '#e4e7ec' : '#c4cad3'}
          strokeWidth={0.03}
        />,
      );
    return lines;
  }, [room.w, room.d]);

  async function save(clear = false) {
    setBusy(true);
    setMsg(null);
    const res = await saveLayout(
      siteId,
      clear
        ? null
        : {
            w: room.w,
            d: room.d,
            racks: Object.fromEntries(racks.map((r) => [r.k, { x: r.x, z: r.z, rot: r.rot }])),
            blocks,
          },
    );
    setMsg(res);
    setBusy(false);
  }

  const btn =
    'rounded-control border border-rule-strong bg-white px-3 py-1.5 text-sm font-semibold hover:border-ink-faint disabled:opacity-50';

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_17rem]">
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-1">
            სიგრძე
            <input
              type="number"
              min={2}
              max={2000}
              value={room.w}
              onChange={(e) => setRoom({ ...room, w: Math.max(2, Number(e.target.value) || 2) })}
              className="w-20 rounded border border-rule-strong px-2 py-1"
            />
            მ
          </label>
          <label className="flex items-center gap-1">
            სიგანე
            <input
              type="number"
              min={2}
              max={2000}
              value={room.d}
              onChange={(e) => setRoom({ ...room, d: Math.max(2, Number(e.target.value) || 2) })}
              className="w-20 rounded border border-rule-strong px-2 py-1"
            />
            მ
          </label>
          {blocks.length > 0 && (
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={showRacks}
                onChange={(e) => setShowRacks(e.target.checked)}
              />
              ასოები (ნაშთის სტელაჟები)
            </label>
          )}
          <label className="cursor-pointer text-accent underline">
            🖼 ქვეშ გეგმის სურათი
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setUnder(URL.createObjectURL(f));
              }}
            />
          </label>
          {under && (
            <label className="flex items-center gap-1">
              გამჭვირვალობა
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={fade}
                onChange={(e) => setFade(Number(e.target.value))}
              />
            </label>
          )}
        </div>
        <div className="overflow-auto rounded-2xl border border-rule bg-white">
          <svg
            ref={svg}
            viewBox={`-1 -1 ${room.w + 2} ${room.d + 2}`}
            className="block w-full touch-none select-none"
            style={{ minWidth: 600, aspectRatio: `${room.w + 2} / ${room.d + 2}` }}
            onPointerMove={(e) => {
              const bd = bdrag.current;
              if (bd) {
                const p = toFloor(e);
                setBlocks((bs) =>
                  bs.map((b) =>
                    b.no === bd.no ? { ...b, x: snap(p.x - bd.dx), z: snap(p.z - bd.dz) } : b,
                  ),
                );
                return;
              }
              const d = drag.current;
              if (!d) return;
              const p = toFloor(e);
              set(d.k, { x: snap(p.x - d.dx), z: snap(p.z - d.dz) });
            }}
            onPointerUp={() => {
              drag.current = null;
              bdrag.current = null;
            }}
            onPointerLeave={() => {
              drag.current = null;
              bdrag.current = null;
            }}
          >
            {under && (
              <image
                href={under}
                x={0}
                y={0}
                width={room.w}
                height={room.d}
                preserveAspectRatio="none"
                opacity={fade}
              />
            )}
            {grid}
            <rect
              x={0}
              y={0}
              width={room.w}
              height={room.d}
              fill="none"
              stroke="#0b1220"
              strokeWidth={0.08}
            />
            {blocks.map((b) => (
              <g
                key={`b${b.no}`}
                onPointerDown={(e) => {
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                  const p = toFloor(e);
                  bdrag.current = { no: b.no, dx: p.x - b.x, dz: p.z - b.z };
                }}
                onDoubleClick={() =>
                  // Turned by 90°: width and depth swap round its middle.
                  setBlocks((bs) =>
                    bs.map((o) =>
                      o.no === b.no
                        ? {
                            ...o,
                            w: o.d,
                            d: o.w,
                            x: snap(o.x + (o.w - o.d) / 2),
                            z: snap(o.z + (o.d - o.w) / 2),
                          }
                        : o,
                    ),
                  )
                }
                style={{ cursor: 'move' }}
              >
                <rect
                  x={b.x}
                  y={b.z}
                  width={b.w}
                  height={b.d}
                  fill={
                    b.kind === 'pallet'
                      ? '#2e9e5b'
                      : b.kind === 'post'
                        ? '#222'
                        : b.kind === 'door'
                          ? '#e4572e'
                          : '#f2d300'
                  }
                  fillOpacity={b.kind === 'post' ? 0.9 : 0.35}
                  stroke="#555"
                  strokeWidth={0.05}
                  strokeDasharray={b.kind === 'post' ? undefined : '0.3 0.2'}
                />
                {b.kind !== 'post' && (
                  <text
                    x={b.x + b.w / 2}
                    y={b.z + b.d / 2}
                    fontSize={Math.min(1.6, Math.max(0.6, Math.min(b.w, b.d) * 0.9))}
                    fontWeight={700}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#555"
                    pointerEvents="none"
                  >
                    {b.kind === 'door' ? 'კარი' : b.no}
                  </text>
                )}
              </g>
            ))}
            {(showRacks ? racks : []).map((r) => {
              const b = rectOf(r);
              const on = r.k === sel;
              return (
                <g
                  key={r.k}
                  onPointerDown={(e) => {
                    (e.target as Element).setPointerCapture?.(e.pointerId);
                    const p = toFloor(e);
                    drag.current = { k: r.k, dx: p.x - r.x, dz: p.z - r.z };
                    setSel(r.k);
                  }}
                  style={{ cursor: 'move' }}
                >
                  <rect
                    x={b.x}
                    y={b.y}
                    width={b.w}
                    height={b.h}
                    fill={on ? '#F5A524' : '#2346B8'}
                    fillOpacity={on ? 0.9 : 0.75}
                    stroke="#0b1220"
                    strokeWidth={0.04}
                  />
                  <text
                    x={b.x + b.w / 2}
                    y={b.y + b.h / 2}
                    fontSize={Math.min(0.7, Math.max(0.35, Math.min(b.w, b.h) * 0.8))}
                    fontWeight={800}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={on ? '#0b1220' : '#fff'}
                    pointerEvents="none"
                  >
                    {r.k}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
        <p className="text-xs text-ink-faint">
          ბადის ერთი უჯრა 1 მ-ია. სტელაჟი გადაათრიეთ, ↻ აბრუნებს. ნომრიანი ფერადი ბლოკები თქვენი
          ნახაზიდანაა — ისიც გადაითრევა, ორჯერ დაწკაპებით ბრუნდება. ქვეშ დადებული სურათი მხოლოდ ამ
          ეკრანზე ჩანს და არ ინახება.
        </p>
      </div>

      <aside className="grid content-start gap-3 rounded-2xl border border-rule bg-paper p-3">
        {cur ? (
          <div className="grid gap-2 text-sm">
            <p className="font-semibold">
              სტელაჟი <b className="rounded bg-[#F5A524] px-1.5">{cur.k}</b> · {cur.n} სექცია (
              {cur.n * SEC} მ)
            </p>
            <div className="flex gap-2">
              <label className="flex items-center gap-1">
                X
                <input
                  type="number"
                  step={SNAP}
                  value={cur.x}
                  onChange={(e) => set(cur.k, { x: Number(e.target.value) || 0 })}
                  className="w-20 rounded border border-rule-strong px-2 py-1"
                />
              </label>
              <label className="flex items-center gap-1">
                Y
                <input
                  type="number"
                  step={SNAP}
                  value={cur.z}
                  onChange={(e) => set(cur.k, { z: Number(e.target.value) || 0 })}
                  className="w-20 rounded border border-rule-strong px-2 py-1"
                />
              </label>
            </div>
            <div className="flex gap-2">
              <button type="button" className={btn} onClick={() => turn(cur, 90)}>
                ↻ 90°
              </button>
              <button type="button" className={btn} onClick={() => turn(cur, 180)}>
                ⇄ ნომრები უკუღმა
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-ink-faint">აირჩიეთ სტელაჟი.</p>
        )}
        <ul className="grid max-h-80 gap-1 overflow-y-auto">
          {racks.map((r) => (
            <li key={r.k}>
              <button
                type="button"
                onClick={() => setSel(r.k)}
                className={`flex w-full items-center gap-2 rounded-control border px-2 py-1 text-left text-xs ${r.k === sel ? 'border-ink' : 'border-rule/70'}`}
              >
                <b className="min-w-8 rounded bg-[#F5A524] px-1 text-center">{r.k}</b>
                <span className="flex-1">{r.n} სექცია</span>
                {!r.saved && <span className="text-ink-faint">ავტ.</span>}
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          disabled={busy}
          onClick={() => save()}
          className="rounded-control bg-accent px-4 py-2 font-semibold text-white disabled:opacity-50"
        >
          {busy ? 'ვინახავ…' : '💾 გეგმის შენახვა'}
        </button>
        {hasSaved && (
          <button type="button" disabled={busy} onClick={() => save(true)} className={btn}>
            გეგმის მოხსნა (ავტომატური დალაგება)
          </button>
        )}
        {msg?.error && <p className="text-sm text-red-700">{msg.error}</p>}
        {msg?.notice && <p className="text-sm text-accent">{msg.notice}</p>}
      </aside>
    </div>
  );
}
