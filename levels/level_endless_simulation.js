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
//      (mechanics.stormAttract). A storm can be picked up and moved.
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
// Pouākai are still counted out the first level's way (a share of the quadrant's moa). Emergent
// ones later.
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
  herdFull: 12,              // above this many of the focus moa, grown young leave in spring
  crowded: 7,                // ...and above this many of any other kind
  settleYears: 2,            // how long a grown hen waits for a nest before she makes her own
  stormSec: 20,              // how long a storm the player calls lasts
  floors: { focus: 4, other: 2, bird: 2 },
  goalGrowth: { moa: 1, bird: 2 }   // the year's goals: this many more than it opens with (a hen lays one egg a year at best)
};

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

const LEVEL_ENDLESS_SIMULATION = (() => {
  const D = ENDLESS_SIM_DIAL, OLD = LEVEL_FREEPLAY_KAHURANGI, OM = OLD.mechanics;
  const MOA = OLD.species.moa;

  return {
    id: 'endless_simulation',
    name: 'Endless Simulation',
    unlockCondition: null,
    endless: true,
    section: 'classic',                 // (on the menu beside the level it is compared with)
    userCamera: true,                   // zoom, drag to pan, tap an animal to see who it is and follow it
    startSeason: OLD.startSeason,

    // The first level's land, tour, biomes and cast.
    terrain: OLD.terrain,
    worldGrid: OLD.worldGrid,
    biomes: OLD.biomes,
    species: OLD.species,
    startingSpecies: OLD.startingSpecies,
    initialSpeciesDistribution: ENDLESS_SIM_CAST[0].moa,
    initialEntityCounts: Object.assign({ moa: 15, eagle: ENDLESS_SIM_CAST[0].eagles }, ENDLESS_SIM_CAST[0].birds),
    moaZones: OLD.moaZones,

    economy: Object.assign({}, OLD.economy, { startingMauri: D.startingMauri, eggIncubationTime: D.incubation }),

    // ---- The tools: the story levels' ------------------------------------------------------
    availablePlaceables: {
      speargrass: { cost: 25 },
      lancewood:  { cost: 25, plantSpawnCount: 6, radius: 46 },
      patotara:   { cost: 25 },
      wharariki:  { cost: 25 },
      forestBoost: { cost: 35 },
      rimuScramble: { cost: 40 },
      keaLure:    { cost: 30, description: "Berries draw kea to the nearest nest: set a cache by a rival herd's, away from your own." },
      Storm: Object.assign({}, CHAPTERS_KIT.STORM, { duration: D.stormSec * 60,
               description: "Cloud cover. The Pouākai can't see a moa under it, and walking moa lean toward it." })
    },
    paletteOrder: [
      ['speargrass', 'lancewood'],
      ['patotara', 'wharariki'],
      ['keaLure', 'forestBoost', 'rimuScramble'],
      ['Storm']
    ],
    // What each season adds to the year's own tools (Game._withSeasonTools).
    seasonPlaceables: {
      summer: { patotara: {} },
      autumn: { patotara: {}, wharariki: {} },
      winter: { wharariki: {} },
      spring: { patotara: {} }
    },

    // ---- The years: the first level's four-year loop, with the story tools ------------------
    mastGoal: OLD.mastGoal,
    freeplayTargets: OLD.freeplayTargets,     // (read only where the level sets no goal of its own: goalGrowth)
    freeplayNestingGoal: 1,
    freeplaySchedule: {
      loopYears: 4,
      moaFromLoop: 0,
      years: [
        { // pos 0: the high north-east. Upland moa and kea.
          focus: ['kea'], nestingGoal: true,
          note: "Year of the Kea. Kea raid moa eggs, and berries draw them. Keep your moa round their nest, and set a Berry Cache well away from it.",
          availablePlaceables: { keaLure: {}, Storm: {} }
        },
        { // pos 1: the north-west, by the sea. Bush moa and kākā; the mast goal.
          focus: ['kaka'], nestingGoal: true, mastGoalYear: true,
          note: "Year of the Kākā. Spread the forest with Forest Seed to feed them. Gain enough mauri this year and the rimu mast comes early.",
          availablePlaceables: { forestBoost: {}, Storm: {} }
        },
        { // pos 2: the south-west.
          branch: {
            reached: {
              focus: ['kakapo'], mast: true, nestingGoal: true,
              note: "The mast came early. Kākāpō breed only in a year like this: keep them fed and safe this summer.",
              availablePlaceables: { rimuScramble: {}, Storm: {} }
            },
            missed: {
              focus: [], nestingGoal: true,
              note: "No mast this year. Build up the bush moa before the cold upslope year.",
              availablePlaceables: { forestBoost: {}, Storm: {} }
            }
          }
        },
        { // pos 3: the south-east, high and cold.
          branch: {
            reached: {
              focus: ['kokako'], nestingGoal: true, kokakoStretch: true,
              note: "Back to the high country. Grow the kōkako in what forest there is, and see how the upland moa have fared here.",
              availablePlaceables: { forestBoost: {}, Storm: {} }
            },
            missed: {
              focus: ['kakapo'], mast: true, nestingGoal: true,
              note: "The mast falls late, here in the cold. Kākāpō breed only in a year like this: keep them fed and safe this summer.",
              availablePlaceables: { rimuScramble: {}, Storm: {} }
            }
          }
        }
      ]
    },

    mechanics: Object.assign({}, OM, {
      // ---- Four quadrants that live on (mauri_quadrants.js) ---------------------------------
      livingQuadrants: {
        cast: ENDLESS_SIM_CAST,
        followers: Object.assign({}, QUADRANTS.DEFAULTS.followers, D.followers),
        spill: Object.assign({}, QUADRANTS.DEFAULTS.spill, { above: D.crowded, focusAbove: D.herdFull }),
        nests: Object.assign({}, QUADRANTS.DEFAULTS.nests, { settleYears: D.settleYears })
      },
      // ---- The walk in over the edge, and the year's goals (mauri_crossing.js) ----------------
      yearCrossing: {
        floors: D.floors, goalGrowth: D.goalGrowth,
        walk: [120, 220], arriveHunger: 40, storm: { radius: 64, sec: 45 }, eagleHunger: 8,
        // (What a flock or herd can reach: no goal asks for more.)
        goalCap: { upland_moa: D.herdFull, little_bush_moa: D.herdFull, kea: 8, kaka: 10, kakapo: 10, kokako: 8 }
      },

      // ---- Storms as cloud cover, for every moa ---------------------------------------------
      stormAttract: { species: MOA, strength: 2.0, reach: 110 },
      stormMoveExtend: 0.5,                // moving a storm gives it half again the time it had left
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

      // ---- Food ---------------------------------------------------------------------------
      sproutPatotara: true, sproutWharariki: true, placedPlantsSeasonal: true,
      evergreenPlants: MODULE_STORMS.mechanics.evergreenPlants,
      hungerRateMult: D.hungerRateMult, juvenileHungerMult: D.chickHunger,
      winterEdibilityMult: D.winterFood,
      crowdingSign: true,                  // a mark over a moa whose forest meal was cut short by the crowd
      lancewoodGrove: { ferns: 5, fernGrowth: 0.25, nest: false },   // (nests: the focus moa's only, by the year's rule)

      // ---- Kea raid by themselves; the player leans on the odds ----------------------------
      keaTapEgg: false,
      keaBerryLureRadius: 400, keaRaidsEggs: 'odds', keaRaidRadius: 95, keaRaidNutrition: 40, keaRaidCooldownSec: 10,
      keaRaid: { baseSuccess: 0.9, moaPenalty: 0.2, minSuccess: 0.05, moaRadius: 95 },

      // ---- The Pouākai: counted as on the first level, readable as in the stories -----------
      eagleTargetRatio: D.eagleRatio, eagleTargetRatioPerLoop: D.eagleRatioPerLoop, eagleHungerRate: D.eagleHungerRate,
      eagleTelegraph: { graceSec: D.graceSec, warnBelow: 10 },
      eagleSurplusPreference: true, eagleScarcePreyPenalty: 3,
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
    scoreFormula: OLD.scoreFormula,

    menu: Object.assign({}, OLD.menu, {
      title: "Endless Simulation",
      subtitle: "PLAYTEST: four places that live on without you",
      areaLabel: "Kahurangi, Te Waipounamu",
      featuredSpecies: [
        { key: 'upland_moa',      displayName: 'Upland Moa',      localName: 'Moa Pukepuke', spriteKey: 'upland_walk_01', spriteScale: 0.4 }
      ],
      flavorText: [
        "Four places, all alive.", "",
        "A few moa go on with you.", "The rest live on until you return."
      ],
      displayPlants: ['speargrass', 'lancewood', 'patotara', 'tussock', 'beech']
    }),

    tutorial: { guideSprite: 'mantis_talk', tips: null }   // levels/tutorial_endless_simulation.js
  };
})();

LEVEL_REGISTRY.register(LEVEL_ENDLESS_SIMULATION);
