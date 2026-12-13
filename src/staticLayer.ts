// Generated once per grid size. Bottom stones are baked into one RGBA8 texture (A channel).
// Lily pads, lotus and willow anchors are generated here as uniform data: pads move
// (pads.ts pushes them around with the wand), so they are drawn analytically, not baked.
import type { GL } from './gl';

/** x, y, radius, phase (x, y and phase are updated live by pads.ts) */
export const lotus = new Float32Array(16);
/** Pad home: x, y, radius, notch angle (radius 0 = unused slot) */
export const padHome = new Float32Array(64);
/** Pad look: hue, shade, 0, 0 */
export const padLook = new Float32Array(64);
/** Lotus i sits on pad lotusHost[i], at angle lotusRel[i*3] from its notch and distance lotusRel[i*3+1]; base phase lotusRel[i*3+2] */
export const lotusHost = new Int8Array(4);
export const lotusRel = new Float32Array(12);
/** anchor x, length, phase, thickness */
export const strands = new Float32Array(64);

/** Small seeded PRNG (mulberry32). */
export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const smooth = (e0: number, e1: number, x: number) => {
  const s = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return s * s * (3 - 2 * s);
};

/** seed: the page-load layout seed, so a resize re-lays the same pond for the new shape. */
export function bakeStatic(gl: GL, cols: number, rows: number, seed: number) {
  const A = cols / rows, cell = 1 / rows, rnd = rng(seed);

  // pads: mostly on the right, the rest along the edges
  const pads: number[][] = []; // cx, cy, r, notch angle, hue, shade
  for (let tries = 0; pads.length < 16 && tries < 800; tries++) {
    let x: number, y: number;
    if (rnd() < 0.65) {
      x = A * (0.64 + rnd() * 0.38);
      y = -0.03 + rnd() * 1.06;
    } else if (rnd() < 0.55) {
      x = rnd() * A * 0.62;
      y = rnd() < 0.5 ? -0.03 + rnd() * 0.09 : 0.94 + rnd() * 0.09;
    } else {
      x = -0.03 + rnd() * 0.09;
      y = rnd();
    }
    const r = 0.035 + Math.pow(rnd(), 1.4) * 0.065;
    if (pads.some((p) => Math.hypot(p[0] - x, p[1] - y) < (p[2] + r) * 0.82)) continue;
    pads.push([x, y, r, rnd() * Math.PI * 2, rnd(), 0.6 + rnd() * 0.3]);
  }

  // lotus on the biggest fully visible right-side pads
  const hosts = pads
    .filter((p) => p[0] > A * 0.55 && p[0] < A - p[2] && p[1] > 0.1 && p[1] < 0.9)
    .sort((a, b) => b[2] - a[2]);
  padHome.fill(0);
  padLook.fill(0);
  pads.forEach((p, i) => {
    padHome.set(p.slice(0, 4), i * 4);
    padLook[i * 4] = p[4];
    padLook[i * 4 + 1] = p[5];
  });
  for (let i = 0; i < 4; i++) {
    const p = hosts[i] ?? pads[i % pads.length];
    lotusHost[i] = pads.indexOf(p);
    lotusRel[i * 3] = Math.PI; // sit opposite the notch
    lotusRel[i * 3 + 1] = p[2] * 0.2;
    lotusRel[i * 3 + 2] = rnd() * 6.283;
    lotus[i * 4] = p[0] - Math.cos(p[3]) * p[2] * 0.2;
    lotus[i * 4 + 1] = p[1] - Math.sin(p[3]) * p[2] * 0.2;
    lotus[i * 4 + 2] = 0.026 + p[2] * 0.15;
    lotus[i * 4 + 3] = lotusRel[i * 3 + 2];
  }

  // stones on the bottom, mostly lower-left
  const stones: number[][] = []; // cx, cy, rx, ry, angle, shade
  for (let i = 0; i < 36; i++) {
    const rx = 0.008 + rnd() * 0.022;
    stones.push([rnd() * A * 0.75, 0.45 + rnd() * 0.6, rx, rx * (0.55 + rnd() * 0.4), rnd() * 3.14, 0.35 + rnd() * 0.65]);
  }

  // willow strands in clusters along the top edge
  strands.fill(0);
  let n = 0;
  for (const c of [0.05, 0.22, 0.4, 0.56, 0.9]) {
    const m = 3 + Math.floor(rnd() * 2);
    for (let j = 0; j < m && n < 16; j++, n++) {
      strands[n * 4] = c * A + (rnd() - 0.5) * 0.08;
      strands[n * 4 + 1] = 0.12 + rnd() * 0.3;
      strands[n * 4 + 2] = rnd() * 6.283;
      strands[n * 4 + 3] = 0.0032 + rnd() * 0.0016;
    }
  }

  const data = new Uint8Array(cols * rows * 4);
  for (let j = 0; j < rows; j++) {
    const y = (j + 0.5) * cell;
    for (let i = 0; i < cols; i++) {
      const x = (i + 0.5) * cell;
      let st = 0;
      for (const s of stones) {
        const dx = x - s[0], dy = y - s[1];
        if (Math.abs(dx) > s[2] || Math.abs(dy) > s[2]) continue;
        const c = Math.cos(s[4]), sn = Math.sin(s[4]);
        const d = Math.hypot((dx * c + dy * sn) / s[2], (dy * c - dx * sn) / s[3]);
        st = Math.max(st, smooth(1, 0.55, d) * s[5]);
      }
      data[(j * cols + i) * 4 + 3] = st * 255;
    }
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
}
