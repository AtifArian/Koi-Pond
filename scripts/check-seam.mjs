// Seam check: the day cycle must not jump when it wraps (DAY -> 0); koi routes must be smooth,
// never stall, turn gently enough that a body never folds, and stay on screen.
// Run: npm run check
import { build } from 'esbuild';

const r = await build({
  stdin: { contents: "export * from './src/timeline'; export * as koi from './src/koi'; export { rng } from './src/staticLayer';", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', write: false,
});
const m = await import('data:text/javascript,' + encodeURIComponent(r.outputFiles[0].text));
const { DAY, pal, palette, koi, rng } = m;
const dt = 1 / 60;
let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fail++; };
// drawn bodies: sharpest joint, and whole-body curl (angle between the head and tail ends; a koi
// on too tight a circle wraps into a ring even when every joint is gentle)
const body = (st) => {
  const d = koi.koiData, ang = (ax, ay, bx, by) => Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
  for (let k = 0; k < koi.KOI_N; k++) {
    const o = k * 40;
    if (d[o] < -5) continue; // parked legend
    for (let j = 1; j < 9; j++) { const q = o + j * 4; st.fold = Math.max(st.fold, ang(d[q] - d[q - 4], d[q + 1] - d[q - 3], d[q + 4] - d[q], d[q + 5] - d[q + 1])); }
    st.curl = Math.max(st.curl, ang(d[o] - d[o + 8], d[o + 1] - d[o + 9], d[o + 24] - d[o + 32], d[o + 25] - d[o + 33]));
  }
};
const deg = (r) => (r * 180 / Math.PI).toFixed(0);
const LEN = [0.25, 0.23, 0.2, 0.24]; // koi body lengths (src/koi.ts KOI)

// 1. palette: the wrap step must be no bigger than the biggest ordinary frame step
const snap = (t) => { palette(t); return Array.from(pal); };
const diff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
let maxStep = 0, prev = snap(0);
for (let t = dt; t < DAY - dt / 2; t += dt) { const cur = snap(t); maxStep = Math.max(maxStep, diff(cur, prev)); prev = cur; }
const wrap = diff(snap(DAY - dt), snap(0));
check(wrap <= maxStep * 1.05, `palette wrap step ${wrap.toFixed(4)} <= largest frame step ${maxStep.toFixed(4)}`);
check(diff(snap(DAY - 1e-6), snap(0)) < 1e-4, 'palette is continuous at DAY -> 0');

// 2. koi: check every route in every variant by trying many seeds
let kMax = 0, kSum = 0, n = 0, inside = true, minSpeed = 1e9, minRadius = 1e9; const b2 = { fold: 0, curl: 0 };
for (const A of [16 / 9, 1, 9 / 16]) {
  for (let sd = 1; sd <= 40; sd++) {
    koi.initKoi(rng(sd * 7919));
    const size = A < 1 ? 0.45 + 0.55 * A : 1; // as main.ts: koi drawn smaller on portrait
    const head = (clock) => { koi.updateKoi(clock, A, size, 0, 0, false); return Array.from(koi.heads).slice(0, koi.LEG * 2); }; // legend slot parked offscreen
    for (let c = 100; c < 140; c += 0.1) {
      const a = head(c), b = head(c + dt), e = head(c + 2 * dt);
      const st = diff(a, b);
      kMax = Math.max(kMax, st); kSum += st; n++;
      for (let i = 0; i < a.length; i += 2) {
        inside &&= a[i] >= 0.02 && a[i] <= A - 0.02 && a[i + 1] >= 0.02 && a[i + 1] <= 0.98;
        const v1x = b[i] - a[i], v1y = b[i + 1] - a[i + 1], v2x = e[i] - b[i], v2y = e[i + 1] - b[i + 1];
        const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
        minSpeed = Math.min(minSpeed, l1 / dt);
        const turn = Math.abs(Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y));
        if (turn > 1e-9) minRadius = Math.min(minRadius, (l1 + l2) / 2 / turn / (0.25 * size)); // in body lengths
      }
      body(b2);
    }
  }
}
check(kMax < (kSum / n) * 6, `koi frame steps smooth: max ${kMax.toFixed(4)} vs mean ${(kSum / n).toFixed(4)}`);
check(inside, 'koi heads stay inside the pond (landscape, square, portrait; 40 seeds)');
check(minSpeed > 0.02, `koi never stall: min speed ${minSpeed.toFixed(3)} pond/s`);
check(minRadius > 0.3, `koi turns are gentle: tightest radius ${minRadius.toFixed(2)} body lengths`);
check(b2.fold < Math.PI / 3, `koi bodies never fold: sharpest spine joint ${deg(b2.fold)} deg`);
check(b2.curl < 2.6, `koi never curl into a ring: worst head-to-tail bend ${deg(b2.curl)} deg`);

// 3. feeding: seven drops placed at once (one in a corner) all get eaten, and the koi stay smooth
// and inside the pond while chasing them
{
  const A = 16 / 9;
  let worst = 0, jump = 0, stack = 0, in3 = true; const b3 = { fold: 0, curl: 0 };
  for (let sd = 1; sd <= 10; sd++) {
    koi.initKoi(rng(sd * 104729));
    let eaten = 0, prev = null, sum = 0, cnt = 0, mx = 0;
    const close = new Array(koi.LEG * koi.LEG).fill(0);
    const drops = [[0.3, 0.3], [1.4, 0.7], [0.9, 0.5], [0.2, 0.8], [1.6, 0.2], [0.8, 0.15], [A - 0.05, 0.05]];
    for (let f = 0; f < 60 * 40; f++) {
      const c = 1000 + sd * 100 + f / 60; // own time range per pond: feeding state is module-wide
      koi.updateKoi(c, A, 1, 0, 0, false);
      if (f === 0) drops.forEach(([x, y], i) => koi.feed(x, y, c + i * 0.15));
      koi.updatePellets(c, () => eaten++);
      const h = Array.from(koi.heads).slice(0, koi.LEG * 2);
      if (prev) { const st = diff(h, prev); mx = Math.max(mx, st); sum += st; cnt++; }
      body(b3);
      for (let i = 0; i < h.length; i += 2) in3 &&= h[i] > 0.01 && h[i] < A - 0.01 && h[i + 1] > 0.01 && h[i + 1] < 0.99;
      for (let a = 0; a < koi.LEG; a++) for (let b = a + 1; b < koi.LEG; b++) {
        const i = a * koi.LEG + b;
        close[i] = Math.hypot(h[2 * a] - h[2 * b], h[2 * a + 1] - h[2 * b + 1]) < 0.04 ? close[i] + 1 / 60 : 0;
        stack = Math.max(stack, close[i]);
      }
      prev = h;
    }
    worst = Math.max(worst, 21 - eaten);
    jump = Math.max(jump, mx / (sum / cnt));
  }
  check(worst <= 2, `koi eat seven drops placed at once (at most ${worst} of 21 pellets left, 10 ponds)`);
  check(in3, 'feeding koi stay inside the pond (a drop in a corner too)');
  check(jump < 12, `koi glide between drops (largest frame step ${jump.toFixed(1)}x the mean)`);
  check(stack < 1, `feeding koi never stack up (longest two heads within 0.04: ${stack.toFixed(2)} s)`);
  check(b3.fold < Math.PI / 3 && b3.curl < 2.6, `feeding koi bodies stay smooth (sharpest joint ${deg(b3.fold)} deg, worst curl ${deg(b3.curl)} deg)`);
}

// 4. after eating, a koi drifts back to where it left its route (no dash to catch the route up)
{
  const A = 16 / 9;
  let worst = 0;
  for (let sd = 1; sd <= 10; sd++) {
    koi.initKoi(rng(sd * 7));
    const at = (c) => { koi.updateKoi(c, A, 1, 0, 0, false); return Array.from(koi.heads).slice(0, koi.LEG * 2); };
    // typical route speed per koi
    const base = new Array(koi.LEG).fill(0);
    for (let c = 5000 + sd * 100; c < 5030 + sd * 100; c += 0.5) { const a = at(c), b = at(c + 1 / 60); for (let k = 0; k < koi.LEG; k++) base[k] = Math.max(base[k], Math.hypot(b[2 * k] - a[2 * k], b[2 * k + 1] - a[2 * k + 1]) * 60); }
    const t0 = 5040 + sd * 100, h0 = at(t0);
    koi.feed(h0[0] + 0.45, Math.min(0.85, h0[1] + 0.2), t0); // food a little way from koi 0
    for (let f = 1; f < 60 * 14; f++) {
      const c = t0 + f / 60, a = at(c - 1 / 60), b = at(c);
      koi.updatePellets(c, () => {});
      if (f / 60 < 6) continue; // the return leg: 6..14 s after the drop
      for (let k = 0; k < koi.LEG; k++) worst = Math.max(worst, Math.hypot(b[2 * k] - a[2 * k], b[2 * k + 1] - a[2 * k + 1]) * 60 / base[k]);
    }
  }
  check(worst < 2, `koi return to their route calmly (fastest return ${worst.toFixed(2)}x their top route speed)`);
}

// 5. same after following the wand's light: hold it by a koi, drag it, lift it, watch the return
// (10 landscape ponds, 5 portrait)
{
  let worst = 0, followed = 0, wRad = 1e9, in5 = true; const b5 = { fold: 0, curl: 0 };
  for (let run = 0; run < 15; run++) {
    const sd = run + 1, A = run < 10 ? 16 / 9 : 9 / 16, size = A < 1 ? 0.45 + 0.55 * A : 1;
    koi.initKoi(rng(sd * 13));
    const t = 9000 + sd * 100;
    const step = (c, wx, wy, dip) => { koi.updateKoi(c, A, size, wx, wy, dip); return Array.from(koi.heads).slice(0, koi.LEG * 2); };
    const base = new Array(koi.LEG).fill(0);
    let prev = step(t, 0, 0, false), pv = null;
    for (let f = 1; f < 60 * 20; f++) { const h = step(t + f / 60, 0, 0, false); for (let k = 0; k < koi.LEG; k++) base[k] = Math.max(base[k], Math.hypot(h[2 * k] - prev[2 * k], h[2 * k + 1] - prev[2 * k + 1]) * 60); prev = h; }
    const t1 = t + 20, x0 = prev[0] + 0.05, y0 = prev[1];
    for (let f = 0; f < 60 * 30; f++) {
      // hold the wand still for 4 s, drag it in a sweep for 4 s, lift it
      const s = Math.max(0, f / 60 - 4), wx = Math.min(A - 0.03, Math.max(0.03, x0 + 0.3 * Math.sin(s * 1.3))), wy = y0 + 0.15 * (1 - Math.cos(s * 1.3)) * (y0 > 0.5 ? -1 : 1);
      const c = t1 + f / 60, h = step(c, wx, wy, f < 60 * 8);
      if (f === 60 * 4) followed += Math.hypot(h[0] - wx, h[1] - wy) < 0.25 ? 1 : 0; // koi circle the light at 0.12..0.18
      if (f > 60 * 9.5) for (let k = 0; k < koi.LEG; k++) worst = Math.max(worst, Math.hypot(h[2 * k] - prev[2 * k], h[2 * k + 1] - prev[2 * k + 1]) * 60 / base[k]);
      // the whole time: head path turns no tighter than a route does, bodies never fold
      const v = h.map((x, i) => x - prev[i]);
      if (pv) for (let i = 0; i < v.length; i += 2) {
        const l1 = Math.hypot(pv[i], pv[i + 1]), l2 = Math.hypot(v[i], v[i + 1]);
        const turn = Math.abs(Math.atan2(pv[i] * v[i + 1] - pv[i + 1] * v[i], pv[i] * v[i] + pv[i + 1] * v[i + 1]));
        if (turn > 1e-9 && l1 + l2 > 1e-5) wRad = Math.min(wRad, (l1 + l2) / 2 / turn / (LEN[i / 2] * size)); // own body lengths
        in5 &&= h[i] > 0.01 && h[i] < A - 0.01 && h[i + 1] > 0.01 && h[i + 1] < 0.99;
      }
      pv = v;
      body(b5);
      prev = h;
    }
  }
  check(followed >= 12, `koi follow the dipped wand (${followed} of 15 ponds)`);
  check(in5, 'following and leaving the wand, koi stay inside the pond (landscape and portrait)');
  check(worst < 2, `after the wand lifts, koi return calmly (fastest ${worst.toFixed(2)}x their top route speed)`);
  check(wRad > 0.3, `following and leaving the wand, koi turn gently (tightest radius ${wRad.toFixed(2)} body lengths)`);
  check(b5.fold < Math.PI / 3 && b5.curl < 2.6, `following and leaving the wand, bodies stay smooth (sharpest joint ${deg(b5.fold)} deg, worst curl ${deg(b5.curl)} deg)`);
}

// 6. the legends feed too: their long bodies must stay smooth through the eat and the quick return
{
  const A = 16 / 9, b6 = { fold: 0, curl: 0 };
  let ate = 0;
  for (const kind of [4, 5]) for (let sd = 1; sd <= 4; sd++) {
    koi.initKoi(rng(sd * 31 + kind));
    const t = 20000 + kind * 1000 + sd * 100;
    koi.summonLegend(kind, t - 12, rng(sd)); // mid-crossing at t
    const L = koi.LEG * 2;
    for (let f = 0; f < 60; f++) koi.updateKoi(t + f / 60, A, 1, 0, 0, false);
    const hx = koi.heads[L], hy = koi.heads[L + 1];
    koi.updateKoi(t + 1 + 1 / 60, A, 1, 0, 0, false);
    const vx = koi.heads[L] - hx, vy = koi.heads[L + 1] - hy, v = Math.hypot(vx, vy) || 1;
    // food just ahead of the legend, nudged inward; koi kept away so it is the legend's
    koi.feed(Math.min(A - 0.15, Math.max(0.15, hx + (vx / v) * 0.2)), Math.min(0.85, Math.max(0.15, hy + (vy / v) * 0.2)), t + 1);
    let mine = 0;
    for (let f = 2; f < 60 * 14; f++) {
      const c = t + 1 + f / 60;
      koi.updateKoi(c, A, 1, 0, 0, false);
      koi.updatePellets(c, (x, y) => { if (Math.hypot(koi.heads[L] - x, koi.heads[L + 1] - y) < 0.04) mine = 1; });
      body(b6);
    }
    ate += mine;
  }
  check(ate >= 6, `the legends come for food too (${ate} of 8)`);
  check(b6.fold < Math.PI / 3 && b6.curl < 2.6, `legend bodies stay smooth while feeding (sharpest joint ${deg(b6.fold)} deg, worst curl ${deg(b6.curl)} deg)`);
}

// 7. no jitter at any refresh rate: count zigzags (the head path turning left, right, left on
// consecutive frames) while koi feed and follow the wand, at 60 Hz and at 144 Hz with uneven frames
{
  const A = 16 / 9;
  let worst = 0;
  for (const [fps, noise] of [[60, 0], [144, 0.25]]) {
    let zig = 0, frames = 0;
    for (let sd = 1; sd <= 4; sd++) {
      koi.initKoi(rng(sd * 977));
      const rnd = rng(sd), c0 = 30000 + fps * 100 + sd * 200;
      let c = c0, prev = null, prev2 = null;
      const last = new Array(koi.LEG).fill(0);
      for (let f = 0; f < fps * 30; f++) {
        c += (1 / fps) * (1 + noise * (rnd() * 2 - 1));
        const t = c - c0;
        koi.updateKoi(c, A, 1, 0.8 + 0.3 * Math.sin(t * 0.8), 0.5 + 0.2 * Math.sin(t * 1.1), t > 16 && t < 26);
        if (f === 0) [[0.3, 0.3], [1.4, 0.7], [0.9, 0.5], [0.2, 0.8], [1.6, 0.2], [0.8, 0.15]].forEach(([x, y]) => koi.feed(x, y, c));
        koi.updatePellets(c, () => {});
        const h = Array.from(koi.heads).slice(0, koi.LEG * 2);
        if (prev2) for (let k = 0; k < koi.LEG; k++) {
          const ax = prev[2 * k] - prev2[2 * k], ay = prev[2 * k + 1] - prev2[2 * k + 1], bx = h[2 * k] - prev[2 * k], by = h[2 * k + 1] - prev[2 * k + 1];
          const tn = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
          if (Math.abs(tn) > 0.004 && Math.abs(last[k]) > 0.004 && Math.sign(tn) !== Math.sign(last[k])) zig++;
          last[k] = tn;
        }
        frames += koi.LEG;
        prev2 = prev; prev = h;
      }
    }
    worst = Math.max(worst, (zig / frames) * 1000);
  }
  check(worst < 0.5, `koi never jitter, at 60 Hz or 144 Hz with uneven frames (${worst.toFixed(2)} zigzags per 1000 koi-frames)`);
}

process.exit(fail ? 1 : 0);
