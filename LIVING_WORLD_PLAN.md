# Avian Age: Mauri; the Living World build plan (Endless)

The living build plan for turning Endless mode (`levels/level_freeplay_kahurangi.js`) into one
continuous land whose four quadrants all stay alive, with only the one in view drawn. Sits beside
`YEARS_PLAN.md` (the year structure it replaces parts of) and `FREEPLAY_PLAN.md` (the mode's
ecology). Code-issue post-mortems go in `MISTAKES.md`.

**Endless Simulation is the game now** (the user, 2026-12-22). New work, the Field Guide's words and
the exegesis are about this mode. The older Endless (*Mutunga kore*, `FREEPLAY_PLAN.md`) is kept as
the prototype people have tested (taken to be the user's "prototype 3"), and gets fixes only. What
players said of it is evidence about it, not about this mode, which only the user has played.

**Status:** a first playable step, Phase 0.5 "Endless Simulation", is built: a second Endless
level with the story levels' rules, whose four quadrants all live on while you are in one of them.
They are still four separate windows that animals step between, not one piece of land; that, and
everything in Phases 1 to 9, is not built. The measurements in section 2 came from a throwaway probe in
a running game.

> **Governing principle.** An animal is in a place because it walked there. Nothing sets a
> population: a count is something the game *reads*, never something it *writes*. The player and
> the climate get levers (food, cover, weather, ice); what the animals do about them is theirs.

---

## 1. The short version

1. **Run the whole land as one simulation, at full detail, and draw one quadrant of it.** This
   is cheaper than expected: about half a millisecond a tick (section 2). Rain World needs a
   simplified off-screen simulation because its rooms are expensive. Ours are not, so we can keep
   its best idea (a creature is a lasting individual, not a spawn) and skip its worst cost (two
   versions of every behaviour that must be kept in agreement).
2. **The missing piece is long-range choice, not simulation.** Today a moa looks 50 to 150 units
   around itself and walks in a straight line. It has no way to know that the next quadrant
   exists, or to find the pass into it. That layer has to be built (Phase 5).
3. **The floors and the yearly reset are hiding an ecology that does not stand up alone.** With
   them off, upland moa were 91 to 100% of all moa by year 4, and heavy-footed moa were gone
   within a year on all three test lands. This is the largest risk in the plan, so it gets its
   own phase (Phase 4) *before* the year-start formulas are removed.
4. **The ice can advance smoothly.** Rescaling stored heights gives exactly the land the generator
   makes, in about 9 ms. The hard part of glaciation is the trees and the drawn mesh.

Build it as a new level beside the old one (`levels/level_living_kahurangi.js`, behind
`LEVEL_MECHANICS.livingWorld`), so today's Endless keeps working until the new one is better.

---

## 2. What was measured

A probe in the running game (2026-12-11, seeded, no player, desktop PC) made the simulation's
bounds the whole 2×2 land instead of one window, put four times the opening cast on it, switched
every floor off and multiplied the population caps by four. Treat these as first readings: few
seeds, one machine, and no player helping anyone.

**Cost.** Whole land: **0.34 to 0.53 ms a tick** on average, 4.3 ms for the worst single tick,
against 16.7 ms for a 60 fps frame. Today's single window cost 0.2 to 0.36 ms in the same
session. Tablets are unmeasured.

**The cast without floors** (moa alive across the land):

| Land | Start | After 1 year | After 4 years |
|---|---|---|---|
| Seed 1 | 64, five species | 35, three species | 85: upland 77, giant 8 |
| Seed 2 | 64, five species | 21, three species | 58: upland 57, giant 1 |
| Seed 3 | 64, five species | 19, three species | 80: upland 80 |

- Starvation caused about 78% of moa deaths, eagles 22%.
- **The same thing happens in today's single window** with its floors off: two of three had no
  moa left by the end of year 2. The living world does not cause this; it uncovers it.
- Started at full ice (advance 0.6, cold 0.9), both test lands had lost every moa within a year.

**Who crosses on their own.** Moves to another quadrant that lasted at least 30 seconds, over four
years, per land (one animal can count more than once): upland moa 81 to 145; little bush moa 5 to 9; stout-legged 1
to 6; giant 0 to 13; heavy-footed 0 to 5; kākā 4 to 72; kea 4 to 39; kōkako 3 to 18; kākāpō 1
to 4. Upland moa already mix freely. For everyone else a crossing is rare.

**A deliberate crossing.** 180 moa were sent from the middle of one quadrant to the middle of the
next by the story's walking code (`_boundFor`), with no eagles. 36% arrived, 45% gave up, 19%
starved on the way. Those that arrived took **about one season** (half a season to 1.7). The
walk has no route finding, which is why so many give up.

**Stepping off-screen animals less often is not free.** At 2 frames a step, births fell about 16%;
at 4 frames, about 43% (three lands, two years). Some rules roll once a tick whatever the step
length; the courtship roll at `mauri_moa.js:587` is one. The game's step
follows the frame rate, so today's Endless probably also breeds more slowly on a slow computer.

**The ice on 12 test lands** (median share of each quadrant, and the worst land in brackets):

| Glacial advance | NE walkable | NE forest | SE walkable | SE forest | NW forest | SW forest |
|---|---|---|---|---|---|---|
| 0 (year 1) | 86% (61) | 24% (9) | 89% (54) | 34% (14) | 15% (7) | 21% (0) |
| 0.22 (loop 2) | 64% (30) | 17% (1) | 76% (36) | 34% (5) | 18% (9) | 21% (2) |
| 0.44 (loop 3) | 47% (9) | 11% (0) | 66% (15) | 22% (2) | 17% (9) | 19% (5) |
| 0.6 (loop 4 on) | 38% (2) | 10% (0) | 58% (10) | 17% (1) | 17% (9) | 21% (7) |

- The east empties and the west holds, so the western forest is the refuge. That is the story we
  want, and it comes from the land itself.
- No border between quadrants is shut in year 1. At full ice 5 of the 48 borders tested were shut,
  3 of them between NE and SE. Animals that stay too long in the east can be cut off.

---

## 3. How it works

### 3.1 What we take from Rain World

(From general knowledge of the game; not checked against its source.)

| Rain World | Here |
|---|---|
| An abstract creature: a record that lasts when its body is not loaded | A **life record** on every animal: id, species, sex, birth, parents, home, journeys, fate |
| A realized creature: the physical body in a loaded room | The animals we have (`Moa`, `HaastsEagle`, `Kereru` and the rest), always live |
| Rooms joined by exits | **Patches** of land (about 90 × 100 units, 12 × 8 of them) joined by passable borders |
| Abstract AI that picks a far destination | **Journeys**: an animal picks a patch worth walking to, then walks a route to it |
| Rooms load around the player | The view draws one quadrant. Everything else runs silent and undrawn |
| Dens outside the region | The edge of the land: animals can leave over it or arrive from it, on foot |

**Two tiers, not three.** *In view* (drawn, heard, announced) and *out of view* (the same rules,
every tick, silent). A third, coarse tier is designed for but not built: only if a target tablet
spends more than about 3 ms a tick in Phase 0. Full detail has three more advantages. There are
no off-screen hunting and feeding rates to invent. Where the camera looks cannot change what
happens, so a seed still replays. And nothing pops or jumps when a quadrant comes into view.

### 3.2 One land, one set of coordinates

Today an animal's position is relative to the active window, and every lookup adds the window's
origin (`getElevationAt`, `mauri_terrain.js:616`). In a living world the simulation's bounds are
the whole land and that origin stays at zero. The creature code clamps to
`terrain.mapWidth/mapHeight`, so making those the land's size frees every animal at once. The
probe ran four years this way without an error.

- **The view becomes the camera.** `_baseView` (`mauri_sketch.js:1897`) then frames the whole land,
  and one quadrant is the existing camera at about 2× (`cameraTo`, `:1943`). The year's move is a
  camera move. The relief height (`Projection.LIFT`, taken from `mapHeight`) must stay sized to a
  quadrant, or the mountains double. **Drawing was not tested in the probe.**
- **A quadrant is a fixed size.** `zoomByLoop` currently resizes and regenerates the land each
  loop, which would move the ground under everyone. Fix it at the opening size (about 540 × 400)
  with `worldGrid.land`, as the journey levels do, and let the later loops zoom the *camera* out.
- **Nothing is unloaded.** `unloadAreaEntities` and `spawnAreaEntities` (`mauri_simulation.js:232`,
  `:262`) are never called. Plants, nests, eggs and placed items simply stay.

### 3.3 Patches and journeys

Each patch keeps a few readings, refreshed one patch a tick in turn: edible food (by species),
animals, recent danger, shelter, height, and which neighbours can be walked to
(`landRegions`, `mauri_terrain.js:666`, run for the whole land).

An animal reconsiders now and then, or when hungry, cold, crowded or frightened. It scores only
patches it has **seen or can see the edge of**: food per head, less crowding, danger, cold and the
walk, plus familiarity, company and some noise. It leaves only for something clearly better. Then
it walks the route leg by leg on today's `_boundFor`, eating, fleeing and sheltering on the way
as it does now, and makes its home where it settles.

Reasons to move, all of them things on the land:

- **Food runs down** where many have eaten. The player's own successful quadrant is the one most
  worth leaving.
- **The season.** Each moa's preferred height already drops in winter and climbs in summer
  (`_updateSeasonCache`, `mauri_moa.js:217`).
- **Growing up.** Young adults leave home, which is how small groups found new ones.
- **Danger and disturbance**, **company**, and **the ice closing a pass**.
- **The player**: a line of favoured food across a pass, shelter along it, storms that bend a walk
  (`stormAttract`), and a glade at the far end. (Glades are part of the land, not a tool.)

### 3.4 What off-screen life may tell the player

Hatching, catches, deaths and nests currently announce themselves, pay mauri, fire tutorial events
and play sounds from 20-odd places in `mauri_simulation.js` alone. One gate, `sim.witness(pos)`,
decides: in view, it happens as now; out of view, it is written to the life records and nothing
else. A year-turn summary and the map (Phase 8) are how the player hears about the rest.

---

## 4. Where emergence will be hard

Places where one calculation does the job today. "Hard" means there is no obvious behaviour to
replace it with, or that removing it exposes something else.

### The hard ones

| # | The calculation today | Why it resists | What replaces it |
|---|---|---|---|
| 1 | **Next year's cast.** `default + min(3, max(0, round((held last time − default) × 0.25)))` (`_computeYearStartPops`, `mauri_sketch.js:3552`) | It can only ever *help*: a disastrous year is forgiven in full, and a brilliant one gains at most 3. A real crossing swings both ways and can feed on itself, up or down | A census of who is there (Phase 5), with the safety net of #2 |
| 2 | **Floors.** A respawn every 90 frames (`:3514`), no starving and no hunting at the floor (`isSpeciesProtected`, `mauri_simulation.js:1412`), a raised start for focus species | They hold up the whole cast (section 2). Simply deleting them gives upland moa and nothing else | Phase 4 first: slower lives, local limits, sharper niches. Then newcomers who *walk in* from the edge of the land after a species has been gone a year |
| 3 | **The herd follows the camera.** Each year's cast is set down wherever the view goes (tour NE → NW → SW → SE, `mauri_terrain.js:185`) | Animals have no reason to want what the camera wants. The turn into summer sends moa *uphill, east*, against the first leg (NE → NW) and with the third (SW → SE). The two north–south legs have no slope to follow at all | Food, crowding, dispersing young and the player's corridor (3.3). Moving the year's turn to autumn would help the first leg. See decision 1 |
| 4 | **Forest dying back.** A tree outside the band stops feeding but never dies (`mauri_plant.js:415`); each visit regrows 0.4 × the last forest count at random spots (`_restoreForestLegacy`, `mauri_simulation.js:374`) | Nothing dies of climate or seeds itself at scale, so there is no rate to inherit. Too fast and the ice strips the land before birds can spread seed; too slow and there are no refugia | Trees out of the band for several years die; seeds carried by birds, or fallen near a parent, take only in the band (Phase 6) |
| 5 | **How many eagles.** A ratio to *all* moa, with a cap, both ramped each loop (`_tryReproduce`, `mauri_eagle.js:1145`; `_applyFreeplayYearPressure`, `mauri_sketch.js:3629`); respawned when gone | One land-wide ratio lets eagles in the east be fed by moa in the west. It is also the main difficulty dial | Each pair holds a range and breeds on what it catches there. Keep the ratio as a ceiling until the local rule is tuned |
| 6 | **Difficulty.** Wild plant density eases from 1 to 0.6 by year 8 (`:3629`); the ice deepens once a loop (`:3988`) | The density number is read only when plants are *spawned*, so with lasting plants it does nothing at all. Difficulty then depends on the forest, which depends on #4 | Less habitat, so more mouths per patch, closer to the eagles. Watch the curve in batch runs; keep one honest dial (the pace of the ice) |
| 7 | **Moa left behind.** Returning after an absence: 3, 4 or 5 birds for 0, 1–7, or 8+ (`_applyZoneMoaCarry`, `:3669`) | It guarantees the zone's own moa is always there to be the focus | They lived there the whole time. The focus is chosen from who is present (Phase 7) |
| 8 | **Limits on numbers.** Breeding slows from 12 to 34 moa *in total* (`mauri_moa.js:347`); 20 a species, 60 in all, 10 to 14 a flock | Counted over the whole land, a crowd in the west would stop breeding in an empty east | Crowding read from the animal's own patch and its neighbours. Keep a high land-wide ceiling for safety only |
| 9 | **The sex of a hatchling** is whichever its species has fewer of (`mauri_simulation.js:2018` on; founders, `:621`) | It quietly rescues small groups. Two sisters crossing a pass should be a dead end, or a reason to seek company | A coin flip in the living world, with lone birds drawn to others. Expect more local die-outs, and tune #2 for it |

### Awkward, but with a clear answer

| # | The calculation today | What replaces it | Phase |
|---|---|---|---|
| 10 | **Newcomers on a timetable**: 3 kākā in year 1, 4 kākāpō, 3 kōkako (`introduce`, level `:200` on) | They live in another quadrant from the start, and the year reaches them. Kākāpō cannot fly and barely moved in the probe, so their home must be chosen well | 7 |
| 11 | **Mast seeding**: 2 kākā and 1 kōkako appear (`mauri_sketch.js:3929`) | Fruit draws birds from neighbouring quadrants; more chicks follow | 7 |
| 12 | **No eagles, so one species is flagged to boom** (`_updateEagleBoom`, `:4095`) | Delete the flag. Moa without eagles survive more; that is the boom | 4 |
| 13 | **A herd set down around its nest** (`_placeDesignatedNest`, `mauri_simulation.js:458`) | The nest goes where the herd already is | 2 |
| 14 | **Remembered stands** replanted on return (`:299`) | They never left | 2 |
| 15 | **Plants share 50 updates a tick** whatever their number (`updatePlantsBatched`, `:1982`), so each plant regrows more slowly the more there are | Scale the share with the number of plants. Decide the regrowth rate on purpose, since it sets the food supply | 1 |
| 16 | **Losing**: any focus species at zero ends the run | Gone from the quadrant is a missed goal; gone from the land ends the run (decision 2) | 7 |
| 17 | **Income** from land-wide counts (`ecosystemStats`, `mauri_sketch.js:3222`) | The same formula over the quadrant in view | 3 |

### Leave these as calculations

Not everything should emerge. The season clock, the glacial curve (`ClimateDrift`), tool prices,
the income formula and the goals' targets are the rules of the game, and the player needs them
to be predictable. The mast year stays the player's goal too (400 mauri, then the bloom).

---

## 5. Phases

Each phase leaves a playable level. **Done when** is the gate: no phase is marked built until its
gate has been checked and recorded in section 8.

### Phase 0. Baseline and tools (small)

- [x] Turn the probe into a repeatable tool: many seeds, no drawing, one line a year with the
      census by quadrant, births and deaths by cause (`tools/ecobench.js`, 2026-12-12: plain Node, so
      no Playwright). The forest under the ice is `tools/descent.js ice`. Tick cost isn't in either.
- [x] A stand-in player for Endless: sixteen of them (`tools/ecobench_players.js`).
- [ ] Baseline of today's Endless: 20 seeds, 12 years, so "as hard as before" has numbers.
- [ ] Tick cost of the whole land on the weakest tablet we support.

**Done when** the baseline is saved under `tests/living/` and the tablet figure decides whether a
coarse tier is needed.

### Phase 0.5. Endless Simulation: four living quadrants (built 2026-12-11)

A playtest level beside the old Endless (menu: Classic; `?level=endless_simulation`), to compare
the two by playing. Its first version carried most of the animals along with the view. After the
user's notes (section 9) it was rebuilt so that places live on and only a few moa go with you.

- [x] **Every quadrant lives on** (`mauri_quadrants.js`, `mechanics.livingQuadrants`). There is one
      Simulation; each quadrant's contents (animals, plants, nests, eggs, timers) are put into it in
      turn for an ordinary step. So there is one set of rules, in view or out of it. Out of view
      nothing is drawn, heard, announced or paid for. All four cost 0.5 to 1.1 ms a frame together.
- [x] **A few go with you.** One moa, and one more for each of the year's goals you meet, sets off
      for the edge in spring (`followers`). At the turn of the year they walk in over the next
      quadrant's edge (`mauri_crossing.js`), under a storm, to the nearest glade.
- [x] **Spillover.** Grown young with no nest, or from a crowded herd, leave for the neighbour with
      the fewest of their kind. Birds from a full flock fly over too, or away beyond the land.
- [x] **Glades in place of the waterhole tool.** Each quadrant has up to two small lakes with
      green food round them, set into the land as it is made. Herds go down to them in autumn and
      home in spring. A glade feeds about seven moa well and a bigger crowd less each, which is
      what limits a quadrant's numbers.
- [x] **The story levels' life cycle.** A chick stays by its mother two years and is grown at three
      (stout-legged moa two, giant moa eight). One egg every year or two, in the kind's season. A
      hen can't lay until she has a nest: she takes a place at one, or waits two years and makes
      her own. A nest the player founds is room at once, and the best there is
      (`nestingSites.founded`). Nests nobody uses fade; a hen whose nest the ice took rebuilds.
- [x] Storms as cloud cover for every moa, and the story levels' plants by the season.
- [x] Goals count from who the year opens with, residents and followers (one more moa, two more of
      a bird), not from a score.
- [x] The ice still deepens every four years. Every quadrant is refitted to the new land then:
      forest is lost, nests under the ice go, and animals move to open ground.
- [x] **The year changes in one move** (2026-12-12, `mauri_landview.js`; the old Endless too). The view
      eases from one quadrant to the next over about three seconds, past the country left behind and
      into one already standing. When the ice deepens, the new land is made a little at a time over
      the half year before, and the ground rises from the old shape to the new as the view moves and
      draws back. Fast-forward waits for it. The simulation's own timing is as it was.
- [x] **The quadrants have names** (2026-12-30), in tour order: The Tawny Uplands (NE), Kākā Flats (NW),
      Rimu Forest (SW), The High Country (SE). The name is said large as each year opens, and messages
      about animals coming and going use it. A quadrant whose year ended with every goal met grows
      twice the alpine plants (`ALPINE_FLORA.md`, section 5).
- [x] **The second screen** (2026-12-12, **Q** in play, `second_screen.html`): all four quadrants at
      once in another tab, for watching the ones out of view while tuning.
- [ ] **Still resting on calculations:** the focus kinds open a year with at least 4; the last two
      of any other kind can't be hunted or starve; a kind with hens and no cock (or the reverse)
      gets a stranger from beyond the land when no neighbour can spare one; birds have a
      ceiling; Pouākai are counted as a tenth of the moa, and more each loop (a young one comes in
      from beyond the land where there is room for it). *The Emergent rules (below) take away the
      floors for kinds other than the year's own, and the count of the Pouākai.*
- [ ] **Still not simulated:** the ground between two quadrants. An animal that leaves one edge is
      set down on the next (Phase 1 and Phase 5).

**Rule sets (2026-12-12, `ENDLESS_BENCH.md`).** *(Since 2026-12-16 the choice is hidden: `ENDLESS_SIM.picker` is false, the mode plays on Hard years only, its name isn't shown, and the splash's high scores hold only Hard years runs. `?rules=` still picks one, and `picker: true` brings the choice back.)* The level's start screen has two rows of rule sets to
choose between (kept for the next visit; `?rules=first|tuned|tended|living|emergent|hard` for one visit). Each is a
set of changes to the dial, built on the one before it:
- **First build**: the mode as it was first built (the default).
- **Tuned**: fewer kinds of moa to a quadrant and more of each, followers on top of the floor, gentler
  years out of view, one goal for each way of helping, birds that breed for being fed.
- **Tended**: what you plant in a place lasts. Lancewood seeds itself from a grown stand, and speargrass
  from a worn-out patch; both are kept when the land is remade each loop. A hen well fed on her favoured
  plant lays as at a nest you founded. A meal goes further out of view. Young moa who leave home make
  for favoured food. The score counts the moa of all four quadrants.
- **Living land**: Tended, on a land with stands of forest through its lowland (a corridor of
  lancewood can join them for the bush moa), and under the forest a Pouākai sees a moa only from
  close by. The pātōtara patch is the berry cache too, and the Berry Cache tool is gone. Kea come to
  it from up to 300 away and feed there, and a kea hen in its ring may lay there (kea nest in winter,
  in a short window, and before this hardly ever caught it perched with a full crop). Set where no moa
  nest, it gathers the flock and grows it. Set by a nest, it brings the kea down on that nest. A raid now goes by numbers: even (48%)
  when the kea match the nest's moa, 12 points better for each kea more and worse for each one short.
  Kea two or more up who win take the nest: its clutch goes, its moa move to another of their nests,
  and through the next season no moa lays there while the kea feed round it. So with many kea about,
  berries by your own moa are a danger, and other food is the better choice. Sprouted, the berries
  are a rich meal for any moa (1.3 times), and they count as her own favoured food toward a second
  egg. Forest Seed draws a kākā in from a neighbouring quadrant (or from beyond the land), up to two
  a year, and the quadrant's forest band reaches further from the next loop, against the ice.
- **Emergent** (2026-12-13): Living land with less held up by calculation.
  - *Pouākai live by their prey* (`mechanics.eagleLife`, `mauri_eyrie.js`). No ratio to the moa, and
    no holding back from the hunt above it. Each pair has an eyrie, the highest ground near where it
    hunts, drawn with the nests. After a kill a Pouākai stands two seconds where its prey fell, flies
    home and roosts until it is getting hungry. A hen lays one egg in spring, at the eyrie with her
    mate there, once she has made two kills since she last laid, and only where there are six moa
    within 300 of the eyrie for each grown Pouākai nesting near. The young are grown at two; an old
    one dies at about eight. Hungry birds starve as before. (Kills alone weren't enough: a hungry
    Pouākai always finds something, a bird if not a moa, so how often it eats hardly changes with
    the moa's numbers. In the first bench the Pouākai climbed from 10 to 19 across the land while the
    moa fell from 67 to 16.) A moa is a meal that lasts: it feeds a Pouākai 25 more than its hunger
    shows, so it grows no hungrier for a while (without that, each killed more than the old ones,
    which held off above their share). A grown young one with no mate leaves in autumn for the neighbouring
    quadrant with a mate for it, or the most moa for each Pouākai. A quadrant with eight moa and no
    Pouākai, or none that could pair, is found by one from next door, or after two seasons by a young
    one from beyond the land. The flock cap (6) stays. Moving its hunting range no longer moves its
    eyrie, unless the range is now far from it.
  - *Quiet returns* (`livingQuadrants.returns`): no floor in the year for any kind but the year's own,
    in view or out of it. A kind that dies out of a quadrant is back as the next year begins, a hen
    and a cock over an edge the land doesn't share, with nothing said (`QUADRANTS._quietReturns`).
  - *Kea come downhill* (`livingQuadrants.keaDownhill`): the two quadrants lower than the land's
    middle height are downhill. As winter comes to one in view, an uphill neighbour with more than
    four kea sends kea down to nest in its forest: a hen and a cock where it can spare two, and
    where it can spare one, a hen if there are cocks here (else a cock, if there are hens). They
    feed in the forest and stay by their perch there whatever its height (a kea otherwise keeps to
    its band on the hills, and ate nothing below it, so a hen come down had no food in her crop and
    couldn't lay). Whether a hen lays is the kea's own chance, as anywhere. In spring they fly home
    if there is room.
  - *The Rimu Scramble seeds forest* (`mechanics.scrambleSeeds`): two young trees round each rimu
  it shakes, the player's sowing (they count as Forest Seed's do).
- **Hard years** (2026-12-14): Emergent, where the late game wants tending. The user's 82-year
  Emergent run placed nothing after year 44 and lasted to year 83, with ever denser plants: grown
  lancewood can't be eaten and never died, so each stand seeded a grove that seeded in its turn,
  and wild speargrass filled every gap (a tended quadrant held 756 plants by year 21, 422 of them
  lancewood, against about 250 at the start).
  - *Plants have lives* (`mechanics.plantLife`, `Simulation._agePlants`): lancewood that seeded
    itself lives about eight years, wild speargrass about five (each plant six to ten, or four to
    six); a lancewood stand falls ten years after it grows up, its trees with it; a seedling needs
    room among the grown wild ones as well as the young; a quadrant holds no more than 50 of a type
    that seeded itself. Plants that leave go out of the Simulation's lists for good
    (`_dropPlants`), with the dead plants of patches that have gone.
  - *The land hardens as the ice ages* (`livingQuadrants.hardening`, `QUADRANTS.hardStep`): from year
    9, a step every four years (9, 13, 17, 21). Each step the year's own kinds open with one fewer
    made up (4, then 3, then a pair), and Pouākai grow 15% hungrier and see 0.1 further into the
    forest's cover (half their reach at first, nine tenths from year 21). (Round 3 moved the steps
    to years 5, 9, 13 and 17, from a floor of three: below.) Storms hide moa as before,
    so turning hunts away is the storms' work. The year a step comes says so, large ("The ice ages:
    the Pouākai grow bolder."), and the log says what it means.
  - *Round 2* (2026-12-14, from the user's 17-year Hard years run): a year that opened with two of a
    kind could hardly ever be bred from, and the land still played itself.
    - *A pair you feed can breed* (`mechanics.tendedPair`, `Moa._tended`): a moa that has eaten from
      a pātōtara or wharariki the player grew (a patch, or a plant sprouted by hand), this season or
      last, looks for a mate half as far again. A hen like that lays this year even in a year she
      would rest (once a year), settles a nest at once if she has none (`QUADRANTS.settleTended`), and
      her wait after mating is halved. The log says when one of the last few lays.
    - *No zone moa from nowhere, late* (`hardening.nextDoor`, `nextKinds`, `QUADRANTS.nextDoorOnly`):
      from the second step (year 13), an upland or little bush moa gone from a quadrant comes back
      only as a hen and a cock walking over from a neighbour that keeps two after they go, and a lonely
      one's mate comes only from next door. Before, both were made from nothing. The other kinds still
      come back from beyond: when they didn't either (the first try), the Pouākai starved, from about
      7 in the land to 2-4 by year 20, and the late game got easier. The year's own herd is still made
      up to its floor as the year opens (two from year 17).
    - *Pouākai come back to a thinned land* (`eagleLife.colonise.moa` 5, from Emergent's 8): with
      nothing made from nowhere, a land left alone lost its Pouākai and never had eight moa again,
      so its last pairs lived on unhunted.
    - Benched as `hard2` to `hard4` (ENDLESS_BENCH.md section 11): left alone from year 12, every run
      ends by year 21 (round 1: two of eight reached year 32); the tender loses half by year 21; a fed
      lone pair laid in 12 of 12 trials (1 of 6 little bush pairs without the rule).
  - *Mauri falls every four years* (2026-12-14, the user's ask; `mechanics.mauriDecay`, dial
    `mauriDecay: { every: 4, passive: 0.8 }`, `Game.mauriDecay`): mauri per second is ×0.8 for each
    loop of the land, from year 5. Rewards (eagles fed, hatching, eating) are left whole. Benched as
    `mauri1` (ENDLESS_BENCH.md section 12): from year 13 a tender runs its bank dry and lasts three to
    four years less; cutting rewards too changes nothing measurable; ×0.7 on both loses tenders by 17.
    A player who saves isn't touched by any cut to income.
  - *Round 3* (2026-12-16, from the user's Hard years runs: one played 16 years, and two left to
    themselves that lasted 9 and 13). A land nobody tends should quite consistently be over by year
    8, and one tended well should last 16 years and more. Left alone, each quadrant's herd held at
    four to six: made up to four as each year opened, and spared out of view, where the Pouākai
    hunted at half pace. A year that opened with five or six of its moa was lost 1% of the time.
    - *The numbers* (Hard years' dial): the year's own kinds made up to three (`floors.focus` 3);
      the steps from year 5 (5, 9, 13, 17; the floor falls to two at year 5, and stays there);
      Pouākai hunting as hard out of view as in it (`awayHunt` 1), and getting hungry three quarters
      faster again (`eagleHungerRate` 0.0165, from 0.0095). Storms still turn the hunts in view away.
    - *The herd in view stays* (`livingQuadrants.keepHerd`, `QUADRANTS._keptInView`): the year's own
      kinds in the quadrant in view are never sent next door, as a lonely moa's mate (`_matchLonely`)
      or as a pair late in the hardening (`_pairFromNextDoor`). In 41 of 176 losses benched with
      nobody playing, the herd ended with fewer deaths than moa: the last of it had walked off the
      land (seed 77: a little bush hen and her chick, in autumn).
    - *A walk that gets nowhere is given up* (`yearCrossing.walkGain` 10, `Moa._keepWalking`): a walk
      in from the edge, or to and from the glades, gets on when it is ten units nearer (it was 400 off
      the distance squared: half a unit, 480 units off). Twelve seconds four times running without
      that, and the walk is given up, and the moa makes its home where it stands; else the pull of
      the old home holds it. A made-up upland pair pushed all year for a glade beyond a ridge, and
      starved against it (seed 62).
    - *Moa come in only where the land leads somewhere* (`yearCrossing.entryReach` 120,
      `YEAR_CROSSING._leadsIn`): the way in over an edge must lead 120 units onto the land, by a
      flood in six-unit steps. The land's regions are coarse, and took a pocket behind a thin ridge
      (seed 62, the south-east) or a sliver by a corner (seed 67, the north-east, where a pair stood
      and starved) for open ground. With a floor of two, the year's herd is often just that pair:
      before the check, five of the six runs the stand-ins who tend lost before year 16 ended with a
      pair or three starving in view, hunted by nothing.
    - The three fixes are in Hard years only. In First build the first alone kept a land left to
      itself 6.0 years against 4.8, and the good stand-in met 80% of its goals against 71%, so the
      other sets keep the faults as built; with the switches off, First build and Living land replay
      the `storms` bench exactly.
    - The year a step comes says what it changes: the herd's floor only when it falls (year 5), the
      Pouākai at every step, and at year 9 that the zone moa come back only from next door
      (`Game._sayHardening`).
    - Benched as `hard6none`, `hard6r2` and `hard6` (ENDLESS_BENCH.md section 14): left alone, 18
      of 24 runs are over by year 8 and 22 by year 10 (round 2: 5 and 7, and ten reached year 12).
      The stand-ins who tend all reach year 24, keeping a pair or three a year from year 9; the
      tenders meet 40-51% of goals from then (56-63% in years 1-8). A tender who stops at year 12 is
      over within one to six years.
  - *Round 4* (2026-12-16, the user's own list; not benched yet). In Hard years only:
    - *Less forest left behind*: each Forest Seed widens its quadrant's forest band half as much
      (`forestSeed` step 0.006, cap 0.025, from 0.012 and 0.05), and the Rimu Scramble seeds 30%
      fewer young trees round each rimu shaken (`scrambleSeeds.perTree` 1.4, a part being a chance of
      one more: 1.38 a tree over 400 shakes, against 2).
    - *One Pouākai in the first quadrant* (`ENDLESS_SIM_RULES.hard.eagles` [1], a rule set's
      change to the cast's eagles). The opening founder egg still hatches by autumn, so year 1 runs
      with one and then two there, where it had two and then three.
    - *The newest nest the player founded* (`livingQuadrants.nests.newest` 300,
      `QUADRANTS._newestNest`): a hen moves to the last nest the player founded for her kind (two
      patches of its plant) within 300 of her own, on the same land, if it has room (two hens) and
      the kea don't hold it, once she has no egg waiting to hatch; a hen with no nest, or one the
      player feeds, takes it first; and cocks and the grown young with no nest go home to it in
      spring. A newer nest further off is not taken.
    - *Spring: mating first, then the muster* (`livingQuadrants.followers.breedersStay` { latest
      0.7 }). In the quadrant in view, the kinds the followers come from (this year's zone moa and
      next year's) may court from spring's first day (`QUADRANTS.mateEarly`; little bush moa: from
      0.1). A moa that mated this spring (`Moa._matedTurn`), or is mating, never goes on with the view,
      and one courting goes last. At the middle of spring (`setOff` 0.45) the hens of those kinds who
      mated this spring and have an egg still to hatch are noted, and the muster waits until the last
      of those eggs hatches (or is lost), at 0.7 of spring at the latest: "The moa that mated this
      spring stay with their nests. The others set off as the eggs hatch." The migration panel says
      "Pairs that mate in spring stay", and while it waits, "The rest set off as the eggs hatch"; a
      moa that bred says "bred this spring: staying". Upland moa lay in summer (the user kept it), so
      in their years the muster runs as before. Watched on seeds 3, 7, 11 and 21 over three years:
      pairs mating from 0.04 of spring, the muster held to 0.59-0.65 where an egg was still to hatch,
      and no moa that had mated that spring among those who set off.
- **Refugia** (2026-12-23, the user: "replace fudges with causes where possible", with "an indication
  of future effects"): Hard years, where what lives in a place depends on the place. A trial: Hard
  years is still the default, and what the journey's tile plays. `mauri_niches.js` (`NICHES`) and three dials.
  - *Trees stand or die on their own ground* (`trueGround`, `QUADRANTS._standForest`). When the ice
    remakes the land, everything keeps to its own piece of it (it used to keep its share of the
    window, which had widened, so trees, nests and glades all slid over the ground). Each tree, sown
    or wild, stands if its ground still grows forest, and is gone if not. This replaces the 70% of
    the forest that came back at random spots. New wild trees come up only where none stands within
    50. As a year opens after the ice, the log says how many stood.
  - *A seed takes only on forest ground* (`forestSeed.ownGround`, `NICHES.seedTakes`): where forest
    grows now, or will after the next ice. Forest Seed used to sow on any walkable ground, and a tree
    off the forest's band stands wilted and feeds nothing: that was 64-83% of the trees sown, by
    season, on three lands looked at. Some also came up past the edge of the map, out of reach of
    everything. The older sets keep both as built (`MISTAKES.md`).
  - *Birds carry the seed* (`forestSeed.birds`, `QUADRANTS.seedShare`, `NICHES.grove`): a Forest Seed
    spreads its full width, number of trees and lasting gain where six kākā and kōkako live, and down
    to a quarter of that with none. It reads the birds again as it grows. Kea don't count (they eat
    the plants of the tops, and carry no forest seed here), nor kākāpō (they don't fly). The kākā it
    draws comes from next door or not at all.
  - *A flock is as big as its forest* (`niches.flock`, `NICHES.flockRoom`; the tuning round): one kākā or
    kōkako to every 12 grown trees, whoever sowed them, from two up to the most its kind gathers in. Past that
    grown birds leave, for the neighbour with the most room. Until now every quadrant kept five and
    sent the rest away, whatever grew there, so a planted forest fed birds it couldn't keep. The
    goals may ask for as many as the forest would keep.
  - *What the next ice will leave* (`niches.forecast`): with a tool in hand that leaves something
    standing, a gold outline marks the ground that will still take it after the ice next moves, and
    each tree has a gold or a pale blue dot at its foot (it will stand, or go). A panel by the
    pointer says how many trees will come up, how many will outlast the ice and in which year, how many
    seed-carrying birds there are, how big a flock the forest would keep, and food for its kinds before
    and after. It asks the land's own
    generator early, so it is the same answer the ice will give, but for the edges of lakes. It is read over a
    few frames, and the outlines are painted once and shown (`Game._outlinePicture`): painted afresh each
    frame, the two of them took the game from 60 frames a second to 36 (`MISTAKES.md`).
  - *What each kind needs* (`niches.each`, `NICHES.needs`): the pointer on a kind's tile shows food in
    reach, a mate, a nest and its season, and which of them it has. Food is the animal's own search:
    grown trees for the forest birds, plants at their height for kea, plants for moa. Moa of every
    kind share what grows wild, but a favoured plant feeds its own kind alone: that is its niche.
  - *Visitors* (`niches.visit`): one animal from next door, of a kind the player can make a home for (upland and little bush moa, kākā, kōkako, kea), passes through the quadrant in view each
    spring, summer and autumn, one comes to see what is planted for its kind (once a year for each
    kind), and grown young who leave home come to look too. A dashed ring marks it, running down over a
    season and a quarter. If it finds two and a half times what a resident needs for 20 seconds on end
    (and, for a bird of the forest, room in the flock) it stays; if not it goes home, and the log says what it wanted. Until it settles it isn't counted, in
    the goals either. Nothing is made: it lives next door until it stays.
  - *Fudges left*: the quadrant's lasting gain from Forest Seed (a wider band all over, not round the
    grove); the numbers needed (six birds, five plants, two and a half times that for a newcomer, 12 trees to a bird); and the year's herd made
    up to its floor, as in Hard years.
  - Benched as `refugiaNone` and `refugia` (ENDLESS_BENCH.md section 15): as hard as Hard years left alone (4.5 years against 4.8 on average, 24 seeds) and with the stand-ins who tend (57-59% of goals against 56%; 7 of 8 runs reached year 10 against 6). Where 30 or more planted trees stand a quadrant keeps 10.6 kākā and 6.1 kōkako, against 3.4 and 2.4 where hardly any do. Planting where the gold outline says keeps twice the trees, but doesn't yet meet more goals
  - *Steadier years* (`steadyLand`, `climate`; 2026-12-31): the share of ice in the high quarters and of sea in the low ones is
    set by the year, and the seed moves it a few points and draws where it lies. As the noise fell, an easy seed's
    thirteenth year was gentler than a hard seed's first. The cold climbs from year to year, on the tour's own beat of four years;
    it used to swing on a beat of three, and fell by as much as 0.75 in a year.
  - *A niche hides its kind* (`niches.cover`, `NICHES.spot`; 2026-12-31): from three of its own plants near it a moa is harder for
    a Pouākai to see, and at eight only within a quarter of its reach, whether the player is there or not. The needs card, the
    placing panel and a moa's label say so.
  - Benched as `niche1`, `niche2` and `niche2long` (ENDLESS_BENCH.md section 16): planning niches takes a player who only reacts from 34% of goals to 61%, and the same spending set down anywhere to 44%; it adds no goals to a player who already founds nests. The High Country's years (4, 8, 12, 16) meet about 40% of goals, from 80-90% the year before, and did before this too: hence Late Snow
- **Late Snow** (2027-01-01, the user: "a new iteration on the mode for easing"; `highCountry`, `tawnyUplands`, `livingQuadrants.high`): Refugia with
  its two high quarters eased, and nothing else changed. In the Tawny Uplands that is the first of these alone; in The High Country, all three.
  - Upland moa lay from late summer into autumn (`QUADRANTS.layLate`), in time for a nest founded on arriving; those who come in
    with the view go straight to the herd.
  - Speargrass grows wild where the herd grazes (`_openingStands`) and its Pouākai hunt at 0.6 of their pace, so more of the herd is left
    after three years alone.
  - A Rimu Scramble there makes every kākāpō hen it feeds ready to lay, and she hears a cock from across the land (`QUADRANTS.boom`,
    `Kakapo.callToLay`): before, it was near a toss of a coin.
  - Benched as `snow1`, `snow1b`, `snow2` and `snow2long` (ENDLESS_BENCH.md section 17): the good player meets 69% of goals there, from 44%, and
    71% in the other years (74%).
  - Then, the same day, the Uplands' laying, benched as `snow3`, `snow4`, `snow4ref` and `snow4long`: good play meets 86% of the goals of years 1, 5 and 9
    (67% in Refugia), and a chick at a nest it founded in 90% of them (54%). In year 1 a player has about 30 seconds to plant for that chick, from ten

**For every rule set (2026-12-13).** The "none caught" goal is no longer served (it was missed in
nearly every year of a real 22-year run, and Storm's cover is rewarded through the herd goal anyway).
A Pouākai no longer chases a bird it would be refused at the strike, one held at its floor
(`mechanics.eagleSparesFloor`): it used to lock on, dive, be refused and lock on again at once, back
and forth over a kōkako. Forest Seed and the Scramble wear the Mauri colours, and tapping a pātōtara
for berries in winter shakes it with a pale blue frost outline. (In every level, the tools now swap at
a season's turn with an eased slide and fade, and the Mauri dial and tool panel ease along with them.)

`tools/ecobench.js` plays the mode hundreds of times with stand-in players. The dial is
`ENDLESS_SIM_DIAL` at the top of `levels/level_endless_simulation.js`, who lives where at the start is
`ENDLESS_SIM_CAST`, and the sets are `ENDLESS_SIM_RULES` (`ENDLESS_SIM.use(key)` puts one in force).
To lean less on floors, lower `floors.other` to 0 first: the stout-legged, giant and heavy-footed moa
are the ones it holds up.

**Start zoom (2026-12-12).** On the endless levels (`worldGrid.zoomByLoop`), a notched slider on the
start screen sets how close the land opens, from wide (1.4) to close (2.3); the default, 1.9, is the
zoom the levels were built at, two notches from the close end. Every loop's zoom is scaled by it. It is
part of a run's seed: high scores keep it, Restart and Replay use it, and a seed's code carries it
where it isn't the default ("4821-z6", in "Play a seed…" and `?seed=`; `?zoom=6` too).

**The screen in play.** Under the goals, "Migrating next summer" lists the moa who will go on with the
view (a dot: at the edge already; a ring: who would go if the year ended now). "[kind] has left this
forest patch!" is said large over the land when a kind of moa or bird that was in the quadrant in view
is gone from it, died out or over an edge (`QUADRANTS._watchKinds`; not while the year turns), and so,
six seconds into a year, is "[Upland Moa] is out-competing [Little Bush Moa]!" when one of the two
outnumbers the other three times over and by four or more there (`Game._sayOutCompeting`). Both go through
`Game.sayBig`, the queue the Pouākai's catch caption uses, one line at a time. A nest the kea have
taken has a dashed olive ring. In full screen the nest-raid panel sits under the season dial. The Mast Year bar sits over the Mauri dial and the tools.
The mouse's side buttons slide the 3D view's angle while held.

### Phase 1. One land (medium)

- [ ] The new level and its flag; every new rule behind it.
- [ ] Simulation bounds are the land; fixed quadrant size; the camera frames a quadrant.
- [ ] Split the two meanings of `mapWidth/mapHeight`: the land (creature files) and the view
      (`mauri_sketch.js`, `mauri_projection.js`, the GPU terrain). Includes the bird edge inset
      (`CONFIG.viewInsetX`) and the relief height.
- [ ] Plant updates scale with the number of plants.
- [ ] Hold the ice at its year-1 level until Phase 6.

**Done when** all four quadrants run, the year's move is a camera move with no fade or respawn, the
frame rate matches today's, and replays of every other level are unchanged.

### Phase 2. Lasting individuals (medium)

- [ ] Life records on every animal, and an area census read from positions.
- [ ] `sim.witness(pos)` on every notice, reward, sound and tutorial event.
- [ ] Nests, eggs, stands and placed items persist; retire the reset code for this level.
- [ ] Placed items keep their lifetimes while out of view.

**Done when** leaving a quadrant for four years and returning finds the same individuals or their
descendants, and nothing out of view makes a sound or pays mauri.

### Phase 3. Local rules (medium)

- [ ] `getSpeciesCount`, crowding, flock limits and income take an area; the living level passes one.
- [ ] Eagles hold a range and judge prey by what is in it.
- [ ] Hatchling sex by coin flip; lone birds seek company.

**Done when** a crowd in one quadrant no longer affects breeding in another. Floors still on.

### Phase 4. A cast that stands up by itself (large; the main risk)

- [ ] Floors, immunity and the boom flag off, behind their own switch, so each can be compared.
- [ ] Start from the numbers in "The Tops" (`levels/chapters_endless.js`), which keeps animals from
      year to year with nothing protected and reached year 10 with a stand-in player on six seeds: slow breeding
      calendars, young who disperse, a few arrivals from outside when a species runs low.
- [ ] Sharpen what keeps five moa species apart: which plants each eats, cold, and forest cover.
      Upland moa must not be the best at everything.
- [ ] Arrivals walk in from the edge of the land instead of appearing.

**Done when**, over 20 seeds and 8 years with the stand-in player and no ice, at least 4 of the 5
moa species survive on 16 seeds, no species passes 60% of all moa, and starvation is not the cause
of most deaths. (Starting targets; adjust them with the Phase 0 baseline.) If this gate can't be
met, stop and rethink: everything after it depends on it.

### Phase 5. Migration (large)

- [ ] Patches, their readings and routes between them (new file, `mauri_routes.js`).
- [ ] Journeys: the choice, the walk by legs, settling; and no more giving up beside a lake.
- [ ] Young adults disperse. Birds choose a new home range by the same patch scores.
- [ ] The player's levers across a pass: food lines, shelter, storms, water.
- [ ] Retire `_computeYearStartPops` and `_applyZoneMoaCarry` for this level.

**Done when** at least 80% of healthy moa that set out for the next quadrant arrive; a player who
lays a corridor gets clearly more across than one who does nothing; and crossings without a player
are neither near zero nor constant.

### Phase 6. Living ice (large)

- [ ] Store year-1 heights and rescale them in small steps each year, in place of the one jump a
      loop. Year-1 heights are the safe base: at full ice the peaks are clipped to 1 and can't be
      scaled back. (The rescale takes about 9 ms; `setGlacialAdvance` regenerates instead.)
- [ ] The drawn mesh: lift the vertices in the shader with one uniform, and recolour the ground a
      few rows a frame. A full mesh rebuild takes 1.5 s or more. **Try this first; it is the
      phase's biggest unknown.**
- [ ] Refresh each plant's height and biome, which are fixed when it is made.
- [ ] Trees die after several years out of the band; seedlings take only inside it. This is a
      deliberate exception to the rule "cold zeroes food value, never existence" in `MISTAKES.md`:
      winter still never kills a tree, a changed climate does.
- [ ] Animals, nests and eggs on ground that turns to ice: adults walk off it, nests are lost.
- [ ] Passes that close are recomputed each year and shown to the player.

**Done when** forest retreats into the west and the valleys without a script, animals retreat with
it, losses rise with each loop about as steeply as the Phase 0 baseline, and a run can end because
a refuge was cut off.

### Phase 7. The years on top (medium)

- [ ] The focus species is picked from who lives in the quadrant; if its natural focus is absent,
      the goal becomes bringing them there.
- [ ] Goals from the census; the loss rule (decision 2); mast draws birds instead of adding them.
- [ ] Remove the eagle ratio ramp if Phase 6 is hard enough without it.

### Phase 8. Letting the player see it (medium)

- [ ] A small map of the land: ice, forest, who is where, which passes are open. *(The second screen
      is a working drawing for us, not this. It could be the start of it.)*
- [ ] A cue that animals are leaving, and where to. A year-turn summary: who came, who stayed.
- [ ] Looking at other quadrants during the year, with the same camera by mouse or touch. *(Their
      animals and plants are already drawn where they show past the window's edge: `SCENERY`.)*
- [ ] Tips for the new idea: *what you do here decides who arrives there.*

### Phase 9. Switch over (small)

**Decided early** (2026-12-22): Endless Simulation is the game, on the four living quadrants of Phase
0.5, before Phases 1 to 8 are built. The old level stays beside it. Still to do:

- [ ] Playtests of Endless Simulation by people other than the user. None yet.
- [x] The Field Guide speaks of this mode (2026-12-31). A page's "How to help" lines are picked for
      the tools the level has, and no entry says "In Free Play…" now.
- [ ] 20-seed comparison with the baseline, if the old level is ever to be removed.

### Phase 10. What the exegesis needs (small; proposed 2026-12-22, not agreed)

The essay (`D:/ac.coding/Docs/exegesis/exegesis-plan.md`) uses this mode as its case, and its refugia
chapter rests on `tools/descent.js`. In order of how much the argument needs each:

- [ ] **Mark each Field Guide entry known, inferred or imagined.** Moa coming downhill in winter is
      inferred (Wood et al. 2012 call it likely). Kea raiding moa nests is imagined. Half done
      (2026-12-31): on a species' page, what happens in the game is the bright first line of a section
      and the cited facts are the smaller text under it, but no words say which is which (the "In the
      game" label was taken off, 2027-01-01). Inferred and imagined aren't told apart yet, and the
      plant, land and climate pages aren't marked at all.
- [ ] **Birds stop sowing beech.** `Simulation.disperseSeed` picks any forest tree of the biome; beech
      is carried by wind and water. Give beech a slow spread of its own, or leave it out of the pick.
- [ ] **Keep the player's hand on record**: which tool, where, and what it was answering, year by year,
      in the stats export, so that a session with people leaves evidence.
- [ ] **Show the three rules at work** (debug only): why this moa is walking (hungry, off its height,
      or sent to the glade), as a mark over it. It would be the chapter's best picture.

Two things listed for the old Endless don't apply here: a storm hides moa in this mode, and the
Pouākai live by their prey, so "no one sets the eagle numbers by hand" is close to true (what is set
is a flock cap of six and when a newcomer arrives).

**Order.** 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7, with 8 able to start after 5. The test of the mesh in
Phase 6 can run at any time after 1 and is worth doing early.

---

## 6. Decisions needed

1. **Who leads, the camera or the animals?** *Recommended: keep the fixed tour for the first
   version*, because the goals and toolbars are written around it. Once journeys work, try letting
   the player choose the next quadrant; it removes problem 3 altogether.
2. **What ends a run?** *Recommended:* a focus species gone from the whole land. Gone from the
   quadrant is a missed goal.
3. **Can a species be lost for good?** *Recommended: no, but nearly.* After a year without it, one
   or two walk in from the edge, unless the ice has closed the way.
4. **Quadrant size.** *Recommended:* today's opening size, which makes a crossing about a season.
   Larger is grander, and slower to cross.
5. **When does the year turn?** Summer, as now, or autumn, when animals are already heading down
   and west. *Recommended:* leave it until Phase 5 shows how the first leg behaves.

---

## 7. Risks

- **Phase 4 may take several rounds of tuning.** It is ecology work, not engineering, and it can
  only be judged over many seeds.
- **Long runs are harder to test.** A mistake in year 2 shows up in year 9. Batch runs are the only
  real defence.
- **Crossings the player can't see feel random.** If Phase 5 works but nobody notices, it has
  failed. Bring the simplest part of Phase 8 (an arrow and a count at the pass) into Phase 5.
- **Frame rate changes breeding** (section 2). Fix the per-tick rolls in Phase 3, behind the flag,
  or a slow tablet plays a different game.
- **Shared code.** Almost every file here also serves the modules and the campaign. Each new rule
  needs its flag, and each phase a replay check.

**Worth having elsewhere:** a family that stays in its own quarter while the view is away
(`CAMPAIGN_PLAN.md`, tile 7f), panning and zooming by touch, and lands that split apart, for
teaching how one species becomes two.

---

## 8. Verification record

| Date | What was checked | Result |
|---|---|---|
| 2026-12-11 | Probe: whole land as one simulation, seeds 1–3, 4 years, no player or floors | Runs without error; 0.34–0.53 ms a tick; cast collapses to upland moa |
| 2026-12-11 | Probe: today's single window (NE) with floors off, seeds 1–3 | Two of three had no moa by the end of year 2 |
| 2026-12-11 | Probe: longer steps (1, 2 and 4 frames), seeds 4–6, 2 years | Average births 109, 92 and 62 |
| 2026-12-11 | Probe: 180 moa sent one quadrant over, 3 lands | 64 arrived, 81 gave up, 35 starved; median 0.99 seasons |
| 2026-12-11 | Rescaled year-1 heights against the generator at 0.22, 0.44 and 0.6, one land | Identical to six decimal places |
| 2026-12-11 | Land survey: 12 lands at four stages of ice | Table in section 2 |
| 2026-12-11 | *First version.* Endless Simulation, a scripted stand-in player who feeds the focus moa, founds a nest and covers hunted ones: seeds 1–4 for 6 years, 5–8 for 9 | All eight survived. Focus herds usually went from 4 to 6 or 7 in their years, 11 at best |
| 2026-12-11 | *First version.* Endless Simulation, nobody playing: seeds 1–3, 5, 6 | All five lost a focus moa, in years 2, 3, 3, 5 and 6 |
| 2026-12-11 | *First version.* Endless Simulation, storms only (no feeding, no nests): seeds 5, 6 | Both lost, in years 2 and 5: cover alone isn't enough |
| 2026-12-11 | *First version.* Walks in from the edge (seeds 5, 6 and tended 7, 8) | 595 of 665 arrived; 27 gave up, 43 died on the way. Before walks could restart after a chase, about a third gave up |
| 2026-12-11 | *First version.* Who the floors hold up in Endless Simulation | Stout-legged, giant and heavy-footed moa sit at their floor of 2 from about year 3 |
| 2026-12-11 | The old Endless with the same stand-in, seeds 1–3 | The focus moa ends most of its years at 14 to 20, the other zone moa at 0 to 3; the next year starts again from about 4 |
| 2026-12-11 | Four living quadrants, nobody playing: seeds 1–6, run without drawing | All six lost a focus moa, in years 5, 5, 8, 9, 9 and 9. No errors |
| 2026-12-11 | The same with the stand-in player: seeds 1–6, 13 years | Five reached the end of year 13; seed 6 lost in year 13. One to four moa came on with the view in nearly every one of the first five years, none to three later. Each place held 6 to 24 moa throughout, mostly 9 to 17 |
| 2026-12-11 | Cost of all four quadrants together, without drawing | 0.5 to 1.1 ms a frame |
| 2026-12-11 | Who the floors still hold up | As before: stout-legged, giant and heavy-footed moa sit at 2 to 3 in most places |
| 2026-12-11 | Old levels unchanged: all 30 other levels, and longer runs of three (the old Endless for five years), same seed and steps on the original code and the new | Every animal in the same place |
| 2026-12-12 | Year changes drawn frame by frame in Endless Simulation, one run from year 1 into year 5 (seed 3) | Longest step 3.4 ms at the ordinary changes and 11.2 ms at the 4 to 5 change, which used to stop for about a second. No single frame jumps; the new land was ready in time |
| 2026-12-12 | The same at 4 to 5 and 8 to 9 in fast-forward, in the old Endless, and in the flat 2D view | Smooth; longest step 14 to 16 ms |
| 2026-12-12 | The land's edges in 3D: four quadrants and 18 other levels, at the leanest and flattest angles | No bare edges or seams found |
| 2026-12-12 | Second screen: what it costs the game | 0.3 ms an answer, 2.8 ms at most; nothing when closed |
| 2026-12-12 | Old levels unchanged by the view work: all 30 other levels, the old Endless into its fifth year, the endless chapters into their third | Every animal in the same place, the same Mauri |
| 2026-12-12 | Benchmark: 962 runs of 8 to 20 years by 16 kinds of stand-in player (`ENDLESS_BENCH.md`) | As it was: nobody playing met 30% of goals, a learner 33%, a good player 72%. Tuned: 17%, 43%, 64%. One crash found and fixed |
| 2026-12-12 | Old levels unchanged by the tuned rules: the old Endless for 30,000 frames with tools placed, two classic levels and three story modules for 9,000, against the last commit | Every animal in the same place, the same Mauri |
| 2026-12-13 | Old levels unchanged by the Emergent work: the old Endless for 30,000 frames, two classic levels and three story modules for 14,000, tools placed, same seed, against the code before it | Every animal in the same place, the same Mauri. Endless Simulation's First build the same too with the floor-chase fix switched off; with it on (as shipped) it differs from about the end of the first season, as expected |
| 2026-12-13 | Emergent, nobody playing, seed 3 for 5 years, run without drawing | No errors. Eyries made, eggs laid at them, young Pouākai crossing to new quadrants, a kea pair down from the tops, kinds quietly back. Lost in year 5 |
| 2026-12-13 | Benchmark `emergent` and `emergent2` (216 runs, seeds 31-42, 10 years, three stand-ins; `ENDLESS_BENCH.md` section 8) | Emergent meets as many goals as Living land or more (0.68, 1.19 and 2.09 a year against 0.48, 0.93 and 2.03) and keeps more of the year's moa in the land (a learner's after eight years: 43 against 33). Its Pouākai fall from 9 to under 8 across the land as the moa thin, where Living land's are dealt up to 14. No errors |
| 2026-12-13 | Twenty years, Emergent against Living land (`emergentLong`, 32 runs, seeds 43-50) | Emergent's Pouākai stayed between 3 and 12 across the land, rising and falling with the moa; Living land's were dealt up to 13 to 17. Nobody playing lasted 14.9 years under Emergent, 10.9 under Living land; the tender met 2.07 goals a year against 1.74. No errors |
| 2026-12-13 | Emergent's herd goal at two more than the year opened with (`emergent3`, 72 runs) | Harder for everyone alike (nobody 9%, learner 48%, tender 70%, against 28%, 70% and 88%); kept at one more |
| 2026-12-13 | Downhill kea and the Scramble's trees, watched in one run (seed 3, 4 years) | A hen came down to the low quadrant in view, which had a cock, and went home in spring. She had no food in her crop until kea that have come down could feed below their band; then she came to the kea's own chance of laying, and missed it. The Scramble's two trees were alive and growing a year on |
| 2026-12-13 | In the browser: the tools' slide and fade at a season's turn, the frost outline, the eyrie drawn in 2D and 3D, the Scramble's young trees (3 rimu shaken, 6 trees), the five rule sets on the start screen | As intended. Only the old missing sound and sprite files in the console |
| 2026-12-14 | Thirty years, Living land against Emergent (`long30`, 48 runs, seeds 51-58), beside the user's two 22-year Living land runs (`ENDLESS_BENCH.md` section 9) | The user meets goals as the tender does (1.45 a year, the tender 1.54), and like it misses the herd goal after year 8; both their runs lost Little Bush Moa in year 23's full glacial winter. Every played Emergent run lasted 30 years, its herd goal held after year 8 (76-78% against 35%) and its Pouākai stayed near 7, but its upland moa outnumber the little bush moa two to one from year 12 |
| 2026-12-14 | In the browser: the big messages (out-competing, a kind gone), their queue and place under the full-screen raid panel; the one green-to-pink bar over moa and kea with only ♀/♂ over it; Graphics Low/Medium/High in Settings and the pause card; the Scramble greyed while it recharges; the rule set in the stats export | No errors |
| 2026-12-22 | The winter descent with each of its three rules on or off (`tools/descent.js run`, seeds 21-44, 2 years, nobody playing; 192 runs, all played twice and the same both times) | Upland moa: food −0.026, preferred height −0.018, the walk to the glade −0.014 (errors 0.003-0.004), adding up to −0.057. Every moa: preferred height most (−0.029). `tools/descent.md` |
| 2026-12-23 | Refugia: Forest Seeds set down in year 2 and the ice of year 5, seeds 21-28 | Five seeds on ground the gold outline marked: 20.5 of 21.1 trees stood through the ice, and that quadrant went from 116.5 trees to 119.5 (the whole land: 352 to 291). Sown the old way at the forest's low edge, before the tuning round: 6.9 of 39.3 stood. The panel's count of new trees was off by 2.5 on average over 15 groves |
| 2026-12-23 | Refugia: visitors with none or two patches of their plant set by them, seeds 21-28, 3 years | With nothing planted 21 of 62 stayed; with two patches, 37 of 52 |
| 2026-12-23 | The six older rule sets replayed against the last commit, nobody playing (Hard years seeds 21-24 for 6 years, the others seed 21 for 5) | All nine runs the same, frame for frame, on the code after the tuning round. So were Hard years, Living land, the old Endless and the endless chapters with things planted (seed 31, 9,000-12,000 frames) |
| 2026-12-23 | Frames a second in the browser, 1728x1080 and at double resolution, no tool, Speargrass and Forest Seed in hand, still and moving | 60 in Refugia and in Hard years, every one, longest frame 17 ms. Before the fix Refugia fell to 36 with a tool in hand, and the last commit's Hard years to 33-39 at double resolution |
| 2026-12-23 | In the browser: the Endless tab and its seven rows, the version buttons, the journey's tile (still Hard years, no buttons), the forecast, the needs card, a visitor's ring, an animal's label | As intended. Only the old missing sound and sprite files in the console |
| 2026-12-31 | Refugia steadied and with cover: 9 other levels' lands (3 seeds, 2 ice levels), and Hard years, Free Play, the glacial level and Module 0 played on with tools placed, against the code before | The same land and every animal in the same place |
| 2026-12-31 | Refugia with cover off against round 1 (4 runs of 9 years), and with nobody playing, cover on or off (2) | The same runs, to the last animal |
| 2027-01-01 | Hard years, Refugia, Free Play, the glacial level and Module 0 played on with Late Snow in the code, against the code before (seed 7, 6,000-16,000 frames) | The same, to the last animal |
| 2027-01-01 | Hard years, Refugia, Free Play, the glacial level and Module 0 again with the Uplands' later laying in the code (seed 7, 3,000-16,000 frames); Late Snow with it off against `snow2` (3 seeds, 2 years, react and react+niche) | The same, to the last animal |
| 2027-01-01 | The Uplands' later laying in the browser, year 1: two speargrass patches planted at 20 s | Both eggs at the founded nest, the chick's goal met, the needs card says late summer and autumn; no errors |
| 2027-01-01 | The bench run that crashed as a Pouākai flew in (Refugia, seed 409), with the fix in `EAGLE_LIFE.preyPer` | Lived its nine years. Hard years, Refugia and Late Snow (seed 7, 6,000 frames) the same as without it |
| 2027-01-01 | Late Snow in the browser, through to the winter of year 4 | No errors; 24 wild speargrass by the herd; one Rimu Scramble took three kākāpō to nine; eight rows fit the Endless tab |
| 2026-12-31 | The land made ahead (`LAND_PREP`) against the land made on the spot, 2 seeds, years 5, 9 and 13; the steadying's cost | No cell different; 12-22 ms, once every four years |
| 2026-12-31 | In the browser: cover on the needs card, in the placing panel and on a moa's label; then seed 402 stepped by hand from year 1 through the year 5 remaking into year 6 | As intended, no errors. Longest frame at the crossing 48 ms, in a hidden pane. Only the old missing sound and sprite files in the console |

**Not checked:** drawing the whole land and tablets. Real players: only the user's own runs, read from their stats exports. The stand-in is a
simple script, so its results say whether a run is stable, not whether it is fun.

## 9. Decisions log

| Date | Decision |
|---|---|
| 2026-12-11 | Plan written. Proposed: full detail everywhere instead of a simplified off-screen tier, on the cost measured |
| 2026-12-11 | The user asked for a playable first step before the living land: "Endless Simulation", a parallel mode with the story levels' tools, cloud cover and breeding year, the moa simply moved to the edge they would come from |
| 2026-12-11 | The user: balance should come to depend less on population floors, but keep them for now; Pouākai can be made emergent later |
| 2026-12-11 | In that level the off-screen quadrants are not simulated, and the year engine is shared with the old Endless behind `yearCrossing`, so the old level plays as before. *(First half replaced by the next rows.)* |
| 2026-12-11 | The user, after the first version: not half the forest should go from quadrant to quadrant, only a few, set by how well the year went. Each quadrant has a life of its own, with some spillover, balanced so that play works while places you can't control carry on |
| 2026-12-11 | The user: waterholes are not a tool. They are natural lakes the moa migrate to, called "glades" |
| 2026-12-11 | The user: moa have the story levels' realistic life cycle, taking years to grow and to settle a nest |
| 2026-12-11 | Chosen for that: step each quadrant's contents through the one Simulation, rather than build one large land now (Phase 1). It gives living places at once; animals still step over the gaps between windows |
| 2026-12-12 | The user asked for a second screen showing all four quadrants, choices for the 3D view's angle, and year changes that feel continuous, above all in fast-forward from a 4th year to the next 1st, with no messy ground at the edges |
| 2026-12-12 | Chosen for that: the simulation's year change is untouched, and the view runs its own longer, eased move over the top. Plants past the window are for show, except in Endless Simulation, where the neighbours' own are drawn. Fast-forward drops to normal speed while the view moves. The second screen keeps the game running when its tab is hidden |
| 2026-12-12 | The user asked for a benchmark to find how to give goals, set populations and make the player's use of the ecology count. Result: `ENDLESS_BENCH.md`, and a tuned preset behind `rules=tuned`. Whether it becomes the mode's default is the user's to decide |
| 2026-12-13 | From a real 22-year run, the user asked for: no "none caught" goals; a smoother toolbar change; kea from a full flock uphill joining a downhill quadrant's forest to nest; no Pouākai chasing a kind held at its floor; other kinds quietly back the next year instead of held at a floor; Pouākai that rise and fall with their prey, from an eyrie they go home to and mate at, standing a moment where the prey fell; a Scramble that seeds forest; the Mauri colours on Forest Seed and the Scramble; a frosty shake for pātōtara tapped in winter; and more benchmarking, with each definite tuning added as a rule set |
| 2026-12-13 | Chosen for that: the gameplay changes are a new rule set, **Emergent** (from Living land), and the default stays First build. The goal, the floor-chase fix and the screen changes go to every set, as fixes did before. "The current quadrant" is taken as the one in view: kea come down only to a downhill quadrant you are watching, in its winter. A hen's laying looks at the moa round her eyrie, since kills alone didn't follow the prey |
| 2026-12-14 | From a real 82-year Emergent run, the user: Emergent plays itself in the late game (nothing placed after year 44, and it lasted to year 83). It should want careful tending of the populations and storms to turn hunts away by years 20 to 24, and the plants grow far too dense. Also: the big words for "out-competing" and a kind gone, the Rimu Scramble greyed while it recharges, one bar over each bird, and Graphics Low/Medium/High |
| 2026-12-14 | Chosen for that: a new rule set, **Hard years** (from Emergent): plants that seeded themselves, and grown stands, have lives and a cap; and the land hardens in four steps from year 9 (smaller made-up herds, hungrier and keener Pouākai under the forest). Emergent stays as it was, for comparison |
| 2026-12-14 | From a 17-year Hard years run, the user: a year that opens with two of a kind (the out-competed one) can hardly be bred from; pātōtara and wharariki should widen the mate search a little and lift whatever stands in the way, so that with effort at least one chick hatches. And the land still plays itself with little play, though Hard years is better |
| 2026-12-14 | Chosen for that: Hard years itself changes (it isn't committed, and the user is playing it): fed moa breed (`tendedPair`), and from year 13 no upland or little bush moa comes from nowhere (`hardening.nextDoor`). The year's own made-up herd stays, as the floor that keeps play possible |
| 2026-12-14 | Hard years round 2 benched (`hard2`, `hard3`, `hard4`, 160 runs, seeds 61-68, 30 years; `ENDLESS_BENCH.md` section 11). With no moa of any kind from nowhere, the Pouākai starved (about 2 by year 20). With only the zone moa kept from it, and Pouākai drawn back to five moa, not eight, left alone from year 12 every run ends by year 21, and the tender loses half by then | Kept: `nextKinds` (upland, little bush) and `eagleLife.colonise.moa` 5 |
| 2026-12-14 | The user asked for: no kea raiding the same nest several times running; the water's one fixed noise pattern as two slowly drifting; Pouākai that no longer jerk and rubber-band while hunting; a camera that orbits sideways on a right-drag, and a lower lowest angle; a shorter land remake every 4 years at Graphics Low; spring migration before spring mating; mauri per second ×0.8 every 4 years; and a benchmark of ways to cut mauri or rewards so the late game bites |
| 2026-12-14 | Chosen for that, for every rule set: a nest raided (or a raid called off) is let be for a season (`keaRaid.nestRest`), except where the player points a kea at it; the Pouākai's separation skips birds that are down, and shrinks to a third while it is on a kill, since a hunter was being held on a ring 100 px round its mate at the eyrie; a mate in a chase isn't called home to breed; moa chosen to go on with the view don't court, and a courting moa may be chosen and leaves its mate. In Hard years only: `mauriDecay` { every 4, passive 0.8 } (years 5, 9, 13, …). The orbit is left as its own piece of work (`TERRAIN_STYLES.md` section 8) |
| 2026-12-14 | `mauri1` benched (112 runs, seeds 61-68, 26 years; `ENDLESS_BENCH.md` section 12). Mauri is about 90% the steady income. With ×0.8 a loop, from year 13 the tenders end most years under 60 banked, their herd goal falls from 60-66% to 40-44%, and they last 19.8-20.4 years against 22.9-24.5. Rewards ×0.8 too: no measurable change (they are a tenth). ×0.7 on both: tenders last 16-17. The learner who tends banks 1000+ and isn't touched | Kept: `mauriDecay` { every 4, passive 0.8 } in Hard years, rewards left whole. Next lever, if a saver should feel it too: a fade on the bank, or prices that rise each loop (not built) |
| 2026-12-15 | The user: kea raids in Endless Simulation often stack on top of each other; only one should be active at a time, with a couple of seconds between them |
| 2026-12-15 | Chosen for that, for every rule set: `keaRaid.oneAtATime` (2 seconds). In each quadrant one raid counts down at a time. Kea round a nest under raid join it, whichever of its eggs they came for (raids were per egg, so two eggs in one nest counted down over each other), and no kea goes for another nest until 2 seconds after it ends (`RAIDS.quiet`, each quadrant's own). While a raid counts, the "odds if they raided now" figure is not drawn, and two of those never overlap. A raid counting down out of view goes on once the view arrives. Other levels are unchanged (same-seed replays). Forced-crowd test, three nests side by side with six kea, 8 minutes: from up to 5 raids at once and 64-116 s of overlap to 1 and none |
| 2026-12-15 | The user: take the storm off Endless Simulation's toolbar for a "Storms" button that opens a mode for calling and moving storms; at least one storm in the quadrant in view, gathering by itself, on high ground at least 10% in from the edges; one more storm the player can call each year; and a "Follow" button at the bottom left, where a tap only follows animals and plants take no taps (taps landing on the wrong, overlapping thing had been a problem) |
| 2026-12-15 | Chosen for that, for every rule set: `mechanics.skyStorms` (`STORM_SKY`, `mauri_skies.js`). The sky keeps one storm (45-75 s) over the quadrant in view, the next gathering 4 s before the last clears, on the highest of 16 spots tried in the land's inner 80% that a storm may be set on (alpine and glacier take none, so in the high quadrant it is the subalpine tops); the walk-in storm counts as the sky's. The player calls one a year (free, 60 s, not kept for the next year). Storms and Follow are two buttons at the bottom left (docked and fullscreen). In Storms a press anywhere under a storm lifts it (drag, or tap where; 10 mauri and +50% time as before) and a tap on open land calls the year's; Esc or taking up a tool puts it away, and outside it storms can't be lifted. Follow stays on until turned off: a tap picks out an animal from a little further off (34 px for 20), and nothing shakes, sprouts or lifts a plant. Ten other levels replay hash-identical to HEAD over 20,000 frames |
| 2026-12-15 | Benched as `storms` (60 runs, seeds 1-6, 8 years, First build and Living land; ENDLESS_BENCH.md section 13): goals and herds within a few points of before, which six seeds can't separate from chance; nobody meets a third of goals against a quarter; stand-ins move storms half as often again, hardly ever call theirs, and bank 50-300 more by year 8 |
| 2026-12-16 | The user, from three Hard years runs (one played 16 years; two left alone, lasting 9 and 13): left to itself, a run should quite consistently not last through year 8, and a player who engages and chooses well should be able to last to year 16 and more |
| 2026-12-16 | Chosen for that, in Hard years itself (round 3): the year's herd made up to three, the hardening from year 5, Pouākai hunting out of view as in it and getting hungry faster (0.0165); and three faults fixed there only (the herd in view sent next door, a walk never given up, moa brought in where the land leads nowhere: `keepHerd`, `walkGain`, `entryReach`), since in First build the first alone made a land left to itself last a year longer. The year a step comes now says only what it changes |
| 2026-12-16 | Benched as `hard6none`, `hard6r2`, `hard6` (200 runs, seeds 61-84 left alone, 61-68 tended to 24 years; ENDLESS_BENCH.md section 14): left alone, 18 of 24 over by year 8, none past year 11 (round 2: 5 of 24, ten to year 12); every tending stand-in to year 24. First build and Living land replay the `storms` bench exactly, and the other levels replay the last commit's frames exactly |
| 2026-12-16 | The user: hide the choice of rule set, so the mode is Hard years only with that name never shown; the splash becomes Free Play's (no NZGDC line) with the upland and little bush moa and the Pouākai in a row over the forest birds, its words in the high-scores box with a button to swap them for the scores; Endless Simulation off the Classic list, tile 7 a long button with its name, and its map marker over 7f's four quadrants. Built as asked (`ENDLESS_SIM.picker`, `menu.featuredRows`, `menu.descInScores`, `TILES.t7.wide`); checked in the browser, no errors |
| 2026-12-16 | The user: in Endless Simulation, halve how much Forest Seed widens the forest over time, and cut the Rimu Scramble's young trees by 30%; start the first year with one Pouākai fewer in its quadrant; moa should prefer the nest the player founded most recently for their kind, if near enough; and focus moa should mate first as spring opens, migrating once their eggs hatch, so it is clear which stay (the ones the player gave a reason to breed) and which go on. Asked, the user chose: the pairs that mate stay with their young and the rest set off as the eggs hatch; upland moa keep laying in summer |
| 2026-12-16 | Chosen for that, in Hard years only (round 4, not yet benched): `forestSeed` 0.006/0.025, `scrambleSeeds.perTree` 1.4, `hard.eagles` [1], `nests.newest` 300, `followers.breedersStay` { latest 0.7 } (the muster held from 0.45 for the eggs of pairs that had mated by then). The other rule sets and levels replay the code before it frame for frame |
| 2026-12-16 | The user: following a creature only in the Follow mode; the toolbar's hover text cut back; moa called male and female, not cock and hen |
| 2026-12-16 | Chosen for that: where a level has a Follow mode (Endless Simulation) a tap picks out an animal only in it (`Game.canFollow`), and turning it off, or Storms on, lets go of the one followed; other `userCamera` levels have no Follow button and keep tap-to-follow. The tool hover card shows the name and the lead of the description (`toolTooltipLead`: its first sentence, two where the first is a few words), with no Lasts/Matures/Radius lines. Player-facing moa text says male/female (the migration panel, a young moa's family line, Chapters Endless); code names (`nests.hens`) and comments are unchanged, as is the kākāpō line in Journey tile 4 |
| 2026-12-22 | The user: Endless Simulation is what the game is about now, though prototype 3 was the one tested. The migration test goes into `tools`, and the build plans follow |
| 2026-12-23 | The user: build the trial (groves that survive the ice where they stand); bring the choice of versions back, in a tab of its own on the main menu; tie Forest Seed to the flighted birds, at its present extent only where they do well; replace fudges with causes where possible; show future effects while a tool is in hand; clearer needs for each kind; and let the player keep creatures that pass through by making their habitat |
| 2026-12-23 | Chosen for that: a new rule set, **Refugia** (from Hard years), so the others stay as built; Hard years stays the default and the journey's. The menu's Endless tab lists every version, newest first, each with its best run; the splash shows the version buttons only when opened from there. Kākā and kōkako are the birds that carry seed |
| 2026-12-23 | The user: a round of tuning, and find and fix the drop in performance. Done in Refugia only: flocks as big as their forest (12 trees to a bird), visitors who want two and a half times a resident's food (was twice) and, for forest birds, room in the flock. The drop was the ground outlines, painted afresh each frame (`MISTAKES.md`); that fix is for every level |
| 2026-12-31 | The user: rein in the sea and the glacial snow in Refugia slightly, so difficulty from the climate climbs more predictably, the land still procedural; bench whether strategising about niches pays off; make the changes it calls for; bench again |
| 2026-12-31 | Chosen for that, in Refugia only: shares of ice and sea set by the year (`steadyLand`), a cold that climbs on the tour's beat (`climate`), and, after round 1, a niche that hides its kind from the Pouākai (`niches.cover`), since hunting out of view undid every herd a player left (302 runs; ENDLESS_BENCH.md section 16). Left as it is and open: The High Country's hard years, and niches adding no goals to a player who already founds nests |
| 2027-01-01 | The user: make a new iteration of the mode, for easing, and do another round |
| 2027-01-01 | Chosen for that: a rule set on top of Refugia, **Late Snow**, that eases The High Country alone, by its causes (when hens lay, who hunts the herd while it is alone, whether a Rimu Scramble works) and not by lower goals. Refugia stays as benched; Hard years stays the default and the journey's (228 runs; ENDLESS_BENCH.md section 17) |
| 2027-01-01 | The user: ease the Uplands too, later laying in years 1, 5 and 9, then a full bench round; Refugia stays as is |
| 2027-01-01 | Chosen for that: The High Country's laying window for the Uplands as well (`tawnyUplands`), one rule to learn for both, and nothing else of the Uplands eased. A still later window would give a player 45 seconds or more in year 1 (226 runs; ENDLESS_BENCH.md section 17) |
