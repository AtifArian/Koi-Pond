# living pond

A full-screen koi pond drawn in text glyphs. Raw WebGL2, no runtime dependencies.
The day cycle runs on a seamless 40 s loop: morning → gold peak → blue dusk → firefly night → slow dawn → morning. Every page load rolls a new pond: pad and lotus layout, stones, willow, and each koi's coat and route. Each koi swims one of 8 smooth looping routes (oval, figure eight, bean, egg, peanut and more), randomly mirrored, reversed and shifted, so no two koi share a route.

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
| press / drag | the wand dips in and swirls the water; lily pads (and their lotus) get dragged along and spin. Koi near the wand follow its light and circle it |
| hold still while pressed | a slow whirl keeps turning |
| quick tap / click | drops food and nudges nearby pads away. Up to two koi swim to each drop; drop several and the koi work through them, each picking the nearest drop still holding food |
| `D` | debug HUD: fps, frame ms, cell size, grid, seed, day-cycle time |
| `C` | code panel with this project's source (loaded on demand) |

Food and the wand's light take a koi off its route for a while. Off the route it is steered like a real fish: it has a heading and a speed, never turns tighter than about a third of its own body length (so its body never folds or curls into a ring), keeps clear of other koi and of the pond's edges, and drops back instead of riding on top of one going its way. Each koi also has its own pace. A koi notices the dipped wand only within 0.25 of the pond height; when the wand leaves the water its light stays where it was lifted. While a koi is away its route pauses, so afterwards it swims back to the spot where it left, lines up with the route and fades back onto it, instead of dashing to where its route would have moved on. Normal koi swim back calmly; the legendary fish return quickly.

### Legendary fish (easter egg)

Two rare visitors, each with its own trigger. When one arrives, a small "a rare event" notice pops up, and its time of day lasts 20 s longer while it swims through.

| Legend | When | Cheat code | On a phone |
| --- | --- | --- | --- |
| golden dragon koi: big, gold, long veil fins, whiskers, sparkle trail | daytime only | type `anhu` | tap "living pond" 7 times |
| celestial koi: indigo body full of twinkling stars, glowing rim | night only | type `naba` | hold "living pond" for 2 s |

Each page load has a 1 in 25 chance of one of them, and every day cycle adds a 1 in 50 chance. A random visit waits for its time of day. A cheat code brings the fish at once, swimming in from the edge, while the sky glides the shorter way round (backward if that is nearer) to its time of day. Ordinary nights stay a little lighter; the night only sinks to its deepest dark while the celestial koi is visiting. `?legend=dragon` or `?legend=celestial` puts one in the middle of the pond (for screenshots, works with `?t=`).

## URL options

- `?q=low|mid|high`: fixed cell size of 12 / 8 / 6 px; turns off adaptive quality
- `?fps=30`: caps the frame rate
- `?seed=123`: reproduces one pond layout. The D HUD shows the current seed.
- `?t=24`: freezes time at 24 s (dusk). Compare `?t=39.99` and `?t=0` to check the day seam.

`npm run check` asserts the day seam numerically: no palette step across 40 s → 0 s may be bigger than an ordinary frame step. It also tries 40 ponds on landscape, square and portrait screens and checks that the koi move smoothly, never stall, stay inside the pond, and never turn so tightly that a body folds or curls into a ring. Then it drops six bits of food at once and checks they all get eaten without two koi stacking up, and checks that koi return to their routes calmly, with smooth bodies, after eating or after following a dragged wand.

## How it renders

1. **Static layer** (`staticLayer.ts`): bottom stones are baked on the CPU into one RGBA8 texture at grid size, rebaked only when the grid size changes. The same pass generates the lily pads, lotus and willow anchors as uniform data. Pads are drawn analytically (SDF with a notch and veins) because they move: `pads.ts` gives each pad an offset and spin, pushed by the wand's swirl and by taps, with a weak spring that brings it home in about 10 s.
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
src/koi.ts          koi routes, spines, feeding, wand lure, legendary fish
src/interact.ts     wand: ripples, swirl, tap-to-feed
src/staticLayer.ts  stone bake + pad / lotus / willow layout
src/pads.ts         floating pads: swirl drag, tap push, spring home
src/codePanel.ts    C panel (lazy chunk)
src/shaders/        fullscreen.vert, scene.frag, glyph.frag
```
