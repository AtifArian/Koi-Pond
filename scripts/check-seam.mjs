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

// 1. palette: the wrap step must be no bigger than the biggest ordinary frame step
const snap = (t) => { palette(t); return Array.from(pal); };
const diff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
let maxStep = 0, prev = snap(0);
for (let t = dt; t < DAY - dt / 2; t += dt) { const cur = snap(t); maxStep = Math.max(maxStep, diff(cur, prev)); prev = cur; }
const wrap = diff(snap(DAY - dt), snap(0));
check(wrap <= maxStep * 1.05, `palette wrap step ${wrap.toFixed(4)} <= largest frame step ${maxStep.toFixed(4)}`);
check(diff(snap(DAY - 1e-6), snap(0)) < 1e-4, 'palette is continuous at DAY -> 0');

// 2. koi: check every route in every variant by trying many seeds
let kMax = 0, kSum = 0, n = 0, inside = true, minSpeed = 1e9, minRadius = 1e9, fold = 0;
for (const A of [16 / 9, 1, 9 / 16]) {
  for (let sd = 1; sd <= 40; sd++) {
    koi.initKoi(rng(sd * 7919));
    const head = (clock) => { koi.updateKoi(clock, A, A < 1 ? 0.45 + 0.55 * A : 1, 0, 0, false); return Array.from(koi.heads).slice(0, koi.LEG * 2); }; // legend slot parked offscreen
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
        if (turn > 1e-9) minRadius = Math.min(minRadius, (l1 + l2) / 2 / turn);
      }
      // the drawn spine: no joint bends more than 60 degrees
      for (let k = 0; k < koi.LEG; k++) for (let j = 1; j < 9; j++) {
        const o = k * 40 + j * 4; // koiData is draw-ordered, legend parked: check all non-parked
        const d = koi.koiData;
        if (d[o] < -5) continue;
        const ax = d[o] - d[o - 4], ay = d[o + 1] - d[o - 3], bx = d[o + 4] - d[o], by = d[o + 5] - d[o + 1];
        fold = Math.max(fold, Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)));
      }
    }
  }
}
check(kMax < (kSum / n) * 6, `koi frame steps smooth: max ${kMax.toFixed(4)} vs mean ${(kSum / n).toFixed(4)}`);
check(inside, 'koi heads stay inside the pond (landscape, square, portrait; 40 seeds)');
check(minSpeed > 0.02, `koi never stall: min speed ${minSpeed.toFixed(3)} pond/s`);
check(minRadius > 0.04, `koi turns are gentle: tightest radius ${minRadius.toFixed(3)} (body ~0.25)`);
check(fold < Math.PI / 3, `koi bodies never fold: sharpest spine joint ${(fold * 180 / Math.PI).toFixed(0)} deg`);

// 3. feeding: six drops placed at once all get eaten, and the koi stay smooth while chasing them
{
  const A = 16 / 9;
  let worst = 0, jump = 0;
  for (let sd = 1; sd <= 10; sd++) {
    koi.initKoi(rng(sd * 104729));
    let eaten = 0, prev = null, sum = 0, cnt = 0, mx = 0;
    const drops = [[0.3, 0.3], [1.4, 0.7], [0.9, 0.5], [0.2, 0.8], [1.6, 0.2], [0.8, 0.15]];
    for (let f = 0; f < 60 * 40; f++) {
      const c = 1000 + sd * 100 + f / 60; // own time range per pond: feeding state is module-wide
      koi.updateKoi(c, A, 1, 0, 0, false);
      if (f === 0) drops.forEach(([x, y], i) => koi.feed(x, y, c + i * 0.15));
      koi.updatePellets(c, () => eaten++);
      const h = Array.from(koi.heads).slice(0, koi.LEG * 2);
      if (prev) { const st = diff(h, prev); mx = Math.max(mx, st); sum += st; cnt++; }
      prev = h;
    }
    worst = Math.max(worst, 18 - eaten);
    jump = Math.max(jump, mx / (sum / cnt));
  }
  check(worst <= 2, `koi eat six drops placed at once (at most ${worst} of 18 pellets left, 10 ponds)`);
  check(jump < 12, `koi glide between drops (largest frame step ${jump.toFixed(1)}x the mean)`);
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

// 5. same after following the wand's light: hold it by a koi for 6 s, lift it, watch the return
{
  const A = 16 / 9;
  let worst = 0, followed = 0;
  for (let sd = 1; sd <= 10; sd++) {
    koi.initKoi(rng(sd * 13));
    const t = 9000 + sd * 100;
    const step = (c, wx, wy, dip) => { koi.updateKoi(c, A, 1, wx, wy, dip); return Array.from(koi.heads).slice(0, koi.LEG * 2); };
    const base = new Array(koi.LEG).fill(0);
    let prev = step(t, 0, 0, false);
    for (let f = 1; f < 60 * 20; f++) { const h = step(t + f / 60, 0, 0, false); for (let k = 0; k < koi.LEG; k++) base[k] = Math.max(base[k], Math.hypot(h[2 * k] - prev[2 * k], h[2 * k + 1] - prev[2 * k + 1]) * 60); prev = h; }
    const t1 = t + 20, wx = prev[0] + 0.05, wy = prev[1];
    for (let f = 0; f < 60 * 26; f++) {
      const c = t1 + f / 60, h = step(c, wx, wy, f < 60 * 6);
      if (f === 60 * 5) followed += Math.hypot(h[0] - wx, h[1] - wy) < 0.15 ? 1 : 0;
      if (f > 60 * 6) for (let k = 0; k < koi.LEG; k++) worst = Math.max(worst, Math.hypot(h[2 * k] - prev[2 * k], h[2 * k + 1] - prev[2 * k + 1]) * 60 / base[k]);
      prev = h;
    }
  }
  check(followed >= 8, `koi follow the dipped wand (${followed} of 10 ponds)`);
  check(worst < 2, `after the wand lifts, koi return calmly (fastest ${worst.toFixed(2)}x their top route speed)`);
}

process.exit(fail ? 1 : 0);
