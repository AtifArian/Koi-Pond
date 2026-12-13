// Koi: smooth closed loop routes. Each page load gives every koi a
// different route from the pool, randomly mirrored, reversed and phase-shifted, so the pond
// looks different each visit while every path stays smooth. Feeding and the wand's light add
// temporary offsets on top. Everything is a function of the clock, so a spine sample at an
// earlier time is just the route at that time.
import { LOOP, TAU } from '../src/timeline';

interface Koi {
  type: number; // 0 kohaku, 1 ogon, 2 orange, 3 silver, 4 golden dragon, 5 celestial
  len: number;
  width: number;
  wave: number; // tail beats per LOOP
}

const KOI: Koi[] = [
  { type: 0, len: 0.25, width: 0.03, wave: 16 },
  { type: 1, len: 0.23, width: 0.028, wave: 18 },
  { type: 2, len: 0.2, width: 0.026, wave: 20 },
  { type: 3, len: 0.24, width: 0.029, wave: 15 },
  { type: 4, len: 0.36, width: 0.04, wave: 10 }, // legendary slot: offscreen until summoned
];
export const KOI_N = KOI.length;
/** Index of the legendary fish slot. */
export const LEG = 4;
const PROFILE = [0.62, 0.9, 1, 0.97, 0.88, 0.74, 0.58, 0.42, 0.28, 0.16];

/** Draw order (deepest first): 10 spine points per koi, x y radius 0. */
export const koiData = new Float32Array(KOI_N * 40);
/** Draw order: type, depth, coat seed, bounding radius squared. */
export const koiInfo = new Float32Array(KOI_N * 4);
/** Head x,y per koi (unsorted), for feeding. */
export const heads = new Float32Array(KOI_N * 2);

// ---- feeding ---------------------------------------------------------------
// Each tap drops a "spot" of 3 pellets. Up to two koi head for each spot; a koi that has
// finished (its spot is eaten or it gave up) picks the nearest spot that still has food, so
// any number of drops gets eaten one after another.
// A visit is an analytic offset: the koi blends from its route onto a small circle through the
// food (by B1 s after the drop), circles it for CIRCLE s, then blends back (done by B2). Each koi
// keeps a ring of its last NS visits and applies them oldest first, so a new visit glides on from
// the previous one, and the spine trail (which samples the past) sees the visits of its own time.
// While a koi is away its route pauses (route time slows by the visit's weight), so afterwards
// it goes back to where it left the route instead of dashing to where the route has moved on.
// Both legs are timed by distance: a lively approach, then a calm return for normal koi
// (the legends return quickly).
const NS = 12, GAP = 3; // NS * GAP > longest visit (~28 s) + ~4.4 s of spine trail
const CIRCLE = 2.7;
const EV = 6; // per visit: x, y, t0, approach angle, B1, B2
const fBase = new Float64Array(KOI_N); // route time lost to visits that have left the ring
const ev = new Float64Array(KOI_N * NS * EV).fill(-1e9);
const evHead = new Int8Array(KOI_N);
const koiSpot = new Int8Array(KOI_N).fill(-1); // spot each koi is heading for
const lastPick = new Float64Array(KOI_N).fill(-1e9);
const freeAt = new Float64Array(KOI_N); // clock when the koi may leave its drop for another
const RC = 0.055, OMEGA = 1.4;
const SPN = 8, PEL = SPN * 3;
const spot = new Float64Array(SPN * 4).fill(-1); // x, y, t0, pellets left
let spotNext = 0;
const pel = new Float64Array(PEL * 4).fill(-1); // x, y, t0, eatenAt (pellet i belongs to spot i/3)
/** x, y, alpha, 0 */
export const pellets = new Float32Array(PEL * 4);
const SCATTER = [0, 0, 0.012, 0.008, -0.01, 0.011];

function smooth(e0: number, e1: number, x: number) {
  const s = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return s * s * (3 - 2 * s);
}
/** Integral of smooth(a, b, .) from a to x. */
function smoothInt(a: number, b: number, x: number) {
  if (x <= a) return 0;
  if (x >= b) return (b - a) * 0.5;
  const t = (x - a) / (b - a);
  return (b - a) * t * t * t * (1 - 0.5 * t);
}
const visitW = (u: number, b1: number, b2: number) => smooth(0.2, b1, u) * (1 - smooth(b1 + CIRCLE, b2, u));
/** Route time lost u seconds into a visit: the integral of its weight. */
function visitLost(u: number, b1: number, b2: number) {
  const a2 = b1 + CIRCLE;
  let d = smoothInt(0.2, b1, u);
  if (u > b1) d += Math.min(u, a2) - b1;
  if (u > a2) d += Math.min(u, b2) - a2 - smoothInt(a2, b2, u);
  return d;
}

/** Route time koi k has lost to food visits by clock tau. */
function feedDelay(k: number, tau: number) {
  let d = fBase[k];
  for (let i = 0; i < NS; i++) {
    const e = (k * NS + i) * EV;
    const u = tau - ev[e + 2];
    if (ev[e + 2] < -1e8 || u <= 0) continue;
    d += visitLost(u, ev[e + 4], ev[e + 5]);
  }
  return d;
}

export function feed(x: number, y: number, clock: number) {
  const sp = spotNext;
  spotNext = (spotNext + 1) % SPN;
  for (let k = 0; k < KOI_N; k++) if (koiSpot[k] === sp) koiSpot[k] = -1; // oldest drop replaced
  spot[sp * 4] = x;
  spot[sp * 4 + 1] = y;
  spot[sp * 4 + 2] = clock;
  spot[sp * 4 + 3] = 3;
  for (let j = 0; j < 3; j++) {
    const o = (sp * 3 + j) * 4;
    pel[o] = x + SCATTER[j * 2];
    pel[o + 1] = y + SCATTER[j * 2 + 1];
    pel[o + 2] = clock;
    pel[o + 3] = -1;
  }
  assignFood(clock);
}

/** Send free koi to drops that still have food: up to two koi per drop, nearest first. */
function assignFood(clock: number) {
  for (let pass = 0; pass < 2; pass++) {
    for (let s = 0; s < SPN; s++) {
      if (spot[s * 4 + 3] <= 0) continue;
      let n = 0;
      for (let k = 0; k < KOI_N; k++) if (koiSpot[k] === s) n++;
      if (n > pass) continue;
      const x = spot[s * 4], y = spot[s * 4 + 1];
      let best = -1, bd = 1e9;
      for (let k = 0; k < KOI_N; k++) {
        if (koiSpot[k] >= 0 || clock - lastPick[k] < GAP || heads[k * 2] < -5) continue; // busy, or parked legend
        const d = Math.hypot(heads[k * 2] - x, heads[k * 2 + 1] - y);
        if (d < bd) { bd = d; best = k; }
      }
      if (best < 0) continue;
      koiSpot[best] = s;
      lastPick[best] = clock;
      evHead[best] = (evHead[best] + 1) % NS;
      const o = (best * NS + evHead[best]) * EV;
      if (ev[o + 2] > -1e8) fBase[best] += visitLost(1e9, ev[o + 4], ev[o + 5]); // finished long ago
      // approach at up to ~0.4 pond/s; return at ~0.1 pond/s (legends: quickly)
      const b1 = 0.2 + Math.min(5, Math.max(1.5, (1.5 * bd) / 0.4));
      const back = best === LEG ? 2.5 : Math.min(20, Math.max(4, (1.5 * bd) / 0.1));
      ev[o] = x;
      ev[o + 1] = y;
      ev[o + 2] = clock;
      ev[o + 3] = Math.atan2(heads[best * 2 + 1] - y, heads[best * 2] - x);
      ev[o + 4] = b1;
      ev[o + 5] = b1 + CIRCLE + back;
      freeAt[best] = clock + b1 + 2;
    }
  }
}

export function updatePellets(clock: number, onEat: (x: number, y: number) => void) {
  for (let i = 0; i < PEL; i++) {
    const o = i * 4, sp = (i / 3) | 0;
    const t0 = pel[o + 2];
    if (t0 < 0) { pellets[o + 2] = 0; continue; }
    const age = clock - t0;
    const x = pel[o] + 0.004 * Math.sin(age * 0.7 + i);
    const y = pel[o + 1] + 0.003 * Math.cos(age * 0.6 + i * 2);
    if (pel[o + 3] < 0 && age > 0.4) {
      for (let k = 0; k < KOI_N; k++) {
        if (Math.hypot(heads[k * 2] - x, heads[k * 2 + 1] - y) < 0.024) {
          pel[o + 3] = clock;
          spot[sp * 4 + 3]--;
          onEat(x, y);
          break;
        }
      }
    }
    if (pel[o + 3] < 0 && age > 11) { pel[o + 3] = clock; spot[sp * 4 + 3]--; } // sank uneaten
    let a = smooth(0, 0.15, age);
    a *= pel[o + 3] >= 0 ? 1 - smooth(0, 0.3, clock - pel[o + 3]) : 1 - smooth(9, 11, age);
    if (a <= 0 && age > 0.2) pel[o + 2] = -1;
    pellets[o] = x;
    pellets[o + 1] = y;
    pellets[o + 2] = a;
  }
  // a koi is free again once its drop is gone or its visit has run its course
  for (let k = 0; k < KOI_N; k++) {
    const s = koiSpot[k];
    if (s >= 0 && (spot[s * 4 + 3] <= 0 || clock > freeAt[k])) koiSpot[k] = -1;
  }
  assignFood(clock);
}

// ---- routes ------------------------------------------------------------------
let ox = 0, oy = 0, od = 0; // scratch outputs (no allocation in the loop)
// Each route is a smooth closed curve in a local box u, v in -1..1 (u along the pond's long side,
// so on a portrait phone the routes turn with the screen). Shapes: 0 ellipse with an optional
// 2nd harmonic (egg, bean, kidney), 1 figure eight, 2 peanut. They are drawn in even units, so
// the turning radius never gets small enough to fold a body (npm run check measures this).
interface Route {
  lap: number; // seconds per lap
  shape: 0 | 1 | 2;
  ea: number; eb: number; // half-extents in the box
  h: number; hp: number; // 2nd harmonic amount and phase (shape 0); pinch (shape 2)
  tilt: number; // radians
  oL: number; oS: number; // shift into the free room along the long / short side (-1..1)
  d: number; dp: number; // depth: base and phase of a gentle rise and dive per lap
}
const ROUTES: readonly Route[] = [
  { lap: 26, shape: 0, ea: 1, eb: 0.95, h: 0, hp: 0, tilt: 0, oL: 0, oS: 0, d: 0.4, dp: 0 },           // big oval
  { lap: 34, shape: 1, ea: 1, eb: 0.85, h: 0, hp: 0, tilt: 0, oL: 0, oS: 0, d: 0.5, dp: 1 },           // figure eight
  { lap: 22, shape: 0, ea: 0.95, eb: 0.75, h: 0.12, hp: 0, tilt: 0, oL: 0, oS: -0.3, d: 0.3, dp: 2 },  // bean
  { lap: 18, shape: 0, ea: 0.55, eb: 0.85, h: 0, hp: 0, tilt: 0, oL: -0.8, oS: 0.1, d: 0.25, dp: 3 },  // small loop, one side
  { lap: 24, shape: 0, ea: 0.92, eb: 0.72, h: 0, hp: 0, tilt: 0.4, oL: 0, oS: 0, d: 0.6, dp: 4 },      // tilted ellipse
  { lap: 26, shape: 0, ea: 0.9, eb: 0.85, h: 0.14, hp: 1.6, tilt: 0, oL: 0, oS: 0, d: 0.45, dp: 5 },   // egg
  { lap: 28, shape: 2, ea: 1, eb: 0.95, h: 0.18, hp: 0, tilt: 0, oL: 0, oS: 0, d: 0.7, dp: 0.5 },      // peanut
  { lap: 24, shape: 0, ea: 0.9, eb: 0.72, h: 0.08, hp: 3.1, tilt: -0.2, oL: 0.1, oS: 0.3, d: 0.35, dp: 1.5 }, // low kidney
];
// per koi: route index, phase (s), direction (+1 / -1), mirror x, mirror y, depth offset
const rIdx = new Int8Array(KOI_N), rPh = new Float64Array(KOI_N), rDir = new Int8Array(KOI_N);
const rMx = new Int8Array(KOI_N), rMy = new Int8Array(KOI_N), rDb = new Float32Array(KOI_N);
const coatSeed = new Float32Array(KOI_N);

/** Give every koi its own route (randomly mirrored, reversed, shifted) and coat. Once per page load. */
export function initKoi(rand: () => number) {
  const pool = ROUTES.map((_, i) => i);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  for (let k = 0; k < LEG; k++) {
    rIdx[k] = pool[k];
    rPh[k] = rand() * 60;
    rDir[k] = rand() < 0.5 ? 1 : -1;
    rMx[k] = rand() < 0.5 ? 1 : 0;
    rMy[k] = rand() < 0.5 ? 1 : 0;
    rDb[k] = (rand() - 0.5) * 0.2;
    coatSeed[k] = rand();
  }
}

// route box for the current aspect (recomputed only when it changes)
let boxA = -1, hl = 0, hs = 0, roomL = 0, roomS = 0;
function routeBox(A: number) {
  boxA = A;
  const long = Math.max(A, 1), short = Math.min(A, 1);
  hs = 0.33 * short;
  hl = Math.min(0.36 * long, 1.6 * hs); // cap the stretch so wide screens don't flatten the turns
  roomL = Math.max(0, long / 2 - hl - 0.08);
  roomS = Math.max(0, short / 2 - hs - 0.06);
}

function pathAt(k: number, tau: number, A: number) {
  if (k === LEG) { legendPath(tau, A); return; }
  if (A !== boxA) routeBox(A);
  const R = ROUTES[rIdx[k]];
  const th = (TAU * rDir[k] * (tau + rPh[k])) / R.lap;
  const c1 = Math.cos(th), s1 = Math.sin(th);
  let u: number, v: number;
  if (R.shape === 1) { u = R.ea * s1; v = R.eb * 2 * s1 * c1; }
  else if (R.shape === 2) {
    const p = (1 + R.h * (c1 * c1 - s1 * s1)) / (1 + R.h);
    u = R.ea * p * c1;
    v = R.eb * p * s1 * ((1 + R.h) / (1 - R.h)) * 0.6;
  } else {
    u = R.ea * c1 + R.h * Math.cos(2 * th + R.hp);
    v = R.eb * s1 + R.h * Math.sin(2 * th + R.hp);
  }
  const ct = Math.cos(R.tilt), st = Math.sin(R.tilt);
  const L = 0.5 * Math.max(A, 1) + R.oL * roomL + (u * ct - v * st) * hl;
  const S = 0.5 * Math.min(A, 1) + R.oS * roomS + (u * st + v * ct) * hs;
  let x = A >= 1 ? L : S, y = A >= 1 ? S : L;
  if (rMx[k]) x = A - x;
  if (rMy[k]) y = 1 - y;
  ox = x;
  oy = y;
  od = Math.min(1, Math.max(0, R.d + rDb[k] + 0.18 * Math.sin(th + R.dp)));
}

/** Head position at absolute clock tau: route plus feeding and wand-lure offsets. */
function headAt(k: number, tau: number, A: number) {
  const w0 = lureAt(k, tau); // also sets lux, luy and lud (route time lost to the lure)
  pathAt(k, tau - feedDelay(k, tau) - lud, A);
  for (let i = 1; i <= NS; i++) { // oldest visit first, so a newer one takes over smoothly
    const e = (k * NS + ((evHead[k] + i) % NS)) * EV;
    const u = tau - ev[e + 2];
    if (u <= 0 || u >= ev[e + 5]) continue;
    const w = visitW(u, ev[e + 4], ev[e + 5]);
    const th = OMEGA * (u - ev[e + 4]);
    const lx = RC * (1 - Math.cos(th)), ly = RC * Math.sin(th);
    const c = Math.cos(ev[e + 3]), s = Math.sin(ev[e + 3]);
    const tx = ev[e] + lx * c - ly * s, ty = ev[e + 1] + lx * s + ly * c;
    ox += (tx - ox) * w;
    oy += (ty - oy) * w;
    od += (0.05 - od) * w; // rise to the surface to eat
  }
  if (k !== LEG) { // the legend is not lured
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

// ---- legendary fish --------------------------------------------------------------
// One rare visitor at a time. It glides in from one side, meanders across and leaves by the
// other over VISIT seconds. The path is unbounded in time, so before and after the visit the
// fish is simply far offscreen and its trailing body follows it in and out.
const VISIT = 28;
let legT0 = -1e9, legDir = 1, legY0 = 0.5, legY1 = 0.5, legPh = 0;
/** Golden dragon sparkle trail: x, y, brightness, 0 (brightness 0 when no dragon) */
export const trail = new Float32Array(32);

function legendPath(tau: number, A: number) {
  const u = (tau - legT0) / VISIT;
  const x0 = legDir > 0 ? -0.35 : A + 0.35, x1 = legDir > 0 ? A + 0.35 : -0.35;
  const s = Math.min(1, Math.max(0, u));
  ox = x0 + (x1 - x0) * u;
  oy = legY0 + (legY1 - legY0) * s * s * (3 - 2 * s) + 0.09 * Math.sin(u * Math.PI * 3 + legPh);
  od = KOI[LEG].type === 4 ? 0.12 : 0.25;
}

/** True while a legend is visiting or scheduled. */
export function legendBusy(clock: number) {
  const rt = clock - feedDelay(LEG, clock); // feeding pauses its crossing
  return clock > legT0 - 60 && rt < legT0 + VISIT + 4;
}

/** Summon a legend: kind 4 golden dragon, 5 celestial. It enters at clock t0 (may be in the future). */
export function summonLegend(kind: 4 | 5, t0: number, rand: () => number) {
  const L = KOI[LEG];
  L.type = kind;
  L.len = kind === 4 ? 0.36 : 0.3;
  L.width = kind === 4 ? 0.04 : 0.034;
  legT0 = t0;
  fBase[LEG] = 0;
  for (let i = 0; i < NS; i++) ev[(LEG * NS + i) * EV + 2] = -1e9;
  if (koiSpot[LEG] >= 0) koiSpot[LEG] = -1;
  legDir = rand() < 0.5 ? 1 : -1;
  legY0 = 0.25 + rand() * 0.5;
  legY1 = 0.25 + rand() * 0.5;
  legPh = rand() * TAU;
  coatSeed[LEG] = rand();
}

// ---- wand lure ---------------------------------------------------------------
// While the wand is dipped its light draws the koi. The lure position and each koi's pull are
// recorded every 1/60 s of clock, so a spine sample at an earlier time sees the pull of that
// time and the body bends smoothly. Out of the water the pull fades to zero and the koi
// rejoin their routes.
const LH = 512, LDT = 1 / 60; // ~8.5 s of history, longer than any spine trail
const JOIN = 0.25, STAY = 0.45; // pond units (pond height = 1)
const lT = new Float64Array(LH), lX = new Float32Array(LH), lY = new Float32Array(LH);
const lW = new Float32Array(LH * KOI_N);
const lD = new Float64Array(LH * KOI_N); // route time each koi has lost to the lure, per sample
const lDel = new Float64Array(KOI_N);
const lw = new Float32Array(KOI_N);
let lHead = 0, lCount = 0, lx = 0, ly = 0;
let lc = 0, lux = 0, luy = 0, lud = 0; // lookup cursor (samples back from newest) and results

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
    // following stays while it is within STAY of the light.
    const hx = heads[k * 2], hy = heads[k * 2 + 1];
    const near = k !== LEG && (lw[k] > 0 ? Math.hypot(hx - lx, hy - ly) < STAY : Math.hypot(hx - wx, hy - wy) < JOIN);
    // ~1.4 s to commit; letting go takes 6 s so the koi drifts back to its route slowly
    lw[k] = Math.min(1, Math.max(0, lw[k] + (on && near ? dt / 1.4 : -dt / 6)));
    lW[lHead * KOI_N + k] = lw[k];
    lDel[k] += lw[k] * lw[k] * (3 - 2 * lw[k]) * dt; // the route pauses while the koi follows the light
    lD[lHead * KOI_N + k] = lDel[k];
    any = any || lw[k] > 0;
  }
}

/** Lure position (lux, luy) and koi k's pull at clock tau. Lookups must go back in time. */
function lureAt(k: number, tau: number): number {
  if (!lCount) { lud = lDel[k]; return 0; }
  while (lc < lCount - 1 && lT[(lHead - lc + LH) % LH] > tau) lc++;
  const i0 = (lHead - lc + LH) % LH;
  if (lc === 0 || lT[i0] > tau) { lux = lX[i0]; luy = lY[i0]; lud = lD[i0 * KOI_N + k]; return lW[i0 * KOI_N + k]; }
  const i1 = (i0 + 1) % LH, f = (tau - lT[i0]) / (lT[i1] - lT[i0]);
  lux = lX[i0] + (lX[i1] - lX[i0]) * f;
  luy = lY[i0] + (lY[i1] - lY[i0]) * f;
  lud = lD[i0 * KOI_N + k] + (lD[i1 * KOI_N + k] - lD[i0 * KOI_N + k]) * f;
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
    if (k === LEG && !(clock > legT0 - 2 && clock - feedDelay(LEG, clock) < legT0 + VISIT + 8)) { // idle legend: park offscreen
      heads[k * 2] = heads[k * 2 + 1] = -10;
      depth[k] = 1;
      for (let i = 0; i < 10; i++) { spine[b + i * 3] = -10; spine[b + i * 3 + 1] = -10; spine[b + i * 3 + 2] = 0.01; }
      continue;
    }
    const dtw = k === LEG ? DT * 3 : DT;
    headAt(k, clock, A);
    heads[k * 2] = ox;
    heads[k * 2 + 1] = oy;
    depth[k] = od;
    spine[b] = ox;
    spine[b + 1] = oy;
    // walk back along the head's own trail, placing a point every `seg` of arc length
    let px = ox, py = oy, need = seg, idx = 1, tau = clock;
    for (let step = 0; step < 400 && idx < 10; step++) {
      tau -= dtw;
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

  // golden dragon: sparkles hanging in the water along the path behind its tail
  const dragon = KOI[LEG].type === 4 && clock > legT0 && clock < legT0 + VISIT + 8;
  for (let i = 0; i < 8; i++) {
    if (!dragon) { trail[i * 4 + 2] = 0; continue; }
    headAt(LEG, clock - 4.6 - i * 0.45, A);
    const tw = 0.5 + 0.5 * Math.sin(clock * 6 + i * 2.4);
    trail[i * 4] = ox + 0.012 * Math.sin(clock * 1.7 + i * 3.1);
    trail[i * 4 + 1] = oy + 0.012 * Math.cos(clock * 1.3 + i * 1.9);
    trail[i * 4 + 2] = tw * tw * (1 - i / 9);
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
    koiInfo[o * 4 + 2] = coatSeed[k];
    const br = K.len * size * 0.9;
    koiInfo[o * 4 + 3] = br * br;
  }
}
