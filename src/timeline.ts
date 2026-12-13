// Every timed thing reads from this table.
// Motion (koi, caustics, willow, bob) repeats every LOOP seconds; the day cycle (palette,
// dragonfly, night) repeats every DAY seconds. DAY is a whole multiple of LOOP, so the
// whole scene still loops seamlessly every DAY seconds.

export const LOOP = 20;
export const DAY = 40;
export const TAU = Math.PI * 2;

/** Seconds into the DAY cycle. */
export const CUE = {
  morning: 0,
  flyIn: 4, // dragonfly enters
  land: 6.4, // touches down on a lotus
  peak: 10,
  takeOff: 13,
  flyOut: 15.4, // gone off-screen
  dusk: 20,
  evening: 26,
  night: 31,
  dawn: 36, // then a slow 4 s ramp back into morning at DAY = 0
};

// t, deep rgb, shallow rgb, light rgb, caustic, night, ambient
const KEYS = [
  [CUE.morning, 0.03, 0.13, 0.14, 0.08, 0.3, 0.29, 0.8, 0.92, 1.0, 0.75, 0.0, 0.95],
  [CUE.peak, 0.05, 0.16, 0.1, 0.19, 0.38, 0.2, 1.0, 0.85, 0.52, 1.0, 0.0, 1.15],
  [CUE.dusk, 0.025, 0.07, 0.16, 0.07, 0.18, 0.34, 0.6, 0.68, 1.0, 0.5, 0.15, 0.8],
  [CUE.evening, 0.012, 0.04, 0.075, 0.035, 0.1, 0.15, 0.45, 0.52, 0.78, 0.18, 1.0, 0.6],
  [CUE.night, 0.01, 0.035, 0.07, 0.03, 0.09, 0.14, 0.42, 0.48, 0.75, 0.15, 1.0, 0.58],
  [CUE.dawn, 0.02, 0.075, 0.1, 0.06, 0.2, 0.21, 0.85, 0.72, 0.8, 0.45, 0.35, 0.78],
];

/** deep[0..2] shallow[3..5] light[6..8] caustic[9] night[10] ambient[11] */
export const pal = new Float32Array(12);

/**
 * t = seconds into the DAY cycle. Closed Catmull-Rom through the keys: no plateaus or
 * kinks at the keys, and DAY wraps straight back into the first key.
 */
export function palette(t: number, deep = 0) {
  const n = KEYS.length;
  let i = n - 1;
  while (i > 0 && KEYS[i][0] > t) i--;
  const k0 = KEYS[(i - 1 + n) % n], k1 = KEYS[i], k2 = KEYS[(i + 1) % n], k3 = KEYS[(i + 2) % n];
  const t2 = i + 1 < n ? k2[0] : DAY;
  const s = (t - k1[0]) / (t2 - k1[0]), s2 = s * s, s3 = s2 * s;
  for (let j = 1; j < 13; j++) {
    const a = k0[j], b = k1[j], c = k2[j], d = k3[j];
    const v = 0.5 * (2 * b + (c - a) * s + (2 * a - 5 * b + 4 * c - d) * s2 + (3 * b - a - 3 * c + d) * s3);
    pal[j - 1] = j === 11 ? Math.min(1, Math.max(0, v)) : Math.max(0, v); // night stays in 0..1
  }
  // the keys hold the deepest night; an ordinary night is lifted a little, and only the
  // celestial koi's visit (deep -> 1) lets it sink all the way
  const lift = pal[10] * (1 - deep);
  for (let j = 0; j < 9; j++) pal[j] *= 1 + 0.6 * lift;
  pal[11] *= 1 + 0.3 * lift;
}

const smooth = (e0: number, e1: number, x: number) => {
  const s = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return s * s * (3 - 2 * s);
};
const bez = (a: number, b: number, c: number, d: number, s: number) => {
  const u = 1 - s;
  return u * u * u * a + 3 * u * u * s * b + 3 * u * s * s * c + s * s * s * d;
};

/** x, y, heading, visible, wing (1 = flying, 0 = resting) */
export const fly = new Float32Array(5);
let fx = 0, fy = 0;

function flyPos(t: number, lx: number, ly: number, A: number) {
  if (t < CUE.land) {
    const s = smooth(CUE.flyIn, CUE.land, t);
    const j = 0.012 * Math.sin(t * 7.3) * (1 - s); // darting jitter, settles on landing
    fx = bez(-0.08, A * 0.32, lx - 0.22, lx, s) + j;
    fy = bez(0.22, 0.04, ly + 0.24, ly, s) + j * 0.6;
  } else if (t < CUE.takeOff) {
    fx = lx;
    fy = ly;
  } else {
    const s = smooth(CUE.takeOff, CUE.flyOut, t);
    const j = 0.01 * Math.sin(t * 8.1) * s;
    fx = bez(lx, lx + 0.06, A * 0.75, A + 0.1, s) + j;
    fy = bez(ly, ly - 0.3, 0.12, -0.1, s) - j;
  }
}

/** t = seconds into the DAY cycle */
export function dragonfly(t: number, lx: number, ly: number, A: number) {
  if (t < CUE.flyIn || t > CUE.flyOut) {
    fly[3] = 0;
    return;
  }
  const resting = t >= CUE.land && t < CUE.takeOff;
  // heading: look slightly ahead along the path (while resting, keep the landing heading)
  const ta = resting ? CUE.land - 0.05 : t;
  flyPos(ta, lx, ly, A);
  const ax = fx, ay = fy;
  flyPos(ta + 0.05, lx, ly, A);
  const ang = Math.atan2(fy - ay, fx - ax);
  flyPos(t, lx, ly, A);
  fly[0] = fx;
  fly[1] = fy;
  fly[2] = ang;
  fly[3] = 1;
  fly[4] = resting ? 0 : 1;
}

// Fireflies: Lissajous drift with whole-number frequencies per loop, so they repeat exactly.
const FF = 10;
const ffSeed = new Float32Array(FF * 8);
{
  let s = 1234567;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < FF * 8; i++) ffSeed[i] = r();
}
/** x, y, brightness, 0 */
export const fire = new Float32Array(FF * 4);

export function fireflies(t: number, A: number) {
  const night = pal[10];
  const w = (TAU * t) / LOOP;
  for (let i = 0; i < FF; i++) {
    const s = i * 8;
    const cx = (0.08 + ffSeed[s] * 0.84) * A;
    const cy = 0.1 + ffSeed[s + 1] * 0.8;
    const n1 = 1 + Math.floor(ffSeed[s + 2] * 3);
    const n2 = 2 + Math.floor(ffSeed[s + 3] * 3);
    const n3 = 5 + Math.floor(ffSeed[s + 4] * 6);
    fire[i * 4] = cx + 0.09 * Math.sin(w * n1 + ffSeed[s + 5] * TAU);
    fire[i * 4 + 1] = cy + 0.06 * Math.sin(w * n2 + ffSeed[s + 6] * TAU);
    const blink = 0.5 + 0.5 * Math.sin(w * n3 + ffSeed[s + 7] * TAU);
    fire[i * 4 + 2] = night * blink * blink * blink;
  }
}
