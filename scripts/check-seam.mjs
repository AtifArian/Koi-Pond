// Seam check: nothing may jump when the day wraps (DAY -> 0) or the motion loop wraps.
// Run: npm run check
import { build } from 'esbuild';

const r = await build({
  stdin: { contents: "export * from './src/timeline'; export * as koi from './src/koi';", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', write: false,
});
const m = await import('data:text/javascript,' + encodeURIComponent(r.outputFiles[0].text));
const { DAY, LOOP, pal, palette, koi } = m;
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

// 2. koi: same pose a whole DAY apart, and no jump across the seam
const pose = (clock) => { koi.updateKoi(clock, 16 / 9, 1, 0, 0, false); return Array.from(koi.koiData); };
check(diff(pose(0), pose(DAY)) < 1e-4, 'koi pose at 0 s equals pose at DAY');
check(diff(pose(LOOP), pose(0)) < 1e-4, 'koi pose at 0 s equals pose at LOOP');
// (koiData is in depth order, which swaps when koi cross; compare unsorted heads for steps)
const head = (clock) => { koi.updateKoi(clock, 16 / 9, 1, 0, 0, false); return Array.from(koi.heads); };
const kWrap = diff(head(DAY - dt), head(DAY));
let kMax = 0;
for (let c = 0.25; c < LOOP; c += 0.25) kMax = Math.max(kMax, diff(head(c), head(c + dt)));
check(kWrap <= kMax * 1.05, `koi head wrap step ${kWrap.toFixed(4)} <= largest sampled frame step ${kMax.toFixed(4)}`);

process.exit(fail ? 1 : 0);
