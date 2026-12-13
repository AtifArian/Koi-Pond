// Lily pads that float: the wand's swirl drags and spins them, a tap pushes them away,
// and a weak spring brings each one slowly back home (so the loop's layout returns).
import { padHome, lotus, lotusHost, lotusRel } from './staticLayer';
import { swirls, swirlA } from './interact';

/** Live pads for the shader: x, y, radius, angle */
export const padLive = new Float32Array(64);

const off = new Float32Array(32); // offset from home
const vel = new Float32Array(32);
const ang = new Float32Array(16); // rotation added to the notch angle
const spin = new Float32Array(16);

export function resetPads() {
  off.fill(0); vel.fill(0); ang.fill(0); spin.fill(0);
  updatePads(0);
}

/** Radial shove from a tap at (x, y). */
export function pushPads(x: number, y: number, strength: number) {
  for (let i = 0; i < 16; i++) {
    const r = padHome[i * 4 + 2];
    if (r <= 0) continue;
    const dx = padLive[i * 4] - x, dy = padLive[i * 4 + 1] - y;
    const d = Math.hypot(dx, dy) || 1e-4;
    const e = Math.max(0, d - r);
    const k = strength * Math.exp(-e * e * 120);
    vel[i * 2] += (dx / d) * k;
    vel[i * 2 + 1] += (dy / d) * k;
    spin[i] += (i & 1 ? 1 : -1) * k * 4;
  }
}

export function updatePads(dt: number) {
  dt = Math.min(dt, 0.05);
  const damp = Math.exp(-1.6 * dt);
  for (let i = 0; i < 16; i++) {
    const h = i * 4, r = padHome[h + 2];
    if (r <= 0) { padLive[h + 2] = 0; continue; }
    const px = padHome[h] + off[i * 2], py = padHome[h + 1] + off[i * 2 + 1];
    let ax = -off[i * 2] * 0.25, ay = -off[i * 2 + 1] * 0.25, as = -ang[i] * 0.15;

    // swirl: pull the pad's velocity toward the water's (wand drag + twist around each dip point)
    for (let s = 0; s < 16; s++) {
      const a = swirlA[s];
      if (a === 0) continue;
      const o = s * 4;
      const dx = px - swirls[o], dy = py - swirls[o + 1];
      const d = Math.hypot(dx, dy) || 1e-4;
      const e = Math.max(0, d - r * 0.7);
      const w = Math.abs(a) * Math.exp(-e * e * 150);
      const sg = Math.sign(a);
      const tx = swirls[o + 2] * 0.4 - (dy / d) * sg * 0.1;
      const ty = swirls[o + 3] * 0.4 + (dx / d) * sg * 0.1;
      ax += (tx - vel[i * 2]) * w * 4;
      ay += (ty - vel[i * 2 + 1]) * w * 4;
      as += (sg * 1.5 - spin[i]) * w * 3;
    }

    vel[i * 2] = (vel[i * 2] + ax * dt) * damp;
    vel[i * 2 + 1] = (vel[i * 2 + 1] + ay * dt) * damp;
    const v = Math.hypot(vel[i * 2], vel[i * 2 + 1]);
    if (v > 0.4) { vel[i * 2] *= 0.4 / v; vel[i * 2 + 1] *= 0.4 / v; } // pads drift, never fling
    spin[i] = (spin[i] + as * dt) * damp;
    off[i * 2] += vel[i * 2] * dt;
    off[i * 2 + 1] += vel[i * 2 + 1] * dt;
    ang[i] += spin[i] * dt;
  }

  // soft separation so drifting pads bump instead of stacking
  for (let i = 0; i < 16; i++) {
    const ri = padHome[i * 4 + 2];
    if (ri <= 0) continue;
    for (let j = i + 1; j < 16; j++) {
      const rj = padHome[j * 4 + 2];
      if (rj <= 0) continue;
      const dx = padHome[j * 4] + off[j * 2] - padHome[i * 4] - off[i * 2];
      const dy = padHome[j * 4 + 1] + off[j * 2 + 1] - padHome[i * 4 + 1] - off[i * 2 + 1];
      const d = Math.hypot(dx, dy) || 1e-4, min = (ri + rj) * 0.8;
      if (d >= min) continue;
      const push = (min - d) * 0.5, nx = dx / d, ny = dy / d;
      off[i * 2] -= nx * push; off[i * 2 + 1] -= ny * push;
      off[j * 2] += nx * push; off[j * 2 + 1] += ny * push;
    }
  }

  for (let i = 0; i < 16; i++) {
    const h = i * 4;
    padLive[h] = padHome[h] + off[i * 2];
    padLive[h + 1] = padHome[h + 1] + off[i * 2 + 1];
    padLive[h + 2] = padHome[h + 2];
    padLive[h + 3] = padHome[h + 3] + ang[i];
  }
  // lotus ride their host pad
  for (let i = 0; i < 4; i++) {
    const h = lotusHost[i] * 4, a = padLive[h + 3] + lotusRel[i * 3];
    lotus[i * 4] = padLive[h] + Math.cos(a) * lotusRel[i * 3 + 1];
    lotus[i * 4 + 1] = padLive[h + 1] + Math.sin(a) * lotusRel[i * 3 + 1];
    lotus[i * 4 + 3] = lotusRel[i * 3 + 2] - ang[lotusHost[i]]; // shader adds the phase: subtract to turn with the pad
  }
}
