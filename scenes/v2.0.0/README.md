# EngagedMD scenes: emd-stage.js 2.0.0

One player for every EngagedMD scene: homepage hero (Doc + Flo + tablet), Joy + Patient Journey, Doc + Navigate, Max + fall-off strip. Replaces all earlier emd-stage.js copies and emd-hero.js (r5). The version is in the file's first line and at `window.EMD_STAGE.version`.

## Files
| File | Used by |
|---|---|
| `emd-stage.js` (1.1 MB, three.js r187) | every scene; load once per page |
| `emd-doc.glb` (0.69 MB) | hero, Doc + Navigate |
| `emd-flo.glb` (0.76 MB) | hero |
| `emd-joy.glb` (1.0 MB) | Joy + Patient Journey |
| `emd-max.glb` (1.2 MB) | Max strip |
| `*.scene.json` | layout and settings per scene; the .glb path inside is relative to the scene file |
| `*-poster.webp` | finished frame per scene, 2x, transparent (9-72 KB) |
| `test.html` | all four scenes as embeds in centered flex sections |
| `src/` | full source; `npm i && npm run build` reproduces `emd-stage.js` byte for byte |

The character files have new names so they can't be mixed up with the old ones: `doc-web.glb` / `flo-web.glb` (r5, no manifest) only work with `emd-hero.js`; the `emd-*.glb` files only work with this player.

## Hosting
Upload the `.js`, `.glb` and `.scene.json` files to the HTTPS host with CORS (same as before). Posters can live in Webflow's asset library. Replace `https://YOUR-HOST/` in the snippets.

## Embeds (one Webflow Embed element each)
Keep the poster `<img>` and the inline styles in the embed HTML so it paints before any script loads. Load the script once per page, after the first embed:
```html
<script type="module" src="https://YOUR-HOST/emd-stage.js"></script>
```
Homepage hero (600 x 578). Same markup as r5; only the .glb names change:
```html
<div data-emd-hero data-doc-src="https://YOUR-HOST/emd-doc.glb" data-flo-src="https://YOUR-HOST/emd-flo.glb"
     style="position:relative;width:min(600px,calc(100vw - 48px));aspect-ratio:600/578;margin:0 auto">
  <img data-emd-poster src="https://YOUR-HOST/hero-poster.webp" width="1200" height="1156" fetchpriority="high"
       style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block" alt="The EngagedMD patient app on a tablet, with Doc and Flo">
</div>
```
Joy + Patient Journey (800 x 640):
```html
<div data-emd-scene="https://YOUR-HOST/joy-journey.scene.json"
     style="position:relative;width:min(800px,calc(100vw - 48px));aspect-ratio:800/640;margin:0 auto">
  <img data-emd-poster src="https://YOUR-HOST/joy-journey-poster.webp" width="1600" height="1280" fetchpriority="high"
       style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block" alt="The EngagedMD Patient Journey Builder on a tablet, with Joy">
</div>
```
Doc + Navigate (800 x 640):
```html
<div data-emd-scene="https://YOUR-HOST/doc-navigate.scene.json"
     style="position:relative;width:min(800px,calc(100vw - 48px));aspect-ratio:800/640;margin:0 auto">
  <img data-emd-poster src="https://YOUR-HOST/doc-navigate-poster.webp" width="1600" height="1280" fetchpriority="high"
       style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block" alt="The EngagedMD Navigate dashboard on a tablet and phone, with Doc">
</div>
```
Max + fall-off strip (600 x 192):
```html
<div data-emd-scene="https://YOUR-HOST/max-strip.scene.json"
     style="position:relative;width:min(600px,calc(100vw - 48px));aspect-ratio:600/192;margin:0 auto">
  <img data-emd-poster src="https://YOUR-HOST/max-strip-poster.webp" width="1200" height="384" fetchpriority="high"
       style="position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block" alt="A bar chart of client fall-off from intake to treatment, with Max">
</div>
```
Inline JSON instead of a scene file also works: `data-emd-scene='{...scene json...}'` with absolute .glb URLs.

## Sizing
`width:min(Wpx, calc(100vw - 48px))` with `aspect-ratio:W/H`: a real width that shrinks with the screen, so it can't overflow inside centered flex/grid sections. Change `48px` to the page's combined left and right margin on phones. The same pattern works for any size (e.g. `min(1300px, calc(100vw - 48px))`). Avoid fixed heights.

## Loading and performance
1. The poster paints immediately.
2. Within 200 px of the viewport the 3D loads; after its first frame the poster fades out (0.35 s) and the opening plays.
3. Poster only, no 3D download: reduced motion, Data Saver, 2G, devices reporting 2 GB memory or less, no WebGL 2, or narrower than `data-min-width`. Fires `stage:poster` (and `hero:poster`).
4. All rendering (3D and the screen/chart animation) stops while a scene is more than 100 px offscreen or the tab is hidden, and resumes when it returns. Returning after 30 s replays the opening.

## Options (attributes on the scene div)
`data-min-width="480"` poster only below this width · `data-poster-only="false"` always load 3D · `data-auto-greet="false"` opening greeting only · `data-hover-greet="false"` · `data-follow="false"` heads don't follow the cursor · `data-screen="faithful"` (hero) exact After Effects timing.

## Events and scripting
`stage:ready` / `hero:ready` (detail = player), `stage:poster` / `hero:poster`. Player: `replayIntro()`, `replayScreen()`, `greet('all' | 'doc' | 'flo' | ...)`, `setPaused(bool)`, `setHoseCurve(k)`, `seek(seconds)`.

## Brand colours
Style guide values throughout: Dark Green `#005459`, Teal `#05C9BF`, Orange `#FF9663`, Cream `#FFF2E3` (plus Pink `#F54FB0` on the hero tablet). Replaced the sampled `#00545a`, `#04c9be`, `#f49466`, `#fdf1e1` (hero tablet), `#005259` (Navigate and strip charts) and `#f59466` (journey). The other blues in the Navigate and strip charts are the bar ramp's lighter tints from the After Effects files, not brand swatches, and are unchanged.

## Changes from earlier copies
- 2.0.0 (30 Nov 2026): one build for all scenes, hero included (r5 markup). r5's poster logic, offscreen/hidden pause and mobile-safe sizing in every scene. Brand colours. Character files renamed `emd-*.glb`. Max's head now follows the cursor. Posters for all four scenes.
- Superseded: emd-hero.js r5, and the emd-stage.js copies in the Joy (25 Nov), Doc Navigate (27 Nov) and Max strip (27 Nov) kits.

## Source
`src/runtime/embed.js` loader and poster logic · `stage.js` 3D stage, cursor follow, offscreen pause · `procedural.js` coded motion (Joy, Max) · `presets.js` hero layout · `interfaces/` tablet (hero), journey, navigate, barstrip. `interfaces/journey/journey.js` is the Patient Journey screen as extracted from its After Effects rebuild (generated code; edit its timing data, not the logic).
