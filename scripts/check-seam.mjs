// Seam check: the day cycle must not jump when it wraps (DAY -> 0); koi must wander smoothly,
// stay on screen, and not repeat.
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

// 2. koi: smooth (no frame step much bigger than typical), on screen, and not repeating
const A = 16 / 9;
koi.initKoi(rng(12345));
const head = (clock) => { koi.updateKoi(clock, A, 1, 0, 0, false); return Array.from(koi.heads).slice(0, koi.LEG * 2); }; // legend slot parked offscreen
let kMax = 0, kSum = 0, n = 0, inside = true;
for (let c = 100; c < 400; c += 0.5) {
  const a = head(c), b = head(c + dt);
  const st = diff(a, b);
  kMax = Math.max(kMax, st); kSum += st; n++;
  for (let i = 0; i < a.length; i += 2) inside &&= a[i] >= 0 && a[i] <= A && a[i + 1] >= 0 && a[i + 1] <= 1;
}
check(kMax < (kSum / n) * 6, `koi frame steps smooth: max ${kMax.toFixed(4)} vs mean ${(kSum / n).toFixed(4)}`);
check(inside, 'koi heads stay inside the pond over 300 s');
check(diff(head(100), head(100 + DAY)) > 0.02, 'koi do not repeat with the day cycle');

process.exit(fail ? 1 : 0);
