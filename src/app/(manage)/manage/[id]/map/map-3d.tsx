'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AISLE, DEP, SEC, dirOf, placeShelves, type SiteLayout } from '@/lib/rack-layout';

export type Tile = {
  id: string;
  code: string;
  state: 'idle' | 'counting' | 'ok' | 'diff';
  who?: string;
  href?: string;
  /** Overrides the state colour (e.g. how full a shelf is). */
  color?: string;
  /** Overrides the state text on hover. */
  note?: string;
};

/** Counted and right — green; a difference — red; still to count — yellow. */
const COLOR: Record<Tile['state'], string> = {
  ok: '#2fbf71',
  diff: '#e5484d',
  counting: '#f5b324',
  idle: '#f7d774',
};
const STATE: Record<Tile['state'], string> = {
  ok: 'დათვლილია, სწორია',
  diff: 'სხვაობაა',
  counting: 'ითვლება',
  idle: 'დასათვლელი',
};

// Four levels of shelving.
const LV = 4;
const LSTEP = 0.62;
const colorOf = (t: Tile) => t.color ?? COLOR[t.state];
const noteOf = (t: Tile) => t.note ?? STATE[t.state];

type Sec = {
  tile: Tile;
  label: string;
  x: number;
  z: number;
  rack: string;
  rot: number;
  /** In a bay of levels: 1 = bottom. */
  level?: number;
};
type Rack = { k: string; secs: Sec[]; ok: number; diff: number; todo: number };

/** Racks where the warehouse's plan puts them, or laid out by themselves. */
function layout(tiles: Tile[], plan: SiteLayout | null) {
  const { placed, racks: keys, W, D } = placeShelves(tiles, plan);
  const secs: Sec[] = placed.map((p) => ({
    tile: p.item,
    label: p.label,
    x: p.x,
    z: p.z,
    rack: p.rack,
    rot: p.rot,
    level: p.level,
  }));
  const racks: Rack[] = keys.map((k) => {
    const list = secs.filter((s) => s.rack === k);
    return {
      k,
      secs: list,
      ok: list.filter((s) => s.tile.state === 'ok').length,
      diff: list.filter((s) => s.tile.state === 'diff').length,
      todo: list.filter((s) => s.tile.state === 'idle' || s.tile.state === 'counting').length,
    };
  });
  return { secs, racks, W, D, planned: new Set(Object.keys(plan?.racks ?? {})) };
}

/**
 * The warehouse in 3D, drawn like the demo on inverse.ge: blue uprights,
 * orange beams, wooden shelves and cartons — the cartons in the shelf's state
 * colour. Rack letters always show; section numbers appear as you come close.
 * Beside it, the racks with their counts: a click flies there. Drag to turn,
 * scroll or pinch to zoom, tap a section to open it. A search lights its
 * shelves (the rest fade) and flies to `target`.
 */
export default function Map3D({
  rows,
  lit = [],
  target = null,
  plan: sitePlan = null,
  legend = null,
}: {
  rows: { row: string; tiles: Tile[] }[];
  lit?: string[];
  target?: string | null;
  /** The warehouse's own plan of where its racks stand, if drawn. */
  plan?: SiteLayout | null;
  /** Own colour key instead of the count states (e.g. how full shelves are). */
  legend?: { color: string; label: string }[] | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const api = useRef<{
    focus: (lit: Set<string>, target: string | null) => void;
    view: (v: 'iso' | 'top') => void;
    rack: (k: string) => void;
  } | null>(null);
  const litKey = lit.join(',');
  const router = useRouter();
  const [hover, setHover] = useState<string | null>(null);
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  // Rebuild only when the shelves or their states change.
  const data = JSON.stringify(rows.flatMap((r) => r.tiles));
  const planKey = JSON.stringify(sitePlan);
  const plan = useMemo(
    () => layout(JSON.parse(data) as Tile[], JSON.parse(planKey) as SiteLayout | null),
    [data, planKey],
  );
  const latest = useRef({ litKey, target });
  useEffect(() => {
    latest.current = { litKey, target };
    api.current?.focus(new Set(litKey ? litKey.split(',') : []), target);
  }, [litKey, target]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !plan.secs.length) return;
    const { secs, W, D, planned } = plan;
    // A bay of levels may be taller than the usual four.
    const lv = Math.max(LV, ...secs.map((s) => s.level ?? 0));
    const UH = 0.15 + lv * LSTEP;
    /** Height and centre of what a section's box covers: its level, or the whole rack. */
    const boxOf = (s: Sec): [number, number] =>
      s.level ? [LSTEP, 0.1 + (s.level - 1) * LSTEP + LSTEP / 2] : [UH + 0.1, (UH + 0.1) / 2];
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const THREE = await import('three');
      const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
      if (disposed) return;

      const w = el.clientWidth;
      const h = el.clientHeight;
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(w, h);
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 2000);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8a96a8, 2.4));
      const sun = new THREE.DirectionalLight(0xffffff, 1.2);
      sun.position.set(10, 30, 15);
      scene.add(sun);

      // Floor with a faint 1 m grid and an edge.
      const PAD = 2;
      const FW = W + PAD * 2;
      const FD = D + PAD * 2;
      const cx = W / 2;
      const cz = D / 2;
      const grid = document.createElement('canvas');
      grid.width = grid.height = 64;
      const g = grid.getContext('2d')!;
      g.fillStyle = '#dfe5ec';
      g.fillRect(0, 0, 64, 64);
      g.fillStyle = 'rgba(255,255,255,0.8)';
      g.fillRect(63, 0, 1, 64);
      g.fillRect(0, 63, 64, 1);
      const gridTex = new THREE.CanvasTexture(grid);
      gridTex.wrapS = gridTex.wrapT = THREE.RepeatWrapping;
      gridTex.repeat.set(FW, FD);
      gridTex.colorSpace = THREE.SRGBColorSpace;
      const edge = new THREE.Mesh(
        new THREE.PlaneGeometry(FW + 0.3, FD + 0.3),
        new THREE.MeshBasicMaterial({ color: 0x9aa6b6 }),
      );
      edge.rotation.x = -Math.PI / 2;
      edge.position.set(cx, -0.02, cz);
      scene.add(edge);
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(FW, FD),
        new THREE.MeshLambertMaterial({ map: gridTex }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(cx, 0, cz);
      scene.add(floor);

      // Every box is baked into one mesh per colour (one draw call each).
      const bakeList = new Map<string, number[][]>();
      const bake = (
        col: string,
        bw: number,
        bh: number,
        bd: number,
        x: number,
        y: number,
        z: number,
      ) => bakeList.set(col, [...(bakeList.get(col) ?? []), [bw, bh, bd, x, y, z]]);
      let seed = 11;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      // A box given along the rack (lx, bw) and across it (lz, bd), turned
      // with the rack.
      const put = (
        s: Sec,
        col: string,
        bw: number,
        bh: number,
        bd: number,
        lx: number,
        y: number,
        lz: number,
      ) => {
        const [ux, uz] = dirOf(s.rot);
        const x = s.x + lx * ux - lz * uz;
        const z = s.z + lx * uz + lz * ux;
        if (ux !== 0) bake(col, bw, bh, bd, x, y, z);
        else bake(col, bd, bh, bw, x, y, z);
      };
      // A bay of levels is drawn once, each level in its own shelf's colour
      // (a level nobody has a code for stays empty).
      const drawn = new Map<string, { s: Sec; byLevel: Map<number, Sec> }>();
      secs.forEach((s, i) => {
        const key = s.level ? `${s.rack}|${s.x}|${s.z}` : `#${i}`;
        const d = drawn.get(key) ?? { s, byLevel: new Map<number, Sec>() };
        if (s.level) d.byLevel.set(s.level, s);
        drawn.set(key, d);
      });
      const shades = (col: string) => {
        const base = new THREE.Color(col);
        return [0, 0.07, -0.08].map((d) => '#' + base.clone().offsetHSL(0, 0, d).getHexString());
      };
      for (const { s, byLevel } of drawn.values()) {
        for (const [a, b] of [
          [-1, -1],
          [-1, 1],
          [1, -1],
          [1, 1],
        ])
          put(s, '#2346B8', 0.06, UH, 0.06, a * (SEC / 2 - 0.03), UH / 2, b * (DEP / 2 - 0.03));
        const own = shades(colorOf(s.tile));
        const levels = byLevel.size ? lv : LV;
        for (let l = 0; l < levels; l++) {
          const y = 0.1 + l * LSTEP;
          const at = byLevel.size ? byLevel.get(l + 1) : s;
          const cols = byLevel.size ? (at ? shades(colorOf(at.tile)) : null) : own;
          put(s, '#D8C29A', SEC - 0.06, 0.03, DEP - 0.04, 0, y, 0);
          put(s, '#F26A1B', SEC - 0.06, 0.06, 0.04, 0, y - 0.02, DEP / 2 - 0.02);
          put(s, '#F26A1B', SEC - 0.06, 0.06, 0.04, 0, y - 0.02, -DEP / 2 + 0.02);
          if (!cols) continue;
          let x = -SEC / 2 + 0.05;
          const end = SEC / 2 - 0.05 - rnd() * 0.25;
          while (x < end) {
            const bw = 0.08 + rnd() * 0.14;
            if (x + bw > SEC / 2 - 0.04) break;
            const bh = 0.14 + rnd() * 0.24;
            put(
              s,
              cols[Math.floor(rnd() * 3)],
              bw - 0.015,
              bh,
              DEP - 0.14 - rnd() * 0.1,
              x + bw / 2,
              y + 0.015 + bh / 2,
              0,
            );
            x += bw;
          }
        }
      }
      const unit = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
      const P = unit.attributes.position.array as Float32Array;
      const N = unit.attributes.normal.array as Float32Array;
      const baked: InstanceType<typeof THREE.MeshLambertMaterial>[] = [];
      for (const [col, list] of bakeList) {
        const n = P.length;
        const pos = new Float32Array(n * list.length);
        const nor = new Float32Array(n * list.length);
        list.forEach(([bw, bh, bd, x, y, z], i) => {
          for (let j = 0; j < n; j += 3) {
            pos[i * n + j] = x + P[j] * bw;
            pos[i * n + j + 1] = y + P[j + 1] * bh;
            pos[i * n + j + 2] = z + P[j + 2] * bd;
            nor[i * n + j] = N[j];
            nor[i * n + j + 1] = N[j + 1];
            nor[i * n + j + 2] = N[j + 2];
          }
        });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        const mat = new THREE.MeshLambertMaterial({ color: col, transparent: true });
        baked.push(mat);
        scene.add(new THREE.Mesh(geo, mat));
      }

      // Tags: rounded, bold, always facing the viewer.
      const texCache = new Map<string, InstanceType<typeof THREE.CanvasTexture>>();
      const tagTex = (text: string, bg: string, fg: string) => {
        const key = `${text}|${bg}|${fg}`;
        let t = texCache.get(key);
        if (t) return t;
        const c = document.createElement('canvas');
        const x = c.getContext('2d')!;
        const font = '800 56px system-ui, -apple-system, "Segoe UI", sans-serif';
        x.font = font;
        c.width = Math.ceil(x.measureText(text).width) + 40;
        c.height = 84;
        x.font = font;
        x.fillStyle = bg;
        x.beginPath();
        x.roundRect(0, 0, c.width, c.height, 16);
        x.fill();
        x.fillStyle = fg;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(text, c.width / 2, c.height / 2 + 3);
        t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        texCache.set(key, t);
        return t;
      };
      type Spr = InstanceType<typeof THREE.Sprite>;
      const sprite = (text: string, bg: string, fg: string, size: number) => {
        const map = tagTex(text, bg, fg);
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false }));
        const img = map.image as HTMLCanvasElement;
        s.scale.set((img.width / img.height) * size, size, 1);
        s.renderOrder = 10;
        return s;
      };
      // Rack letters (orange, as on the site) at the start of each rack line.
      // A rack placed on the plan is named before its first section. Laid out
      // by themselves, back-to-back racks: the front one at its left end, the
      // back one at its right end, so the two letters never sit on each other.
      const ends = new Map<string, { rack: string; z: number; min: number; max: number }>();
      const named = new Set<string>();
      for (const s of secs) {
        if (planned.has(s.rack)) {
          if (named.has(s.rack)) continue;
          named.add(s.rack);
          const [ux, uz] = dirOf(s.rot);
          const t = sprite(s.rack, '#F5A524', '#0b1220', 0.6);
          t.position.set(s.x - ux * 0.9, UH + 0.5, s.z - uz * 0.9);
          scene.add(t);
          continue;
        }
        const key = `${s.rack}|${s.z}`;
        const e = ends.get(key) ?? { rack: s.rack, z: s.z, min: s.x, max: s.x };
        e.min = Math.min(e.min, s.x);
        e.max = Math.max(e.max, s.x);
        ends.set(key, e);
      }
      for (const e of ends.values()) {
        const back = Math.round(((e.z - DEP / 2) % (2 * DEP + AISLE)) / DEP) === 1;
        const t = sprite(e.rack, '#F5A524', '#0b1220', 0.6);
        t.position.set(back ? e.max + 0.9 : e.min - 0.9, UH + 0.5, e.z);
        scene.add(t);
      }
      // Section numbers: a pool reused for the sections nearest the camera.
      const pool: Spr[] = Array.from({ length: 90 }, () => {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false }));
        s.renderOrder = 10;
        s.visible = false;
        scene.add(s);
        return s;
      });
      const relabel = () => {
        const c = camera.position;
        const dist = c.distanceTo(controls.target);
        if (dist > 26) {
          for (const p of pool) p.visible = false;
          return;
        }
        const near = secs
          .map((s) => [s, (s.x - c.x) ** 2 + (s.z - c.z) ** 2] as const)
          .filter(([, d]) => d < 900)
          .sort((a, b) => a[1] - b[1])
          .slice(0, pool.length);
        pool.forEach((p, i) => {
          const e = near[i];
          if (!e) {
            p.visible = false;
            return;
          }
          const s = e[0];
          const map = tagTex(s.label, '#0b1220', '#ffffff');
          if (p.material.map !== map) {
            p.material.map = map;
            p.material.needsUpdate = true;
            const img = map.image as HTMLCanvasElement;
            p.scale.set((img.width / img.height) * 0.3, 0.3, 1);
          }
          p.position.set(s.x, s.level ? boxOf(s)[1] + 0.1 : UH + 0.25, s.z);
          p.visible = true;
        });
      };

      // Invisible boxes to hit; a glow box for hover and search.
      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      const cube = new THREE.BoxGeometry(1, 1, 1);
      const hits = secs.map((s) => {
        const m = new THREE.Mesh(cube, hitMat);
        const along = dirOf(s.rot)[0] !== 0;
        const [bh, by] = boxOf(s);
        m.scale.set(along ? SEC : DEP + 0.08, bh, along ? DEP + 0.08 : SEC);
        m.position.set(s.x, by, s.z);
        m.userData.s = s;
        scene.add(m);
        return m;
      });
      const glowMat = new THREE.MeshBasicMaterial({
        color: '#38BDF8',
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      });
      const hoverBox = new THREE.Mesh(cube, glowMat);
      hoverBox.visible = false;
      scene.add(hoverBox);
      const glow = (m: InstanceType<typeof THREE.Mesh>, s: Sec) => {
        const along = dirOf(s.rot)[0] !== 0;
        const [bh, by] = boxOf(s);
        m.scale.set(along ? SEC + 0.04 : DEP + 0.12, bh + 0.04, along ? DEP + 0.12 : SEC + 0.04);
        m.position.set(s.x, by, s.z);
      };

      const controls = new OrbitControls(camera, renderer.domElement);
      const span = Math.max(W, D, 8);
      const VIEWS = {
        iso: { p: [cx - span * 0.15, span * 0.75, cz + span * 0.75], t: [cx, 0, cz] },
        top: { p: [cx, span * 1.15, cz + 0.01], t: [cx, 0, cz] },
      } as const;
      camera.position.set(...VIEWS.iso.p);
      controls.target.set(...VIEWS.iso.t);
      controls.enableDamping = true;
      controls.maxPolarAngle = Math.PI / 2.1;
      controls.minDistance = 2;
      controls.maxDistance = span * 2.5;
      controls.update();

      type V3 = InstanceType<typeof THREE.Vector3>;
      let fly: { t: number; fromT: V3; toT: V3; fromP: V3; toP: V3 } | null = null;
      const go = (p: V3, t: V3) =>
        (fly = {
          t: 0,
          fromT: controls.target.clone(),
          toT: t,
          fromP: camera.position.clone(),
          toP: p,
        });

      // Search: lit shelves glow, the rest fade; the target's tag pulses green.
      const litBoxes: InstanceType<typeof THREE.Mesh>[] = [];
      let pulse: Spr | null = null;
      const litMat = new THREE.MeshBasicMaterial({
        color: '#38BDF8',
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      const focus = (on: Set<string>, tgt: string | null) => {
        for (const b of litBoxes) scene.remove(b);
        litBoxes.length = 0;
        if (pulse) scene.remove(pulse);
        pulse = null;
        for (const m of baked) m.opacity = on.size ? 0.25 : 1;
        for (const s of secs) {
          if (!on.has(s.tile.id)) continue;
          const b = new THREE.Mesh(cube, litMat);
          glow(b, s);
          scene.add(b);
          litBoxes.push(b);
        }
        const ts = tgt ? secs.find((s) => s.tile.id === tgt) : undefined;
        if (ts) {
          pulse = sprite(ts.label, '#2fbf71', '#0b1220', 0.55);
          pulse.position.set(ts.x, UH + 0.75, ts.z);
          scene.add(pulse);
          go(new THREE.Vector3(ts.x - 2.5, 5, ts.z + 6), new THREE.Vector3(ts.x, 0.8, ts.z));
        }
      };
      api.current = {
        focus,
        view: (v) => go(new THREE.Vector3(...VIEWS[v].p), new THREE.Vector3(...VIEWS[v].t)),
        rack: (k) => {
          const list = secs.filter((s) => s.rack === k);
          if (!list.length) return;
          const x = list.reduce((a, s) => a + s.x, 0) / list.length;
          const z = list.reduce((a, s) => a + s.z, 0) / list.length;
          const len = Math.max(
            Math.max(...list.map((s) => s.x)) - Math.min(...list.map((s) => s.x)),
            Math.max(...list.map((s) => s.z)) - Math.min(...list.map((s) => s.z)),
          );
          const d = Math.max(11, len * 0.9);
          go(new THREE.Vector3(x - d * 0.2, d * 0.6, z + d * 0.8), new THREE.Vector3(x, 0.8, z));
        },
      };
      {
        const { litKey: l, target: t } = latest.current;
        focus(new Set(l ? l.split(',') : []), t);
      }

      // Hover shows the section and its state; a tap opens its result.
      const ray = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      let downAt = { x: 0, y: 0 };
      const pick = (ev: PointerEvent): Sec | undefined => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.set(
          ((ev.clientX - rect.left) / rect.width) * 2 - 1,
          -((ev.clientY - rect.top) / rect.height) * 2 + 1,
        );
        ray.setFromCamera(pointer, camera);
        const hit = ray.intersectObjects(hits, false)[0];
        return hit?.object.userData.s as Sec | undefined;
      };
      const onMove = (ev: PointerEvent) => {
        const s = pick(ev);
        setHover(
          s ? `${s.label} · ${noteOf(s.tile)}${s.tile.who ? ` · ${s.tile.who}` : ''}` : null,
        );
        hoverBox.visible = !!s;
        if (s) glow(hoverBox, s);
        renderer.domElement.style.cursor = s?.tile.href ? 'pointer' : 'grab';
      };
      const onDown = (ev: PointerEvent) => {
        downAt = { x: ev.clientX, y: ev.clientY };
        fly = null;
      };
      const onUp = (ev: PointerEvent) => {
        if (Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y) > 6) return; // a drag
        const s = pick(ev);
        if (s?.tile.href) routerRef.current.push(s.tile.href);
      };
      renderer.domElement.addEventListener('pointermove', onMove);
      renderer.domElement.addEventListener('pointerdown', onDown);
      renderer.domElement.addEventListener('pointerup', onUp);

      const onResize = () => {
        const nw = el.clientWidth;
        const nh = el.clientHeight;
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
      };
      const ro = new ResizeObserver(onResize);
      ro.observe(el);

      let frame = 0;
      let lastLabel = 0;
      const loop = () => {
        frame = requestAnimationFrame(loop);
        const now = performance.now();
        if (fly) {
          fly.t = Math.min(1, fly.t + 0.03);
          const k = 1 - Math.pow(1 - fly.t, 3);
          controls.target.lerpVectors(fly.fromT, fly.toT, k);
          camera.position.lerpVectors(fly.fromP, fly.toP, k);
          if (fly.t >= 1) fly = null;
        }
        if (pulse) {
          const s = 1 + Math.sin(now / 250) * 0.12;
          const img = pulse.material.map!.image as HTMLCanvasElement;
          pulse.scale.set((img.width / img.height) * 0.55 * s, 0.55 * s, 1);
        }
        if (now - lastLabel > 250) {
          lastLabel = now;
          relabel();
        }
        controls.update();
        renderer.render(scene, camera);
      };
      loop();

      cleanup = () => {
        api.current = null;
        cancelAnimationFrame(frame);
        ro.disconnect();
        controls.dispose();
        scene.traverse((o) => {
          const m = o as { geometry?: { dispose(): void }; material?: unknown };
          m.geometry?.dispose();
          for (const mat of [m.material].flat() as { dispose?(): void }[]) mat?.dispose?.();
        });
        for (const t of texCache.values()) t.dispose();
        gridTex.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [plan]);

  const btn =
    'rounded-control border border-rule-strong bg-white/90 px-3 py-1.5 text-xs font-semibold text-ink shadow-sm hover:bg-white';

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_16rem]">
      <div className="relative overflow-hidden rounded-2xl border border-rule bg-[#eef1f5]">
        <div ref={ref} style={{ height: '72vh', minHeight: 380 }} className="w-full touch-none" />
        {hover && (
          <p className="pointer-events-none absolute left-3 top-3 rounded-md bg-[#0b1220] px-2.5 py-1 text-sm font-semibold text-white">
            {hover}
          </p>
        )}
        <div className="absolute right-3 top-3 flex gap-1.5">
          <button type="button" className={btn} onClick={() => api.current?.view('iso')}>
            პერსპექტივა
          </button>
          <button type="button" className={btn} onClick={() => api.current?.view('top')}>
            ზემოდან
          </button>
        </div>
        <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-3 rounded-full bg-white/85 px-3 py-1.5 text-xs font-medium">
          {legend ? (
            legend.map((g) => (
              <span key={g.label} className="flex items-center gap-1.5">
                <i className="h-3 w-3 rounded-sm" style={{ background: g.color }} /> {g.label}
              </span>
            ))
          ) : (
            <>
              <span className="flex items-center gap-1.5">
                <i className="h-3 w-3 rounded-sm" style={{ background: COLOR.ok }} /> სწორია
              </span>
              <span className="flex items-center gap-1.5">
                <i className="h-3 w-3 rounded-sm" style={{ background: COLOR.diff }} /> სხვაობა
              </span>
              <span className="flex items-center gap-1.5">
                <i className="h-3 w-3 rounded-sm" style={{ background: COLOR.idle }} /> დასათვლელი
              </span>
            </>
          )}
        </div>
      </div>

      <aside className="overflow-y-auto rounded-2xl border border-rule bg-paper p-2 lg:max-h-[72vh]">
        <p className="px-2 pb-2 pt-1 text-xs text-ink-faint">
          {plan.racks.length} სტელაჟი · {plan.secs.length} სექცია
        </p>
        <ul className="grid gap-1">
          {plan.racks.map((r) => (
            <li key={r.k}>
              <button
                type="button"
                onClick={() => api.current?.rack(r.k)}
                className="flex w-full items-center gap-2 rounded-control border border-rule/70 px-2.5 py-1.5 text-left text-sm hover:border-ink-faint"
              >
                <b className="min-w-8 rounded bg-[#F5A524] px-1.5 text-center text-xs text-[#0b1220]">
                  {r.k}
                </b>
                <span className="flex-1 text-xs text-ink-soft">{r.secs.length} სექცია</span>
                {!legend && r.diff > 0 && (
                  <span className="text-xs font-semibold" style={{ color: COLOR.diff }}>
                    {r.diff}
                  </span>
                )}
                {!legend && r.ok > 0 && (
                  <span className="text-xs font-semibold" style={{ color: COLOR.ok }}>
                    {r.ok}
                  </span>
                )}
                {!legend && r.todo > 0 && <span className="text-xs text-ink-faint">{r.todo}</span>}
              </button>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
