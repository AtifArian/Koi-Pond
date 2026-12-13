import type { GL } from './gl';

// 0-9: brightness ramp. 10-12: edge strokes. 13 food, 14 ripple, 15 spare.
// scene.frag writes override codes as (index + 1) into the alpha channel.
export const GLYPHS = ' .:-=+*#%@/\\|o~^';

/**
 * Draw the 16 glyphs at the real cell size (px) so the browser hints them for that size,
 * into `tex` (NEAREST, read with texelFetch). Size-dependent: rebuilt with the grid.
 */
export function buildAtlas(gl: GL, tex: WebGLTexture, px: number) {
  const c = document.createElement('canvas');
  c.width = px * 16;
  c.height = px;
  const x = c.getContext('2d')!;
  x.fillStyle = '#000';
  x.fillRect(0, 0, c.width, px);
  x.fillStyle = '#fff';
  x.font = `bold ${Math.max(6, Math.round(px * 1.0))}px ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  for (let i = 0; i < 16; i++) {
    x.save();
    x.beginPath();
    x.rect(i * px, 0, px, px); // keep each glyph inside its own cell
    x.clip();
    x.translate(i * px + px / 2, px * 0.55);
    x.scale(1.2, 1); // monospace glyphs are narrow; widen toward the square cell
    x.fillText(GLYPHS[i], 0, 0);
    x.restore();
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
}
