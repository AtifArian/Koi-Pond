#version 300 es
// Screen-resolution pass: one scene texel per cell -> one glyph from the atlas, tinted by the cell color.
precision mediump float;

uniform sampler2D uScene;
uniform sampler2D uAtlas;
uniform highp vec2 uRes;      // canvas size in device px
uniform highp float uCellPx;  // cell size in device px
uniform int uRows;
uniform float uGain;          // luminance -> glyph ramp gain

out vec4 fragColor;

void main() {
  highp vec2 f = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uCellPx; // top-left origin, in cells
  highp vec2 cell = floor(f);
  vec2 uv = f - cell;

  vec4 s = texelFetch(uScene, ivec2(int(cell.x), uRows - 1 - int(cell.y)), 0);
  int code = int(s.a * 255.0 + 0.5);
  float lum = dot(s.rgb, vec3(0.299, 0.587, 0.114));
  int idx = code > 0 ? code - 1 : int(clamp(lum * uGain, 0.0, 0.999) * 10.0);

  int cp = int(uCellPx);
  ivec2 gp = min(ivec2(uv * uCellPx), ivec2(cp - 1));
  float m = texelFetch(uAtlas, ivec2(idx * cp + gp.x, gp.y), 0).r;

  vec2 e = min(uv, 1.0 - uv);
  float inner = smoothstep(0.0, 0.09, min(e.x, e.y)); // faint dark gap between cells
  vec3 c = s.rgb * (0.28 + 1.4 * m) * mix(0.45, 1.0, inner);
  fragColor = vec4(c, 1.0);
}
