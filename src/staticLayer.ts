// Baked once per grid size: lily pads, veins, stones -> one RGBA8 texture at cols x rows.
// R: pad SDF (0.5 = rim, >0.5 inside; sdf = (0.5 - r) / 16 in pond units)
// G: pad shade (veins)   B: pad hue   A: bottom stones
// Lotus positions and willow anchors are generated here too and sent as uniforms.
import type { GL } from './gl';

/** x, y, radius, phase */
export const lotus = new Float32Array(16);
/** anchor x, length, phase, thickness */
export const strands = new Float32Array(64);

function rng(seed: number) {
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

export function bakeStatic(gl: GL, cols: number, rows: number) {
  const A = cols / rows, cell = 1 / rows, rnd = rng(20261213);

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
  for (let i = 0; i < 4; i++) {
    const p = hosts[i] ?? pads[i % pads.length];
    const away = p[3] + Math.PI; // sit opposite the notch
    lotus[i * 4] = p[0] + Math.cos(away) * p[2] * 0.2;
    lotus[i * 4 + 1] = p[1] + Math.sin(away) * p[2] * 0.2;
    lotus[i * 4 + 2] = 0.026 + p[2] * 0.15;
    lotus[i * 4 + 3] = rnd() * 6.283;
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
  const NOTCH = 0.21;
  for (let j = 0; j < rows; j++) {
    const y = (j + 0.5) * cell;
    for (let i = 0; i < cols; i++) {
      const x = (i + 0.5) * cell;
      let best = 1e9, g = 0, hue = 0;
      for (const p of pads) {
        const dx = x - p[0], dy = y - p[1];
        if (Math.abs(dx) > p[2] + 0.04 || Math.abs(dy) > p[2] + 0.04) continue;
        const len = Math.hypot(dx, dy);
        let ang = Math.atan2(dy, dx) - p[3];
        ang -= Math.round(ang / (Math.PI * 2)) * Math.PI * 2;
        const sdf = Math.max(len - p[2], (NOTCH - Math.abs(ang)) * len);
        if (sdf < best) {
          best = sdf;
          const rr = len / p[2];
          const vein = smooth(0.86, 1, Math.cos(ang * 11)) * smooth(0.12, 0.45, rr) * (1 - smooth(0.85, 1, rr));
          g = p[5] * (1 - 0.45 * vein) * (0.85 + 0.15 * (1 - rr));
          hue = p[4];
        }
      }
      let st = 0;
      for (const s of stones) {
        const dx = x - s[0], dy = y - s[1];
        if (Math.abs(dx) > s[2] || Math.abs(dy) > s[2]) continue;
        const c = Math.cos(s[4]), sn = Math.sin(s[4]);
        const d = Math.hypot((dx * c + dy * sn) / s[2], (dy * c - dx * sn) / s[3]);
        st = Math.max(st, smooth(1, 0.55, d) * s[5]);
      }
      const o = (j * cols + i) * 4;
      data[o] = Math.max(0, Math.min(255, (0.5 - best * 16) * 255));
      data[o + 1] = g * 255;
      data[o + 2] = hue * 255;
      data[o + 3] = st * 255;
    }
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
}
