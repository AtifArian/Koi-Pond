import vert from './shaders/fullscreen.vert?raw';
import sceneFrag from './shaders/scene.frag?raw';
import glyphFrag from './shaders/glyph.frag?raw';
import { program, locations, texture, fboTarget, type GL } from './gl';
import { buildAtlas } from './atlas';
import { LOOP, DAY, pal, palette, fly, dragonfly, fire, fireflies } from './timeline';
import { koiData, koiInfo, updateKoi, initKoi, feed, pellets, updatePellets, trail, summonLegend, legendBusy } from './koi';
import { bakeStatic, rng, lotus, strands, padLook } from './staticLayer';
import { padLive, resetPads, pushPads, updatePads } from './pads';
import { initInput, updateInput, setScale, addRipple, ripples, swirls, swirlA, wand } from './interact';

const params = new URLSearchParams(location.search);
const QUALITY: Record<string, number> = { low: 12, mid: 8, high: 6 };
const qCell = QUALITY[params.get('q') ?? ''] ?? 0;
const fpsCap = Number(params.get('fps')) || 0;
const frozenT = params.has('t') ? Number(params.get('t')) : -1; // ?t=24 freezes time at 24 s
// New pond on every load: pad layout, koi wandering and coats. ?seed=123 reproduces one.
const seed = params.has('seed') ? Number(params.get('seed')) | 0 : Math.floor(Math.random() * 2 ** 31);
const reducedMQ = matchMedia('(prefers-reduced-motion: reduce)');

const canvas = document.getElementById('c') as HTMLCanvasElement;
const hud = document.getElementById('hud') as HTMLElement;

function fallback(msg: string) {
  canvas.remove();
  document.getElementById('cap')?.remove(); // the poster already shows the caption
  const d = document.createElement('div');
  d.id = 'fallback';
  d.innerHTML = `<img src="/poster.webp" alt="A koi pond drawn in text characters" width="1200" height="675"><p>${msg}</p>`;
  document.body.append(d);
}

const gl = canvas.getContext('webgl2', {
  antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false,
});
if (!gl) fallback('This pond needs WebGL2, which this browser does not offer. Here is a still of it.');
else {
  try {
    start(gl);
  } catch (e) {
    console.error(e);
    fallback('The pond could not start on this device. Here is a still of it.');
  }
}

function start(gl: GL) {
  gl.bindVertexArray(gl.createVertexArray());
  const sceneProg = program(gl, vert, sceneFrag);
  const glyphProg = program(gl, vert, glyphFrag);
  const S = locations(gl, sceneProg, [
    'uGrid', 'uCell', 'uT', 'uDeep', 'uShallow', 'uLight', 'uDay', 'uKoi', 'uKoiInfo', 'uTrail', 'uLotus', 'uStrand', 'uPad', 'uPadLook',
    'uFly', 'uFlyWing', 'uFire', 'uFood', 'uRipple', 'uSwirl', 'uSwirlA', 'uWand', 'uStatic',
  ] as const);
  const G = locations(gl, glyphProg, ['uScene', 'uAtlas', 'uRes', 'uCellPx', 'uRows', 'uGain'] as const);

  // texture units: 0 static layer, 1 scene, 2 glyph atlas (bound once, never rebound per frame)
  gl.activeTexture(gl.TEXTURE2);
  const atlasTex = texture(gl, gl.NEAREST);
  gl.activeTexture(gl.TEXTURE1);
  const sceneTex = texture(gl, gl.NEAREST);
  gl.activeTexture(gl.TEXTURE0);
  const staticTex = texture(gl, gl.LINEAR);
  const fbo = gl.createFramebuffer()!;
  gl.useProgram(sceneProg);
  gl.uniform1i(S.uStatic, 0);
  gl.useProgram(glyphProg);
  gl.uniform1i(G.uScene, 1);
  gl.uniform1i(G.uAtlas, 2);
  gl.uniform1f(G.uGain, 2.1);

  const deep = pal.subarray(0, 3), shallow = pal.subarray(3, 6), light = pal.subarray(6, 9);

  let reduced = reducedMQ.matches;
  reducedMQ.addEventListener('change', () => { reduced = reducedMQ.matches; });

  // Auto-fit: pick the cell size so every screen gets about the same character density as a
  // 1920×1080 desktop at 8 px cells (~180 cells across the viewport's geometric-mean side).
  // Fixed pixel cells made glyphs look huge on small screens; this scales them to the viewport.
  // Capped at 8 px so big screens keep the original look, and floored at ~6 device px so the
  // glyphs in the atlas stay legible. ?q= still forces a fixed size.
  const isSmall = () => Math.min(innerWidth, innerHeight) < 600;
  const TARGET_CELLS = 180, MAX_CELL = 8, MIN_CELL_CSS = 3, MIN_CELL_DEV = 6;
  const dprFor = (sm: boolean) => Math.min(devicePixelRatio || 1, sm ? 2 : 1.5);
  function fitCell(sm: boolean) {
    const fit = Math.sqrt(innerWidth * innerHeight) / TARGET_CELLS;
    const floor = Math.max(MIN_CELL_CSS, MIN_CELL_DEV / dprFor(sm));
    return Math.min(MAX_CELL, Math.max(floor, fit));
  }
  let small = isSmall();
  let baseCell = qCell || fitCell(small);
  let cellCss = baseCell, cellPx = 0, cols = 0, rows = 0, aspect = 1, koiScale = 1;
  let warmUntil = 0, acc = 0, accN = 0, fastSince = -1;
  const adaptive = !qCell;
  let lastW = innerWidth, lastH = innerHeight;

  function rebuild() {
    if (adaptive && (innerWidth !== lastW || innerHeight !== lastH || isSmall() !== small)) {
      // viewport changed (resize / rotate): refit from scratch, dropping any quality step-down
      small = isSmall();
      baseCell = cellCss = fitCell(small);
      lastW = innerWidth; lastH = innerHeight;
    }
    const dpr = dprFor(small);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    cellPx = Math.max(2, Math.round(cellCss * dpr));
    cols = Math.ceil(canvas.width / cellPx);
    rows = Math.ceil(canvas.height / cellPx);
    aspect = cols / rows;
    koiScale = Math.min(1, 0.45 + 0.55 * aspect); // portrait: koi sized to the narrow width

    gl.activeTexture(gl.TEXTURE2);
    buildAtlas(gl, atlasTex, cellPx);
    gl.activeTexture(gl.TEXTURE1);
    fboTarget(gl, fbo, sceneTex, cols, rows);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, staticTex);
    bakeStatic(gl, cols, rows, seed);
    resetPads();

    gl.useProgram(sceneProg);
    gl.uniform2f(S.uGrid, cols, rows);
    gl.uniform1f(S.uCell, 1 / rows);
    gl.uniform4fv(S.uPadLook, padLook);
    gl.uniform4fv(S.uStrand, strands);
    gl.useProgram(glyphProg);
    gl.uniform2f(G.uRes, canvas.width, canvas.height);
    gl.uniform1f(G.uCellPx, cellPx);
    gl.uniform1i(G.uRows, rows);

    setScale(canvas.width / innerWidth / cellPx / rows);
    warmUntil = performance.now() + 1500;
    acc = accN = 0;
    fastSince = -1;
  }

  // ---- adaptive quality: average frame interval over 60 frames ----
  const budget = 1000 / (fpsCap || 60);
  function adapt(dt: number, now: number) {
    if (!adaptive || now < warmUntil) return;
    acc += dt;
    if (++accN < 60) return;
    const avg = acc / accN;
    acc = accN = 0;
    if (avg > budget * 1.08 && cellCss < 14) {
      cellCss += 2;
      rebuild();
    } else if (avg < budget * 0.6 && cellCss - 2 >= baseCell) {
      if (fastSince < 0) fastSince = now;
      else if (now - fastSince > 5000) { cellCss -= 2; rebuild(); }
    } else fastSince = -1;
  }

  // ---- HUD ----
  let hudFrames = 0, hudT = 0, hudMs = 0;
  function hudTick(dt: number, now: number) {
    if (hud.hidden) return;
    hudFrames++;
    hudMs += dt;
    if (now - hudT < 500) return;
    hud.textContent = `${(hudFrames * 1000 / (now - hudT)).toFixed(0)} fps · ${(hudMs / hudFrames).toFixed(1)} ms · cell ${cellCss.toFixed(1)}px · ${cols}×${rows} · seed ${seed} · day ${(((dayT % DAY) + DAY) % DAY).toFixed(1)}s`;
    hudFrames = 0; hudMs = 0; hudT = now;
  }

  // ---- loop ----
  let raf = 0, running = false, last = 0, clock = 0;
  // Day-cycle time runs apart from the motion clock so a legend can stretch its phase
  // (rate < 1) and a cheat code can fast-forward to it (rate > 1). The palette is continuous,
  // so changing the rate never makes a jump.
  let dayT = 0, prevClock = -1, dayRate = 1, dtc = 0, deepNight = 0;
  const minDt = fpsCap ? 1000 / fpsCap - 1 : 0;
  const onEat = (x: number, y: number) => addRipple(x, y, 0.5);

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = now - last;
    if (dt < minDt) return;
    last = now;

    clock = frozenT >= 0 ? frozenT : (now / 1000) * (reduced ? 0.25 : 1);
    if (prevClock < 0) dayT = clock;
    dtc = Math.max(0, Math.min(clock - prevClock, 0.25)); // capped so a resumed tab does not jump the sky
    dayT = frozenT >= 0 ? frozenT : dayT + dtc * dayRate;
    prevClock = clock;
    const t = ((clock % LOOP) + LOOP) % LOOP; // motion loop
    const day = ((dayT % DAY) + DAY) % DAY; // day cycle
    palette(day, deepNight);
    updateInput(now / 1000, reduced);
    legendTick(day);
    updateKoi(clock, aspect, koiScale, wand[0], wand[1], wand[2] > 0.5);
    updatePellets(clock, onEat);
    updatePads(dt / 1000);
    dragonfly(day, lotus[4], lotus[5], aspect);
    fireflies(t, aspect);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, cols, rows);
    gl.useProgram(sceneProg);
    gl.uniform1f(S.uT, t);
    gl.uniform3fv(S.uDeep, deep);
    gl.uniform3fv(S.uShallow, shallow);
    gl.uniform3fv(S.uLight, light);
    gl.uniform4f(S.uDay, pal[9], pal[10], pal[11], reduced ? 0 : pal[9]);
    gl.uniform4fv(S.uKoi, koiData);
    gl.uniform4fv(S.uKoiInfo, koiInfo);
    gl.uniform4fv(S.uTrail, trail);
    gl.uniform4fv(S.uPad, padLive);
    gl.uniform4fv(S.uLotus, lotus);
    gl.uniform4f(S.uFly, fly[0], fly[1], fly[2], fly[3]);
    gl.uniform1f(S.uFlyWing, fly[4]);
    gl.uniform4fv(S.uFire, fire);
    gl.uniform4fv(S.uFood, pellets);
    gl.uniform4fv(S.uRipple, ripples);
    gl.uniform4fv(S.uSwirl, swirls);
    gl.uniform1fv(S.uSwirlA, swirlA);
    gl.uniform4fv(S.uWand, wand);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(glyphProg);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    adapt(dt, now);
    hudTick(dt, now);
  }

  // ---- pause when hidden or off-screen ----
  let pageVisible = !document.hidden, onScreen = true;
  function sync() {
    const want = pageVisible && onScreen;
    if (want && !running) {
      running = true;
      last = performance.now();
      warmUntil = last + 1000;
      raf = requestAnimationFrame(frame);
    } else if (!want && running) {
      running = false;
      cancelAnimationFrame(raf);
    }
  }
  document.addEventListener('visibilitychange', () => { pageVisible = !document.hidden; sync(); });
  new IntersectionObserver((e) => { onScreen = e[e.length - 1].isIntersecting; sync(); }).observe(canvas);

  let resizeTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(rebuild, 150);
  });

  addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'd') { hud.hidden = !hud.hidden; hudT = performance.now(); hudFrames = 0; hudMs = 0; }
    else if (k === 'c') import('./codePanel').then((m) => m.toggle());
  });

  initInput(canvas, (x, y) => {
    feed(x, y, clock);
    addRipple(x, y, 1);
    pushPads(x, y, 0.2);
  });

  // ---- legendary fish (easter egg) ----
  // The golden dragon only visits by day, the celestial koi only by night, and while one visits
  // the day cycle slows so its phase lasts 20 s longer.
  // Rare: 1 in 25 page loads, plus 1 in 50 per day cycle on long visits (waits for its phase).
  // Cheat codes bring it at once and glide the sky to the right phase: typing "anhu" = golden dragon,
  // "naba" = celestial. Phones: tap "living pond"
  // 7 times = golden dragon, hold it 2 s = celestial. ?legend=dragon|celestial shows one mid-pond.
  const lrand = rng(seed ^ 0x1e9e);
  const NAME = { 4: 'golden dragon koi', 5: 'celestial koi' } as const;
  // day-cycle windows (s into DAY) where each may enter: full day (night 0) and full night
  // (night factor 1 over 26..31); with the 5 s slow-down they end by 17 / 33, still in phase
  const WIN = { 4: [5, 12], 5: [25.5, 28] } as const;
  const EXTRA = 20, SLOW = 0.2; // +20 s: 25 s real covers 5 s of day-cycle time
  const toast = document.getElementById('toast') as HTMLElement;
  let toastAt = -1, toastKind: 4 | 5 = 4, toastTimer = 0, lastCycle = -1;
  let want: 0 | 4 | 5 = 0, hold = 0, skyTo = -1, visiting: 0 | 4 | 5 = 0;
  function summon(kind: 4 | 5) {
    summonLegend(kind, clock - 3.5, lrand); // starts right at the pond's edge
    toastAt = clock + 1.5; // announce once it is in view
    toastKind = kind;
    hold = EXTRA;
    visiting = kind;
    want = 0;
  }
  function legend(kind: 4 | 5, fast: boolean) {
    if (legendBusy(clock) || (want && !fast)) return; // a cheat code overrides a waiting random visit
    if (!fast) { want = kind; return; } // a random visit waits for its phase
    // a cheat code: the fish comes now, and the sky glides the short way (back or forward) to its phase
    const [w0, w1] = WIN[kind], day = ((dayT % DAY) + DAY) % DAY;
    if (!(day >= w0 && day < w1)) skyTo = (w0 + w1) / 2;
    summon(kind);
  }
  function legendTick(day: number) {
    dayRate = 1;
    if (skyTo >= 0) { // gliding to the legend's phase: fast, easing in, by the shorter way round
      const d = ((((skyTo - day + DAY / 2) % DAY) + DAY) % DAY) - DAY / 2;
      if (Math.abs(d) < 0.2) skyTo = -1;
      else dayRate = Math.sign(d) * Math.min(12, 1 + 4 * Math.abs(d));
    } else if (hold > 0) { // stretch the legend's phase
      dayRate = SLOW;
      hold -= dtc * (1 - SLOW);
    }
    if (want) {
      const [w0, w1] = WIN[want];
      if (day >= w0 && day < w1) summon(want);
    }
    if (visiting && !legendBusy(clock)) visiting = 0;
    // the deepest dark of the night only while the celestial koi visits
    deepNight += ((visiting === 5 ? 1 : 0) - deepNight) * Math.min(1, dtc * 0.5);
    if (toastAt >= 0 && clock >= toastAt) {
      toastAt = -1;
      toast.textContent = `a rare event · the ${NAME[toastKind]} has appeared`;
      toast.classList.add('on');
      clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => toast.classList.remove('on'), 6000);
    }
    const cycle = Math.floor(dayT / DAY);
    if (frozenT < 0 && cycle !== lastCycle) {
      if (lastCycle >= 0 && lrand() < 1 / 50) legend(lrand() < 0.5 ? 4 : 5, false);
      lastCycle = cycle;
    }
  }
  const lp = params.get('legend');
  if (lp === 'dragon' || lp === 'celestial') {
    const now = frozenT >= 0 ? frozenT : performance.now() / 1000;
    summonLegend(lp === 'dragon' ? 4 : 5, now - 12, lrand);
  } else if (lrand() < 1 / 25) legend(lrand() < 0.5 ? 4 : 5, false);

  let keys: string[] = [];
  addEventListener('keydown', (e) => {
    keys = [...keys, e.key.toLowerCase()].slice(-4);
    const typed = keys.slice(-4).join('');
    if (typed === 'anhu') { keys = []; legend(4, true); }
    else if (typed === 'naba') { keys = []; legend(5, true); }
  });
  const title = document.getElementById('title')!;
  let taps = 0, tapT = 0, holdTimer = 0;
  title.addEventListener('pointerdown', () => {
    holdTimer = window.setTimeout(() => { taps = 0; legend(5, true); }, 2000);
  });
  title.addEventListener('pointerup', () => {
    clearTimeout(holdTimer);
    const now = performance.now();
    taps = now - tapT < 600 ? taps + 1 : 1;
    tapT = now;
    if (taps >= 7) { taps = 0; legend(4, true); }
  });
  title.addEventListener('pointercancel', () => clearTimeout(holdTimer));

  initKoi(rng(seed ^ 0x5eed));
  rebuild();
  sync();
}
