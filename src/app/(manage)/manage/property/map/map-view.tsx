'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';
import type { LayerGroup, Map as LMap } from 'leaflet';
import { categoryOf, lari } from '@/lib/property';

export type MapAsset = {
  id: string;
  inv_no: string;
  name: string;
  category: string;
  place: string | null;
  lat: number | null;
  lng: number | null;
  value: number | null;
  area: number | null;
  leased: boolean;
};

const COLORS = [
  '#1f7a4d',
  '#c2410c',
  '#1d4ed8',
  '#7e22ce',
  '#b45309',
  '#0e7490',
  '#be123c',
  '#4d7c0f',
];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Immovable assets as points by their GPS; the kinds on the right filter the map and add it up. */
export default function MapView({ assets }: { assets: MapAsset[] }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const [leasedOnly, setLeasedOnly] = useState(false);

  const kinds = useMemo(() => {
    const g = new Map<string, MapAsset[]>();
    for (const a of assets) g.set(a.category, [...(g.get(a.category) ?? []), a]);
    return [...g]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([key, list], i) => ({
        key,
        list,
        color: COLORS[i % COLORS.length],
      }));
  }, [assets]);
  const shown = useMemo(
    () => assets.filter((a) => !off.includes(a.category) && (!leasedOnly || a.leased)),
    [assets, off, leasedOnly],
  );
  const noPoint = assets.filter((a) => a.lat == null || a.lng == null).length;

  useEffect(() => {
    let gone = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (gone || !box.current) return;
      const first = !map.current;
      if (!map.current) {
        map.current = L.map(box.current).setView([41.7151, 44.8271], 12);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '© OpenStreetMap',
        }).addTo(map.current);
        layer.current = L.layerGroup().addTo(map.current);
      }
      layer.current!.clearLayers();
      const points: [number, number][] = [];
      for (const a of shown) {
        if (a.lat == null || a.lng == null) continue;
        points.push([a.lat, a.lng]);
        L.circleMarker([a.lat, a.lng], {
          radius: 9,
          color: '#fff',
          weight: 2,
          fillColor: kinds.find((k) => k.key === a.category)?.color ?? COLORS[0],
          fillOpacity: 1,
        })
          .bindPopup(
            `<b>${esc(a.name)}</b><br>${esc(a.inv_no)} · ${esc(categoryOf(a.category).label)}<br>${esc(a.place ?? '')}<br>${esc(lari(a.value))}${a.leased ? '<br>გაცემულია იჯარით' : ''}<br><a href="/manage/property/${a.id}">ბარათის გახსნა →</a>`,
          )
          .addTo(layer.current!);
      }
      if (first && points.length) map.current.fitBounds(points, { padding: [40, 40], maxZoom: 16 });
    })();
    return () => {
      gone = true;
    };
  }, [shown, kinds]);
  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );

  const sum = (l: MapAsset[], f: 'value' | 'area') => l.reduce((s, a) => s + (a[f] ?? 0), 0);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_21rem]">
      <div
        ref={box}
        className="isolate h-[60dvh] rounded-2xl border border-rule lg:h-[calc(100dvh-13rem)]"
      />
      <div className="grid content-start gap-3">
        <p className="font-semibold">ანალიზი სახეების მიხედვით</p>
        {kinds.map((k) => (
          <label
            key={k.key}
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-rule p-3 text-sm"
          >
            <input
              type="checkbox"
              checked={!off.includes(k.key)}
              onChange={() =>
                setOff((o) => (o.includes(k.key) ? o.filter((x) => x !== k.key) : [...o, k.key]))
              }
              className="mt-0.5"
            />
            <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: k.color }} />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{categoryOf(k.key).label}</span>
              <span className="tabular-nums text-ink-soft">
                {k.list.length} ობიექტი · {lari(sum(k.list, 'value'))}
                {sum(k.list, 'area') > 0 && ` · ${sum(k.list, 'area').toLocaleString('de-DE')} მ²`}
              </span>
            </span>
          </label>
        ))}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={leasedOnly}
            onChange={(e) => setLeasedOnly(e.target.checked)}
          />
          მხოლოდ იჯარით გაცემული
        </label>
        <p className="border-t border-rule pt-3 text-sm">
          ნაჩვენებია: <b className="tabular-nums">{shown.length}</b> ობიექტი,{' '}
          <b className="tabular-nums">{lari(sum(shown, 'value'))}</b>
        </p>
        {noPoint > 0 && (
          <p className="text-sm text-mismatch">
            {noPoint} ობიექტს GPS წერტილი აკლია: დაამატე ბარათიდან.
          </p>
        )}
        {!assets.length && <p className="text-sm text-ink-faint">უძრავი აქტივი ჯერ არ არის.</p>}
      </div>
    </div>
  );
}
