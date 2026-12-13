#version 300 es
// Grid-resolution pass: one fragment per glyph cell. Output rgb = cell color,
// a = glyph override code (0 = pick by luminance, else atlas index + 1).
precision highp float;
precision highp int;

uniform vec2 uGrid;        // cols, rows
uniform float uCell;       // one cell in pond units (pond height = 1)
uniform float uT;          // loop time 0..20
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uLight;
uniform vec4 uDay;         // caustic, night, ambient, sparkle
uniform vec4 uKoi[50];     // 5 fish x 10 spine points: x, y, radius (slot 5 = legendary visitor)
uniform vec4 uKoiInfo[5];  // type, depth, seed, bounding radius^2
uniform vec4 uTrail[8];    // golden dragon sparkle trail: x, y, brightness
uniform vec4 uLotus[4];    // x, y, radius, phase
uniform vec4 uPad[16];     // live lily pads: x, y, radius, notch angle (radius 0 = unused)
uniform vec4 uPadLook[16]; // hue, shade
uniform vec4 uStrand[16];  // anchor x, length, phase, thickness
uniform vec4 uFly;         // x, y, heading, visible
uniform float uFlyWing;    // 1 flying, 0 resting
uniform vec4 uFire[10];    // x, y, brightness
uniform vec4 uFood[24];    // x, y, alpha (8 drops x 3 pellets)
uniform vec4 uRipple[6];   // x, y, age, amp
uniform vec4 uSwirl[16];    // x, y, vx, vy
uniform float uSwirlA[16];  // signed strength (sign = twist direction)
uniform vec4 uWand;        // x, y, dip, visible
uniform sampler2D uStatic;

out vec4 fragColor;

#define TAU 6.28318531
#define LW 0.31415927      // TAU / 20: one cycle per loop

#define G_PLUS 6
#define G_STAR 7
#define G_AT 10
#define G_SLASH 11
#define G_BACK 12
#define G_PIPE 13
#define G_O 14
#define G_TILDE 15

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// Two noise layers drifting on circles (1x and 2x per loop) -> caustic ridges where they meet.
float caustic(vec2 p) {
  float a = uT * LW;
  vec2 o1 = 1.8 * vec2(cos(a), sin(a));
  vec2 o2 = 1.5 * vec2(cos(1.0 - 2.0 * a), sin(1.0 - 2.0 * a));
  float n1 = vnoise(p * 9.0 + o1);
  float n2 = vnoise(p * 11.7 + o2 + 7.0);
  float c = clamp(1.0 - abs(n1 - n2) * 3.2, 0.0, 1.0);
  return c * c * c * (0.6 + 0.8 * vnoise(p * 23.0 - o1 * 1.3));
}

#define NOTCH 0.21
// Signed distance to the nearest lily pad: a circle with a notch cut toward its center.
float padSdf(vec2 q) {
  float best = 1.0;
  for (int i = 0; i < 16; i++) {
    vec4 P = uPad[i];
    if (P.z <= 0.0) continue;
    vec2 d = q - P.xy;
    float l = length(d);
    if (l > P.z + 0.03) continue;
    float a = atan(d.y, d.x) - P.w;
    a -= TAU * floor(a / TAU + 0.5);
    best = min(best, max(l - P.z, (NOTCH - abs(a)) * l));
  }
  return best;
}

// Stroke glyph for an edge whose SDF gradient is g (y points down).
int edgeCode(vec2 g) {
  float a = mod(atan(g.x, -g.y), 3.14159265); // tangent angle 0..pi
  if (a < 0.3927 || a > 2.7489) return 4;     // '-'
  if (a < 1.1781) return G_BACK;
  if (a < 1.9635) return G_PIPE;
  return G_SLASH;
}

vec3 coat(float type, float u, float v, float seed) {
  float n = vnoise(vec2(u * 1.25 + seed * 13.0, v * 1.7 + seed * 7.0));
  if (type < 0.5) return mix(vec3(0.96, 0.94, 0.9), vec3(0.88, 0.13, 0.06), smoothstep(0.47, 0.55, n)); // kohaku
  if (type < 1.5) return vec3(1.0, 0.74, 0.26) * (0.85 + 0.35 * (1.0 - abs(v)));                     // ogon
  if (type < 2.5) return mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.78, 0.55), smoothstep(0.62, 0.7, n)); // orange
  return vec3(0.78, 0.83, 0.88) * (0.9 + 0.1 * sin(u * 18.0) * sin(v * 9.0));                        // silver
}

// Draws fish k over col. Types 4 (golden dragon) and 5 (celestial) are the rare legends.
void drawKoi(int k, vec2 p, inout vec3 col, float cst, inout int code) {
  int b = k * 10;
  vec4 info = uKoiInfo[k];
  vec2 dc = p - uKoi[b + 4].xy;
  if (dot(dc, dc) > info.w) return;
  bool dragon = info.x > 3.5 && info.x < 4.5, celestial = info.x > 4.5;

  float best = 1e5, bu = 0.0, bv = 0.0;
  vec2 bdir = vec2(1.0, 0.0);
  for (int j = 0; j < 9; j++) {
    vec4 P = uKoi[b + j], Q = uKoi[b + j + 1];
    vec2 pa = p - P.xy, ba = Q.xy - P.xy;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    float r = mix(P.z, Q.z, h);
    float d = length(pa - ba * h) - r;
    if (d < best) { best = d; bu = float(j) + h; bv = (ba.x * pa.y - ba.y * pa.x) / (length(ba) * r); bdir = ba / length(ba); }
  }

  float fs = dragon ? 1.7 : 1.0; // the dragon's fins are long, flowing veils
  // pectoral fins
  vec2 P2 = uKoi[b + 2].xy;
  float r2 = uKoi[b + 2].z;
  vec2 dir = normalize(uKoi[b + 1].xy - uKoi[b + 3].xy), nrm = vec2(-dir.y, dir.x);
  float fin = 1e5;
  for (int s = 0; s < 2; s++) {
    float sg = s == 0 ? 1.0 : -1.0;
    vec2 fd = normalize(nrm * sg - dir * 0.7 * fs);
    vec2 q = p - (P2 + nrm * sg * r2 * 1.1 - dir * r2 * 0.5 * fs + fd * r2 * 0.6 * fs);
    vec2 lq = vec2(dot(q, fd), dot(q, vec2(-fd.y, fd.x)));
    fin = min(fin, (length(lq / vec2(r2 * 1.15 * fs, r2 * 0.45)) - 1.0) * r2 * 0.45);
  }
  // tail fan with a forked end (a long rippling veil on the dragon)
  vec2 P9 = uKoi[b + 9].xy;
  vec2 td = normalize(P9 - uKoi[b + 8].xy), tn = vec2(-td.y, td.x);
  vec2 tq = p - P9;
  float tx = dot(tq, td), ty = dot(tq, tn), tl = r2 * (dragon ? 4.2 : 2.3);
  float spread = dragon ? 0.95 * (1.0 + 0.18 * sin(tx * 140.0 - uT * TAU * 2.0)) : 0.8;
  float tail = max(abs(ty) - (0.002 + max(tx, 0.0) * spread), max(-tx, tx - tl));
  tail = max(tail, -(length(vec2(tx - tl * 1.1, ty)) - tl * 0.35));
  // dragon whiskers: two curling barbels from the snout
  float whisk = 1e5;
  if (dragon) {
    vec2 P0 = uKoi[b].xy;
    vec2 hd = normalize(P0 - uKoi[b + 1].xy), hn = vec2(-hd.y, hd.x);
    float r0 = uKoi[b].z;
    for (int s = 0; s < 2; s++) {
      float sg = s == 0 ? 1.0 : -1.0;
      vec2 w0 = P0 + hd * r0 * 0.8 + hn * sg * r0 * 0.4;
      vec2 w1 = w0 + hd * 0.016 + hn * sg * 0.012;
      vec2 w2 = w1 + hd * 0.012 + hn * sg * (0.018 + 0.006 * sin(uT * TAU + sg));
      vec2 a0 = p - w0, e0 = w1 - w0, a1 = p - w1, e1 = w2 - w1;
      whisk = min(whisk, length(a0 - e0 * clamp(dot(a0, e0) / dot(e0, e0), 0.0, 1.0)));
      whisk = min(whisk, length(a1 - e1 * clamp(dot(a1, e1) / dot(e1, e1), 0.0, 1.0)));
    }
    whisk -= 0.0015;
  }

  // legends carry their own light: a soft halo, strongest at night
  if (dragon) col += vec3(1.0, 0.8, 0.4) * exp(-max(best, 0.0) * 70.0) * 0.14;
  if (celestial) col += vec3(0.3, 0.6, 1.0) * exp(-max(best, 0.0) * 45.0) * 0.25 * (0.4 + uDay.y);

  float bodyA = smoothstep(uCell * 0.5, -uCell * 0.5, best);
  float finA = smoothstep(uCell * 0.5, -uCell * 0.5, min(fin, tail)) * (dragon ? 0.8 : 0.65);
  float whiskA = smoothstep(uCell * 0.6, 0.0, whisk) * 0.85;
  float a = max(max(bodyA, finA), whiskA);
  if (a <= 0.0) return;

  bv = clamp(bv, -1.0, 1.0); // fin pixels lie outside the body
  vec3 base, finCol;
  int bodyCode = 0;
  if (dragon) {
    // deep metallic gold with a moving highlight stripe and scale glints
    float sheen = pow(1.0 - abs(bv), 5.0) * (0.6 + 0.4 * sin(bu * 2.0 - uT * TAU));
    float scale = 0.8 + 0.2 * sin(bu * 11.0) * sin(bv * 7.0);
    base = (vec3(1.0, 0.58, 0.08) * scale + vec3(0.1, 0.38, 0.5) * sheen) * 1.15;
    finCol = vec3(1.0, 0.7, 0.25);
  } else if (celestial) {
    base = vec3(0.16, 0.18, 0.62);
    finCol = vec3(0.3, 0.4, 0.95);
    // stars fixed to the body (in body-local cell units), twinkling
    vec2 sc = floor(vec2(bu * uKoi[b + 4].z * 2.2, bv * uKoi[b + 4].z) / uCell);
    float h = hash(sc + info.z * 91.0);
    if (h > 0.78 && bodyA > 0.5) {
      float tw = 0.5 + 0.5 * sin(uT * TAU * 2.0 + h * 40.0);
      base = vec3(1.1 + 0.4 * tw, 1.2, 1.3);
      bodyCode = h > 0.94 ? G_STAR : G_PLUS;
    }
    if (abs(bv) > 0.62 && bodyA > 0.5) { base = vec3(0.55, 1.0, 1.2); bodyCode = edgeCode(vec2(-bdir.y, bdir.x)); } // glowing rim
  } else {
    base = coat(info.x, bu, bv, info.z);
    finCol = mix(base, vec3(1.0), 0.3);
  }
  vec3 kc = mix(finCol, celestial || dragon ? base : base * (0.72 + 0.38 * (1.0 - bv * bv)), bodyA);
  kc = mix(kc, vec3(1.0, 0.95, 0.75), whiskA * (1.0 - bodyA));
  // legends glow on their own, so they still read at night
  kc *= mix(uLight * uDay.z, vec3(1.0), info.x > 3.5 ? 0.8 : 0.0);
  kc += uLight * cst * uDay.x * 0.3 * (1.0 - info.y);
  // deeper = darker, less saturated, closer to the water color
  float dw = info.x > 3.5 ? 0.0 : info.y;
  kc = mix(kc, vec3(dot(kc, vec3(0.333))), dw * 0.45);
  kc = mix(kc, col * 1.15, dw * 0.6);
  col = mix(col, kc, a);
  if (bodyCode != 0) code = bodyCode;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uGrid.y - gl_FragCoord.y) * uCell; // pond coords, y down
  vec2 cellId = floor(p / uCell);
  float A = uGrid.x / uGrid.y;
  int code = 0;

  // wand swirl: drag the water along the wand and twist it around each dip point
  vec2 pw = p;
  float swirlE = 0.0;
  for (int i = 0; i < 16; i++) {
    float sa = uSwirlA[i];
    if (sa == 0.0) continue;
    vec4 s = uSwirl[i];
    vec2 d = pw - s.xy;
    float f = abs(sa) * exp(-dot(d, d) * 130.0);
    pw = s.xy + rot(sign(sa) * f * 1.6) * d - s.zw * f * 0.09;
    swirlE += f;
  }

  // ripples
  float rip = 0.0;
  for (int i = 0; i < 6; i++) {
    vec4 r = uRipple[i];
    if (r.w <= 0.0) continue;
    vec2 d = p - r.xy;
    float x = (length(d) - r.z * 0.11) / 0.009;
    float env = r.w * (1.0 - r.z * 0.5);
    float ring = env * env * exp(-x * x);
    rip += ring;
    pw += normalize(d + 1e-5) * ring * 0.004;
  }

  // water
  float m = vnoise(pw * 3.0 + 11.0) * 0.65 + vnoise(pw * 7.0) * 0.35;
  vec3 col = mix(uDeep, uShallow, smoothstep(0.25, 0.85, m));
  float stone = texture(uStatic, vec2(pw.x / A, pw.y)).a;
  col += stone * (uShallow * 0.9 + vec3(0.03, 0.025, 0.02)) * (0.4 + 0.6 * uDay.z);
  vec2 vq = (p - vec2(A * 0.5, 0.5)) / vec2(A, 1.0);
  col *= 1.0 - 0.7 * dot(vq, vq);
  float cst = caustic(pw);
  col += uLight * cst * uDay.x * 0.26;

  // koi (already sorted deepest first)
  for (int k = 0; k < 5; k++) drawKoi(k, p, col, cst, code);

  // golden dragon sparkle trail
  for (int i = 0; i < 8; i++) {
    vec4 s = uTrail[i];
    if (s.z <= 0.0) continue;
    vec2 d = p - s.xy;
    float dd = dot(d, d);
    col += vec3(1.0, 0.85, 0.45) * s.z * exp(-dd * 6000.0) * 0.6;
    if (dd < uCell * uCell * 0.5 && s.z > 0.25) { col = max(col, vec3(1.0, 0.9, 0.55) * s.z); code = G_STAR; }
  }

  // lily pads (live positions from pads.ts), bobbing a little
  vec2 sp = pw + 0.0035 * vec2(sin(uT * LW * 2.0 + pw.y * 9.0), cos(uT * LW * 3.0 + pw.x * 7.0));
  float pd = 1.0, pShade = 0.0, pHue = 0.0;
  for (int i = 0; i < 16; i++) {
    vec4 P = uPad[i];
    if (P.z <= 0.0) continue;
    vec2 d = sp - P.xy;
    float l = length(d);
    if (l > P.z + 0.03) continue;
    float an = atan(d.y, d.x) - P.w;
    an -= TAU * floor(an / TAU + 0.5);
    float sdf = max(l - P.z, (NOTCH - abs(an)) * l);
    if (sdf < pd) {
      pd = sdf;
      float rr = l / P.z;
      float vein = smoothstep(0.86, 1.0, cos(an * 11.0)) * smoothstep(0.12, 0.45, rr) * (1.0 - smoothstep(0.85, 1.0, rr));
      pShade = uPadLook[i].y * (1.0 - 0.45 * vein) * (0.85 + 0.15 * (1.0 - rr));
      pHue = uPadLook[i].x;
    }
  }
  if (pd < uCell) {
    vec2 g = vec2(padSdf(sp + vec2(uCell, 0.0)), padSdf(sp + vec2(0.0, uCell))) - pd;
    float a = smoothstep(uCell * 0.5, -uCell * 0.5, pd);
    vec3 pc = mix(vec3(0.13, 0.36, 0.12), vec3(0.32, 0.47, 0.1), pHue) * (0.5 + 0.65 * pShade);
    pc += vec3(0.1, 0.14, 0.04) * smoothstep(-uCell * 2.0, 0.0, pd); // lighter rim
    pc = pc * uLight * uDay.z + uLight * cst * uDay.x * 0.05;
    col = mix(col, pc, a);
    if (abs(pd) < uCell * 0.6) code = edgeCode(g);
  }

  // lotus flowers (in pad space so they ride the same bob and swirl)
  for (int i = 0; i < 4; i++) {
    vec4 L = uLotus[i];
    vec2 q = sp - L.xy;
    float r = length(q) / L.z;
    if (r > 1.0) continue;
    float an = atan(q.y, q.x) + L.w;
    float o1 = 0.62 + 0.38 * abs(cos(an * 4.0));
    float o2 = 0.42 + 0.3 * abs(cos(an * 4.0 + 0.785));
    vec3 lc;
    if (r < 0.22) lc = vec3(1.0, 0.82, 0.22) * (0.85 + 0.3 * hash(cellId));
    else if (r < o2) lc = mix(vec3(1.0, 0.8, 0.86), vec3(0.98, 0.5, 0.66), r / o2);
    else if (r < o1) lc = mix(vec3(0.98, 0.55, 0.7), vec3(0.86, 0.17, 0.36), (r - o2) / (o1 - o2));
    else continue;
    col = lc * uLight * (0.35 + 0.75 * uDay.z);
    code = 0;
  }

  // food pellets
  for (int i = 0; i < 24; i++) {
    vec4 f = uFood[i];
    if (f.z <= 0.0) continue;
    if (length(p - f.xy) < uCell * 0.8) {
      col = mix(col, vec3(0.95, 0.66, 0.32) * (0.55 + 0.6 * uDay.z), f.z);
      code = G_O;
    }
  }

  col += uLight * rip * 0.3;
  if (rip > 0.4 && code == 0) code = G_TILDE;
  col += vec3(0.5, 0.7, 0.8) * swirlE * 0.07;
  if (swirlE > 0.35 && swirlE < 0.7 && code == 0 && hash(cellId + floor(uT * 8.0)) > 0.6) code = G_TILDE;

  // sparkle flecks on open water (each cell blinks a whole number of times per loop)
  if (uDay.w > 0.0 && pd > uCell) {
    float h = hash(cellId);
    float ph = fract(h * 13.7 + uT * (4.0 + floor(h * 5.0)) / 20.0);
    if (ph < 0.035 && cst > 0.5) {
      col += uLight * 0.6 * uDay.w;
      code = h > 0.5 ? G_PLUS : G_STAR;
    }
  }

  // dragonfly
  if (uFly.w > 0.0) {
    vec2 q = rot(uFly.z) * (p - uFly.xy) / 1.6; // local frame, x = forward
    float bx = clamp(q.x, -0.026, 0.014);
    float body = length(q - vec2(bx, 0.0)) - mix(0.0016, 0.0032, smoothstep(-0.026, 0.006, q.x));
    body = min(body, length(q - vec2(0.017, 0.0)) - 0.0042);
    float wing = 1e5;
    for (int s = 0; s < 2; s++) {
      float sg = s == 0 ? 1.0 : -1.0;
      wing = min(wing, (length((q - vec2(0.006, sg * 0.017)) / vec2(0.0048, 0.016)) - 1.0) * 0.0048);
      wing = min(wing, (length((q - vec2(-0.003, sg * 0.016)) / vec2(0.0042, 0.015)) - 1.0) * 0.0042);
    }
    float wa = smoothstep(uCell * 0.5, -uCell * 0.5, wing * 1.6) * mix(0.6, 0.3 + 0.2 * sin(uT * TAU * 7.0), uFlyWing);
    col = mix(col, vec3(0.8, 0.9, 1.0) * (0.45 + 0.7 * uDay.z), wa);
    float ba = smoothstep(uCell * 0.5, -uCell * 0.5, body * 1.6);
    col = mix(col, vec3(0.12, 0.55, 1.0) * (0.7 + 0.5 * uDay.z), ba);
    if (ba > 0.5) code = 0;
  }

  // willow strands hanging from the top edge
  for (int i = 0; i < 16; i++) {
    vec4 s = uStrand[i];
    if (s.y <= 0.0 || p.y > s.y) continue;
    float yy = p.y / s.y;
    float sw = 0.022 * sin(uT * LW * 2.0 + s.z) + 0.007 * sin(uT * LW * 5.0 + s.z * 2.3 + p.y * 9.0);
    float x = s.x + sw * yy * yy + 0.012 * sin(p.y * 5.0 + s.z);
    float slope = 2.0 * sw * yy / s.y + 0.06 * cos(p.y * 5.0 + s.z);
    float dx = (p.x - x) / sqrt(1.0 + slope * slope);
    float leaf = 0.5 + 0.5 * sin(p.y * 70.0 + s.z * 4.0);
    float th = s.w * (0.7 + 1.1 * leaf * leaf) * (1.0 - 0.5 * yy);
    float a = smoothstep(th + uCell * 0.5, th - uCell * 0.5, abs(dx));
    if (a <= 0.0) continue;
    vec3 wc = mix(vec3(0.2, 0.34, 0.1), vec3(0.52, 0.64, 0.22), fract(s.z * 0.37) * 0.7 + leaf * 0.3);
    col = mix(col, wc * uLight * (0.45 + 0.55 * uDay.z), a);
    if (a > 0.5) code = abs(slope) < 0.3 ? G_PIPE : (slope > 0.0 ? G_BACK : G_SLASH);
  }

  // fireflies
  if (uDay.y > 0.01) {
    for (int i = 0; i < 10; i++) {
      vec4 f = uFire[i];
      if (f.z <= 0.01) continue;
      vec2 d = p - f.xy;
      float dd = dot(d, d);
      col += vec3(0.85, 1.0, 0.45) * f.z * exp(-dd * 4000.0);
      if (dd < uCell * uCell * 0.5 && f.z > 0.3) code = G_STAR;
    }
  }

  // wand tip: soft glow when hovering, a bright ring when dipped
  if (uWand.w > 0.0) {
    vec2 d = p - uWand.xy;
    float dd = dot(d, d);
    col += vec3(0.6, 0.85, 1.0) * exp(-dd * 1500.0) * (0.08 + 0.25 * uWand.z) * (0.6 + uDay.y);
    float x = (sqrt(dd) - 0.013 - 0.004 * sin(uT * TAU)) / 0.003;
    col += vec3(0.7, 0.9, 1.0) * exp(-x * x) * uWand.z * 0.5;
    if (dd < uCell * uCell * 0.6) {
      code = uWand.z > 0.5 ? G_AT : G_STAR;
      col = max(col, vec3(0.75, 0.92, 1.0));
    }
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), float(code) / 255.0);
}
