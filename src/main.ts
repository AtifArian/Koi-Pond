import vert from './shaders/fullscreen.vert?raw';
import sceneFrag from './shaders/scene.frag?raw';
import glyphFrag from './shaders/glyph.frag?raw';
import { program, locations, texture, fboTarget, type GL } from './gl';
import { buildAtlas } from './atlas';
import { LOOP, DAY, pal, palette, fly, dragonfly, fire, fireflies } from './timeline';
import { koiData, koiInfo, updateKoi, feed, pellets, updatePellets } from './koi';
import { bakeStatic, lotus, strands, padLook } from './staticLayer';
import { padLive, resetPads, pushPads, updatePads } from './pads';
import { initInput, updateInput, setScale, addRipple, ripples, swirls, swirlA, wand } from './interact';

const params = new URLSearchParams(location.search);
const QUALITY: Record<string, number> = { low: 12, mid: 8, high: 6 };
const qCell = QUALITY[params.get('q') ?? ''] ?? 0;
const fpsCap = Number(params.get('fps')) || 0;
const frozenT = params.has('t') ? Number(params.get('t')) : -1; // ?t=12 freezes the loop at 12 s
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
    'uGrid', 'uCell', 'uT', 'uDeep', 'uShallow', 'uLight', 'uDay', 'uKoi', 'uKoiInfo', 'uLotus', 'uStrand', 'uPad', 'uPadLook',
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

  // Phones: 8 px cells give only ~48 columns on a 390 px screen, which looks blocky.
  // Small screens use 5 px cells and allow DPR 2 so the tiny glyphs stay crisp (still < 1.4 M px).
  const isSmall = () => Math.min(innerWidth, innerHeight) < 600;
  let small = isSmall();
  let cellCss = qCell || (small ? 5 : 8), cellPx = 0, cols = 0, rows = 0, aspect = 1, koiScale = 1;
  let warmUntil = 0, acc = 0, accN = 0, fastSince = -1;
  const adaptive = !qCell;

  function rebuild() {
    if (adaptive && isSmall() !== small) { small = !small; cellCss = small ? 5 : 8; }
    const dpr = Math.min(devicePixelRatio || 1, small ? 2 : 1.5);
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
    bakeStatic(gl, cols, rows);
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
    } else if (avg < budget * 0.6 && cellCss > 6) {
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
    hud.textContent = `${(hudFrames * 1000 / (now - hudT)).toFixed(0)} fps · ${(hudMs / hudFrames).toFixed(1)} ms · cell ${cellCss}px · ${cols}×${rows}`;
    hudFrames = 0; hudMs = 0; hudT = now;
  }

  // ---- loop ----
  let raf = 0, running = false, last = 0, clock = 0;
  const minDt = fpsCap ? 1000 / fpsCap - 1 : 0;
  const onEat = (x: number, y: number) => addRipple(x, y, 0.5);

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = now - last;
    if (dt < minDt) return;
    last = now;

    clock = frozenT >= 0 ? frozenT : (now / 1000) * (reduced ? 0.25 : 1);
    const t = ((clock % LOOP) + LOOP) % LOOP; // motion loop
    const day = ((clock % DAY) + DAY) % DAY; // day cycle
    palette(day);
    updateInput(now / 1000, reduced);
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

  rebuild();
  sync();
}
