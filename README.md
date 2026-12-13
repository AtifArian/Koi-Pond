# living pond

A full-screen koi pond drawn in text glyphs. Raw WebGL2, no runtime dependencies.
The scene is a pure function of time on a seamless 20 s loop: morning → gold peak → blue dusk → firefly evening → morning.

## Run

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # static output in dist/
npm run preview    # serve dist/ locally
```

## Deploy (Vercel)

Import the repo and keep the defaults: the **Vite** preset runs `npm run build` and serves `dist/`.
`vercel.json` only adds long cache headers for `/assets/*`.
Before you share links, set `og:image` in `index.html` to an absolute URL on your domain. Some link previews ignore relative image paths.

## Interact

| Input | Effect |
| --- | --- |
| move the pointer | the wand skims the surface and leaves small ripples |
| press / drag | the wand dips in and swirls the water, pads and lotus around it |
| hold still while pressed | a slow whirl keeps turning |
| quick tap / click | drops food; the two nearest koi swim up to eat it |
| `D` | debug HUD: fps, frame ms, cell size, grid |
| `C` | code panel with this project's source (loaded on demand) |

Koi stay deterministic: food adds a temporary offset to a koi's loop path, and the offset falls back to exactly zero within 8 s.

## URL options

- `?q=low|mid|high`: fixed cell size of 12 / 8 / 6 px; turns off adaptive quality
- `?fps=30`: caps the frame rate
- `?t=12`: freezes the loop at 12 s (useful for checking the 20 s → 0 s seam: compare `?t=19.99` and `?t=0`)

## How it renders

1. **Static layer** (`staticLayer.ts`): lily pads (SDF, notch, veins), stones, lotus and willow anchors are baked on the CPU into one RGBA8 texture at grid size. It is rebaked only when the grid size changes.
2. **Scene pass** (`scene.frag`): one fragment per glyph cell (about 128×96 at 1024×768). It draws the water, caustics (2 noise layers on circular paths, so they loop), koi as SDF spines, pads, lotus, dragonfly, willow, fireflies, ripples and swirl. Alpha carries a glyph override code, used for edge strokes `/ \ | -`, food `o`, ripples `~` and sparkles.
3. **Glyph pass** (`glyph.frag`): per screen pixel it fetches one scene texel and picks a glyph from luminance (or the override code). It reads that glyph from a 16-glyph atlas built at startup and tints it with the cell color. A faint gap separates the cells.

Each frame makes 2 draw calls, uses 1 small framebuffer and uploads no textures.
CPU work per frame covers the palette, koi spines (arc-length walk back along each head's trail), dragonfly, fireflies and the input buffers. All of it writes into preallocated typed arrays.

## Performance features

- devicePixelRatio is capped at 1.5. The default cell is 8 CSS px.
- Adaptive quality: if the 60-frame average is over 18 ms, cells grow by 2 px (max 14). If it stays under 10 ms for 5 s, cells shrink by 2 px (min 6).
  The adaptive check measures the rAF interval. On a 60 Hz display that interval never drops below 16.7 ms, so cells only shrink on high-refresh displays.
- The glyph atlas is redrawn at the real cell size whenever the grid changes and read with `texelFetch`. A single atlas built at startup and shrunk with mipmaps blurred the glyphs into dots at 8 px.
- Rendering pauses when the tab is hidden or the canvas is off-screen.
- `prefers-reduced-motion`: time runs at 0.25×, sparkles and ripples are off, and swirls are weaker.
- Without WebGL2, the page shows `public/poster.webp` with a short note.

## Files

```
src/main.ts         setup, loop, resize, adaptive quality, HUD, keys
src/gl.ts           WebGL2 helpers
src/atlas.ts        glyph atlas
src/timeline.ts     CUE table, day palette, dragonfly, fireflies
src/koi.ts          koi paths, spines, feeding
src/interact.ts     wand: ripples, swirl, tap-to-feed
src/staticLayer.ts  pads / lotus / stones / willow bake
src/codePanel.ts    C panel (lazy chunk)
src/shaders/        fullscreen.vert, scene.frag, glyph.frag
```
