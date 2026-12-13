// Koi: smooth closed loop routes. Each page load gives every koi a
// different route from the pool, randomly mirrored, reversed and phase-shifted, so the pond
// looks different each visit while every path stays smooth. Feeding and the wand's light take
// a koi off its route for a while: that swim is steered and recorded, so a spine sample at an
// earlier time is the route (or the recorded swim) at that time.
import { LOOP, TAU } from './timeline';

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
// any number of drops gets eaten one after another. The swim itself is steered (see free swim).
const SPN = 8, PEL = SPN * 3;
const spot = new Float64Array(SPN * 4).fill(-1); // x, y, t0, pellets left
let spotNext = 0;
const pel = new Float64Array(PEL * 4).fill(-1); // x, y, t0, eatenAt (pellet i belongs to spot i/3)
/** x, y, alpha, 0 */
export const pellets = new Float32Array(PEL * 4);
const curPel = new Float64Array(PEL * 4); // pellet positions now (drifting), for the koi to chase
const SCATTER = [0, 0, 0.012, 0.008, -0.01, 0.011];
let pondA = 16 / 9; // pond aspect, from the last updateKoi
const koiSpot = new Int8Array(KOI_N).fill(-1); // spot each koi is heading for or circling
const freeAt = new Float64Array(KOI_N); // clock when a koi gives up on reaching its drop

function smooth(e0: number, e1: number, x: number) {
  const s = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return s * s * (3 - 2 * s);
}

export function feed(x: number, y: number, clock: number) {
  // food lands where tapped; near an edge it drifts a little way in (updatePellets), where a koi
  // has room to turn round after eating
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
        if ((koiSpot[k] >= 0 && mode[k] !== CIRCLE) || mode[k] === FOLLOW || heads[k * 2] < -5) continue; // busy, or parked legend (a koi circling a finished drop moves on)
        const d = Math.hypot(heads[k * 2] - x, heads[k * 2 + 1] - y);
        if (d < bd) { bd = d; best = k; }
      }
      if (best < 0) continue;
      koiSpot[best] = s;
      mode[best] = GO;
      freeAt[best] = clock + 4 + bd / 0.15;
    }
  }
}

export function updatePellets(clock: number, onEat: (x: number, y: number) => void) {
  for (let i = 0; i < PEL; i++) {
    const o = i * 4, sp = (i / 3) | 0;
    const t0 = pel[o + 2];
    if (t0 < 0) { pellets[o + 2] = 0; continue; }
    const age = clock - t0;
    const m = smooth(0, 1.5, age), M = 0.15;
    const x = pel[o] + (Math.min(pondA - M, Math.max(M, pel[o])) - pel[o]) * m + 0.004 * Math.sin(age * 0.7 + i);
    const y = pel[o + 1] + (Math.min(1 - M, Math.max(M, pel[o + 1])) - pel[o + 1]) * m + 0.003 * Math.cos(age * 0.6 + i * 2);
    curPel[o] = x; curPel[o + 1] = y;
    if (pel[o + 3] < 0 && age > 0.4) {
      for (let k = 0; k < KOI_N; k++) {
        if (Math.hypot(heads[k * 2] - x, heads[k * 2 + 1] - y) < 0.03) {
          pel[o + 3] = clock;
          spot[sp * 4 + 3]--;
          onEat(x, y);
          break;
        }
      }
    }
    // sank uneaten (marked before its fade reaches zero, so the drop is always counted empty)
    if (pel[o + 3] < 0 && age > 10.8) { pel[o + 3] = clock; spot[sp * 4 + 3]--; }
    let a = smooth(0, 0.15, age);
    a *= pel[o + 3] >= 0 ? 1 - smooth(0, 0.3, clock - pel[o + 3]) : 1 - smooth(9, 11, age);
    if (a <= 0 && age > 0.2) pel[o + 2] = -1;
    pellets[o] = x;
    pellets[o + 1] = y;
    pellets[o + 2] = a;
  }
  // a koi still on its way gives up once its drop is gone or it has taken too long
  for (let k = 0; k < KOI_N; k++) {
    const s = koiSpot[k];
    if (s >= 0 && mode[k] === GO && clock > freeAt[k]) { koiSpot[k] = -1; mode[k] = RETURN; } // taking too long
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
  { lap: 34, shape: 1, ea: 1, eb: 0.45, h: 0, hp: 0, tilt: 0, oL: 0, oS: 0, d: 0.5, dp: 1 },           // figure eight
  { lap: 22, shape: 0, ea: 0.95, eb: 0.75, h: 0.12, hp: 0, tilt: 0, oL: 0, oS: -0.3, d: 0.3, dp: 2 },  // bean
  { lap: 18, shape: 0, ea: 0.55, eb: 0.85, h: 0, hp: 0, tilt: 0, oL: -0.8, oS: 0.1, d: 0.25, dp: 3 },  // small loop, one side
  { lap: 24, shape: 0, ea: 0.92, eb: 0.72, h: 0, hp: 0, tilt: 0.4, oL: 0, oS: 0, d: 0.6, dp: 4 },      // tilted ellipse
  { lap: 26, shape: 0, ea: 0.9, eb: 0.85, h: 0.14, hp: 1.6, tilt: 0, oL: 0, oS: 0, d: 0.45, dp: 5 },   // egg
  { lap: 28, shape: 2, ea: 1, eb: 0.95, h: 0.25, hp: 0, tilt: 0, oL: 0, oS: 0, d: 0.7, dp: 0.5 },      // peanut
  { lap: 24, shape: 0, ea: 0.9, eb: 0.72, h: 0.08, hp: 3.1, tilt: -0.2, oL: 0.1, oS: 0.3, d: 0.35, dp: 1.5 }, // low kidney
];
// per koi: route index, phase (s), direction (+1 / -1), mirror x, mirror y, depth offset
const rIdx = new Int8Array(KOI_N), rPh = new Float64Array(KOI_N), rDir = new Int8Array(KOI_N);
const rMx = new Int8Array(KOI_N), rMy = new Int8Array(KOI_N), rDb = new Float32Array(KOI_N);
const coatSeed = new Float32Array(KOI_N);
const spd = new Float32Array(KOI_N).fill(1); // per koi pace, so two koi never move in lockstep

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
    spd[k] = 0.88 + rand() * 0.27;
  }
  // a fresh pond: everyone on their route
  mode.fill(IDLE); sw.fill(0); sz.fill(0); rr.fill(1); lDel.fill(0); koiSpot.fill(-1); spot.fill(-1); pel.fill(-1); spotNext = 0; pondA = 16 / 9;
  hCount = 0;
  simT = -1;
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
  const th = (TAU * rDir[k] * (tau * spd[k] + rPh[k])) / R.lap;
  const c1 = Math.cos(th), s1 = Math.sin(th);
  let u: number, v: number;
  if (R.shape === 1) { u = R.ea * s1; v = R.eb * 2 * s1 * c1; }
  else if (R.shape === 2) {
    const p = (1 + R.h * (c1 * c1 - s1 * s1)) / (1 + R.h);
    u = R.ea * p * c1;
    v = R.eb * p * s1 * ((1 + R.h) / (1 - R.h)) * 0.75;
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

/** Head position at absolute clock tau: the route, blended with the recorded free swim. */
function headAt(k: number, tau: number, A: number) {
  const w0 = swimAt(k, tau); // also sets hxo, hyo and lud (route time lost so far)
  pathAt(k, tau - lud, A);
  if (w0 > 0) {
    const w = w0 * w0 * (3 - 2 * w0);
    ox += (hxo - ox) * w;
    oy += (hyo - oy) * w;
    od += (0.06 - od) * hzo * hzo * (3 - 2 * hzo); // swim up near the surface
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
  const rt = clock - lDel[LEG]; // feeding pauses its crossing
  return clock > legT0 - 60 && rt < legT0 + VISIT + 4;
}

/** Summon a legend: kind 4 golden dragon, 5 celestial. It enters at clock t0 (may be in the future). */
export function summonLegend(kind: 4 | 5, t0: number, rand: () => number) {
  const L = KOI[LEG];
  L.type = kind;
  L.len = kind === 4 ? 0.36 : 0.3;
  L.width = kind === 4 ? 0.04 : 0.034;
  legT0 = t0;
  lDel[LEG] = 0;
  mode[LEG] = IDLE;
  sw[LEG] = 0;
  rr[LEG] = 1;
  koiSpot[LEG] = -1;
  for (let i = 0; i < LH; i++) { hW[i * KOI_N + LEG] = 0; hZ[i * KOI_N + LEG] = 0; hD[i * KOI_N + LEG] = 0; }
  legDir = rand() < 0.5 ? 1 : -1;
  legY0 = 0.25 + rand() * 0.5;
  legY1 = 0.25 + rand() * 0.5;
  legPh = rand() * TAU;
  coatSeed[LEG] = rand();
}

// ---- free swim ---------------------------------------------------------------
// Off its route (heading for food, circling it, following the wand's light) a koi is steered:
// it has a heading and a speed, turns no tighter than RMIN and keeps clear of the others, so it
// turns round in a smooth arc instead of folding back on itself. Its route pauses meanwhile.
// When it is done it swims back to where it left (the route creeping on, so it rejoins heading
// the right way) and only then fades back onto the route. Position, blend weight and lost route
// time are recorded every 1/60 s of clock, so the spine (which samples the past) sees the swim
// of its own time.
const IDLE = 0, GO = 1, CIRCLE = 2, FOLLOW = 3, RETURN = 4, HAND = 5;
const CIRC_T = 2.7;
// turning and food-circle radius in body lengths: a koi turns no tighter than its routes do (a
// third of its length, so the body bends but never wraps into a ring) and circles food wider
const RMIN_L = 0.36, RC_L = 0.45;
const JOIN = 0.25, STAY = 0.45; // pond units (pond height = 1)
const LH = 1024, LDT = 1 / 60; // ~17 s of history, longer than any spine trail
const hT = new Float64Array(LH);
const hX = new Float32Array(LH * KOI_N), hY = new Float32Array(LH * KOI_N), hW = new Float32Array(LH * KOI_N), hZ = new Float32Array(LH * KOI_N);
const hD = new Float64Array(LH * KOI_N);
const mode = new Int8Array(KOI_N), side = new Int8Array(KOI_N).fill(1);
const sx = new Float64Array(KOI_N), sy = new Float64Array(KOI_N), sh = new Float64Array(KOI_N), sv = new Float64Array(KOI_N);
const sw = new Float64Array(KOI_N), sz = new Float64Array(KOI_N), rr = new Float64Array(KOI_N).fill(1), lDel = new Float64Array(KOI_N);
const cx = new Float64Array(KOI_N), cy = new Float64Array(KOI_N), cT = new Float64Array(KOI_N);
const ofx = new Float64Array(KOI_N), ofy = new Float64Array(KOI_N), ovx = new Float64Array(KOI_N), ovy = new Float64Array(KOI_N); // offset from the route while handing back
const rg = new Float64Array(KOI_N).fill(0.3);
const om = new Float64Array(KOI_N); // rate of turn (rad/s)
const edge = new Int8Array(KOI_N); // turning away from an edge: +1 left, -1 right // route pace while a koi swims back to it
let hHead = 0, hCount = 0, lx = 0, ly = 0, simT = -1;
let hc = 0, hxo = 0, hyo = 0, lud = 0, hzo = 0; // lookup cursor (samples back from newest) and results
const wrapA = (a: number) => a - TAU * Math.round(a / TAU);

function sampleSwim(clock: number, A: number, size: number, wx: number, wy: number, on: boolean) {
  if (simT >= 0 && clock < simT) { hCount = 0; simT = -1; } // clock jumped back (reduced-motion toggle)
  if (simT >= 0 && clock === simT) return;
  // the swim is stepped every frame (so the head moves smoothly at any refresh rate) and recorded
  // every ~1/60 s for the body trail; the stretch since the last record comes from the live state
  const dt = simT >= 0 ? Math.min(clock - simT, 0.1) : 0;
  simT = clock;
  const rec = !hCount || clock - hT[hHead] >= LDT * 0.9;
  // the light appears at the wand, glides after it while dipped and stays where it was lifted
  let following = false;
  for (let k = 0; k < KOI_N; k++) following = following || mode[k] === FOLLOW;
  if (!following) { lx = wx; ly = wy; }
  else if (on) {
    const dx = wx - lx, dy = wy - ly, d = Math.hypot(dx, dy);
    if (d > 1e-6) { const m = Math.min(d, Math.min(0.45, 0.25 + 2.5 * d) * dt) / d; lx += dx * m; ly += dy * m; }
  }
  if (rec) {
    hHead = (hHead + 1) % LH;
    hCount = Math.min(hCount + 1, LH);
    hT[hHead] = clock;
  }
  for (let k = 0; k < KOI_N; k++) {
    // where the route is now, and its velocity (at the current route pace)
    const rt = clock - lDel[k];
    pathAt(k, rt - 0.02, A);
    const qx = ox, qy = oy;
    pathAt(k, rt, A);
    const bx = ox, by = oy, vbx = ((bx - qx) / 0.02) * rr[k], vby = ((by - qy) / 0.02) * rr[k];
    const vb = Math.hypot(vbx, vby);
    // only koi close to the wand notice it; a koi already following stays while near the light
    if (k !== LEG && heads[k * 2] > -5) {
      const near = on && (mode[k] === FOLLOW ? Math.hypot(sx[k] - lx, sy[k] - ly) < STAY : Math.hypot(heads[k * 2] - wx, heads[k * 2 + 1] - wy) < JOIN);
      if (near && mode[k] !== FOLLOW) { koiSpot[k] = -1; mode[k] = FOLLOW; }
      else if (!near && mode[k] === FOLLOW) mode[k] = RETURN;
    }
    const m = mode[k], leg = k === LEG, bl = KOI[k].len * size, RMIN = RMIN_L * bl, RC = RC_L * bl;
    if (m === IDLE) { // on the route: the swim just shadows it (turn rate too), ready to take over
      sx[k] = bx; sy[k] = by; sv[k] = vb; sw[k] = 0; sz[k] = 0;
      if (vb > 1e-6) { const h = Math.atan2(vby, vbx); om[k] = dt ? wrapA(h - sh[k]) / dt : 0; sh[k] = h; }
    } else if (m === HAND) {
      // lined up: ride the route at the small offset (and velocity difference) it arrived with,
      // both easing out like a critically damped spring over a few hundredths of travel, so
      // position and direction stay continuous; depth eases back
      const w0 = Math.max(vb, 0.02) / 0.06;
      ovx[k] += (-2 * w0 * ovx[k] - w0 * w0 * ofx[k]) * dt; ofx[k] += ovx[k] * dt;
      ovy[k] += (-2 * w0 * ovy[k] - w0 * w0 * ofy[k]) * dt; ofy[k] += ovy[k] * dt;
      sx[k] = bx + ofx[k]; sy[k] = by + ofy[k]; sv[k] = vb;
      if (vb > 1e-6) sh[k] = Math.atan2(vby, vbx);
      sz[k] = Math.max(0, sz[k] - dt / 2.5);
      if (sz[k] === 0 && Math.hypot(ofx[k], ofy[k]) < 1e-6 && Math.hypot(ovx[k], ovy[k]) < 1e-5) { mode[k] = IDLE; sw[k] = 0; }
    } else {
      let tx: number, ty: number, vt: number;
      if (m === FOLLOW) { // circle the light on the koi's own ring, chasing it when it moves
        const R = (0.12 + 0.02 * k) * size, ph = ((k & 1 ? -1 : 1) * 0.08 / R) * clock + k * 1.7;
        const ox0 = Math.min(A - R - 0.04, Math.max(R + 0.04, lx)), oy0 = Math.min(0.96 - R, Math.max(R + 0.04, ly));
        tx = ox0 + R * Math.cos(ph); ty = oy0 + R * Math.sin(ph);
        vt = Math.min(0.4, 0.08 + 1.2 * Math.hypot(tx - sx[k], ty - sy[k]));
      } else if (m === GO) { // after the nearest pellet left in its drop
        const s = koiSpot[k];
        tx = Math.min(A - 0.15, Math.max(0.15, spot[s * 4])); ty = Math.min(0.85, Math.max(0.15, spot[s * 4 + 1]));
        let d = 1e9;
        for (let j = s * 3; j < s * 3 + 3; j++) {
          const o = j * 4;
          if (pel[o + 3] >= 0 || pel[o + 2] < 0) continue;
          const dj = Math.hypot(curPel[o] - sx[k], curPel[o + 1] - sy[k]);
          if (dj < d) { d = dj; tx = curPel[o]; ty = curPel[o + 1]; }
        }
        if (d > 1e8) d = Math.hypot(tx - sx[k], ty - sy[k]);
        vt = Math.min(leg ? 0.45 : 0.32 * spd[k], 0.06 + 0.8 * d);
        if (spot[s * 4 + 3] <= 0 && d > 0.2) { koiSpot[k] = -1; mode[k] = RETURN; } // others ate it first
        else if (spot[s * 4 + 3] <= 0) { // drop eaten: circle it, turning to whichever side is clear
          mode[k] = CIRCLE; cT[k] = clock + CIRC_T;
          let best = -1, prevRoom = 0, nj = -1, nd = 0.15;
          for (let j = 0; j < KOI_N; j++) {
            if (j === k || heads[j * 2] < -5) continue;
            const dj = Math.hypot(heads[j * 2] - sx[k], heads[j * 2 + 1] - sy[k]);
            if (dj < nd) { nd = dj; nj = j; }
          }
          for (const sd of [1, -1]) {
            const qx = sx[k] - sd * RC * Math.sin(sh[k]), qy = sy[k] + sd * RC * Math.cos(sh[k]);
            let room = 2 * Math.min(qx, A - qx, qy, 1 - qy) - 2 * RC; // twice the ring's room to the edges
            for (let j = 0; j < KOI_N; j++) if (j !== k && heads[j * 2] > -5) room = Math.min(room, Math.hypot(heads[j * 2] - qx, heads[j * 2 + 1] - qy));
            // a close tie with a koi right beside or behind: the higher index takes the other side
            const tie = sd === -1 && nj >= 0 && Math.abs(room - prevRoom) < 0.02;
            if (tie ? k > nj : room > best) { best = room; side[k] = sd; cx[k] = qx; cy[k] = qy; }
            prevRoom = room;
          }
          // a koi right beside it: circle away from that koi, so the two peel apart
          if (nj >= 0 && nd < 0.06) {
            const cr = Math.cos(sh[k]) * (heads[nj * 2 + 1] - sy[k]) - Math.sin(sh[k]) * (heads[nj * 2] - sx[k]);
            side[k] = cr > 0 ? -1 : 1;
            cx[k] = sx[k] - side[k] * RC * Math.sin(sh[k]); cy[k] = sy[k] + side[k] * RC * Math.cos(sh[k]);
          }
          // never the same ring as a koi already circling here: take the other side
          for (let j = 0; j < KOI_N; j++) {
            if (j === k || mode[j] !== CIRCLE || Math.hypot(cx[j] - cx[k], cy[j] - cy[k]) > RC) continue;
            side[k] = -side[k];
            cx[k] = sx[k] - side[k] * RC * Math.sin(sh[k]); cy[k] = sy[k] + side[k] * RC * Math.cos(sh[k]);
            break;
          }
          // the whole ring stays inside the pond
          cx[k] = Math.min(A - RC - 0.04, Math.max(RC + 0.04, cx[k]));
          cy[k] = Math.min(1 - RC - 0.04, Math.max(RC + 0.04, cy[k]));
        }
      } else if (m === CIRCLE) { // chase a point a little ahead on the ring
        const a = Math.atan2(sy[k] - cy[k], sx[k] - cx[k]) + side[k] * 0.5;
        tx = cx[k] + RC * Math.cos(a); ty = cy[k] + RC * Math.sin(a);
        vt = 0.08 * spd[k];
        // two rings cross and two koi meet going the same way: the higher index stops circling
        let crowd = false;
        for (let j = 0; j < k; j++) if (heads[j * 2] > -5 && Math.hypot(heads[j * 2] - sx[k], heads[j * 2 + 1] - sy[k]) < 0.05 && Math.cos(sh[j] - sh[k]) > 0.3) crowd = true;
        if (clock > cT[k] || crowd) { mode[k] = RETURN; koiSpot[k] = -1; }
      } else { // RETURN: back to where it left the route; normal koi calmly, legends quickly
        tx = bx; ty = by;
        const d = Math.hypot(bx - sx[k], by - sy[k]);
        let cap = 0.3;
        if (!leg) cap = Math.max(0.04, (1.5 * vb) / Math.max(rr[k], 0.05)); // 1.5x the route's own pace here
        vt = Math.min(cap, vb + 0.5 * d);
        if (d > 0.05) vt = Math.max(0.035, vt);
        // the route picks up speed as the koi closes in from behind, so the two meet at one pace
        rg[k] = 1 - 0.7 * smooth(0.02, 0.15, d);
        if (d < 0.008 && (vb < 1e-4 || Math.abs(wrapA(Math.atan2(vby, vbx) - sh[k])) < 0.03)) mode[k] = HAND; // offset taken after this step's move, below
      }
      const ins = RMIN + 0.04; // targets stay far enough inside that an overshoot can turn in time
      tx = Math.min(A - ins, Math.max(ins, tx));
      ty = Math.min(1 - ins, Math.max(ins, ty));
      // steer: toward the target, pushed away from any koi within 0.12, and ease off behind one
      let ux = tx - sx[k], uy = ty - sy[k];
      const d = Math.hypot(ux, uy) || 1e-9;
      ux /= d; uy /= d;
      const hx = Math.cos(sh[k]), hy = Math.sin(sh[k]);
      const near = mode[k] === GO ? Math.min(1, d / 0.15) : 1; // close to its food: go for it
      for (let j = 0; j < KOI_N; j++) {
        if (j === k || heads[j * 2] < -5) continue;
        const ex = sx[k] - heads[j * 2], ey = sy[k] - heads[j * 2 + 1], r = Math.hypot(ex, ey);
        if (r < 0.12 && r > 1e-6) {
          const f = (3 * near * (1 - r / 0.12)) / r;
          ux += ex * f; uy += ey * f;
          // following one going my way (side by side: the higher index yields): drop back.
          // Meeting head on: keep speed, so there is the pace to turn aside.
          const ahead = -(ex * hx + ey * hy);
          // (closer than 0.05 it keeps its pace instead: speed is what lets it steer clear)
          if (r > 0.05 && Math.cos(sh[j] - sh[k]) > 0.3 && (ahead > 0.3 * r || (ahead > -0.3 * r && k > j))) vt *= 1 - near * 0.85 * (1 - r / 0.12);
        }
      }
      // and away from the pond's edges
      const W = 0.12, ex0 = sx[k], ex1 = A - sx[k], ey0 = sy[k], ey1 = 1 - sy[k];
      const wp = 4 * near; // eases off close to its own food, which may lie near an edge
      if (ex0 < W) ux += wp * (1 - ex0 / W); if (ex1 < W) ux -= wp * (1 - ex1 / W);
      if (ey0 < W) uy += wp * (1 - ey0 / W); if (ey1 < W) uy -= wp * (1 - ey1 / W);
      const e = wrapA(Math.atan2(uy, ux) - sh[k]), wmax = sv[k] / RMIN; // never tighter than RMIN
      // a target inside the turning circle can't be reached by turning toward it (the koi would
      // orbit it): swim on straight to make room, or with no room ahead loop round the other way
      const cx0 = Math.cos(sh[k]), cy0 = Math.sin(sh[k]), sg = e >= 0 ? 1 : -1;
      const inCircle = Math.hypot(tx - (sx[k] - sg * RMIN * cy0), ty - (sy[k] + sg * RMIN * cx0)) < RMIN;
      const room = Math.min(cx0 > 0 ? ex1 / cx0 : cx0 < 0 ? ex0 / -cx0 : 9, cy0 > 0 ? ey1 / cy0 : cy0 < 0 ? ey0 / -cy0 : 9);
      const toMid = (cx0 * (0.5 - sy[k]) - cy0 * (A / 2 - sx[k])) >= 0 ? 1 : -1; // turning toward open water
      const nearWall = Math.min(ex0, ex1, ey0, ey1) < W; // near an edge the push away from it decides
      let turn = !inCircle || nearWall ? e : room > 3 * RMIN ? 0 : toMid * Math.PI;
      // edges always win: a koi keeps at least one of its two full-rate turning circles inside the
      // pond. Once the better one is about to touch an edge it turns onto it, and riding that circle
      // keeps it inside, corners included.
      const fit = (sg2: number) => {
        const qx = sx[k] - sg2 * RMIN * cy0, qy = sy[k] + sg2 * RMIN * cx0;
        return Math.min(qx, A - qx, qy, 1 - qy) - RMIN;
      };
      const fl = fit(1), fr = fit(-1);
      // the rate of turn eases toward what is wanted (~0.1 s), so small wobbles in the wanted
      // direction (a koi alongside, a moving target) never show as a jittery heading; at an edge
      // it turns at full rate at once
      const best = Math.max(fl, fr);
      if (best < 0.03 && !edge[k]) edge[k] = fl >= fr ? 1 : -1; // pick a side once, keep it until clear
      else if (best > 0.06) edge[k] = 0;
      if (edge[k]) om[k] = edge[k] * wmax;
      else om[k] += (Math.max(-wmax, Math.min(wmax, 4 * turn)) - om[k]) * Math.min(1, 10 * dt);
      om[k] = Math.max(-wmax, Math.min(wmax, om[k]));
      sh[k] += om[k] * dt;
      sv[k] += Math.max(-0.4 * dt, Math.min(0.3 * dt, vt - sv[k]));
      sx[k] += Math.cos(sh[k]) * sv[k] * dt;
      sy[k] += Math.sin(sh[k]) * sv[k] * dt;
      // the swim starts exactly where the route is, so it takes over at once; only the depth eases
      if (mode[k] !== HAND) { sw[k] = 1; sz[k] = Math.min(1, sz[k] + dt); }
      else { // just lined up
        ofx[k] = sx[k] - bx; ofy[k] = sy[k] - by;
        ovx[k] = Math.cos(sh[k]) * sv[k] - vbx; ovy[k] = Math.sin(sh[k]) * sv[k] - vby;
      }
    }
    // the route pauses while the koi is away, creeps on while it comes back
    const ws = sw[k] * sw[k] * (3 - 2 * sw[k]);
    let goal = mode[k] === HAND ? 1 : mode[k] === RETURN ? 1 - (1 - rg[k]) * ws : 1 - ws;
    // routes overlap: drop back (never slower than 0.03 pond/s) rather than swim as one
    if ((mode[k] === IDLE || mode[k] >= RETURN) && behindAnother(k)) goal *= Math.max(0.4, Math.min(1, (0.03 * rr[k]) / Math.max(vb, 1e-6)));
    rr[k] += (goal - rr[k]) * Math.min(1, 3 * dt);
    lDel[k] += (1 - rr[k]) * dt;
    if (mode[k] === IDLE || mode[k] === HAND) { // on (or riding) the route: where it is after this step
      pathAt(k, clock - lDel[k], A);
      sx[k] = ox + (mode[k] === HAND ? ofx[k] : 0);
      sy[k] = oy + (mode[k] === HAND ? ofy[k] : 0);
    }
    if (rec) {
      const i = hHead * KOI_N + k;
      hX[i] = sx[k]; hY[i] = sy[k]; hW[i] = sw[k]; hZ[i] = sz[k]; hD[i] = lDel[k];
    }
  }
}

/** True if koi k is close behind another koi heading the same way (side by side: higher index yields). */
function behindAnother(k: number) {
  const hx = heads[k * 2], hy = heads[k * 2 + 1], c = Math.cos(sh[k]), s = Math.sin(sh[k]);
  for (let j = 0; j < KOI_N; j++) {
    if (j === k || heads[j * 2] < -5) continue;
    const ex = heads[j * 2] - hx, ey = heads[j * 2 + 1] - hy, r = Math.hypot(ex, ey);
    if (r > 0.08 || Math.cos(sh[j] - sh[k]) < 0.5) continue;
    const ahead = ex * c + ey * s;
    if (ahead > 0.3 * r || (ahead > -0.3 * r && k > j)) return true;
  }
  return false;
}

/** Recorded swim of koi k at clock tau (hxo, hyo, lud) and its blend weight. Lookups go back in time. */
function swimAt(k: number, tau: number): number {
  if (!hCount) { lud = lDel[k]; return 0; }
  while (hc < hCount - 1 && hT[(hHead - hc + LH) % LH] > tau) hc++;
  const i0 = (hHead - hc + LH) % LH, a = i0 * KOI_N + k;
  if (hc === 0 && tau >= hT[i0]) { // since the last record: between it and the live state
    const f = simT > hT[i0] ? Math.min(1, (tau - hT[i0]) / (simT - hT[i0])) : 1;
    hxo = hX[a] + (sx[k] - hX[a]) * f;
    hyo = hY[a] + (sy[k] - hY[a]) * f;
    lud = hD[a] + (lDel[k] - hD[a]) * f;
    hzo = hZ[a] + (sz[k] - hZ[a]) * f;
    return hW[a] + (sw[k] - hW[a]) * f;
  }
  if (hT[i0] > tau) { // older than the whole record
    hxo = hX[a]; hyo = hY[a]; lud = hD[a]; hzo = hZ[a];
    return hW[a];
  }
  const i1 = (i0 + 1) % LH, b = i1 * KOI_N + k, f = (tau - hT[i0]) / (hT[i1] - hT[i0]);
  hxo = hX[a] + (hX[b] - hX[a]) * f;
  hyo = hY[a] + (hY[b] - hY[a]) * f;
  lud = hD[a] + (hD[b] - hD[a]) * f;
  hzo = hZ[a] + (hZ[b] - hZ[a]) * f;
  return hW[a] + (hW[b] - hW[a]) * f;
}

// ---- spine -----------------------------------------------------------------
const spine = new Float32Array(KOI_N * 30); // unsorted x, y, r
const depth = new Float32Array(KOI_N);
const order = new Int8Array(KOI_N);
const DT = 1 / 90;

/** wx, wy: wand position; dipped: wand is in the water (its light lures the koi). */
export function updateKoi(clock: number, A: number, size: number, wx: number, wy: number, dipped: boolean) {
  const t = ((clock % LOOP) + LOOP) % LOOP;
  pondA = A;
  sampleSwim(clock, A, size, wx, wy, dipped);
  for (let k = 0; k < KOI_N; k++) {
    hc = 0;
    const K = KOI[k], b = k * 30, seg = (K.len * size) / 9;
    if (k === LEG && !(clock > legT0 - 2 && clock - lDel[LEG] < legT0 + VISIT + 8)) { // idle legend: park offscreen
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
  hc = 0;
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
