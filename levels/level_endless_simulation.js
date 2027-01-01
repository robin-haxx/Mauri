// ============================================================================
// ENDLESS SIMULATION: Free Play on the story levels' rules, in a land that lives on without you
// ============================================================================
// What this is. A second Endless level, built beside the first (level_freeplay_kahurangi.js,
// "Mutunga kore") so the two can be played against each other. Its plan is LIVING_WORLD_PLAN.md.
// The land, the tour of its four quarters, the year's focus species, the mast goal, the mauri and
// the deepening ice are the first level's own (read from it below, so a change there changes
// both). What differs:
//
//   1. Four places, all alive (mauri_quadrants.js). Each quadrant has its own moa, birds, Pouākai,
//      forest and nests, which go on by the same rules while you are elsewhere. You come back to
//      each after four years, to what became of it. `cast` below is who lives where at the start.
//   2. A few come with you. Each spring some moa set off for the next quadrant: one, and one more
//      for each of the year's goals you meet. The rest stay. Grown young with nowhere to nest, and
//      birds from a full flock, go over to a neighbouring quadrant by themselves.
//   3. The moa's own life. A chick keeps by its mother for two years and is grown at three (the
//      giant moa later). A hen settles a nest before she breeds, and then lays once every year or
//      two, in her kind's own season. A nest you found with two patches of the kind's plant is one
//      a hen can have at once; without it a young hen waits years for her own, or leaves.
//   4. Glades. Each quadrant has small lakes in the forest with green food round them. The herds
//      go down to them in autumn and home in spring. They are part of the land: the
//      waterhole is no longer a tool.
//   5. Storms are cloud cover. A storm hides a moa from the Pouākai, and a walking moa leans
//      toward it, so a line of them guides a walk: to the glade, home, or in over the edge
//      (mechanics.stormAttract). The sky keeps a storm up, and the player calls one more a year and
//      moves them, in the Storms mode (mechanics.skyStorms).
//   6. The story levels' plants. Pātōtara in the warm months and wharariki for the cold (both
//      grown by tapping), in place of kawakawa and the fern shelter. Lancewood in the forest
//      brings up ferns.
//   7. Kea raid nests by themselves, when berries or hunger bring them there. The moa round the
//      nest are its defence, and a tap gives either side mana. (The player's Nest Raid is gone.)
//
// Floors, for now. Balance still rests on them: the year's focus kinds open with no fewer than
// `floors.focus`, and the last two of any other kind can't be hunted or starved, in view or out of
// it. The aim is to lean on them less in later phases. The focus species have no floor once the
// year starts: losing one ends the run.
//
// Pouākai are counted out the first level's way (a share of the quadrant's moa), except under the
// Emergent rules, where they live by their prey from eyries (mauri_eyrie.js).
// ============================================================================

// The dial: the numbers most worth tuning, in one place.
const ENDLESS_SIM_DIAL = {
  startingMauri: 80,
  incubation: 1200,          // frames an egg takes (the first level: 600; a season is 3600)
  hungerRateMult: 0.7,       // how fast moa get hungry (the Tops': 0.7; the first level: 1)
  chickHunger: 1.3,          // ...and how much faster a first-year chick does
  winterFood: 1.5,           // how much of a wild plant's winter food value is left
  eagleHungerRate: 0.011,    // how fast a Pouākai gets hungry (as in the story lessons; the first level: 0.02)
  eagleRatio: 1 / 10,        // Pouākai to moa (as the first level)...
  eagleRatioPerLoop: 0.07,   // ...and how much that climbs every four years (as the first level)
  graceSec: 6,               // a hunt's wind-up, in seconds
  followers: { base: 1, perGoal: 1, max: 4 },   // how many moa go on with you: base, and perGoal for each goal met
  breedersStay: null,        // a pair of the herd's kinds that mates in spring stays; the rest set off as its eggs hatch, by
                             //   { latest } of the way through spring (QUADRANTS._hatchWait). null: as first built
  herdFull: 12,              // above this many of the focus moa, grown young leave in spring
  crowded: 7,                // ...and above this many of any other kind
  settleYears: 2,            // how long a grown hen waits for a nest before she makes her own
  newestNest: 0,             // a moa makes for the nest the player founded last for its kind, if it is this near and has
                             //   room (QUADRANTS._newestNest). 0: the nearest, as first built
  stormSec: 60,              // how long a storm the player calls lasts (one a year, in the Storms mode: STORM_SKY)
  floors: { focus: 4, other: 2, bird: 2 },
  goalGrowth: { moa: 1, bird: 2 },  // the year's goals: this many more than it opens with (a hen lays one egg a year at best)
  goals: 'counts',           // 'counts': the first level's two (a bigger count, a nest settled). 'ways': one for each way of helping (YEAR_CROSSING.yearGoals)
  onTop: false,              // the followers come on top of the focus floor, not toward it
  awayHunt: 1,               // how fast Pouākai get hungry in the quadrants out of view, as a share of the pace in view
  recolonise: true,          // a kind that isn't in a quadrant is sent there, one bird an autumn
  mastTarget: LEVEL_FREEPLAY_KAHURANGI.mastGoal.target,   // the mast-goal year's target, in mauri
  mastTreeWorth: 0,          // what each tree sown in the mast-goal year counts toward the goal, beside the mauri
  goalScore: 0,              // what each goal met adds to the score (a year survived is 100)
  fedClutch: null,           // how much better a bird the player has fed breeds (Kereru._fedByPlayer)
  spread: null,              // favoured plants that seed themselves (mechanics.favouredSpread)
  wellFed: null,             // a hen fed on her favoured plant lays as at a founded nest (mechanics.wellFed)
  awayFood: 1,               // how far a moa's meal goes out of view, against one in view
  mates: 'any',              // 'kin': a settled hen whose only cocks are her kin draws one from next door
  spillToFood: 0,            // young who leave home make for favoured food: this many plants count as one moa's room (0: for the fewest of their kind)
  groveCover: null,          // a grown lancewood stand hides moa: { spot } (a Pouākai sees one in it only within that share of its reach)
  landScore: 0,              // the score counts every moa in the land at the end, this much each, in place of 5 for each in view
  berryPatch: null,          // the Berry Cache is the pātōtara patch: { ring, draw, feedsMoa } (mechanics.berryPatch): kea feed within
                             //   ring of one and come for it from draw away; its grown berries feed any moa feedsMoa× and count toward wellFed
  keaOdds: null,             // a kea raid's odds count the kea too, and enough of them take the nest: { margin, takeover } (mechanics.keaRaid)
  lowlandForest: null,       // stands of forest in the lowland: { from, to, scale, above, lean } (worldGrid.lowlandForest)
  forestSeed: null,          // Forest Seed gives its quadrant forest for its next loop, and draws kākā: { step, cap, draw } (mechanics.forestSeed)
  forestCover: null,         // under the forest a Pouākai sees a moa only within { spot } of its reach (mechanics.forestCover)
  eagleLife: null,           // Pouākai live by their prey, each pair with an eyrie, not counted out as a share of the moa (mauri_eyrie.js)
  returns: null,             // no floor in the year but the year's own kinds; a kind that dies out of a quadrant is quietly back the next year: { to }
  keaDownhill: null,         // winter in a downhill quadrant in view: kea from an uphill flock with more than `above` come to nest: { above, pair }
  scrambleSeeds: null,       // the Rimu Scramble's fallen fruit seeds young trees round each tree shaken: { perTree, radius }
  plantLife: null,           // what seeded itself, and a grown stand, lives some years; a quadrant holds only so much of it:
                             //   { wild: { type: years }, stand, crowdAll, cap } (Simulation._agePlants)
  hardening: null,           // the land hardens as the ice ages, a step every few years: the year's herd made up less,
                             //   Pouākai hungrier and seeing further under the forest: { from, every, steps, floor, hunger, spot }
  tendedPair: null,          // a moa fed on the pātōtara or wharariki you grew breeds more easily: a mate found further off,
                             //   a hen's rest year waived, a nest at once, a cock called from next door:
                             //   { seasons, reach, rest, settle, call, cooldown } (Moa._tended)
  mauriDecay: null,          // each loop of the land, mauri is worth less: { every, passive, rewards } (Game.mauriDecay)
  keepHerd: false,           // the year's own kinds in view are never sent next door, as a mate or a pair (QUADRANTS._keptInView)
  walkGain: 0,               // a walk over the land that gets no nearer by this much, four times twelve seconds, is given
                             //   up, and the moa makes its home where it stands (Moa._keepWalking). 0: as first built
  entryReach: 0,             // moa come in over the edge only where the land leads this far in (YEAR_CROSSING._leadsIn).
                             //   0: as first built (the land's coarse regions only)
  trueGround: null,          // the ice leaves everything on its own piece of land, and each tree stands or dies by whether
                             //   its ground still grows forest: { gap } (QUADRANTS._standForest). null: 70% of the forest, anywhere
  steadyLand: null,          // how much of the land the sea and the ice take goes by the year, not the seed's luck; the seed still
                             //   draws where: { shore, ice } (worldGrid.steady; TerrainGenerator._steady). null: as the noise falls
  highCountry: null,         // the high south-east's own ways: when its upland moa lay, the plant that grows wild round their nests,
                             //   how fast its Pouākai get hungry, and what a Rimu Scramble does for its kākāpō: { quad, lay, stands,
                             //   hunt, boom } (livingQuadrants.high; QUADRANTS.layLate, _openingStands, huntPace, boom)
  tawnyUplands: null,        // the high north-east's, in the same form: { quad, lay }
  climate: null,             // the years' cold, over the first level's: { periodYears, rampCycles, ... } (mechanics.climateDrift)
  niches: null               // what each kind needs to stay, those passing through who stay if they find it, and the next ice
                             //   shown on the land with a tool in hand: { each: { moa, bird }, visit, forecast } (mauri_niches.js)
};

// What the four places are called, in the order of the tour (round from the north-east: north-west,
// south-west, south-east). Said large as each year begins, and wherever the game speaks of one
// (QUADRANTS.placeName).
const ENDLESS_SIM_PLACES = ["The Tawny Uplands", "Kākā Flats", "Rimu Forest", "The High Country"];

// Who lives in each quadrant as the run begins, in the order of the tour. The two zone moa (upland
// in the east, little bush moa in the west) are the years' focus, so their herds are the largest;
// the year's bird is in its quadrant from the start.
const ENDLESS_SIM_CAST = [
  { moa: { upland_moa: 5, little_bush_moa: 3, stout_legged_moa: 3, south_island_giant_moa: 2, heavy_footed_moa: 2 },   // the high north-east
    birds: { kea: 4, kokako: 2, kaka: 2 }, eagles: 2 },
  { moa: { little_bush_moa: 5, stout_legged_moa: 3, south_island_giant_moa: 3, heavy_footed_moa: 2, upland_moa: 2 },   // the north-west, by the sea
    birds: { kaka: 4, kokako: 2, kea: 2 }, eagles: 2 },
  { moa: { little_bush_moa: 5, stout_legged_moa: 3, south_island_giant_moa: 3, heavy_footed_moa: 2, upland_moa: 2 },   // the south-west
    birds: { kakapo: 4, kaka: 3, kokako: 2 }, eagles: 2 },
  { moa: { upland_moa: 5, heavy_footed_moa: 3, stout_legged_moa: 2, south_island_giant_moa: 2, little_bush_moa: 2 },   // the south-east, high and cold
    birds: { kokako: 3, kea: 3, kakapo: 3 }, eagles: 2 }
];

// The rule sets, chosen in the main menu's Endless tab (the choice is kept), or for one visit with
// ?rules=first|tuned|tended|living|emergent|hard|refugia|latesnow in the address. Each is a set of changes to the dial and the cast's moa
// above, made on top of the set it builds on (`from`). ENDLESS_BENCH.md has the runs behind them.
//   first   the mode as first built: the dial and cast above as they stand.
//   tuned   fewer kinds to a quadrant, each with numbers enough to last; the followers a real gain;
//           gentler years out of view; a goal for each tool; birds that breed for being fed.
//   tended  the tuned rules, and what you plant in a place lasts: lancewood and speargrass seed
//           themselves (and are kept when the land is remade), a hen fed on her favoured plant lays
//           more, a meal goes further out of view, young who leave home make for favoured food, and
//           the score counts the moa of the whole land.
//   living  the tended rules on a land with stands of forest in its lowland, which hide moa from the
//           Pouākai; the pātōtara patch is the berry cache too (kea come for it, and feed there), and
//           its berries the best meal for any moa; a kea raid goes by the kea's numbers against the
//           moa's, and enough of them take the nest; and Forest Seed draws kākā in from next door
//           and leaves its quadrant more forest the next time round.
//   emergent  the living rules with Pouākai that live by their prey: each pair has an eyrie on the
//           high ground, goes home to it after a kill (standing a moment where the prey fell first),
//           and breeds there only when fed and with moa enough round it, and old ones die, so their
//           numbers follow the moa's; grown young move to where the hunting is better. No kind but the year's own has a floor in the
//           year: one that dies out of a quadrant is quietly back the next. In winter, kea from a
//           full flock uphill come down to nest in a downhill quadrant's forest; and the Rimu
//           Scramble's fallen fruit seeds young trees.
//   hard    the emergent rules, where what you plant lives some years and then wants planting
//           again (and the land holds only so much of it), and the land hardens as the ice ages:
//           from year 5, a step every four years, four in all: the first makes the year's herd up
//           to a pair, not three, and each makes the Pouākai hungrier and keener-eyed under the
//           forest. The Pouākai hunt as hard out of view as in it. Built from
//           the user's 82-year Emergent run, which played itself for its last 39 years, and their
//           9- and 13-year Hard years runs left to themselves (ENDLESS_BENCH.md, sections 10-14).
//           Since 2026-12-16 also: Forest Seed and the Scramble leave half and 70% of the forest
//           they did; one Pouākai in the first quadrant; moa nest at the newest nest the player
//           founded; and in spring the pairs that mate stay, the rest setting off as their eggs hatch.
//   refugia  the hard rules, where what lives in a place depends on the place (a trial, from
//           2026-12-23; mauri_niches.js). When the ice moves, each tree, sown or wild, stands or dies by
//           whether its own ground still grows forest; Forest Seed takes only on such ground, and
//           spreads as far as the kākā and kōkako there can carry it; the ground the next ice will
//           leave is shown while placing; and animals passing through from next door stay if they
//           find what their kind needs, which is what the player plants for them. Since 2026-12-31
//           also: the sea and the ice take a share of the land set by the year, the seed drawing only
//           where; the cold climbs from year to year; and the plants of its own kind hide a moa from
//           the Pouākai, in view or out of it.
//   latesnow  the refugia rules, with The High Country eased (2027-01-01). The snow lies late there,
//           so its upland moa lay from later in summer into autumn, in time for a nest the player
//           founds on arriving, and those who come in with the view go straight to the herd.
//           Speargrass grows wild where the herd grazes from the start, and Pouākai there hunt less
//           often. And a Rimu Scramble there makes each kākāpō hen it feeds ready to lay, and to
//           hear a cock from across the land. In The Tawny Uplands the upland moa lay as late, and
//           nothing else is changed. (ENDLESS_BENCH.md section 17.)
const ENDLESS_SIM_RULES = {
  first: { name: 'First build', tag: 'First', short: 'As the mode was first built' },
  tuned: { name: 'Tuned', short: 'Fewer kinds, a goal for each tool' },
  tended: { name: 'Tended', from: 'tuned', short: 'What you plant spreads and feeds' },
  living: { name: 'Living land', tag: 'Living', from: 'tended', short: 'Forest stands, kea berries, lasting seed' },
  emergent: { name: 'Emergent', from: 'living', short: 'Pouākai live by their prey, from eyries' },
  hard: { name: 'Hard years', tag: 'Hard', from: 'emergent', short: 'Plants age; the land hardens with the ice' },
  refugia: { name: 'Refugia', from: 'hard', short: 'Trees and visitors stay where they fit' },
  latesnow: { name: 'Late Snow', from: 'refugia', short: 'Easier years in the high quarters' }
};
ENDLESS_SIM_RULES.tuned.dial = {
  eagleHungerRate: 0.0095, awayHunt: 0.5,
  hungerRateMult: 0.6, winterFood: 1.75,
  onTop: true, recolonise: false, goalScore: 40,
  goals: 'ways', mastTarget: 500, mastTreeWorth: 3,
  fedClutch: {
    kea:    { turns: 1, unfed: 0.6 },                // a Berry Cache this season or last (they lay in winter)
    kaka:   { trees: 5, within: 130, unfed: 0.6 },   // trees the player has sown, this visit or an earlier one
    kokako: { trees: 5, within: 130, unfed: 0.7 },
    kakapo: { turns: 1, unfed: 0.5 }                 // a Rimu Scramble in the mast summer
  }
};
ENDLESS_SIM_RULES.tuned.moa = [
  { upland_moa: 6, heavy_footed_moa: 4, little_bush_moa: 4 },
  { little_bush_moa: 6, south_island_giant_moa: 4, stout_legged_moa: 4, upland_moa: 2 },
  { little_bush_moa: 6, stout_legged_moa: 4, south_island_giant_moa: 4, upland_moa: 2 },
  { upland_moa: 6, heavy_footed_moa: 5, stout_legged_moa: 3, little_bush_moa: 2 }
];
ENDLESS_SIM_RULES.tended.dial = {
  // A grown lancewood (a stand after its first year) seeds young ones round it each autumn: the bush
  // moa's favoured browse. One left unbrowsed three years grows up and seeds too. A speargrass patch
  // that wears out leaves its plants wild, and they seed more each spring.
  spread: {
    lancewood:  { kind: 'little_bush_moa', season: 'autumn', from: 'grown', radius: 60, crowd: 5, chance: 0.5, growUp: 3 },
    speargrass: { kind: 'upland_moa', season: 'spring', from: 'any', radius: 45, crowd: 6, chance: 0.35, keep: true }
  },
  wellFed: { fed: 100, secondEgg: 0.6, restYears: 1 },
  awayFood: 1.4,
  // Young who leave home make for their favoured food, three plants of it counting as room for one
  // (ENDLESS_BENCH.md, tend2: the part that makes a tended quadrant come back fuller).
  spillToFood: 3,
  // A run is worth the moa of all four quadrants at its end, not only the one in view.
  landScore: 5
};
ENDLESS_SIM_RULES.living.dial = {
  // Kea feed within 90 of a pātōtara patch and come for it from 300 away, and a hen there may lay (they
  // nest in winter); the berries, grown, are a rich meal for any moa (1.3 times) and count as her own
  // favoured food toward a second egg.
  berryPatch: { ring: 90, draw: 300, feedsMoa: 1.3, nest: true },
  // A raid's odds: even (48%) when the kea at the nest match its moa, 12 points better for each kea
  // more (so four on two, with a mana, is 80%). Two or more over the moa take the nest: through the
  // next season no moa lays there, and kea feed round it as at a patch.
  keaOdds: { margin: { even: 0.48, step: 0.12 }, takeover: { margin: 2, seasons: 2, ring: 90 } },
  // Lowland ground (glacial flats and frost shrubland) with stands of forest through it, more of them
  // toward the forest band: room for lancewood to join them for the bush moa.
  lowlandForest: { from: 0.15, to: 0.33, scale: 0.012, above: 0.55, lean: 0.12 },
  // Each Forest Seed: the band reaches 0.012 further in its quadrant from the next loop (0.05 at
  // most), and up to two kākā a year come for it.
  forestSeed: { step: 0.012, cap: 0.05, draw: { kind: 'kaka', perYear: 2 } },
  // Under the forest a Pouākai sees a moa only within half its reach (ENDLESS_BENCH.md, living2:
  // fewer of the year's moa caught, more of the bird and mast goals met).
  forestCover: { spot: 0.5 }
};

ENDLESS_SIM_RULES.emergent.dial = {
  // Pouākai (mauri_eyrie.js): an eyrie on the highest ground within 220 of where a pair hunts, 90
  // from any other; two seconds standing where the prey fell; a moa feeds it 25 more than its
  // hunger shows (without that, each killed more than the old Pouākai, which held off above their
  // share: ENDLESS_BENCH.md, \`emergent2\`); home to roost until it is 60% of the way to a hunt;
  // grown at two, old at about eight; a hen lays one egg in spring at the eyrie,
  // with her mate there, once she has made two kills since she last laid and where there are six
  // moa within 300 of the eyrie for each grown Pouākai nesting near; a quadrant with eight moa and
  // no Pouākai is found by one.
  eagleLife: {
    eyrie: { radius: 220, apart: 90 }, perchSec: 2, meal: 25, roost: 0.6, matureYears: 2, lifeYears: 8,
    breed: { lay: 'spring', from: 0.1, to: 0.7, fed: 2, prey: 6, range: 300, clutch: 1, wait: 25 },
    colonise: { moa: 8 }
  },
  // No floor in the year for kinds that aren't the year's own; one that dies out of a quadrant is
  // back the next year, a hen and a cock, without a word.
  returns: { to: 2 },
  // Kea come down to nest: a pair from an uphill flock of more than four.
  keaDownhill: { above: 4, pair: 2 },
  // Two young trees round each rimu the Scramble shakes.
  scrambleSeeds: { perTree: 2, radius: 55 }
};

ENDLESS_SIM_RULES.hard.dial = {
  // Lancewood that seeded itself lives about eight years (each plant six to ten), wild speargrass
  // about five; a lancewood stand falls ten years after it grew up. A seedling needs room among the
  // grown ones too, and a quadrant holds no more than 50 of a type that seeded itself.
  plantLife: { wild: { lancewood: 8, speargrass: 5 }, stand: 10, crowdAll: true, cap: 50 },
  // Round 3 (2026-12-16, from the user's runs left to themselves, which lasted 9 and 13 years): a
  // land nobody tends should be over by year 8, and one well kept should last 16 years and more.
  // Left alone, each quadrant's herd held at four to six: made up to four each year, and spared out
  // of view, where the Pouākai hunted at half pace (Tuned's). Now the year's own kinds are made up
  // to three, the Pouākai hunt as hard out of view as in it, and they get hungry three quarters
  // faster again (0.0165, from Tuned's 0.0095). Storms still turn the hunts in view away. Left
  // alone, three runs in four now end by year 8, the longest in year 11; stand-ins who tend reach
  // year 24 (benches hard6none, hard6: ENDLESS_BENCH.md section 14).
  floors: { focus: 3, other: 2, bird: 2 },
  awayHunt: 1,
  eagleHungerRate: 0.0165,
  // Three faults that ended runs, played or not: the herd in view could be sent next door, a hen or
  // a cock to be a lonely moa's mate, and the run ended as the last of it walked off the land (seed
  // 77); a pair made up as the year opened walked for a glade beyond a ridge, never gave the walk
  // up, and starved against the ridge all year (seed 62); and that pair could be brought in where
  // the land leads nowhere, a pocket walled off by a thin ridge (seed 62) or a sliver by a corner
  // (seed 67). With a floor of two, the year's herd is often just that pair. Here the herd in view
  // stays, a walk ten units no nearer in twelve seconds, four times running, is given up, and moa
  // come in only where the land leads 120 units in. (The other rule sets keep the faults, as built:
  // in First build the first one alone, fixed, kept a land left to itself a year longer.)
  keepHerd: true,
  walkGain: 10,
  entryReach: 120,
  // From year 5, a step every four years (5, 9, 13, 17): the year's own kinds open with one fewer
  // made up each step, down to a pair (so three, then two from year 5), and Pouākai grow 15%
  // hungrier and see 0.1 further into the forest's cover (half their reach at first, nine tenths by
  // year 17). From the second step (year 9) no upland or little bush moa comes from nowhere: one
  // gone from a quadrant, or a lonely one's mate, comes only from a neighbour with some to spare.
  // (The other kinds still come back from beyond: with them gone too, the Pouākai starved, and the
  // land got easier. Section 11. Rounds 1 and 2 began at year 9.)
  hardening: { from: 5, every: 4, steps: 4, floor: { less: 1, min: 2 }, hunger: 0.15, spot: 0.1,
               nextDoor: 2, nextKinds: ['upland_moa', 'little_bush_moa'] },
  // A moa fed on the pātōtara or wharariki you grew, this season or last, looks for a mate half as
  // far again; a hen lays this year even in a year she would rest, settles a nest at once if she has
  // none, calls a cock from next door if the only ones here are her kin (in her laying season or the
  // one before, once a year), and the wait after mating is halved. So a pair can breed, if you feed them.
  tendedPair: { seasons: 1, reach: 1.5, rest: true, settle: true, call: true, cooldown: 0.5 },
  // Each loop of the land (years 5, 9, 13, ...) the mauri earned each second is 0.8 times what it was.
  // Rewards stay whole: cutting them too changed nothing measurable (bench mauri1, ENDLESS_BENCH.md section 12).
  mauriDecay: { every: 4, passive: 0.8 }
};
// A quadrant with five moa and no Pouākai is found by one (Emergent: eight). A land left to thin
// lost its Pouākai, never had eight again, and its last pairs then lived on with nothing to hunt them.
ENDLESS_SIM_RULES.hard.dial.eagleLife = Object.assign({}, ENDLESS_SIM_RULES.emergent.dial.eagleLife, { colonise: { moa: 5 } });
// A pātōtara patch draws kea from the moment it is set down, as the Berry Cache did, not only once
// sprouted (Kea._lureRange), so the kea's tips read as the first level's (2026-12-16; not benched).
ENDLESS_SIM_RULES.hard.dial.berryPatch = Object.assign({}, ENDLESS_SIM_RULES.living.dial.berryPatch, { placed: true });
// What the player's forest leaves for later, cut back (2026-12-16, the user): each Forest Seed widens
// its quadrant's forest band half as much (0.006 a seed, 0.025 at most, against 0.012 and 0.05), and
// the Rimu Scramble seeds 30% fewer young trees round each rimu shaken (1.4 a tree, on average).
ENDLESS_SIM_RULES.hard.dial.forestSeed = Object.assign({}, ENDLESS_SIM_RULES.living.dial.forestSeed, { step: 0.006, cap: 0.025 });
ENDLESS_SIM_RULES.hard.dial.scrambleSeeds = Object.assign({}, ENDLESS_SIM_RULES.emergent.dial.scrambleSeeds, { perTree: 1.4 });
// The first quadrant opens with one Pouākai, not two (2026-12-16, the user). (By quadrant, in the
// order of the tour; a gap keeps the cast's own.)
ENDLESS_SIM_RULES.hard.eagles = [1];
// A moa's nest is the newest the player founded for its kind, if it is within 300 and has room:
// a hen moves there from the one she has (once her egg has hatched), and cocks and the nestless go
// home to it in spring (2026-12-16, the user).
ENDLESS_SIM_RULES.hard.dial.newestNest = 300;
// Spring: mating first, then the muster. The herd in view (this year's moa and next year's) may court
// from spring's first day; a pair that mates this spring stays behind with its young; and the moa
// who go on with you set off as the eggs of the pairs that had mated by the middle of spring hatch,
// at 0.7 of the way through spring at the latest. So the moa the player gave a reason to breed are
// the ones that stay (2026-12-16, the user). Upland moa lay in summer and are not held back by it.
ENDLESS_SIM_RULES.hard.dial.breedersStay = { latest: 0.7 };

// Refugia (2026-12-23, the user): causes in place of rules of thumb. Hard years, but for these:
ENDLESS_SIM_RULES.refugia.dial = {
  // Where a grove is planted matters. Until now 70% of the forest beyond the wild growth came back
  // after the ice, at random spots. Now each tree stands or dies on its own ground.
  trueGround: { gap: 50 },
  // Birds carry the seed: a Forest Seed spreads as far as it ever did where six kākā and kōkako live (the
  // flighted birds that eat the forest's fruit; kea carry no seed, and kākāpō don't fly), and less with
  // fewer. The kākā that comes for it is one a neighbour can spare, or none. And a seed takes only on
  // ground that grows forest, or will after the next ice: sown anywhere, as till now, some two trees in
  // three stood wilted from the start and fed nothing.
  forestSeed: { ownGround: true, step: 0.006, cap: 0.025, draw: { kind: 'kaka', perYear: 2, beyond: false },
                birds: { kinds: ['kaka', 'kokako'], full: 6, least: 0.25 } },
  // The land gets harder by the year, not by the luck of the seed (2026-12-31, the user). As the noise
  // fell, scree and ice took from 3 to 48% of the north-east as a run opened and 34 to 91% by year 13
  // (the middle eight seeds in ten: tools/landspread.js), so an easy seed's thirteenth year was gentler
  // than a hard seed's first; and the sea took 20 to 49% of the north-west. Now both start from a share
  // set by the year (ice from 18% of a high quarter to 50%, by even steps; the bare shore 22% of a low one)
  // and the seed moves them a few points either way, and draws where they lie.
  steadyLand: { shore: { share: 22, keep: 0.4, give: 4 }, ice: { from: 18, to: 50, keep: 0.35, give: 5 } },
  // The cold climbs from year to year. The first level's swings on a three-year beat (0.85, 0.19, 0.95 in
  // years 9, 10 and 11), across a tour of four: here it swings a little, on the tour's own beat, so
  // each visit to a quadrant is colder than the last until the ice is full.
  climate: { periodYears: 4, rampCycles: 12, coldCap: 0.75, baselineFrac: 0.85, starkness: 0 },
  // So many plants to itself, within its reach, keep an animal (`each`: about what the wild land gives
  // them). One from next door passes through each spring, summer and autumn, and one comes to see what
  // is planted for its kind. A newcomer has no range of its own yet and wants `newcomer` times as much,
  // for `settle` seconds on end; a season and a quarter to find that, or it goes home. (At 2, half of them
  // settled where nothing had been planted; at 2.5 three in ten do, half with one patch by them, two in three with two.)
  // Its own kind's plants hide a moa too (`cover`: from 3 of them near it, fully at 8, which is two
  // patches, as a nest takes; a Pouākai then sees it only within a quarter of its reach). Without this
  // the hunting undid a niche: out of view the Pouākai take one to three of a quarter's own moa a year,
  // hunger one in ten years, and a herd left at five or six was three when its quarter came round again,
  // planted for or not (ENDLESS_BENCH.md section 16).
  // A forest bird's flock is as big as the forest feeds: one to every 12 grown trees (a quadrant has some 10
  // to 115 before planting, 68 on average: near the flat five there was), and never fewer than two kept.
  niches: { each: { moa: 5, bird: 5 }, forecast: true, flock: { trees: 12, least: 2 },
            cover: { from: 3, full: 8, spot: 0.25 },
            visit: { seasons: 1.25, newcomer: 2.5, settle: 20, keep: 2, passing: ['spring', 'summer', 'autumn'],
                     draw: { speargrass: 'upland_moa', lancewood: 'little_bush_moa', patotara: 'kea' } } }
};

// Late Snow (2027-01-01, the user: ease The High Country). Its years met about 40% of their goals, from 80
// to 90% the year before. Upland moa lay in the first fifth of summer, as the view arrives: the hens had
// mostly laid at their old nests before the player could found one, so the chick asked for came in 0 to
// 31% of its years. Its herd, three years alone before the player first sees it, had fallen from six to three,
// most of them caught by its two Pouākai. And a Rimu Scramble in its mast summer often came to nothing: a
// kākāpō hen might still be resting from a clutch, or stand too far from a cock, and they walk too slowly to
// meet. (quad: the last of the tour. Everything else is as in Refugia.)
// The Tawny Uplands (years 1, 5, 9; the same day, the user: ease them too, by the later laying alone). A nest
// had to be founded within some ten seconds of the year's start for a hen to lay there; now within thirty.
ENDLESS_SIM_RULES.latesnow.dial = {
  highCountry: { quad: 3, lay: { kinds: ['upland_moa'], from: 0.6, into: 0.6, near: 300 },
                 stands: { kind: 'upland_moa', type: 'speargrass', plants: 24, within: 110 }, hunt: 0.6,
                 boom: { hear: 600, to: 1 } },
  tawnyUplands: { quad: 0, lay: { kinds: ['upland_moa'], from: 0.6, into: 0.6, near: 300 } }
};

// Which rule set is in force, and putting one in force: the dial and the cast as written above,
// then each set it builds on, then its own; then the level is built again from them. (The level's
// splash shows the sets and calls choose. tools/ecobench.js passes its own changes as `tweak`.)
const ENDLESS_SIM = {
  KEY: 'mauri_endlessSimRules',
  // Whether the player has the choice. On the menu's Endless tab each rule set has a row
  // (Game._renderVersionRows); choosing one turns this on, and the splash shows the sets too. The
  // journey's last tile turns it off (CAMPAIGN.useTileRules): it plays Hard years, with no choice and
  // no name shown. ?rules= in the address picks one as well, for testing.
  picker: false,
  DEFAULT: 'hard',
  rules: 'hard',
  _as: null,   // the dial and cast as written
  list() { return Object.keys(ENDLESS_SIM_RULES).map(key => Object.assign({ key }, ENDLESS_SIM_RULES[key])); },
  chosen() {
    let k = null;
    try { k = new URLSearchParams(window.location.search).get('rules'); } catch (e) { /* no address */ }
    return ENDLESS_SIM_RULES[k] ? k : this.DEFAULT;
  },
  // The one the player chose last, if any (the Endless tab marks its row).
  kept() {
    let k = null;
    try { k = localStorage.getItem(this.KEY); } catch (e) { /* no storage */ }
    return ENDLESS_SIM_RULES[k] ? k : null;
  },
  use(key, tweak = null) {
    const copy = (o) => JSON.parse(JSON.stringify(o));
    if (!this._as) this._as = { dial: copy(ENDLESS_SIM_DIAL), cast: copy(ENDLESS_SIM_CAST) };
    if (!ENDLESS_SIM_RULES[key]) key = this.DEFAULT;
    for (const k of Object.keys(ENDLESS_SIM_DIAL)) delete ENDLESS_SIM_DIAL[k];
    Object.assign(ENDLESS_SIM_DIAL, copy(this._as.dial));
    ENDLESS_SIM_CAST.length = 0;
    ENDLESS_SIM_CAST.push(...copy(this._as.cast));
    const chain = [];
    for (let k = key; k; k = ENDLESS_SIM_RULES[k].from) chain.unshift(ENDLESS_SIM_RULES[k]);
    for (const R of chain) {
      if (R.dial) Object.assign(ENDLESS_SIM_DIAL, copy(R.dial));
      if (R.moa) R.moa.forEach((moa, i) => { ENDLESS_SIM_CAST[i].moa = copy(moa); });
      if (R.eagles) R.eagles.forEach((n, i) => { if (n != null && ENDLESS_SIM_CAST[i]) ENDLESS_SIM_CAST[i].eagles = n; });
    }
    if (tweak) tweak(ENDLESS_SIM_DIAL, ENDLESS_SIM_CAST);
    for (const k of Object.keys(LEVEL_ENDLESS_SIMULATION)) delete LEVEL_ENDLESS_SIMULATION[k];
    Object.assign(LEVEL_ENDLESS_SIMULATION, buildEndlessSim(), { rules: key, ruleSets: this });
    this.rules = key;
  },
  // The player's choice on the splash: in force at once, and kept for next time.
  choose(key) {
    this.use(key);
    try { localStorage.setItem(this.KEY, key); } catch (e) { /* no storage */ }
  }
};

function buildEndlessSim() {
  const D = ENDLESS_SIM_DIAL, OLD = LEVEL_FREEPLAY_KAHURANGI, OM = OLD.mechanics;
  const MOA = OLD.species.moa;

  return {
    id: 'endless_simulation',
    name: 'Endless Simulation',
    unlockCondition: null,
    endless: true,
    stretchWin: true,                   // the kōkako stretch goal met wins the run: "Forest thriving!" (Game._winForestThriving)
    section: 'journey',                 // (on the menu only as the journey's tile 7, not under Classic)
    userCamera: true,                   // zoom, drag to pan; in the Follow mode, tap an animal to see who it is and follow it
    startSeason: OLD.startSeason,

    // The first level's land, tour, biomes and cast.
    terrain: OLD.terrain,
    worldGrid: D.lowlandForest || D.steadyLand
      ? Object.assign({}, OLD.worldGrid, D.lowlandForest ? { lowlandForest: D.lowlandForest } : {}, D.steadyLand ? { steady: D.steadyLand } : {}) : OLD.worldGrid,
    biomes: OLD.biomes,
    species: OLD.species,
    startingSpecies: OLD.startingSpecies,
    initialSpeciesDistribution: ENDLESS_SIM_CAST[0].moa,
    initialEntityCounts: Object.assign({ moa: 15, eagle: ENDLESS_SIM_CAST[0].eagles }, ENDLESS_SIM_CAST[0].birds),
    moaZones: OLD.moaZones,

    economy: Object.assign({}, OLD.economy, { startingMauri: D.startingMauri, eggIncubationTime: D.incubation }),

    // ---- The tools: the story levels' ------------------------------------------------------
    // (Where they seed themselves, the tool says so: ENDLESS_SIM_RULES.tended.)
    availablePlaceables: {
      speargrass: Object.assign({ cost: 25 }, D.spread && D.spread.speargrass ? { description: "Spiny herb the upland moa favour. It stays when the patch wears out, and seeds more each spring." } : {}),
      lancewood:  Object.assign({ cost: 25, plantSpawnCount: 6, radius: 46 }, D.spread && D.spread.lancewood ? { description: "Browse the bush moa favour. Grown after a year, it seeds young lancewood round it, even while you're away." } : {}),
      patotara:   Object.assign({ cost: 25 }, D.berryPatch ? { name: "Pātōtara Patch",
                    description: D.berryPatch.feedsMoa
                      ? "Sprouted, the richest berries any moa eats. Kea come for them from far off, feed there, and nest there in winter: set one where no moa nest to grow the flock, or by a rival herd's nest. Two more kea than moa there can take the nest."
                      : "Berries for the moa once you sprout them. Kea come for them from far off and feed there, and raid the nests near it: set one by a rival herd's, away from your own." } : {}),
      wharariki:  { cost: 25 },
      // (In the Mauri dial's colours: the trees they grow count toward the mast. toolColorKey.)
      forestBoost: Object.assign({ cost: 35, colorway: 'mauri' }, D.forestSeed ? {
                    description: D.forestSeed.birds
                      ? "Sprouts trees, spread by the kākā and kōkako here: six of them for a full grove. A kākā comes from next door to see, if one can be spared."
                      : "Sprouts trees for kākā, and draws one in from next door. The forest here will have spread by the next time you come back." } : {}),
      rimuScramble: Object.assign({ cost: 40, colorway: 'mauri' }, D.scrambleSeeds ? {
                    description: "Shakes the rimu for fruit, and the fallen seed grows young trees round them." } : {}),
      ...(D.berryPatch ? {} : { keaLure: { cost: 30, description: "Berries draw kea to the nearest nest: set a cache by a rival herd's, away from your own." } }),
      // (Not on the toolbar: the sky keeps one up, and the player calls one more a year and moves
      // them in the Storms mode: mechanics.skyStorms. Defined here so a storm finds its def.)
      Storm: Object.assign({}, CHAPTERS_KIT.STORM, { duration: D.stormSec * 60,
               description: "Cloud cover. The Pouākai can't see a moa under it, and walking moa lean toward it." })
    },
    paletteOrder: [
      ['speargrass', 'lancewood'],
      ['patotara', 'wharariki'],
      D.berryPatch ? ['forestBoost', 'rimuScramble'] : ['keaLure', 'forestBoost', 'rimuScramble']
    ],
    // What each season adds to the year's own tools (Game._withSeasonTools).
    seasonPlaceables: {
      summer: { patotara: {} },
      autumn: { patotara: {}, wharariki: {} },
      winter: { wharariki: {} },
      spring: { patotara: {} }
    },

    // ---- The years: the first level's four-year loop, with the story tools ------------------
    mastGoal: Object.assign({}, OLD.mastGoal, { target: D.mastTarget, treeWorth: D.mastTreeWorth }),
    freeplayTargets: OLD.freeplayTargets,     // (read only where the level sets no goal of its own: goalGrowth)
    freeplayNestingGoal: 1,
    freeplaySchedule: {
      loopYears: 4,
      moaFromLoop: 0,
      years: [
        { // pos 0: The Tawny Uplands, the high north-east. Upland moa and kea.
          focus: ['kea'], nestingGoal: true,
          note: D.berryPatch && D.keaOdds
            ? "Year of the Kea. Pātōtara berries draw kea to nest."
            : D.berryPatch
            ? "Year of the Kea. Kea raid moa eggs; pātōtara draws them."
            : "Year of the Kea. Kea raid moa eggs; berries draw them.",
          availablePlaceables: D.berryPatch ? { patotara: {} } : { keaLure: {} }
        },
        { // pos 1: Kākā Flats, the north-west, by the sea. Bush moa and kākā; the mast goal.
          focus: ['kaka'], nestingGoal: true, mastGoalYear: true,
          note: "Year of the Kākā. Spread the forest to feed them."
            + (D.mastTreeWorth ? " Every tree you sow counts toward it." : ""),
          availablePlaceables: { forestBoost: {} }
        },
        { // pos 2: Rimu Forest, the south-west.
          branch: {
            reached: {
              focus: ['kakapo'], mast: true, nestingGoal: true,
              note: "The mast came early: the kākāpō breed.",
              availablePlaceables: { rimuScramble: {} }
            },
            missed: {
              focus: [], nestingGoal: true,
              note: "No mast this year.",
              availablePlaceables: { forestBoost: {} }
            }
          }
        },
        { // pos 3: The High Country, the south-east, high and cold.
          branch: {
            reached: {
              focus: ['kokako'], nestingGoal: true, kokakoStretch: true,
              availablePlaceables: { forestBoost: {} }
            },
            missed: {
              focus: ['kakapo'], mast: true, nestingGoal: true,
              note: "The mast falls late: the kākāpō breed.",
              availablePlaceables: { rimuScramble: {} }
            }
          }
        }
      ]
    },

    mechanics: Object.assign({}, OM, {
      // ---- Four quadrants that live on (mauri_quadrants.js) ---------------------------------
      livingQuadrants: {
        cast: ENDLESS_SIM_CAST, names: ENDLESS_SIM_PLACES,
        followers: Object.assign({}, QUADRANTS.DEFAULTS.followers, D.followers, { breedersStay: D.breedersStay }),
        spill: Object.assign({}, QUADRANTS.DEFAULTS.spill, { above: D.crowded, focusAbove: D.herdFull, toFood: D.spillToFood }),
        nests: Object.assign({}, QUADRANTS.DEFAULTS.nests, { settleYears: D.settleYears, newest: D.newestNest }),
        onTop: D.onTop, huntPace: D.awayHunt, recolonise: D.recolonise, awayFood: D.awayFood, mates: D.mates,
        returns: D.returns, keaDownhill: D.keaDownhill, hardening: D.hardening, keepHerd: D.keepHerd, trueGround: D.trueGround,
        high: D.highCountry || D.tawnyUplands ? [D.tawnyUplands, D.highCountry].filter(Boolean) : null
      },
      climateDrift: D.climate ? Object.assign({}, OM.climateDrift, D.climate) : OM.climateDrift,   // (Refugia: a steady climb)
      niches: D.niches,                    // (Refugia: what each kind needs to stay. mauri_niches.js)
      // ---- The walk in over the edge, and the year's goals (mauri_crossing.js) ----------------
      yearCrossing: {
        floors: D.floors, goalGrowth: D.goalGrowth, goals: D.goals, walkGain: D.walkGain, entryReach: D.entryReach,
        walk: [120, 220], arriveHunger: 40, storm: { radius: 64, sec: 45 }, eagleHunger: 8,
        // (What a flock or herd can reach: no goal asks for more.)
        goalCap: { upland_moa: D.herdFull, little_bush_moa: D.herdFull, kea: 7, kaka: 9, kakapo: 10, kokako: 8 }   // (birdMaxPopulation, below)
      },

      // ---- Storms as cloud cover, for every moa ---------------------------------------------
      stormAttract: { species: MOA, strength: 2.0, reach: 110 },
      stormMoveExtend: 0.5,                // moving a storm gives it half again the time it had left
      // The storm is not a tool: the sky keeps one up over the quadrant in view, on high ground in
      // from the edges, and the player calls one more a year (mauri_skies.js). Storms are called
      // and moved in the Storms mode, and animals are picked out and followed only in the Follow mode: two
      // buttons at the bottom left of the land (Game.stormMode, Game.followMode).
      skyStorms: { natural: [45, 75], radius: 64, margin: 0.1, perYear: 1 },
      followMode: true,
      coverBreaksLock: true, coverCalmsMoa: true, lureUnderStorm: true, placeableQueryRadius: 100,
      coverSendsEagleAway: { after: 2, sec: 45 },
      stormFlushMult: 1.0, flyerEdgeMargin: 14,

      // ---- The breeding year ----------------------------------------------------------------
      seasonalBirdBreeding: 'calendar', moaCalendar: true,
      mateCallRadius: 180,                 // a moa ready to breed is heard this far off
      familyLinks: true, noKinPairing: true,
      juvenileFollow: { within: 50, untilYears: 2, pull: 0.6 },
      // The calendar paces breeding, so the first level's crowding brake (on all moa at once) is off.
      breedingSoftCap: undefined,
      maxPerSpecies: 16,
      birdMaxPopulation: { kea: 7, kaka: 9, kakapo: 10, kokako: 8 },
      fedClutch: D.fedClutch,
      favouredSpread: D.spread, wellFed: D.wellFed, groveCover: D.groveCover,
      berryPatch: D.berryPatch, forestSeed: D.forestSeed, forestCover: D.forestCover,

      // ---- Food ---------------------------------------------------------------------------
      sproutPatotara: true, sproutWharariki: true, placedPlantsSeasonal: true,
      evergreenPlants: MODULE_STORMS.mechanics.evergreenPlants,
      hungerRateMult: D.hungerRateMult, juvenileHungerMult: D.chickHunger,
      winterEdibilityMult: D.winterFood,
      crowdingSign: true,                  // a mark over a moa whose forest meal was cut short by the crowd
      lancewoodGrove: { ferns: 5, fernGrowth: 0.25, nest: false },   // (nests: the focus moa's only, by the year's rule)

      // ---- Kea raid by themselves; the player leans on the odds ----------------------------
      keaTapEgg: false,
      keaBerryLureRadius: (D.berryPatch && D.berryPatch.draw) || 400, keaRaidsEggs: 'odds', keaRaidRadius: 95, keaRaidNutrition: 40, keaRaidCooldownSec: 10,
      // (oneAtATime: one raid counting down in a quadrant at a time, and 2 seconds after it ends
      // before the next: kea round a nest under raid join it, the rest wait. keaRaidOneAtATime.)
      keaRaid: Object.assign({ baseSuccess: 0.9, moaPenalty: 0.2, minSuccess: 0.05, moaRadius: 95, oneAtATime: 2 }, D.keaOdds || {}),

      // ---- The Pouākai: counted as on the first level, readable as in the stories -----------
      eagleTargetRatio: D.eagleRatio, eagleTargetRatioPerLoop: D.eagleRatioPerLoop, eagleHungerRate: D.eagleHungerRate,
      eagleTelegraph: { graceSec: D.graceSec, warnBelow: 10 },
      eagleSurplusPreference: true, eagleScarcePreyPenalty: 3,
      // A Pouākai doesn't go after a bird it would be refused at the strike (one held at its floor):
      // it did, and was refused, and locked on again at once, back and forth. (Every rule set.)
      eagleSparesFloor: true,
      eagleLife: D.eagleLife,              // (Emergent: Pouākai live by their prey, from eyries. mauri_eyrie.js)
      scrambleSeeds: D.scrambleSeeds,
      plantLife: D.plantLife,              // (Hard years: what seeded itself, and grown stands, have lives. Simulation._agePlants)
      tendedPair: D.tendedPair,            // (Hard years: a pair the player feeds can breed. Moa._tended)
      mauriDecay: D.mauriDecay,            // (Hard years: mauri is worth less each loop. Game.mauriDecay)
      huntCamera: { focusOnly: true },     // a zoomed-in view eases to a hunt on a focus moa, and back

      nestingSites: Object.assign({}, OM.nestingSites, {
        layBoost: 0.5, eggSpeedBonus: 1.5,
        minGap: 72,                        // (every kind has nests of its own here: they can be closer together)
        // What a nest you found is worth: a hen who lays there lays every year, often two eggs.
        founded: { secondEgg: 0.6, restYears: 1 }
      }),
      nestFoundingSign: true
    }),

    goals: [],
    // (landScore: every moa of the four quadrants counts, not only those in view.)
    scoreFormula: (ctx) => (D.landScore && QUADRANTS.list
      ? Math.round((ctx.cyclesSurvived || 0) * 100 + QUADRANTS.landMoa() * D.landScore)
      : OLD.scoreFormula(ctx)) + D.goalScore * (ctx.goalsCompleted || 0),

    // The splash is Free Play's (its plants, forest birds and words), without its NZGDC line,
    // and with a row of the moa and the Pouākai above the forest birds. Its words sit in the
    // launch panel's left column, where a button swaps them for the high scores (descInScores).
    menu: Object.assign({}, OLD.menu, {
      title: "Endless Simulation",
      areaLabel: '',
      featuredRows: [
        [
          { key: 'upland_moa',      displayName: 'Upland Moa',      localName: 'Megalapteryx didinus', spriteKey: 'upland_walk_01' },
          { key: 'little_bush_moa', displayName: 'Little Bush Moa', localName: 'Anomalopteryx didiformis', spriteKey: 'LB_moa_walk_01' },
          { key: 'haasts_eagle',    displayName: 'Pouākai',         localName: 'Hieraaetus moorei', spriteKey: 'pouakai' }
        ],
        OLD.menu.featuredSpecies
      ],
      descInScores: true
    }),

    tutorial: { guideSprite: 'mantis_talk', tips: null }   // levels/tutorial_endless_simulation.js
  };
}

const LEVEL_ENDLESS_SIMULATION = buildEndlessSim();
ENDLESS_SIM.use(ENDLESS_SIM.chosen());
LEVEL_REGISTRY.register(LEVEL_ENDLESS_SIMULATION);
