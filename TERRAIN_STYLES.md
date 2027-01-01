# TERRAIN_STYLES; other looks for the 3D land and the air over it

The GPU terrain (`mauri_glterrain.js`) draws the land in one look, Classic: topo bands baked
into the vertex colours. `mauri_glstyles.js` adds others. Each is its own shader over the **same**
mesh, projection and gameplay colours. This file is the living plan for them: what each look is
for, how it works, what it costs, and what is still open.

**Last updated:** 2026-12-14. **Status:** merged into `main` and `claude/pensive-archimedes-kyoqfi`
(merge `e5267ab`); built on `claude/render-styles`.

---

## 1. The short version

- **Chosen through Graphics** (2026-12-14), in Settings on the game-mode screen:
  - **Low** is performance mode with Classic;
  - **Medium** is Classic (unchanged);
  - **High** is **Seasons**, or **Tuhi** in its place.

  Medium is the default, Low on touch devices.
- **Seasons** is one look whose light turns with the year:
  - summer is Mārama;
  - autumn is Ahiahi;
  - winter is Atarau, a moonlit dusk;
  - spring is Kōanga, Mārama with passing showers.

  The last stretch of each season eases its phase into the next one's.
- **Choosing:**
  - **Settings** has a GRAPHICS row (Low / Medium / High). At High a STYLE row picks Seasons or
    Tuhi.
  - The pause card's **Graphics Settings** opens a menu with the same choices, under the 3D view's
    angle (`VIEW_ANGLE._renderSettings`, `mauri_landview.js`).
  - **G** in play turns High's look between Seasons and Tuhi.
  - `?gfx=low|medium|high` picks a level for a visit; `?style=<id>` shows any look, a single
    phase included.
  - Saved in `localStorage`: the level as `mauri_graphics`, High's look as `mauri_terrainStyle`.
    A browser saved before Graphics opens at High if its look was Seasons or Tuhi, at Low if
    performance mode was on.
- **Parked looks:** Kohu and Pounamu, from the first round of options, are no longer offered, but
  `?style=kohu` / `?style=pounamu` still shows them.
- **The rule every look keeps:** a look changes the light, the air and the medium, never the
  information. These read the same in every look:
  - biome colours and the season blend;
  - the snow line and the glacial grade;
  - frost;
  - the food dimming on plants;
  - every highlight outline.
- **Classic is untouched.** It keeps its own program and vertex colours. Its frame was checked
  byte for byte against HEAD `444b0da` (same frame hash, same mean), after each round of changes.
- **Requirements:** WebGL2. On WebGL1, the 2D fallback, or if a look's shader fails to build, the
  game stays Classic for the session (`GLStyle.fail`). Settings then greys High out.

## 2. The looks

### Seasons (`seasons`)

| Season | Phase | The NZ idea | What it shows |
|---|---|---|---|
| summer | Mārama ("light") | a clear Southern Alps day | soft cast shadows off the ranges, sky occlusion in the gullies, drifting cloud shadows, blue distance, a saturation lift, surf and sun glint on the sea |
| autumn | Ahiahi ("evening") | golden hour from the Tasman | the light from a low western sun: warm on the alps, violet in the shade, a glow off the coast, motes in the air, a vignette |
| winter | Atarau ("moonlight") | a winter dusk under a rising moon | pale blue light from the east, so the shadows swing to the other side; snow that holds the light and glints; fog lying in the foothills below the snow; ice crystals drifting down; now and then a flurry; a last warm glow in the west |
| spring | Kōanga ("spring") | Mārama with showers passing | showers about twice a season: rain, heavier cloud, a dimmer sun, greyer air, rings on the water, then wet ground (deeper, richer colour) that dries slowly |

**How a season eases into the next.** The phases are all one program (LIGHT), so a change of
season is uniforms only. During `SeasonManager.transitionProgress`, the last 15% of a season,
eased with a smoothstep:

- **Every number blends:** light, fog, cloud, tint, water, sprite grade, snow glow, weather
  strength.
- **Glows cross-fade:** autumn's sun fades as winter's moon rises, rather than sliding across the
  screen.
- **Shadows cross-fade between two light bakes:** this season's sun and the next one's.
- **Cloud and mist keep their pattern:** every phase shares one cloud scale and one mist scale, so
  only their amounts change.

Measured over a full autumn-to-winter change:

- frame-to-frame difference rises and falls as a smooth bell, at most ~3/255 per step at 1/30 of
  the blend window;
- crossing the season boundary is at noise level (0.14).

### Tuhi (`tuhi`): ink on paper

An old survey map:

- washed pigment in three tones on paper;
- inked contours, with contour hatching in the shade;
- inked ridgelines and coast;
- water-lining off the coast;
- paper grain.

### Parked

- **Kohu (`kohu`):** West Coast bush in the rain. Overcast light, mist pooling in the valleys,
  and its own showers.
- **Pounamu (`pounamu`):** the land as low-poly greenstone, with a coarser 12 world-px mesh,
  flat-shaded.

**The cast in the same air.** In every look but Classic, a variant of the sprite batch's shader:

- fogs the birds and plants by screen height;
- shades them under the same clouds;
- tints and desaturates them per look;
- darkens them a little under a shower.

Silhouette outlines are exempt, so highlights never fade into the weather.

## 3. How it works

**Files and hooks.** Almost everything is in `mauri_glstyles.js` (`TERRAIN_STYLES`, `GLStyle`).
The hooks elsewhere are small:

- **`mauri_glterrain.js`:**
  - keeps a program cache keyed `look/waterSteps` (`_ensureProgram`, `_entryFor`);
  - asks `GLStyle` for the mesh stride and colour mode;
  - calls `GLStyle.frame` and `GLStyle.bindTerrain`;
  - restyles the same land without rebuilding it.
- **`mauri_glbatch.js`:** one `_preDraw` hook in `_flush`.
- **`mauri_simulation.js`:** one call to `GLStyle.drawOverlay`, after the cast and before the
  Pouākai in flight.
- **`mauri_sketch.js`:**
  - `GLStyle.load()` in setup;
  - Graphics (`setGraphics`, `resolveGraphicsPreference`), its Settings rows (`_drawSegRow` in
    `_renderRenderSettings`, `_handleRenderSettingsClick`) and G (`_toggleHighStyle`).
- **`mauri_landview.js`:** the pause card's Graphics Settings menu.
- **`index.html`:** the script tag.

**The look this frame** (`_computeLook`). Every look is first "filled in" (`_full`): every field
it could have is present, with neutral defaults. For Seasons, the current and next seasons'
phases are mixed field by field (`_mix`). The result, `GLStyle.look`, is what the terrain, the
overlay and the sprites all read. It is recomputed only when the phases or the blend change.

**Shaders in ES 3.00.** The game's context is WebGL2, but its shaders are GLSL ES 1.00. ES 1.00
in a WebGL2 context has no derivatives: `OES_standard_derivatives` is not offered. Ink lines,
hatching and flat facets all need `fwidth` / `dFdx`, so the style programs are `#version 300 es`.
Their vertex shader is Classic's projection verbatim, so the cast still lines up.

**Light bake** (`_runBake`), once per land and per sun:

1. The heights are resampled to a uniform world pitch and packed 16-bit into an RGBA8 texture.
2. A render-to-texture pass at half resolution writes four channels:
   - **R** a soft cast shadow, from 40 steps marched toward the sun;
   - **G** ambient occlusion, from rings at 4, 12 and 40 px;
   - **B** valley;
   - **A** ridge.
3. The terrain shader reads one texel per pixel. During a change of season it reads two: unit 1
   holds this season's light and unit 3 the next one's. It cross-fades only R, since the rings
   don't follow the sun.

How bakes are kept and timed:

- A mesh keeps up to four bakes, keyed by sun, and drops the least recently used. Seasons uses
  three suns, so after a first year nothing is baked again until the land changes.
- The next season's bake is made at the start of the season before it, so a change never waits
  on one.
- Shadows march over an exaggerated height (`bake.heightScale` 2.0), because the real slopes are
  gentler than any pleasant sun angle. The occlusion rings use the true height, which in
  plan-oblique is `LIFT / sqrt(1 − K²)`, about 161 px.

**Noise.** One 256² tiling texture holds four fbm channels: R cloud, G mist, B detail, A grain.

- Clouds and mist live in "cloud space", `(worldX, worldY − elev·LIFT/K)`. The terrain and the
  sprite variant share it, so a cloud's shadow falls on the land and the birds alike.
- Their drift accumulates per frame (`_cloudUV`, `_mistUV`), not from the clock. So a change of
  wind between seasons never jumps.

**Weather** (`_weather`) is cosmetic and eased:

- **Seasons' showers and flurries** run on the game's own clock (`playTime`), so a pause holds
  them.
  - About two pass each season, of uneven length (`_showers`), at the phase's strength: rain 0.85
    in spring, flurries 0.32 in winter, none in summer or autumn.
  - A shower fades in and out, dims the sun (×1 − 0.38·rain), thickens the cloud and greys the
    fog, sky and cast (`_mod`).
  - Wet ground follows the rain and dries over about 25 s.
- **Kohu's** (parked): a base rate per season swelled by two slow sines, snow from winterness
  plus the cold index, and mist thickest in autumn and winter.

**Winter's fog** lies between `fog.mistFloor` (0.36) and `fog.mistTop` (0.64) in elevation, so it
sits in the foothills under the snow rather than greying the bush. It is lit pale by the snow
(`snow.glow`).

**Overlay** (`drawOverlay`). One full-screen pass, scissored to the world view. It draws:

- mist wisps;
- rain or snow;
- paper grain;
- up to four glows;
- motes, with their colour and drift set per look;
- a vignette.

It is skipped when there's nothing to draw, e.g. Mārama on a dry day. Its alpha blend leaves the
canvas alpha alone, so compositing is unchanged.

**Fallback and top-down.** The top-down view (**V**) draws no terrain mesh. The sprite variant
stays bound but neutral there: its uniforms only take effect on frames where the terrain drew.
Returning to Classic restores GLBatch's own program and clears `_preDraw`.

## 4. Cost

Measured on the dev machine while another workspace ran benchmarks, so the numbers are
interleaved and compared on low percentiles.

**GPU time for the whole GL canvas, Seasons** (timer queries, 16 interleaved rounds × 3 frames,
p25, ms):

| Classic | Summer | Autumn | Mid-change | Spring (shower) | Winter (flurry) | Tuhi |
|---|---|---|---|---|---|---|
| 0.61 | 0.66 (+8%) | 0.69 (+13%) | 0.71 (+17%) | 0.74 (+23%) | 0.78 (+28%) | 0.67 (+10%) |

**First round, all six looks** (14 rounds, p25, ms):

| Classic | Mārama | Ahiahi | Tuhi | Kohu | Pounamu |
|---|---|---|---|---|---|
| 0.99 | 1.06 (+7%) | 1.19 (+20%) | 1.20 (+22%) | 1.32 (+34%) | 0.19 (−80%) |

Full frames, CPU-synced, stayed within 8.9–9.9 ms for every look.

**Other costs:**

- **A light bake:** 8–12 ms (GPU-synced). Seasons makes one at the start of each season in its
  first year, and two at a land change.
- **Switching looks:** 100–500 ms, once. That covers the recolour, the bakes and the first
  compile. Pounamu also rebuilds its mesh (about 200 ms). Each program is cached after its first
  build.
- **Perf mode** (`decimate`, one water step): all looks work with it (`?perf=1&style=…`), though
  Graphics pairs it only with Classic.

## 5. Verified

- **Programs:** all compile, with no GL errors in play, on switching, or on return to Classic.
- **Classic:** the frame is identical to HEAD `444b0da` (`?seed=7`, Kahurangi, fixed `millis`,
  sim render off), rechecked after the Seasons work.
- **Seasons, by eye** in each season: a forced shower in spring, a forced flurry in winter, and
  the middle of the autumn-to-winter change.
- **Seasons, by measurement:** the season-change smoothness measure above.
- **Switching:** 60 random switches across all looks and seasons drew the chosen look and the
  right program every time. This test was added after a bug: coming back to Seasons at the same
  point in the year reused the look shown before it.
- **The 4-year land change with Seasons on:** the new land got its bakes, with no GL errors or
  warnings.
- **Graphics** (2026-12-14):
  - each level sets performance mode and the look as it should, and saves;
  - a real click on MEDIUM saved `medium` and hid the Style row;
  - the pause card steps Medium, High, Low;
  - G at High turns Seasons to Tuhi and back, and at Medium only says where the looks are;
  - a browser whose saved look was Seasons opened at High.
- **Saved choices from the first round migrate:** a saved phase (`marama`, …) becomes Seasons,
  a parked or unknown look becomes Classic.
- **Earlier round:** **V** top-down and back; perf mode with Tuhi, Pounamu and Mārama; Tuhi's
  water-lining and Mārama's surf on the shore quadrant.
- **The plain-Node runner** (`tools/node_game.js`) boots and plays with the file present:
  `GLStyle` reports unavailable, and the game stays Classic.

## 6. Known edges and open questions

- **WebGL2 only.** A WebGL1 device sees Classic. Settings and the pause card's menu grey High
  out, and G says so.
- **Changing look mid-transition pops.** A look picked during the 4-year land morph or
  `LAND_PREP` appears at once rather than easing in. Choosing Seasons in the middle of a change of
  season starts at that point of the blend.
- **Line weight depends on resolution.** Tuhi's ink and the contour hints are `fwidth`-based.
  With dynamic resolution, lines soften a little when the frame scales down.
- **Spring showers and winter flurries ignore the simulation.** They are not tied to game weather
  (the Storm chapter).
- **Winter reads darker.** Atarau is a dusk. The cast stays clear (the sprite grade is mild), but
  it is the darkest phase; worth a look on a dim screen.
- **Tuning calls left to taste:**
  - Mārama's cloud shadows on snow (blue, strong);
  - Ahiahi's violet shade;
  - Atarau's fog band (0.36–0.64) and glint rate;
  - how often spring rains;
  - Tuhi's hatch density.
- **Not yet run with the looks:** the dist build. `tools/build.js` reads the script order from
  `index.html`, and `mauri_glstyles.js` sits in the same bundle run as the terrain, but terser
  isn't installed here.

## 7. Ideas not yet cashed in

- A day that turns within a season (the bake is ~10 ms, so a slow sun could re-bake every few
  seconds).
- Per-quadrant moods in Endless Simulation: mist in the wet west, clear light on the dry east.
- The weather as gameplay: showers from the simulation, wet ground the player can read.
- A rainbow on the lee side as a spring shower clears.
- GPU data lenses (food, grazing pressure) drawn through the PRINT program's inks.

## 8. Decisions log

- **2026-12-13:** built in a git worktree, so the gameplay benchmarks running in the main checkout
  never loaded a half-made file.
- **2026-12-13:** style shaders in ES 3.00 (no derivatives in ES 1.00 under WebGL2). WebGL1 stays
  Classic rather than getting a reduced version.
- **2026-12-13:** shadows from an exaggerated height (×2), occlusion from the true height. The
  first bake used one scale for both: shadows barely showed, and Tuhi went blotchy.
- **2026-12-13:** Pounamu's facets enlarged from 7 to 12 world px, with alternating diagonals,
  lower jitter and 18 tone steps; the first cut read as noise and sawteeth.
- **2026-12-13:** Kohu's mist from the broad noise channels at 1/520; the fine channel looked
  like camouflage.
- **2026-12-13:** Classic stays the default and keeps its own program; a look is an opt-in.
- **2026-12-13:** after the first round, the choices became Classic / Seasons / Tuhi:
  - Mārama's sun up ~12%;
  - Seasons carries Mārama, Ahiahi, a new winter (Atarau) and a showery spring (Kōanga);
  - Kohu and Pounamu are parked behind the URL.
- **2026-12-13:** Atarau's first fog lay over all the low ground and greyed the bush; it now
  sits in a band in the foothills (floor 0.36, top 0.64), lit pale by the snow.
- **2026-12-14:** the look moved into a **Graphics** setting at the user's request: Low
  (performance mode, Classic), Medium (Classic), High (Seasons, or Tuhi). It replaces the
  Performance mode switch and the LOOK row.
- **2026-12-13:** every seasonal phase shares one cloud scale and one mist scale, and drift
  accumulates per frame. Otherwise a blend between scales slides the cloud field across the land.
- **2026-12-13:** merged into `main` and `claude/pensive-archimedes-kyoqfi` (no conflicts with
  the Endless Simulation work there). Rechecked on the merged code:
  - the three looks in Free Play;
  - Endless Simulation with Seasons through summer, autumn and winter, with its longer seasons;
  - the plain-Node runner.

  The Nature of Code guide's exercise 15.6 and its file map were updated to match.
- **2026-12-14:** the user found the water's surface read as one fixed noise pattern. It was
  Seasons' surf: a glade sits far above the sea, so its whole pool counts as shore and wears
  the surf, which drifted about 0.3 world px a second. The surf is now two layers of the noise
  at two scales, drifting about 2 and 1.3 px a second in different directions, so it moves and
  changes shape. Classic's caustic was left as it was. It is only a faint shimmer (it peaks at
  about 0.15), and a second layer would double the dearest per-pixel cost on the land for
  little to see. A by-the-way: at Low (one turn of the loop) the caustic's average never drops
  below 1, so Low's water has always been plain.
- **2026-12-14:** the lowest view angle goes from tilt 0.4 to 0.5 (K 0.5, the projection's floor),
  and the mesh's reach past the window (`Projection.OVERSCAN`) from 0.72 to 1.0 to cover it.
  At 0.5 with tall hills the frame stays filled to the far edge.
- **2026-12-14:** at Low, the 4-year land remake takes 130 frames rather than 250, and a slow
  frame may cover up to 4 frames of it rather than 2 (`YEAR_VIEW.FRAMES_LAND_LOW`,
  `MAX_STEP_LOW`). A slow machine was held in it, drawing both lands' plants all the while.
- **2026-12-14:** a horizontal orbit (hold the right button and drag) was asked for "if
  possible", and is left as its own piece of work. The projection is built on screen x being
  world x. That runs through:
  - both terrain programs;
  - the painter's sort by y;
  - about 50 places that lift a point onto the relief;
  - picking and culling;
  - sprite facing;
  - the mesh, which reaches past the window only in y.

## 9. Lessons

- **ES 1.00 in a WebGL2 context has no derivatives.** Check before designing around `fwidth`.
- **Under plan-oblique, the bake needs the true height, `LIFT / sqrt(1 − K²)`,** not `LIFT`.
- **On a shared GPU, interleave the timings and read low percentiles.** Medians were noise while
  the benchmarks ran, and one run put autumn at +88% that the next run put at +13%.
- **A cache key must name everything the cached value depends on.** The blended look was keyed by
  season and progress but not by which look was chosen, so returning to Seasons at the same point
  in the year drew Tuhi's look through the LIGHT shader. Its black index contours gave it away.
