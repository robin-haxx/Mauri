// ============================================================================
// THE BENCHES: which stand-ins play which settings on which seeds (tools/ecobench.js)
// ============================================================================
/* global YEAR_CROSSING, QUADRANTS, Simulation, LEVEL_MECHANICS, Game, Kereru, Moa, FOREST_TREES, game */
'use strict';

// Rules tried out before they are built into the game: each is put over the loaded game for a run
// (a variant's `hook`: one name, or several).
const HOOKS = {
  // Those who followed you come on top of the floor, not toward it: met goals are a bigger herd.
  onTop() {
    const X = YEAR_CROSSING, was = X.startPops;
    X.startPops = function (game, entry, focus) {
      const r = was.call(this, game, entry, focus), i = game.terrain._quadIndexForCycle(game.cycle), floor = this.cfg().floors.focus;
      for (const k of focus || []) if (this.isMoa(k) && r.moa[k] != null) r.moa[k] = Math.max(QUADRANTS.count(i, k), floor) + QUADRANTS.followers(k);
      return r;
    };
    const join = X.join;
    X.join = function (sim, key, n, herd) {
      // (Only as the view arrives is the call made with the followers counted in.)
      return join.call(this, sim, key, QUADRANTS._party && herd.length && n > -herd.length ? n + herd.length : n, herd);
    };
  },

  // Birds breed as well as they have eaten: a hen's chance of laying goes by the food round her,
  // and what the player has grown there counts `planted` times. full: enough for a sure clutch.
  fedBirds() {
    const FOOD = {
      kaka: { trees: 1, full: 45, r: 130 }, kokako: { trees: 1, full: 40, r: 130 }, kea: { berries: 1, full: 14, r: 150, planted: 3 },
      kakapo: { shaken: 1, else: 0.45 }
    };
    const shake = Game.prototype._triggerRimuScramble;
    Game.prototype._triggerRimuScramble = function () { this.simulation._shakenTurn = this.simulation.seasonTurns; return shake.call(this); };
    const cal = Kereru.prototype._calendar, lay = Kereru.prototype._tryReproduce;
    Kereru.prototype._tryReproduce = function (sim) { this._asks = sim; lay.call(this, sim); this._asks = null; };
    Kereru.prototype._calendar = function () {
      const c = cal.call(this), F = FOOD[this.speciesKey], sim = this._asks;
      if (!c || !F || !sim) return c;
      let p;
      if (F.shaken) p = sim._shakenTurn != null && sim.seasonTurns - sim._shakenTurn <= 1 ? 1 : F.else;
      else {
        let n = 0;
        for (const x of sim.getNearbyPlants(this.pos.x, this.pos.y, F.r)) {
          if (x.alive && x.growth >= 0.5 && (F.trees ? FOREST_TREES.has(x.type) : x.type === 'coprosma' || x.type === 'patotara')) n += x.isSpawned ? F.planted || 1 : 1;
        }
        p = Math.min(1, n / F.full);
      }
      return Object.assign({}, c, F.shaken ? { mastSuccess: p } : { success: p, mastSuccess: Math.max(p, c.mastSuccess || 0) });
    };
  },

  // The year's goals, each won by a different strategy and held till spring, when the followers set
  // off: GROW the herd, GUARD it from the Pouākai, FOUND a nest a chick hatches at, and the bird's.
  goals2() {
    const lay = Moa.prototype.layEgg;
    Moa.prototype.layEgg = function (s, m) {
      const n = s.eggs.length; lay.call(this, s, m);
      if (!QUADRANTS._in) for (const e of s.eggs.slice(n)) if (s.nestingSites.some(x => x.alive && x.playerMade && Math.hypot(x.pos.x - e.pos.x, x.pos.y - e.pos.y) < x.radius)) (game._foundedEggs || (game._foundedEggs = [])).push(e);
    };
    const begin = Game.prototype._beginFreeplayYear;
    Game.prototype._beginFreeplayYear = function () {
      begin.call(this);
      const moa = this.freeplayFocus.find(k => YEAR_CROSSING.isMoa(k)), name = this._freeplaySpeciesName(moa), sm = this.seasonManager;
      const spring = (p = 0) => sm.currentKey === 'spring' && sm.progress >= p;
      const took = () => (this.simulation.stats.deathsBySpecies[moa] || 0), base = took();
      this._foundedEggs = [];
      this.goals = this.goals.filter(g => !/nests$/.test(g.name)).map(g => {
        const grow = g.name.startsWith(name), was = g.condition;
        return grow ? Object.assign(g, { name: g.name + ' in spring', condition: () => spring() && was() }) : g;
      });
      this.goals.push({ name: `No ${name} lost to the Pouākai`, condition: () => spring(0.45) && took() === base, reward: 0, achieved: false });
      this.goals.push({ name: `A ${name} chick from a nest you founded`, condition: () => this._foundedEggs.some(e => e.hatched), reward: 0, achieved: false });
    };
  },

  // Out of view the Pouākai get hungry at a share of the pace: the years nobody sees are gentler.
  away50() { HOOKS._away(0.5); },
  away35() { HOOKS._away(0.35); },
  _away(k) {
    const was = Simulation.prototype.update;
    Simulation.prototype.update = function (...a) {
      const r = LEVEL_MECHANICS.eagleHungerRate * (QUADRANTS._in && QUADRANTS.here >= 0 ? k : 1);
      for (const e of this.eagles) e.hungerRate = r;
      return was.apply(this, a);
    };
  }
};

const ANNUAL = { 'moa.upland_moa.calendar.every': [1, 1], 'moa.little_bush_moa.calendar.every': [1, 1], 'moa.stout_legged_moa.calendar.every': [1, 1],
  'moa.heavy_footed_moa.calendar.every': [1, 1], 'moa.south_island_giant_moa.calendar.every': [1, 2] };
const cast = (focus, other) => Object.fromEntries([['upland_moa', 'little_bush_moa'], ['little_bush_moa', 'upland_moa'], ['little_bush_moa', 'upland_moa'], ['upland_moa', 'little_bush_moa']]
  .flatMap(([f, o], i) => [f, o, 'stout_legged_moa', 'south_island_giant_moa', 'heavy_footed_moa'].map(k => [`cast.${i}.moa.${k}`, k === f ? focus : other])));
const RESTRAINT = { 'mech.eagleOverhuntRestraint': 80, 'mech.eagleRestraintCap': 55 };
const PREY = { 'mech.eagleFlyerHungerGate': 40, 'mech.eagleFlyerPreyPenalty': 1 };
const KINDER = { hungerRateMult: 0.6, winterFood: 1.75 };
const v = (hook, ...sets) => ({ hook, set: Object.assign({}, ...sets) });
// Three or four kinds to a quadrant, each with numbers enough to live on, in place of all five.
const FEW = (() => {
  const C = [{ upland_moa: 6, heavy_footed_moa: 4, little_bush_moa: 4, stout_legged_moa: 0, south_island_giant_moa: 0 },
    { little_bush_moa: 6, south_island_giant_moa: 4, stout_legged_moa: 4, upland_moa: 2, heavy_footed_moa: 0 },
    { little_bush_moa: 6, stout_legged_moa: 4, south_island_giant_moa: 4, upland_moa: 2, heavy_footed_moa: 0 },
    { upland_moa: 6, heavy_footed_moa: 5, stout_legged_moa: 3, little_bush_moa: 2, south_island_giant_moa: 0 }];
  return Object.fromEntries(C.flatMap((c, i) => Object.entries(c).map(([k, n]) => [`cast.${i}.moa.${k}`, n])));
})();
const BASE = Object.assign({ eagleHungerRate: 0.0095 }, PREY, KINDER), RULES = ['away50', 'onTop'];

// Late Snow as snow1 first tried it: the laying a little earlier, and the Rimu Scramble as in Refugia.
const EARLY = { tawnyUplands: null, 'highCountry.lay': { kinds: ['upland_moa'], from: 0.4, into: 0.3, near: 300 }, 'highCountry.boom': null };
// ...and as it was before the Tawny Uplands had the later laying too (snow1b, snow2, snow2long).
const HIGH_ONLY = { tawnyUplands: null };

const PLANS = {
  // Every stand-in on the mode as it is: what each skill is worth.
  baseline: {
    seeds: '1-12', years: 10,
    players: ['none', 'waste', 'learner', 'cover', 'feed', 'nest', 'bird', 'good', 'good-cover', 'good-guide', 'good-feed', 'good-nest', 'good-raid', 'good-bird', 'late', 'wide'],
    variants: { now: {} }
  },

  // The land left to itself: what keeps a quadrant's moa steady while nobody is looking.
  world: {
    seeds: '1-8', years: 8, players: ['none', 'good'],
    variants: {
      now: {},
      'hunger .0085': { eagleHungerRate: 0.0085 },
      'hunger .0065': { eagleHungerRate: 0.0065 },
      'restraint': { 'mech.eagleOverhuntRestraint': 80, 'mech.eagleRestraintCap': 55 },
      'annual': ANNUAL,
      'annual+restraint': Object.assign({ 'mech.eagleOverhuntRestraint': 80, 'mech.eagleRestraintCap': 55 }, ANNUAL),
      'less hunger': { hungerRateMult: 0.55, winterFood: 2 },
      'bigger cast': cast(7, 3),
      'on top': { hook: 'onTop' }
    }
  },

  // The same question again, with what the first round taught: kills out of view, birds as prey.
  world2: {
    seeds: '1-8', years: 12, players: ['none', 'learner', 'good'],
    variants: {
      now: {},
      'away .5': v('away50'),
      'away .35': v('away35'),
      'hunger .006+restraint': v(null, { eagleHungerRate: 0.006 }, RESTRAINT),
      'birds as prey': v(null, PREY),
      'away .5 mix': v(['away50', 'onTop'], PREY, KINDER, cast(6, 3)),
      'hunger .006 mix': v('onTop', { eagleHungerRate: 0.006 }, RESTRAINT, PREY, KINDER, cast(6, 3))
    }
  },

  // Who lives where at the start; then goals that each reward a strategy, and birds that breed on
  // what the player grows.
  cast: {
    seeds: '1-8', years: 10, players: ['none', 'good'],
    variants: {
      '6+3': v(RULES, BASE, cast(6, 3)),
      '6+4': v(RULES, BASE, cast(6, 4)),
      '7+5': v(RULES, BASE, cast(7, 5)),
      'few kinds': v(RULES, BASE, FEW, { 'mech.livingQuadrants.recolonise': false }),
      'goals2': Object.assign({ players: ['none', 'learner', 'good', 'good-nest', 'good-bird'] }, v([...RULES, 'goals2'], BASE, cast(6, 4))),
      'goals2+fed': Object.assign({ players: ['none', 'learner', 'good', 'good-bird'] }, v([...RULES, 'goals2', 'fedBirds'], BASE, cast(6, 4)))
    }
  },

  // The tuned rules as built (ENDLESS_SIM_TUNED) against the mode as it was, on seeds not used to
  // find them, with each skill taken away in turn.
  confirm: {
    seeds: '101-112', years: 12,
    players: ['none', 'waste', 'learner', 'good', 'good-cover', 'good-feed', 'good-nest', 'good-bird'],
    variants: { now: {}, tuned: { rules: 'tuned' } }
  },

  // Twenty years, into the deep ice: where runs end, and whether the rest of the tools tell there.
  long: {
    seeds: '201-210', years: 20, players: ['none', 'learner', 'good', 'good-guide', 'good-raid'],
    variants: { now: { players: ['learner', 'good'] }, tuned: { rules: 'tuned' } }
  },

  // What you plant in a place lasting (the tended rules) against the tuned rules: does a quadrant
  // you tended come back better? With them, the two rules about who comes and goes.
  tend: {
    seeds: '1-6', years: 9, players: ['none', 'learner', 'good', 'tender'],
    variants: {
      tuned: { rules: 'tuned' },
      tended: { rules: 'tended' },
      'tended+mates': { rules: 'tended', mates: 'kin' },
      'tended+mates+food': { rules: 'tended', mates: 'kin', spillToFood: 3 }
    }
  },

  // The tended rules with young moa making for favoured food (spillToFood), on fresh seeds: which
  // part does the work. Nobody playing can't be told apart where nothing was planted.
  tend2: {
    seeds: '7-12', years: 9, players: ['learner+tend', 'tender'],
    variants: {
      tuned: { rules: 'tuned', players: ['none', 'learner+tend', 'tender'] },
      food: { rules: 'tended', spillToFood: 3, players: ['none', 'learner+tend', 'tender'] },
      'food+mates': { rules: 'tended', spillToFood: 3, mates: 'kin' },
      'food+cover': { rules: 'tended', spillToFood: 3, groveCover: { spot: 0.5 } },
      'food, plain meals': { rules: 'tended', spillToFood: 3, awayFood: 1, players: ['none', 'learner+tend', 'tender'] },
      food2: { rules: 'tended', spillToFood: 2 }
    }
  },

  // The Living land rules (forest stands in the lowland, pātōtara as the berry cache, Forest Seed
  // that draws kākā and leaves more forest) against Tended and Tuned, on fresh seeds; and Living land
  // leaning less on the floor (three focus moa to open a year, not four).
  living: {
    seeds: '13-18', years: 9, players: ['none', 'learner+tend', 'tender'],
    variants: {
      tuned: { rules: 'tuned' },
      tended: { rules: 'tended' },
      living: { rules: 'living' },
      'living, floor 3': { rules: 'living', 'floors.focus': 3 }
    }
  },

  // Living land, a part at a time, on the same seeds as \`living\` (whose own runs are the measure):
  // which part costs the guard goal (more of the year's moa caught than under Tended), and forest
  // that hides moa from the Pouākai as a grown lancewood stand can.
  living2: {
    seeds: '13-18', years: 9, players: ['learner+tend', 'tender'],
    variants: {
      'living, no stands': { rules: 'living', lowlandForest: null },
      'living, no berry patch': { rules: 'living', berryPatch: null },
      'living, forest cover': { rules: 'living', forestCover: { spot: 0.5 } },
      'living, cover, floor 3': { rules: 'living', forestCover: { spot: 0.5 }, 'floors.focus': 3 }
    }
  },

  // Pātōtara as a thing to play for kea or for moa (Living land as it now is): kea come from 300, not
  // 400; a raid goes by the kea's numbers against the moa's, and two up they take the nest; and the
  // grown berries are a rich meal for any moa that counts toward a second egg. Against the Living land
  // before it, and without the takeover and without the berry meal, on the seeds of \`living\`.
  berry: {
    seeds: '13-18', years: 9, players: ['learner+tend', 'tender'],
    variants: {
      'living, old berries': { rules: 'living', berryPatch: { ring: 90 }, keaOdds: null },
      living: { rules: 'living' },
      'living, no takeover': { rules: 'living', keaOdds: { margin: { even: 0.48, step: 0.12 } } },
      'living, plain berries': { rules: 'living', berryPatch: { ring: 90, draw: 300 } }
    }
  },

  // The same, Living land before and after, on more seeds and shorter runs (two kea years each), with
  // the stand-in's search for an empty patch widened (it mostly found none in \`berry\`).
  berry2: {
    seeds: '13-28', years: 5, players: ['none', 'tender'],
    variants: {
      'living, old berries': { rules: 'living', berryPatch: { ring: 90 }, keaOdds: null },
      living: { rules: 'living' }
    }
  },

  // berry2 again with the patch a nesting ground for kea (berryPatch.nest: a hen in a patch's ring may
  // lay there, perched or not; the stand-in sets its second patch late in autumn to stand into winter).
  berry3: {
    seeds: '13-28', years: 5, players: ['none', 'tender'],
    variants: {
      'living, old berries': { rules: 'living', berryPatch: { ring: 90 }, keaOdds: null },
      living: { rules: 'living' }
    }
  },

  // The Emergent rules (Living land with Pouākai that live by their prey from eyries; no floors in
  // the year but the year's own, a kind gone from a quadrant quietly back the next year; kea down
  // from the tops to nest in winter; the Scramble seeding young trees) against Living land as it now
  // is (no "none caught" goal, and the Pouākai no longer chasing a bird held at its floor, in both),
  // and Emergent without its eagles and without its returns, on fresh seeds and ten years, long
  // enough for the Pouākai to rise and fall.
  emergent: {
    seeds: '31-42', years: 10, players: ['none', 'learner+tend', 'tender'],
    variants: {
      living: { rules: 'living' },
      emergent: { rules: 'emergent' },
      'emergent, old eagles': { rules: 'emergent', eagleLife: null },
      'emergent, floors kept': { rules: 'emergent', returns: null }
    }
  },

  // Emergent with a moa a meal that lasts (eagleLife.meal: the Pouākai grows no hungrier until it
  // has used up so much more than its hunger shows), against Emergent as benched in \`emergent\`
  // (whose runs are the measure: meal 0), on the same seeds. Under Emergent a Pouākai hunts whenever
  // it is hungry, where the old ones held off above their share, so early on each killed more.
  emergent2: {
    seeds: '31-42', years: 10, players: ['none', 'learner+tend', 'tender'],
    variants: {
      'emergent, meal 25': { rules: 'emergent', 'eagleLife.meal': 25 },
      'emergent, meal 45': { rules: 'emergent', 'eagleLife.meal': 45 }
    }
  },

  // Emergent over twenty years against Living land: do its Pouākai die out, or run away, as the ice
  // deepens and the moa thin? (Kea from the tops now feed in the forest they come down to.)
  emergentLong: {
    seeds: '43-50', years: 20, players: ['none', 'tender'],
    variants: {
      living: { rules: 'living' },
      emergent: { rules: 'emergent' }
    }
  },

  // Emergent's herd goal: under Emergent nobody playing met "one more than it opened with" twice as
  // often as under Living land (33% of years, against 18%). Two more, on the seeds of \`emergent\`.
  emergent3: {
    seeds: '31-42', years: 10, players: ['none', 'learner+tend', 'tender'],
    variants: {
      emergent: { rules: 'emergent' },
      'emergent, grow +2': { rules: 'emergent', 'goalGrowth.moa': 2 }
    }
  },

  // The user's two real 22-year Living land runs (exported 2026-12-12 and 2026-12-13) both ended in
  // the winter of year 23, the little bush moa gone from the whole land; the benches above stopped
  // at 20 years. Thirty years, Living land against Emergent (the user's next to play), fresh seeds.
  long30: {
    seeds: '51-58', years: 30, players: ['none', 'learner+tend', 'tender'],
    variants: {
      living: { rules: 'living' },
      emergent: { rules: 'emergent' }
    }
  },

  // The user's 82-year Emergent run (2026-12-13) played itself: nothing placed after year 44, and it
  // lasted to year 83, the plants ever denser. Emergent against Hard years (plants with lives, a land
  // that hardens from year 9), with a stand-in who plays twelve years and then leaves it. Fresh seeds.
  hard30: {
    seeds: '61-68', years: 32, players: ['none', 'learner+tend', 'tender', 'tender-idle12'],
    variants: {
      emergent: { rules: 'emergent' },
      hard: { rules: 'hard' }
    }
  },

  // Hard years, round 2 (the user's 17-year run, 2026-12-13): a pair of a kind was all but impossible
  // to breed, and the land still played itself. Round 2 feeds a pair into breeding (tendedPair) and,
  // from year 13, sends no moa from nowhere (hardening.nextDoor). Round 1's none, learner+tend, tender
  // and tender-idle12 on these seeds are in hard30 (the same code path, so the same games); here
  // round 1 is played only by the stand-ins who feed a pair, to see what the feeding alone is worth.
  hard2: {
    seeds: '61-68', years: 30, players: ['none', 'learner+tend', 'tender', 'tender-idle12', 'tender+pair', 'learner+pair'],
    variants: {
      'hard, round 2': { rules: 'hard' },
      'hard, round 1': { rules: 'hard', tendedPair: null, 'hardening.nextDoor': null, players: ['tender+pair', 'learner+pair'] }
    }
  },

  // Round 2 sent no moa of any kind from nowhere from year 13, and the Pouākai starved (about 3 by
  // year 20, against 7). Now only the two zone moa come from next door; the other kinds still come back.
  hard3: {
    seeds: '61-68', years: 30, players: ['none', 'learner+tend', 'tender', 'tender-idle12', 'tender+pair', 'learner+pair'],
    variants: { 'hard, round 2b': { rules: 'hard' } }
  },

  // In two of eight runs with nobody playing, round 2b's land thinned until its Pouākai were gone,
  // never had the eight moa that draw one back, and its last pairs lived on to year 30. Now five.
  hard4: {
    seeds: '61-68', years: 30, players: ['none', 'learner+tend', 'tender', 'tender-idle12', 'tender+pair', 'learner+pair'],
    variants: { 'hard, round 2c': { rules: 'hard' } }
  },

  // Mauri in the late game (2026-12-14): the user asked for the mauri earned each second to fall to
  // 0.8 of itself every four years, and for ways to cut mauri or rewards so the late game bites.
  // Hard years as it now is, without the fall, with every other reward falling too, and harder.
  mauri1: {
    seeds: '61-68', years: 26, players: ['tender', 'learner+tend', 'tender+pair'],
    variants: {
      'passive x0.8 a loop': { rules: 'hard', players: ['tender', 'learner+tend', 'tender+pair', 'tender-idle12', 'none'] },
      'no fall': { rules: 'hard', mauriDecay: null },
      'rewards x0.8 too': { rules: 'hard', 'mauriDecay.rewards': 0.8 },
      'passive x0.7, rewards x0.7': { rules: 'hard', 'mauriDecay.passive': 0.7, 'mauriDecay.rewards': 0.7 }
    }
  },

  // The finished preset, once more, on seeds nothing was chosen by.
  final: {
    seeds: '301-310', years: 12, players: ['none', 'learner', 'good', 'good-bird'],
    variants: { now: { players: ['learner', 'good'] }, tuned: { rules: 'tuned' } }
  },

  // Hard years, round 3 (2026-12-16): the user's runs left to themselves lasted 9 and 13 years. A land
  // nobody tends should be over by year 8; one well kept should last 16 and more. Round 3 makes up the
  // year's herd to three, hardens the land from year 5, has the Pouākai hunt as hard out of view and
  // get hungry faster (0.0165); and it keeps the herd in view from being sent next door (keepHerd),
  // gives up a walk that gets nowhere (walkGain), and brings moa in only where the land leads somewhere
  // (entryReach). `hard6none` plays nobody on 24 seeds at three hungers (the last is round 3's);
  // `hard6r2` plays round 2 as it was, and with the three fixes; `hard6` plays the stand-ins who tend,
  // and one who stops at year 12, for 24 years. (ENDLESS_BENCH.md section 14.)
  hard6none: {
    seeds: '61-84', years: 12, players: ['none'],
    variants: {
      'hunger 0.0143': { rules: 'hard', eagleHungerRate: 0.0143 },
      'hunger 0.0155': { rules: 'hard', eagleHungerRate: 0.0155 },
      'hunger 0.0165': { rules: 'hard' }
    }
  },
  hard6r2: {
    seeds: '61-84', years: 12, players: ['none'],
    variants: {
      'round 2': { rules: 'hard', keepHerd: false, walkGain: 0, entryReach: 0, 'floors.focus': 4, awayHunt: 0.5, eagleHungerRate: 0.0095, 'hardening.from': 9 },
      'round 2, fixes in': { rules: 'hard', 'floors.focus': 4, awayHunt: 0.5, eagleHungerRate: 0.0095, 'hardening.from': 9 }
    }
  },
  hard6: {
    seeds: '61-68', years: 24, players: ['tender+pair', 'learner+tend', 'tender', 'learner', 'tender-idle12'],
    variants: {
      'hunger 0.0155': { rules: 'hard', eagleHungerRate: 0.0155 },
      'hunger 0.0165': { rules: 'hard' }
    }
  },
  // Refugia against Hard years (2026-12-23): trees that stand or die on their own ground, Forest Seed
  // spread by the kākā and kōkako there, visitors who stay where there is food for them. A land left
  // alone, and those who play it (the keeper by what Refugia shows), ten years. (ENDLESS_BENCH.md section 15.)
  refugiaNone: { seeds: '61-84', years: 12, players: ['none'], variants: { 'hard': { rules: 'hard' }, 'refugia': { rules: 'refugia' } } },
  refugia: { seeds: '61-68', years: 10, players: ['tender+pair', 'learner'], variants: { 'hard': { rules: 'hard' }, 'refugia': { rules: 'refugia', players: ['keeper', 'tender+pair', 'learner'] } } },
  // Does it pay to think in niches (2026-12-31)? Refugia on its steadied land and climate: quick hands alone,
  // with niches made, and with the same spending set down anywhere; then with every skill. And the land and
  // cold as they fell before, for whether the years now ask the same of every seed. (ENDLESS_BENCH.md section 16.)
  niche1: {
    seeds: '401-416', years: 9, players: ['none', 'react', 'react+niche', 'react+scatter', 'good', 'good+niche'],
    variants: { 'steady': { rules: 'refugia' }, 'as it fell': { rules: 'refugia', steadyLand: null, climate: null, players: ['none', 'good'] } }
  },
  // Tuning between the rounds, on seeds neither round uses: a niche that hides its kind (niches.cover).
  cover1: {
    seeds: '421-426', years: 6, players: ['react+niche', 'good+niche'],
    variants: { 'no cover': { rules: 'refugia', 'niches.cover': null }, 'cover': { rules: 'refugia', 'niches.cover': { from: 3, full: 8, spot: 0.25 } } }
  },
  // The same seeds: one patch a half cover (6 plants, not 8, for all of it); and wild speargrass that lives as long as lancewood.
  cover2: {
    seeds: '421-426', years: 6, players: ['react+niche', 'good+niche'],
    variants: { 'six': { rules: 'refugia', 'niches.cover': { from: 3, full: 6, spot: 0.25 } },
      'six, long spears': { rules: 'refugia', 'niches.cover': { from: 3, full: 6, spot: 0.25 }, 'plantLife.wild.speargrass': 8 } }
  },
  // Round 2, on round 1's seeds: the niche that hides its kind in force, and the planner's twin for the good player too.
  niche2: {
    seeds: '401-416', years: 9, players: ['react', 'react+niche', 'react+scatter', 'good', 'good+niche', 'good+scatter'],
    variants: { 'cover': { rules: 'refugia' } }
  },
  // With cover off, round 1 again to the last animal; and nobody playing, the same with it on (they plant nothing).
  niche2same: {
    seeds: '401-402', years: 9, players: ['none', 'good+niche'],
    variants: { 'steady': { rules: 'refugia', 'niches.cover': null }, 'cover': { rules: 'refugia', players: ['none'] } }
  },
  // Sixteen years, to the ice at its fullest: the game now, and as it was before the land was steadied.
  niche2long: {
    seeds: '401-406', years: 16, players: ['react+niche', 'good+niche'],
    variants: { 'now': { rules: 'refugia' }, 'before': { rules: 'refugia', steadyLand: null, climate: null, 'niches.cover': null } }
  },
  // Late Snow (2027-01-01): The High Country eased, by its nests (later laying, arrivals straight to the herd, a nest at
  // once) and by its herd (a field of speargrass, slower Pouākai), each alone and together, as they first stood (EARLY).
  // (ENDLESS_BENCH.md section 17.)
  snow1: {
    seeds: '421-432', years: 8, players: ['good', 'react+niche'],
    variants: { 'refugia': { rules: 'refugia' }, 'both': { rules: 'latesnow', ...EARLY },
      'nests': { rules: 'latesnow', ...EARLY, 'highCountry.stands': null, 'highCountry.hunt': null }, 'herd': { rules: 'latesnow', ...EARLY, 'highCountry.lay': null } }
  },
  // The same seeds with the laying later still, and a Rimu Scramble that calls the kākāpō hens (highCountry.boom).
  snow1b: { seeds: '421-432', years: 8, players: ['good', 'react+niche'], variants: { 'late snow': { rules: 'latesnow', ...HIGH_ONLY } } },
  // Late Snow against Refugia, on the seeds of its two rounds.
  snow2: {
    seeds: '401-416', years: 9, players: ['none', 'react', 'react+niche', 'react+scatter', 'good', 'good+niche'],
    variants: { 'late snow': { rules: 'latesnow', ...HIGH_ONLY } }
  },
  // Sixteen years, against niche2long's.
  snow2long: { seeds: '401-406', years: 16, players: ['react+niche', 'good+niche'], variants: { 'late snow': { rules: 'latesnow', ...HIGH_ONLY } } },
  // The Tawny Uplands' laying made later too (2027-01-01): as late as The High Country's (kept), or later still, for a
  // nest founded as autumn opens. (Its years before are snow1b's. Played before the stand-in's nest skill was put right.)
  snow3: {
    seeds: '421-432', years: 5, players: ['good', 'react+niche'],
    variants: { 'as high': { rules: 'latesnow' },
      'later': { rules: 'latesnow', 'tawnyUplands.lay': { kinds: ['upland_moa'], from: 0.9, into: 0.8, near: 300 } } }
  },
  // The round with it, on the same seeds as the two before. The players who found nests had a fault in that skill until now
  // (ecobench_players.js, nest), so theirs is played again without the Uplands' laying, and in Refugia (snow4ref).
  snow4: {
    seeds: '401-416', years: 9, players: ['none', 'react', 'react+niche', 'react+scatter', 'good', 'good+niche'],
    variants: { 'uplands too': { rules: 'latesnow' }, 'high only': { rules: 'latesnow', ...HIGH_ONLY, players: ['good', 'good+niche'] } }
  },
  snow4ref: { seeds: '401-416', years: 9, players: ['good', 'good+niche'], variants: { 'refugia': { rules: 'refugia' } } },
  snow4long: {
    seeds: '401-406', years: 16, players: ['react+niche', 'good+niche'],
    variants: { 'uplands too': { rules: 'latesnow' }, 'high only': { rules: 'latesnow', ...HIGH_ONLY, players: ['good+niche'] } }
  }
};

module.exports = { HOOKS, PLANS };
