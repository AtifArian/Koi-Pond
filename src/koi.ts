// Koi: hand-made closed paths + feeding and wand-lure offsets. With no food and the wand out of
// the water, each koi is exactly its loop path (a pure function of the clock).
import { LOOP, TAU } from './timeline';

type KF = readonly [t: number, x: number, y: number, depth: number]; // x,y in 0..1 of the screen
interface Koi {
  type: number; // 0 kohaku, 1 ogon, 2 orange, 3 silver
  len: number;
  width: number;
  seed: number;
  wave: number; // tail beats per loop (whole number keeps the loop seamless)
  kf: readonly KF[];
}

const KOI: readonly Koi[] = [
  {
    type: 0, len: 0.25, width: 0.03, seed: 0.13, wave: 16,
    kf: [[0, 0.22, 0.6, 0.3], [2.5, 0.3, 0.32, 0.25], [5, 0.52, 0.22, 0.35], [7.5, 0.72, 0.36, 0.5],
      [10, 0.7, 0.62, 0.55], [12.5, 0.5, 0.76, 0.4], [15, 0.3, 0.8, 0.3], [17.5, 0.16, 0.74, 0.3]],
  },
  {
    type: 1, len: 0.23, width: 0.028, seed: 0.57, wave: 18,
    kf: [[0, 0.62, 0.7, 0.7], [2.5, 0.44, 0.52, 0.6], [5, 0.26, 0.4, 0.45], [7.5, 0.18, 0.22, 0.5],
      [10, 0.38, 0.18, 0.65], [12.5, 0.56, 0.38, 0.75], [15, 0.78, 0.58, 0.7], [17.5, 0.8, 0.8, 0.65]],
  },
  {
    type: 2, len: 0.2, width: 0.026, seed: 0.81, wave: 20,
    kf: [[0, 0.8, 0.3, 0.15], [3, 0.62, 0.18, 0.2], [6, 0.48, 0.4, 0.3], [9, 0.6, 0.62, 0.2],
      [12, 0.84, 0.72, 0.1], [15, 0.92, 0.5, 0.15], [17.5, 0.9, 0.38, 0.15]],
  },
  {
    type: 3, len: 0.24, width: 0.029, seed: 0.33, wave: 15,
    kf: [[0, 0.4, 0.85, 0.85], [4, 0.15, 0.55, 0.8], [8, 0.35, 0.25, 0.7], [12, 0.7, 0.2, 0.8], [16, 0.85, 0.55, 0.85]],
  },
];
export const KOI_N = KOI.length;
const PROFILE = [0.62, 0.9, 1, 0.97, 0.88, 0.74, 0.58, 0.42, 0.28, 0.16];

/** Draw order (deepest first): 10 spine points per koi, x y radius 0. */
export const koiData = new Float32Array(KOI_N * 40);
/** Draw order: type, depth, seed, 0. */
export const koiInfo = new Float32Array(KOI_N * 4);
/** Head x,y per koi (unsorted), for feeding. */
export const heads = new Float32Array(KOI_N * 2);

// ---- feeding ---------------------------------------------------------------
// Per koi: food x, y, start clock, approach angle. The koi blends from its path onto a small
// circle through the food, then back. The offset is zero outside [t0, t0+8], so with no food
// the koi are exactly their loop.
const ev = new Float64Array(KOI_N * 4).fill(-1e9);
const RC = 0.055, OMEGA = 1.4, BUSY = 10;
const PEL = 12;
const pel = new Float64Array(PEL * 4).fill(-1); // x, y, t0, eatenAt
let pelNext = 0;
/** x, y, alpha, 0 */
export const pellets = new Float32Array(PEL * 4);
const SCATTER = [0, 0, 0.012, 0.008, -0.01, 0.011];

const smooth = (e0: number, e1: number, x: number) => {
  const s = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return s * s * (3 - 2 * s);
};

export function feed(x: number, y: number, clock: number) {
  for (let j = 0; j < 3; j++) {
    const o = pelNext * 4;
    pel[o] = x + SCATTER[j * 2];
    pel[o + 1] = y + SCATTER[j * 2 + 1];
    pel[o + 2] = clock;
    pel[o + 3] = -1;
    pelNext = (pelNext + 1) % PEL;
  }
  // up to two nearest koi that are not already busy eating
  for (let pick = 0; pick < 2; pick++) {
    let best = -1, bd = 1e9;
    for (let k = 0; k < KOI_N; k++) {
      if (clock < ev[k * 4 + 2] + BUSY) continue;
      const d = Math.hypot(heads[k * 2] - x, heads[k * 2 + 1] - y);
      if (d < bd) { bd = d; best = k; }
    }
    if (best < 0) break;
    const o = best * 4;
    ev[o] = x;
    ev[o + 1] = y;
    ev[o + 2] = clock;
    ev[o + 3] = Math.atan2(heads[best * 2 + 1] - y, heads[best * 2] - x);
  }
}

export function updatePellets(clock: number, onEat: (x: number, y: number) => void) {
  for (let i = 0; i < PEL; i++) {
    const o = i * 4;
    const t0 = pel[o + 2];
    if (t0 < 0) { pellets[o + 2] = 0; continue; }
    const age = clock - t0;
    const x = pel[o] + 0.004 * Math.sin(age * 0.7 + i);
    const y = pel[o + 1] + 0.003 * Math.cos(age * 0.6 + i * 2);
    if (pel[o + 3] < 0 && age > 0.4) {
      for (let k = 0; k < KOI_N; k++) {
        if (Math.hypot(heads[k * 2] - x, heads[k * 2 + 1] - y) < 0.024) {
          pel[o + 3] = clock;
          onEat(x, y);
          break;
        }
      }
    }
    let a = smooth(0, 0.15, age);
    a *= pel[o + 3] >= 0 ? 1 - smooth(0, 0.3, clock - pel[o + 3]) : 1 - smooth(9, 11, age);
    if (a <= 0 && age > 0.2) pel[o + 2] = -1;
    pellets[o] = x;
    pellets[o + 1] = y;
    pellets[o + 2] = a;
  }
}

// ---- path ------------------------------------------------------------------
let ox = 0, oy = 0, od = 0; // scratch outputs (no allocation in the loop)
let cs = 0;
const cr = (a: number, b: number, c: number, d: number) =>
  0.5 * (2 * b + (c - a) * cs + (2 * a - 5 * b + 4 * c - d) * cs * cs + (3 * b - a - 3 * c + d) * cs * cs * cs);

/** Closed Catmull-Rom through the keyframes. */
function pathAt(k: number, t: number, A: number) {
  const kf = KOI[k].kf, n = kf.length;
  let i = n - 1;
  while (i > 0 && kf[i][0] > t) i--;
  const p0 = kf[(i - 1 + n) % n], p1 = kf[i], p2 = kf[(i + 1) % n], p3 = kf[(i + 2) % n];
  const t2 = i + 1 < n ? p2[0] : LOOP;
  cs = (t - p1[0]) / (t2 - p1[0]);
  ox = cr(p0[1], p1[1], p2[1], p3[1]) * A;
  oy = cr(p0[2], p1[2], p2[2], p3[2]);
  od = Math.min(1, Math.max(0, cr(p0[3], p1[3], p2[3], p3[3])));
}

/** Head position at absolute clock tau: loop path plus feeding and wand-lure offsets. */
function headAt(k: number, tau: number, A: number) {
  pathAt(k, ((tau % LOOP) + LOOP) % LOOP, A);
  const e = k * 4;
  const u = tau - ev[e + 2];
  if (u > 0 && u < 8) {
    const w = smooth(0.2, 2.8, u) * (1 - smooth(5.5, 8, u));
    const th = OMEGA * (u - 2.8);
    const lx = RC * (1 - Math.cos(th)), ly = RC * Math.sin(th);
    const c = Math.cos(ev[e + 3]), s = Math.sin(ev[e + 3]);
    const tx = ev[e] + lx * c - ly * s, ty = ev[e + 1] + lx * s + ly * c;
    ox += (tx - ox) * w;
    oy += (ty - oy) * w;
    od += (0.05 - od) * w; // rise to the surface to eat
  }
  if (tau <= lActive + LDT) {
    const w0 = lureAt(k, tau);
    if (w0 > 0) {
      const w = w0 * w0 * (3 - 2 * w0);
      // each koi circles the light on its own ring and direction so they don't stack
      const R = 0.06 + 0.022 * k, om = ((k & 1 ? -1 : 1) * 0.15) / R, ph = om * tau + k * 1.7;
      ox += (lux + R * Math.cos(ph) - ox) * w;
      oy += (luy + R * Math.sin(ph) - oy) * w;
      od += (0.08 - od) * w; // rise toward the light
    }
  }
}

// ---- wand lure ---------------------------------------------------------------
// While the wand is dipped its light draws the koi. The lure position and each koi's pull are
// recorded every 1/60 s of clock, so a spine sample at an earlier time sees the pull of that
// time and the body bends smoothly. Out of the water the pull fades to zero and the koi
// rejoin their loop paths.
const LH = 512, LDT = 1 / 60; // ~8.5 s of history, longer than any spine trail
const JOIN = 0.25, STAY = 0.45; // pond units (pond height = 1)
const lT = new Float64Array(LH), lX = new Float32Array(LH), lY = new Float32Array(LH);
const lW = new Float32Array(LH * KOI_N);
const lw = new Float32Array(KOI_N);
let lHead = 0, lCount = 0, lActive = -1e9, lx = 0, ly = 0;
let lc = 0, lux = 0, luy = 0; // lookup cursor (samples back from newest) and result

function sampleLure(clock: number, wx: number, wy: number, on: boolean) {
  if (lCount && clock < lT[lHead]) lCount = 0; // clock jumped back (reduced-motion toggle)
  if (lCount && clock - lT[lHead] < LDT) return;
  const dt = lCount ? Math.min(clock - lT[lHead], 0.1) : 0;
  let any = false;
  for (let k = 0; k < KOI_N; k++) any = any || lw[k] > 0;
  if (!any) { lx = wx; ly = wy; } // light starts where the wand is
  else { // the light glides after the wand at a pace koi can follow
    const dx = wx - lx, dy = wy - ly, d = Math.hypot(dx, dy);
    if (d > 1e-6) { const m = Math.min(d, (0.25 + 2.5 * d) * dt) / d; lx += dx * m; ly += dy * m; }
  }
  any = false;
  lHead = (lHead + 1) % LH;
  lCount = Math.min(lCount + 1, LH);
  lT[lHead] = clock; lX[lHead] = lx; lY[lHead] = ly;
  for (let k = 0; k < KOI_N; k++) {
    // only koi close to the wand notice it (join within JOIN of the wand); a koi already
    // following stays while it is within STAY of the light. ~1.4 s to commit, 2 s to let go.
    const hx = heads[k * 2], hy = heads[k * 2 + 1];
    const near = lw[k] > 0 ? Math.hypot(hx - lx, hy - ly) < STAY : Math.hypot(hx - wx, hy - wy) < JOIN;
    lw[k] = Math.min(1, Math.max(0, lw[k] + (on && near ? dt / 1.4 : -dt / 2)));
    lW[lHead * KOI_N + k] = lw[k];
    any = any || lw[k] > 0;
  }
  if (any) lActive = clock;
}

/** Lure position (lux, luy) and koi k's pull at clock tau. Lookups must go back in time. */
function lureAt(k: number, tau: number): number {
  if (!lCount) return 0;
  while (lc < lCount - 1 && lT[(lHead - lc + LH) % LH] > tau) lc++;
  const i0 = (lHead - lc + LH) % LH;
  if (lc === 0 || lT[i0] > tau) { lux = lX[i0]; luy = lY[i0]; return lW[i0 * KOI_N + k]; }
  const i1 = (i0 + 1) % LH, f = (tau - lT[i0]) / (lT[i1] - lT[i0]);
  lux = lX[i0] + (lX[i1] - lX[i0]) * f;
  luy = lY[i0] + (lY[i1] - lY[i0]) * f;
  return lW[i0 * KOI_N + k] + (lW[i1 * KOI_N + k] - lW[i0 * KOI_N + k]) * f;
}

// ---- spine -----------------------------------------------------------------
const spine = new Float32Array(KOI_N * 30); // unsorted x, y, r
const depth = new Float32Array(KOI_N);
const order = new Int8Array(KOI_N);
const DT = 1 / 90;

/** wx, wy: wand position; dipped: wand is in the water (its light lures the koi). */
export function updateKoi(clock: number, A: number, size: number, wx: number, wy: number, dipped: boolean) {
  const t = ((clock % LOOP) + LOOP) % LOOP;
  sampleLure(clock, wx, wy, dipped);
  for (let k = 0; k < KOI_N; k++) {
    lc = 0;
    const K = KOI[k], b = k * 30, seg = (K.len * size) / 9;
    headAt(k, clock, A);
    heads[k * 2] = ox;
    heads[k * 2 + 1] = oy;
    depth[k] = od;
    spine[b] = ox;
    spine[b + 1] = oy;
    // walk back along the head's own trail, placing a point every `seg` of arc length
    let px = ox, py = oy, need = seg, idx = 1, tau = clock;
    for (let step = 0; step < 400 && idx < 10; step++) {
      tau -= DT;
      headAt(k, tau, A);
      let dx = ox - px, dy = oy - py, d = Math.hypot(dx, dy);
      while (d >= need && idx < 10) {
        const f = need / d;
        px += dx * f;
        py += dy * f;
        spine[b + idx * 3] = px;
        spine[b + idx * 3 + 1] = py;
        idx++;
        dx = ox - px; dy = oy - py; d = Math.hypot(dx, dy);
        need = seg;
      }
      need -= d;
      px = ox;
      py = oy;
    }
    for (; idx < 10; idx++) { // trail too short (should not happen): extend straight back
      spine[b + idx * 3] = 2 * spine[b + (idx - 1) * 3] - spine[b + (idx - 2) * 3];
      spine[b + idx * 3 + 1] = 2 * spine[b + (idx - 1) * 3 + 1] - spine[b + (idx - 2) * 3 + 1];
    }
    for (let i = 0; i < 10; i++) spine[b + i * 3 + 2] = K.width * size * PROFILE[i];
  }

  // depth sort: deepest first so shallow koi draw on top
  for (let k = 0; k < KOI_N; k++) order[k] = k;
  for (let i = 1; i < KOI_N; i++) {
    const v = order[i];
    let j = i - 1;
    while (j >= 0 && depth[order[j]] < depth[v]) { order[j + 1] = order[j]; j--; }
    order[j + 1] = v;
  }

  for (let o = 0; o < KOI_N; o++) {
    const k = order[o], K = KOI[k], b = k * 30, out = o * 40;
    const phase = (TAU * K.wave * t) / LOOP;
    for (let i = 0; i < 10; i++) {
      // travelling wave, perpendicular to the local spine direction, growing toward the tail
      const i0 = i > 0 ? i - 1 : 0, i1 = i < 9 ? i + 1 : 9;
      let tx = spine[b + i0 * 3] - spine[b + i1 * 3], ty = spine[b + i0 * 3 + 1] - spine[b + i1 * 3 + 1];
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const amp = K.len * size * (0.015 + 0.075 * Math.pow(i / 9, 1.6)) * Math.sin(phase - i * 0.65);
      koiData[out + i * 4] = spine[b + i * 3] - ty * amp;
      koiData[out + i * 4 + 1] = spine[b + i * 3 + 1] + tx * amp;
      koiData[out + i * 4 + 2] = spine[b + i * 3 + 2];
    }
    koiInfo[o * 4] = K.type;
    koiInfo[o * 4 + 1] = depth[k];
    koiInfo[o * 4 + 2] = K.seed;
  }
}
