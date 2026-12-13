import { build } from 'esbuild';
const load = async (path) => { const r = await build({ stdin: { contents: `export * as koi from '${path}'; export { rng } from './src/staticLayer';`, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', write: false }); return import('data:text/javascript,' + encodeURIComponent(r.outputFiles[0].text)); };
const A = 16 / 9;
async function bench(label, path) {
  const { koi, rng } = await load(path);
  const res = {};
  for (const sc of ['idle', 'feeding', 'wand']) {
    koi.initKoi(rng(42));
    let c = 50000; const n = 60 * 40;
    // warm up
    for (let f = 0; f < 600; f++) { c += 1 / 60; koi.updateKoi(c, A, 1, 0, 0, false); koi.updatePellets(c, () => {}); }
    if (sc === 'feeding') [[0.3,0.3],[1.4,0.7],[0.9,0.5],[0.2,0.8]].forEach(([x,y]) => koi.feed(x, y, c));
    const times = [];
    for (let f = 0; f < n; f++) {
      c += 1 / 60;
      const t = f / 60, dip = sc === 'wand' && t < 20;
      const t0 = performance.now();
      koi.updateKoi(c, A, 1, 0.8 + 0.3 * Math.sin(t), 0.5, dip);
      koi.updatePellets(c, () => {});
      times.push(performance.now() - t0);
      if (sc === 'feeding' && f % 300 === 0) koi.feed(0.3 + (f % 7) * 0.2, 0.3 + (f % 3) * 0.2, c);
    }
    times.sort((a, b) => a - b);
    res[sc] = `mean ${(times.reduce((a, b) => a + b) / n * 1000).toFixed(0)}µs p99 ${(times[Math.floor(n * 0.99)] * 1000).toFixed(0)}µs`;
  }
  console.log(label.padEnd(8), JSON.stringify(res));
}
await bench('before', './.bench/koi_old.ts');
await bench('now', './src/koi.ts');
await bench('before', './.bench/koi_old.ts');
await bench('now', './src/koi.ts');
