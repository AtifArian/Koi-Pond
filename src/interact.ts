// The wand: hover skims the surface (light ripples), press/drag dips it (swirl), a quick tap feeds.
// Ripples and swirls use real time, not the loop clock, so they never jump at the seam.

let scale = 1; // CSS px -> pond units
export function setScale(s: number) { scale = s; }

/** x, y, age, amp */
export const ripples = new Float32Array(24);
/** x, y, vx, vy */
export const swirls = new Float32Array(64);
export const swirlA = new Float32Array(16);
/** x, y, dip, visible */
export const wand = new Float32Array(4);

const rip = new Float64Array(24).fill(-1e9); // x, y, born, amp
const sw = new Float64Array(96).fill(-1e9); // x, y, vx, vy, born, sign
let ri = 0, si = 0;
// 16 swirl slots, a new one at most every 0.07 s: each fades out before its slot is reused
const SW = 16, SW_LIFE = 1.1;

let px = 0, py = 0, inside = false, down = false, dip = 0;
let downX = 0, downY = 0, downT = 0, travel = 0;
let ripX = 0, ripY = 0, ripT = 0;
let swX = 0, swY = 0, swT = 0, lvx = 0, lvy = 0, curl = 1;

export function addRipple(x: number, y: number, amp: number) {
  const o = ri * 4;
  rip[o] = x; rip[o + 1] = y; rip[o + 2] = performance.now() / 1000; rip[o + 3] = amp;
  ri = (ri + 1) % 6;
}

function addSwirl(x: number, y: number, vx: number, vy: number, now: number) {
  const o = si * 6;
  sw[o] = x; sw[o + 1] = y; sw[o + 2] = vx; sw[o + 3] = vy; sw[o + 4] = now; sw[o + 5] = curl;
  si = (si + 1) % SW;
  swX = x; swY = y; swT = now;
}

export function initInput(el: HTMLElement, onTap: (x: number, y: number) => void) {
  const at = (e: PointerEvent) => { px = e.clientX * scale; py = e.clientY * scale; inside = true; };

  el.addEventListener('pointermove', (e) => {
    at(e);
    const now = e.timeStamp / 1000;
    if (down) {
      travel = Math.max(travel, Math.hypot(px - downX, py - downY));
      const dt = now - swT;
      if (dt > 0.07) {
        let vx = (px - swX) / dt, vy = (py - swY) / dt;
        const v = Math.hypot(vx, vy);
        if (v > 1.5) { vx *= 1.5 / v; vy *= 1.5 / v; }
        const c = lvx * vy - lvy * vx; // turning direction sets the twist
        if (Math.abs(c) > 1e-3) curl = Math.sign(c);
        lvx = vx; lvy = vy;
        addSwirl(px, py, vx, vy, now);
      }
    } else if (Math.hypot(px - ripX, py - ripY) > 0.015 && now - ripT > 0.34) {
      addRipple(px, py, 0.35);
      ripX = px; ripY = py; ripT = now;
    }
  });

  el.addEventListener('pointerdown', (e) => {
    at(e);
    el.setPointerCapture(e.pointerId);
    down = true;
    el.classList.add('dip');
    downX = px; downY = py; downT = e.timeStamp / 1000; travel = 0;
    lvx = lvy = 0;
    addSwirl(px, py, 0, 0, downT);
    addRipple(px, py, 0.6);
  });

  const up = (e: PointerEvent) => {
    if (down && e.type === 'pointerup' && e.timeStamp / 1000 - downT < 0.3 && travel < 0.012) onTap(px, py);
    down = false;
    el.classList.remove('dip');
    if (e.pointerType !== 'mouse') inside = false;
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', () => { if (!down) inside = false; });
}

export function updateInput(now: number, reduced: boolean) {
  // holding the wand still in the water keeps a slow whirl going
  if (down && now - swT > 0.12) addSwirl(px, py, 0, 0, now);
  dip += ((down ? 1 : 0) - dip) * 0.2;
  wand[0] = px; wand[1] = py; wand[2] = dip; wand[3] = inside ? 1 : 0;

  for (let i = 0; i < 6; i++) {
    const o = i * 4, age = now - rip[o + 2];
    ripples[o] = rip[o]; ripples[o + 1] = rip[o + 1]; ripples[o + 2] = age;
    ripples[o + 3] = reduced || age > 2 ? 0 : rip[o + 3];
  }
  for (let i = 0; i < SW; i++) {
    const o = i * 6, age = now - sw[o + 4];
    const f = age < SW_LIFE ? (1 - age / SW_LIFE) * (1 - age / SW_LIFE) : 0;
    swirls[i * 4] = sw[o]; swirls[i * 4 + 1] = sw[o + 1]; swirls[i * 4 + 2] = sw[o + 2]; swirls[i * 4 + 3] = sw[o + 3];
    swirlA[i] = f * sw[o + 5] * (reduced ? 0.3 : 1);
  }
}
