// Light topographic contour lines that slowly drift. Inspired by React Bits'
// "Topography" background, redone without WebGL in the app's light palette.
// The contours are traced once into an SVG; the drift is a CSS transform, so
// nothing repaints per frame (a per-frame canvas made Chromium mis-paint on scroll).
import { useEffect, useMemo, useRef, useState } from 'react';

// Small seeded Perlin-style noise.
function makeNoise(seed = 7) {
  const p = new Uint8Array(512);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const perm = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (h, x, y) => { const u = h & 7; const a = u < 4 ? x : y; const b = u < 4 ? y : x; return ((u & 1) ? -a : a) + ((u & 2) ? -2 * b : 2 * b); };
  const lerp = (a, b, t) => a + t * (b - a);
  return (x, y) => {
    const X = Math.floor(x) & 255; const Y = Math.floor(y) & 255;
    x -= Math.floor(x); y -= Math.floor(y);
    const u = fade(x); const v = fade(y);
    const A = p[X] + Y; const B = p[X + 1] + Y;
    return lerp(lerp(grad(p[A], x, y), grad(p[B], x - 1, y), u), lerp(grad(p[A + 1], x, y - 1), grad(p[B + 1], x - 1, y - 1), u), v) * 0.5;
  };
}

/** Marching squares: one SVG path string per contour level. */
function contours(w, h, levels, seed) {
  const noise = makeNoise(seed);
  const CELL = 8;
  const cols = Math.ceil(w / CELL) + 1; const rows = Math.ceil(h / CELL) + 1;
  const f = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = (i * CELL) / 240; const y = (j * CELL) / 240;
    f[j * cols + i] = noise(x, y) * 0.75 + noise(x * 2.1 + 5, y * 2.1) * 0.25;
  }
  const r = (n) => Math.round(n * 10) / 10;
  const out = [];
  for (let l = 0; l < levels; l++) {
    const iso = -0.45 + (l + 0.5) * (0.9 / levels);
    let d = '';
    const seg = (a, b) => { d += `M${r(a[0])} ${r(a[1])}L${r(b[0])} ${r(b[1])}`; };
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
      const a = f[j * cols + i]; const b = f[j * cols + i + 1]; const c = f[(j + 1) * cols + i + 1]; const e = f[(j + 1) * cols + i];
      const idx = (a > iso) | ((b > iso) << 1) | ((c > iso) << 2) | ((e > iso) << 3);
      if (idx === 0 || idx === 15) continue;
      const x = i * CELL; const y = j * CELL;
      const top = [x + CELL * (iso - a) / (b - a), y]; const right = [x + CELL, y + CELL * (iso - b) / (c - b)];
      const bottom = [x + CELL * (iso - e) / (c - e), y + CELL]; const left = [x, y + CELL * (iso - a) / (e - a)];
      switch (idx) {
        case 1: case 14: seg(left, top); break;
        case 2: case 13: seg(top, right); break;
        case 3: case 12: seg(left, right); break;
        case 4: case 11: seg(right, bottom); break;
        case 6: case 9: seg(top, bottom); break;
        case 7: case 8: seg(left, bottom); break;
        case 5: seg(left, top); seg(right, bottom); break;
        case 10: seg(top, right); seg(left, bottom); break;
      }
    }
    out.push({ d, alpha: 0.14 + Math.max(0, 1 - Math.abs(iso) * 1.8) * 0.3 });
  }
  return out;
}

const PAD = 60; // traced beyond the box so the drift never shows an edge

export default function Topography({ className, color = '40,110,190', levels = 14, seed = 7, fade }) {
  const ref = useRef(null);
  const [size, setSize] = useState(null);
  useEffect(() => {
    const el = ref.current;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      // Re-trace only on meaningful size changes.
      setSize((s) => (s && Math.abs(s.w - width) < 40 && Math.abs(s.h - height) < 40 ? s : { w: Math.ceil(width), h: Math.ceil(height) }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const paths = useMemo(() => (size ? contours(size.w + PAD * 2, size.h + PAD * 2, levels, seed) : []), [size, levels, seed]);
  const id = useMemo(() => `topo-${Math.random().toString(36).slice(2, 8)}`, []);
  const stops = fade?.stops || [[0, 1], [1, 1]];
  const vertical = fade?.dir === 'y';
  return (
    <div ref={ref} aria-hidden className={className}>
      {size && (
        <svg width="100%" height="100%">
          <defs>
            <linearGradient id={`${id}-g`} x1="0" y1="0" x2={vertical ? 0 : 1} y2={vertical ? 1 : 0}>
              {stops.map(([p, a]) => <stop key={p} offset={p} stopColor="#fff" stopOpacity={a} />)}
            </linearGradient>
            <mask id={`${id}-m`}><rect width="100%" height="100%" fill={`url(#${id}-g)`} /></mask>
          </defs>
          <g mask={`url(#${id}-m)`}>
            <g transform={`translate(${-PAD} ${-PAD})`}>
              <g className="topo-drift">
                {paths.map((p, i) => <path key={i} d={p.d} fill="none" stroke={`rgba(${color},${p.alpha.toFixed(3)})`} strokeWidth="1" />)}
              </g>
            </g>
          </g>
        </svg>
      )}
    </div>
  );
}
