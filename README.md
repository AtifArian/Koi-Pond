# living pond

A full-screen koi pond drawn entirely in text glyphs. Koi glide on looping routes, come for food, follow a light you drag through the water, and the sky runs a seamless 40-second day. Raw WebGL2, no runtime dependencies, about 20 kB gzipped.

![The pond at the gold peak of the day](screens/peak.jpg)

## Contents

- [Gallery](#gallery)
- [Features](#features)
- [Quick start](#quick-start)
- [Controls](#controls)
- [Legendary fish](#legendary-fish-easter-egg)
- [URL options](#url-options)
- [How the koi swim](#how-the-koi-swim)
- [How it renders](#how-it-renders)
- [Performance](#performance)
- [Tests](#tests)
- [Project layout](#project-layout)
- [Screenshots](#screenshots)
- [Deploy](#deploy-vercel)

## Gallery

| Morning | Gold peak |
| --- | --- |
| ![Morning](screens/morning.jpg) | ![Gold peak, dragonfly on a lotus](screens/peak.jpg) |
| **Blue dusk** | **Firefly night** |
| ![Dusk](screens/dusk.jpg) | ![Night with fireflies](screens/night.jpg) |

<img src="screens/phone.jpg" alt="The pond on a phone screen" width="220" align="right">

On a phone the pond turns portrait: routes fit the tall screen, koi are scaled to the shorter side, and the legends have tap and hold triggers (see [Legendary fish](#legendary-fish-easter-egg)).

<br clear="right">

## Features

- **Seamless day loop**: morning → gold peak → blue dusk → firefly night → slow dawn → morning, every 40 s, with no visible seam at the wrap.
- **A new pond every load**: lily pad and lotus layout, stones, willow, each koi's coat and its route. `?seed=` reproduces one.
- **Eight route shapes** (oval, figure eight, bean, egg, peanut and more), randomly mirrored, reversed and shifted, so no two koi share a route. Each koi has its own pace.
- **Feeding**: tap to drop food; koi come for it, take turns, circle the spot and swim calmly back to their routes.
- **The wand**: drag to swirl the water and push the pads around; koi nearby follow its light.
- **Two legendary fish** as an easter egg, with cheat codes.
- **Light on the device**: two draw calls a frame, adaptive cell size, pauses when hidden, honours `prefers-reduced-motion`, falls back to a poster without WebGL2.

## Quick start

Needs Node 18 or newer.

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # type check + static output in dist/
npm run preview    # serve dist/ locally
npm run check      # motion and day-cycle checks (see Tests)
```

## Controls

| Input | Effect |
| --- | --- |
| move the pointer | the wand skims the surface and leaves small ripples |
| press / drag | the wand dips in and swirls the water; lily pads (and their lotus) get dragged along and spin. Koi near the wand follow its light and circle it |
| hold still while pressed | a slow whirl keeps turning |
| quick tap / click | drops food and nudges nearby pads away. Up to two koi swim to each drop; drop several and the koi work through them, each picking the nearest drop still holding food. Food tapped right at the edge drifts a little way in so the koi can reach it |
| `D` | debug HUD: fps, frame ms, cell size, grid, seed, day-cycle time |
| `C` | code panel with this project's source (loaded on demand) |

## Legendary fish (easter egg)

Two rare visitors, each with its own trigger. When one arrives, a small "a rare event" notice pops up, and its time of day lasts 20 s longer while it swims through.

| Legend | When | Cheat code | On a phone |
| --- | --- | --- | --- |
| golden dragon koi: big, gold, long veil fins, whiskers, sparkle trail | daytime only | type `anhu` | tap "living pond" 7 times |
| celestial koi: indigo body full of twinkling stars, glowing rim | night only | type `naba` | hold "living pond" for 2 s |

- Each page load has a 1 in 25 chance of one of them, and every day cycle adds a 1 in 50 chance. A random visit waits for its time of day.
- A cheat code brings the fish at once, swimming in from the edge, while the sky glides the shorter way round (backward if that is nearer) to its time of day.
- Ordinary nights stay a little lighter; the night only sinks to its deepest dark while the celestial koi is visiting.
- `?legend=dragon` or `?legend=celestial` puts one in the middle of the pond (for screenshots, works with `?t=`).

## URL options

| Option | Effect |
| --- | --- |
| `?q=low\|mid\|high` | fixed cell size of 12 / 8 / 6 px; turns off adaptive quality |
| `?fps=30` | caps the frame rate |
| `?seed=123` | reproduces one pond layout. The `D` HUD shows the current seed |
| `?t=24` | freezes time at 24 s into the day. Compare `?t=39.99` and `?t=0` to check the day seam |
| `?legend=dragon\|celestial` | shows a legendary fish |

Day-cycle times for `?t=`: morning 0, dragonfly lands 6.4, gold peak 10, dusk 20, evening 26, night 31, dawn 36.

## How the koi swim

Each koi follows a smooth closed route. Food and the wand's light take it off the route for a while, and off the route it is steered like a real fish:

- It has a heading and a speed, and never turns tighter than about a third of its own body length, so its body never folds or curls into a ring. Its rate of turn eases in and out, so it never jitters.
- It keeps clear of other koi and of the pond's edges (it always keeps room for one full turning circle inside the pond), and drops back instead of riding on top of a koi going its way.
- A koi notices the dipped wand only within 0.25 of the pond height. When the wand leaves the water its light stays where it was lifted.
- While a koi is away its route pauses. Afterwards it swims back to the spot where it left, lines up with the route and blends back onto it, instead of dashing to where the route would have moved on. Normal koi swim back calmly; the legendary fish return quickly.

The body is a 10-point spine walked back along the head's recent trail, so the tail follows exactly where the head has been. The steered swim runs every frame, so motion is smooth on 60, 120 and 144 Hz screens alike.

## How it renders

1. **Static layer** (`staticLayer.ts`): bottom stones are baked on the CPU into one RGBA8 texture at grid size, rebaked only when the grid size changes. The same pass generates the lily pads, lotus and willow anchors as uniform data. Pads are drawn analytically (SDF with a notch and veins) because they move: `pads.ts` gives each pad an offset and spin, pushed by the wand's swirl and by taps, with a weak spring that brings it home in about 10 s.
2. **Scene pass** (`scene.frag`): one fragment per glyph cell (about 128×96 at 1024×768). It draws the water, caustics (2 noise layers on circular paths, so they loop), koi as SDF spines, pads, lotus, dragonfly, willow, fireflies, ripples and swirl. Alpha carries a glyph override code, used for edge strokes `/ \ | -`, food `o`, ripples `~` and sparkles.
3. **Glyph pass** (`glyph.frag`): per screen pixel it fetches one scene texel and picks a glyph from luminance (or the override code). It reads that glyph from a 16-glyph atlas built at startup and tints it with the cell color. A faint gap separates the cells.

Each frame makes 2 draw calls, uses 1 small framebuffer and uploads no textures.
CPU work per frame covers the palette, koi spines, dragonfly, fireflies and the input buffers. All of it writes into preallocated typed arrays.

## Performance

Measured on a desktop (Chrome, 873×949 canvas):

| | Time per frame |
| --- | --- |
| koi logic (idle / feeding / following the wand) | 0.19 / 0.17 / 0.15 ms |
| all JavaScript in the frame | 0.14 ms on average |
| whole frame | steady at the display rate (300 Hz in the test, slowest frame 3.5 ms) |

How it stays light:

- devicePixelRatio is capped at 1.5 (2 on screens under 600 px). The cell size auto-fits the viewport on launch and on resize: about 180 cells across the geometric-mean side (√(width×height)), so a 1920×1080 screen gets 8 px cells and smaller screens get proportionally smaller glyphs instead of fewer, chunkier ones. Capped at 8 CSS px, floored at about 6 device px.
- Adaptive quality: if the 60-frame average is over 18 ms, cells grow by 2 px (max 14). If it stays under 10 ms for 5 s, cells shrink by 2 px (never below the auto-fit size). The check measures the rAF interval; on a 60 Hz display that never drops below 16.7 ms, so cells only shrink on high-refresh displays.
- The glyph atlas is redrawn at the real cell size whenever the grid changes and read with `texelFetch`. A single atlas built at startup and shrunk with mipmaps blurred the glyphs into dots at 8 px.
- Rendering pauses when the tab is hidden or the canvas is off-screen.
- `prefers-reduced-motion`: time runs at 0.25×, sparkles and ripples are off, and swirls are weaker.
- Without WebGL2, the page shows `public/poster.webp` with a short note.

## Tests

`npm run check` (`scripts/check-seam.mjs`) bundles the modules with esbuild and runs the simulation headless in Node. It prints one `ok` or `FAIL` line per check and exits non-zero on any failure.

| Area | What it checks |
| --- | --- |
| day cycle | no palette step across 40 s → 0 s is bigger than an ordinary frame step; the palette is continuous |
| routes | 40 ponds on landscape, square and portrait screens: koi move smoothly, never stall, stay inside, turn no tighter than a third of a body length, never fold or curl into a ring |
| feeding | seven drops at once (one in a corner) all get eaten; koi stay inside, glide, never stack up, and keep smooth bodies; they return to their routes calmly |
| wand | 15 ponds: koi follow the dipped wand, stay inside, turn gently, keep smooth bodies, and return calmly after it lifts |
| legends | the dragon and celestial koi come for food too, with smooth bodies |
| jitter | head paths never zigzag frame to frame, at 60 Hz and at 144 Hz with uneven frame times |

## Project layout

```
index.html               page shell, title overlay, meta tags
src/main.ts              setup, loop, resize, adaptive quality, HUD, keys, legend triggers
src/gl.ts                WebGL2 helpers
src/atlas.ts             glyph atlas
src/timeline.ts          CUE table, day palette, dragonfly, fireflies
src/koi.ts               koi routes, steered swim, spines, feeding, wand lure, legendary fish
src/interact.ts          wand: ripples, swirl, tap-to-feed
src/staticLayer.ts       stone bake + pad / lotus / willow layout
src/pads.ts              floating pads: swirl drag, tap push, spring home
src/codePanel.ts         C panel (lazy chunk)
src/shaders/             fullscreen.vert, scene.frag, glyph.frag
scripts/check-seam.mjs   headless motion and day-cycle checks (npm run check)
public/                  favicon, og.jpg link preview, poster.webp fallback
screens/                 README screenshots
vercel.json              cache headers for /assets/*
```

## Screenshots

The images in `screens/` are taken with headless Chrome against the dev server, using a fixed seed and a frozen time so they can be retaken exactly. With `npm run dev` running:

```sh
chrome --headless=new --use-angle=swiftshader --enable-unsafe-swiftshader --hide-scrollbars \
  --window-size=1280,720 --virtual-time-budget=4000 \
  --screenshot=screens/peak.jpg "http://localhost:5173/?seed=7&t=11"
```

| File | URL | Window |
| --- | --- | --- |
| `morning.jpg` | `?seed=7&t=7` | 1280×720 |
| `peak.jpg` | `?seed=7&t=11` | 1280×720 |
| `dusk.jpg` | `?seed=7&t=22` | 1280×720 |
| `night.jpg` | `?seed=7&t=32` | 1280×720 |
| `phone.jpg` | `?seed=7&t=12` | 390×844 |

On Windows the Chrome binary is usually `"C:\Program Files\Google\Chrome\Application\chrome.exe"`.

## Deploy (Vercel)

Import the repo and keep the defaults: the **Vite** preset runs `npm run build` and serves `dist/`.
`vercel.json` only adds long cache headers for `/assets/*`.
Before you share links, set `og:image` in `index.html` to an absolute URL on your domain. Some link previews ignore relative image paths.
