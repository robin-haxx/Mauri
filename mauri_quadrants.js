// ============================================================================
// THE LIVING QUADRANTS: all four quarters of the land live on, whichever is in view
// ============================================================================
// What this is. On an Endless level the view moves to the next quarter of the land each summer.
// On a level with `mechanics.livingQuadrants` the other three are not put away meanwhile: their
// moa, birds, Pouākai, plants, nests and eggs go on by the same rules at the same pace, undrawn
// and unannounced. Coming back after three years, you find what became of the place.
//
// How. There is one Simulation. Each quadrant is a set of its contents (animals, plants, nests,
// grids, timers). To step a quadrant that is out of view, its contents are put into the
// Simulation, the land's window is moved over it, the Simulation takes its ordinary step, and
// both are put back (inside()). So there is no second, simpler set of rules off-screen to keep
// in agreement with the first.
//
// What crosses between them, all of it on foot or on the wing:
//   the followers   a few moa who come on with the view at the turn of the year. How many is
//                   how well the year went: `base`, and one more for each of its goals met. They
//                   set off in spring for the edge and wait there. Everyone else stays.
//   the spillover   grown young with no nest to settle at, or from a full herd, who leave for
//                   the neighbouring quarter with the fewest of their kind; birds from a full
//                   flock too (or away, if next door is as full; under Refugia a flock is full
//                   when the forest keeps no more, NICHES.flockRoom). Into and out of the one in
//                   view, and between the others.
//   the lonely      where a kind has hens and no cock, or cocks and no hen, one who could be a
//                   mate comes over from next door, or, when no neighbour has one to spare, from
//                   beyond the land. (That last is a floor still: LIVING_WORLD_PLAN.md.) With
//                   keepHerd, the year's own kinds in view never go: that herd is the player's.
//
// A moa's life, in every quadrant, is the story levels': a chick keeps by its mother two years,
// is grown at three (the species' own calendar), and a hen lays only once she has a nest. A nest
// keeps `nests.hens` hens. A young hen takes a place at one if there is room; else she may leave,
// or after `nests.settleYears` she makes a nest of her own. A nest the player founds (two patches
// of the kind's plant) is room at once: that is what the player's help is worth.
//
// The glades. Each quadrant has a few small lakes in the forest (planned into the land by
// planGlades, so they can't be placed or moved), with green food round them that the winter
// doesn't spoil. Herds go down to them in autumn and home again in spring, and the followers make
// for the nearest as they come in. A glade keeps so many moa through a winter and no more: a
// crowd at one goes hungry, and that is what holds a quadrant's numbers.
//
// Level settings (mechanics.livingQuadrants), each with its default below. `cast` is one entry per
// quadrant in the order of the tour: { moa: { species: n }, birds: { species: n }, eagles: n }.
//
// Called from: Game._initTerrainAndSeason (glades), _beginFreeplayYear (begin), update (tick);
// Simulation.unloadAreaEntities / spawnAreaEntities (leave, arrive); Moa._leaveStep (onEdge).
// Needs mechanics.yearCrossing too, whose file (mauri_crossing.js) has the walk over an edge.
// ============================================================================

const QUADRANTS = {
  DEFAULTS: {
    cast: [],
    names: null,              // what each quadrant is called, in the order of the tour (placeName); null: they have no names
    floor: 2,                 // out of view, the last this many of a kind can't be hunted or starve
    // breedersStay { latest }: a pair of the herd's kinds that mates this spring stays behind with its
    // young, and the rest set off as those eggs hatch (`latest` of the way through spring at the
    // latest); the herd in view may court from spring's first day (_hatchWait, mateEarly).
    followers: { base: 1, perGoal: 1, max: 4, setOff: 0.45, keep: 3, keepOther: 2, breedersStay: null },   // keep: none go from a herd this small (the year's own kind, another)
    // toFood: young who leave make for the neighbour with the most of their favoured plant per
    // head (this many plants counted as one moa's room), not simply the one with the fewest of them
    spill: { above: 7, focusAbove: 12, maxPerYear: 2, youngLeave: 0.5, birdsAbove: 5, toFood: 0 },
    // newest: a moa prefers the nest the player founded last for its kind, if it is within this
    // reach (of her nest, or where it is) and has room (_newestNest). 0: the nearest, as first built.
    nests: { hens: 2, settleYears: 2, fadeYears: 2, radius: 34, newest: 0 },
    // glades: how many, the water's radius, how far round it its good reaches, how far apart they
    // are and from the edge, the heights looked for. In the cold half of the year the wet margin
    // feeds `feeds` moa well (`feed` hunger a frame each) and a bigger crowd less each; `food`
    // stands round it. The herds go down `down` of the way through autumn, home at spring's turn.
    glades: { count: 2, r: 20, reach: 62, apart: 170, margin: 64, heights: [0.36, 0.42], feed: 0.028, feeds: 7,
              food: { flax: 4, coprosma: 4, fern: 3, tussock: 3 }, down: 0.3, pace: 1.35 },
    recolonise: true,         // a kind gone from a quadrant (or never there) is sent a first bird each autumn
    mates: 'any',             // 'kin': a settled hen whose only cocks are her kin is lonely too (one comes from next door)
    onTop: false,             // the followers come on top of the year's floor, not toward it
    huntPace: 1,              // how fast Pouākai get hungry in the quadrants out of view, as a share of the pace in view
    awayFood: 1,              // how far a moa's meal goes in the quadrants out of view, against one in view
    forestKept: 0.7,          // how much of the forest beyond the wild growth stands when the ice advances
    // trueGround { gap }: when the ice remakes the land, everything stays on its own piece of it, not at
    // its share of the wider window; and each tree, sown or wild, stands or dies by whether its ground
    // still grows forest (_standForest), in place of forestKept. New wild trees come up only where none
    // stands within `gap`.
    trueGround: null,
    // returns { to }: no floor during the year for any kind but the year's own, in view or out of it
    // (in place of `floor` and the year's floors for the rest). A kind that dies out of a quadrant is
    // quietly back the next year, `to` of it, walking or flying in over an edge (_quietReturns).
    returns: null,
    // keaDownhill { above, pair }: as winter comes to a downhill quadrant in view, kea from an uphill
    // neighbour with more than `above` come down to nest in its forest, a pair of them (_keaDownhill);
    // in spring they go home, if there is room for them there.
    keaDownhill: null,
    // hardening { from, every, steps, floor: { less, min }, hunger, spot }: the land hardens as the
    // ice ages. From year `from`, a step every `every` years, `steps` in all. At each step the
    // year's own kinds open with `floor.less` fewer of their floor made up (no fewer than
    // `floor.min`), Pouākai get hungry `hunger` faster (a share of their pace), and under the
    // forest they see `spot` further into a moa's cover (hardStep and what reads it). From step
    // `nextDoor`, no moa of `nextKinds` (every kind, if not given) comes from nowhere: one gone from a
    // quadrant, or a lonely moa's mate, comes only from a neighbour with some to spare (nextDoorOnly).
    hardening: null,
    // keepHerd: the year's own kinds in the quadrant in view are never sent next door (_keptInView).
    keepHerd: false,
    // high [{ quad, lay: { kinds, from, into, near }, stands: { kind, type, plants, within }, hunt, boom }]: the
    // high quadrants with ways of their own, by their place in the tour, each with what it needs of
    // these (one alone need not be in a list). The snow lies late there: a hen of `kinds` who lays
    // in summer elsewhere lays from `from` of the way through summer to `into` of the way through autumn
    // (layLate), so a nest founded as the view arrives is in time for her. Those of `kinds` who come in
    // with the view go straight to a nest of their kind within `near`, or to ground that suits them (not
    // to the winter glade first), and a hen with no such nest settles her own there (_straightHome,
    // _settleHens): by way of the glade they reached the herd as the laying ended. Her kind's own plant
    // grows wild round its nests from the start (`stands`: so many plants to a nest; _openingStands). And
    // Pouākai get hungry at `hunt` of their pace, in view or out of it (huntPace). `boom` { hear, to }: a
    // kākāpō hen the Rimu Scramble has fed is ready to lay at once, until `to` of the way through that
    // summer, and hears a booming cock from `hear` px (Kakapo._called).
    high: null
  },

  // What belongs to the run and not to a quadrant: left in the Simulation when contents change.
  SHARED: new Set(['terrain', 'config', 'game', 'seasonManager', 'activeSpecies', 'seasonTurns', 'mastYear', 'stats',
    'moaNestingWatch', 'spawnPadding', '_viewLeft', '_viewTop', '_viewRight', '_viewBottom', '_viewMargin',
    '_yearStartPops', '_areaSnapshot', '_areaStands', '_forestLegacyTarget', '_nestingOverride',
    '_designatedNestSpecies']),

  list: null,        // the quadrants, in the order of the tour: { i, col, row, state, region, stats, phase, left, log }
  here: -1,          // the one in view (-1 while the view is on its way)
  yearFloors: null,  // the floors the year in view opens with
  glades: null,      // each quadrant's glades, by its index in the tour: [{ u, v, r }], as shares of the window

  on() { return !!(typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS && LEVEL_MECHANICS.livingQuadrants); },

  cfg() {
    const own = LEVEL_MECHANICS.livingQuadrants;
    if (this._cfgOf !== own) {
      const D = this.DEFAULTS, c = this._cfg = Object.assign({}, D, own);
      for (const k of ['followers', 'spill', 'nests', 'glades']) c[k] = Object.assign({}, D[k], own[k]);
      this._cfgOf = own;
    }
    return this._cfg;
  },

  // A high quadrant's own rules (`high`), if the Simulation now stands in one that has them; else null.
  _high() {
    const H = this.on() && this.list && this.cfg().high;
    if (!H) return null;
    const i = this._in ? this._in.i : this.here;
    return [].concat(H).find(h => h && h.quad === i) || null;
  },
  // When a moa of this kind lays here, if the snow lies late: { from, into }, else null (Moa._calendarAllows).
  layLate(key) { const H = this._high(); return H && H.lay && H.lay.kinds.includes(key) ? H.lay : null; },
  // What the Rimu Scramble does here for the kākāpō hens it feeds: { hear, to }, else null.
  boom() { const H = this._high(); return (H && H.boom) || null; },

  // How fast a Pouākai gets hungry where the Simulation now stands (Eagle.update), the land's
  // hardening included.
  huntPace() {
    if (!this.on()) return 1;
    const base = this._in && this.here >= 0 ? this.cfg().huntPace : 1, H = this.cfg().hardening;
    const h = this._high(), own = h && h.hunt != null ? base * h.hunt : base;   // (the high quadrant's own pace)
    return H && H.hunger ? own * (1 + H.hunger * this.hardStep()) : own;
  },

  // What quadrant i (its place in the tour) is called, or null. `said`: as it stands within a sentence.
  placeName(i) { const n = this.on() && this.cfg().names; return (n && n[i]) || null; },
  said(q) { const n = this.placeName(q.i); return n && n.replace(/^The /, 'the '); },

  // ---- The land hardens as the ice ages (hardening) -----------------------------------------------
  // The step the year is at: 0 before `from`, then one more every `every` years, `steps` at most.
  hardStep() {
    const H = this.on() && this.list && this.cfg().hardening, g = this.game;
    if (!H || !g) return 0;
    const year = (g.cycle || 0) + 1;
    return year < H.from ? 0 : Math.min(H.steps, Math.floor((year - H.from) / H.every) + 1);
  },
  // The year's own kinds open with no fewer than this (YEAR_CROSSING floors.focus, less the steps).
  // (`step`: at that step of the hardening, not this year's.)
  focusFloor(base, step = this.hardStep()) {
    const H = this.on() && this.cfg().hardening;
    return H && H.floor ? Math.max(H.floor.min ?? 0, base - (H.floor.less ?? 1) * step) : base;
  },
  // From hardening.nextDoor's step on, no moa comes from nowhere: a kind gone from a quadrant, or a
  // lonely moa's mate, comes only from a neighbour that has some to spare (_quietReturns, _matchLonely).
  // (hardening.nextKinds: only these kinds, where given; the rest still come back from beyond, so the
  // Pouākai have something to hunt.)
  nextDoorOnly(key) {
    const H = this.on() && this.cfg().hardening;
    if (!(H && H.nextDoor != null && this.hardStep() >= H.nextDoor)) return false;
    return !H.nextKinds || H.nextKinds.includes(key);
  },
  // How much further a Pouākai sees into the forest's cover (Moa.forage: mechanics.forestCover).
  spotPlus() {
    const H = this.on() && this.cfg().hardening;
    return H && H.spot ? H.spot * this.hardStep() : 0;
  },
  // How far a moa's meal goes in the quadrant being stepped out of view (Moa.forage).
  awayFood() { return this._in && this.on() ? this.cfg().awayFood : 1; },

  // A new land (Game._initTerrainAndSeason): nothing is kept from the last run.
  reset() { this.list = null; this.here = -1; this.glades = null; this._refits = []; this._party = this._transit = null; },

  // ---- Contents in and out ------------------------------------------------------------------------
  _store(sim, state) { for (const k of Object.keys(sim)) if (!this.SHARED.has(k)) state[k] = sim[k]; },
  _load(sim, state) { for (const k of Object.keys(sim)) if (!this.SHARED.has(k)) sim[k] = state[k]; },

  // Drop the members of a list that fail `keep`, in place: the Simulation's grids hold the list.
  _thin(list, keep) {
    let n = 0;
    for (const x of list) if (keep(x)) list[n++] = x;
    list.length = n;
  },

  _blank(game) { const s = {}; this._store(new Simulation(game.terrain, CONFIG, game, game.seasonManager), s); s._tempPos = createVector(0, 0); return s; },

  _window(t, w) {
    t.activeCol = w.activeCol; t.activeRow = w.activeRow;
    t._activeOriginX = w._activeOriginX; t._activeOriginY = w._activeOriginY;
    t._regionCache = w._regionCache;
  },

  // Run fn(sim) with quadrant q's contents in the Simulation and the land's window over it. For
  // any but the one in view, nothing it does is heard, told or paid for.
  inside(q, fn) {
    const game = this.game, sim = game.simulation, t = game.terrain;
    if (this.list[this.here] === q) return fn(sim);
    const aside = this._aside || (this._aside = {}), was = this._in;
    this._in = q;
    const win = { activeCol: t.activeCol, activeRow: t.activeRow, _activeOriginX: t._activeOriginX, _activeOriginY: t._activeOriginY, _regionCache: t._regionCache };
    const keep = { stats: sim.stats, game: sim.game, watch: sim.moaNestingWatch, audio: audioManager,
                   raids: RAIDS.list, hits: RAIDS._hits, told: RAIDS._told, quiet: RAIDS.quiet };
    this._store(sim, aside);
    this._load(sim, q.state);
    this._window(t, { activeCol: q.col, activeRow: q.row, _activeOriginX: q.col * t._pitchX, _activeOriginY: q.row * t._pitchY, _regionCache: q.region });
    sim.stats = q.stats; sim.game = this._quiet; sim.moaNestingWatch = null;
    audioManager = null;
    RAIDS.list = q.raids; RAIDS.quiet = q.raidQuiet || 0;
    try {
      return fn(sim);
    } finally {
      this._in = was;
      q.raids = RAIDS.list; q.raidQuiet = RAIDS.quiet;
      RAIDS.list = keep.raids; RAIDS._hits = keep.hits; RAIDS._told = keep.told; RAIDS.quiet = keep.quiet;
      audioManager = keep.audio;
      q.region = t._regionCache;
      this._store(sim, q.state);
      this._load(sim, aside);
      this._window(t, win);
      sim.stats = keep.stats; sim.game = keep.game; sim.moaNestingWatch = keep.watch;
    }
  },

  // The Game as an off-screen quadrant sees it: the same clock and rules, but it says nothing,
  // pays nothing, and has no tips, camera or story.
  _quietGame(game) {
    const none = () => {}, note = (text) => this.note(text), g = Object.create(game), m = Object.create(game.mauri);
    m.earn = m.earnFromEating = m.spend = none;
    return Object.assign(g, { addNotification: note, mauri: m, tutorial: null, module: null, chapters: null,
                              _onHuntStart: null, _onEagleCatch: null, onHatchScene: null });
  },

  // What has happened in each quadrant, and how many lived there each season: only for the second
  // screen (mauri_secondscreen.js) to list. `log`: the last few notices, those nobody saw included.
  note(text) {
    const q = this.list && this.on() && (this._in || this.list[this.here]);
    if (!q) return;
    const g = this.game;
    (q.log || (q.log = [])).push({ text, at: g.playTime });
    if (q.log.length > 24) q.log.shift();
  },
  _tally(s, q) {
    const c = this._counts(s);
    c.eagle = s.countAliveEagles();
    (q.hist || (q.hist = [])).push({ at: this.game.playTime, c });
    if (q.hist.length > 160) q.hist.shift();
  },

  // Quadrant i's contents, wherever they are now: the one in view is set aside while another is
  // being stepped (inside).
  _stateOf(i) { return i !== this.here ? this.list[i].state : this._in ? this._aside : this.game.simulation; },

  // How many of a kind live in quadrant i (Game's year start asks about the one ahead).
  count(i, key) {
    const s = this._stateOf(i);
    return YEAR_CROSSING.isMoa(key) ? s.moas.filter(m => m.alive && m.speciesKey === key).length
                                    : (s.otherEntities[key] || []).filter(b => b.alive).length;
  },

  // How many young plants favoured by a kind of moa stand in quadrant i (lancewood, speargrass: in
  // reach, standing or growing back).
  favoured(i, key) {
    const s = this._stateOf(i);
    let n = 0;
    for (const p of s.plants) if (p.favouredSpecies === key && !p.matured && (!p.parentPlaceable || p.parentPlaceable.alive)) n++;
    return n;
  },

  // Every living moa in the land, all four quadrants (and any on their way with the view).
  landMoa() {
    if (!this.list) return 0;
    let n = 0;
    for (const q of this.list) { const s = this._stateOf(q.i); if (s && s.moas) n += s.moas.filter(m => m.alive).length; }
    if (this.here < 0 && this._party) n += this._party.moas.filter(p => p.m.alive).length;
    return n;
  },

  // How many grown moa of a kind are waiting in the quadrant in view to go on with it.
  followers(key) { return this.game.simulation.moas.filter(m => m.alive && m._follow && m.speciesKey === key && !this._small(m)).length; },

  // A kind of moa or bird that lived in the quadrant in view and is gone from it now, died out or
  // left over an edge: said large over the play area (Game.sayBig). Counted afresh each time the
  // view comes to rest, and not while the year turns (the followers leave with the view then).
  _watchKinds(game) {
    const now = this._counts(game.simulation), was = this._seen;
    this._seen = { q: this.here, c: now };
    if (!was || was.q !== this.here) return;
    for (const k in was.c) {
      if (now[k]) continue;
      const text = `${game._freeplaySpeciesName ? game._freeplaySpeciesName(k) : k} has left this forest patch!`;
      if (game.sayBig) game.sayBig(text, 'gone'); else game.addNotification(text, 'error');
    }
  },

  _counts(sim) {
    const out = {};
    // (Those only passing through live elsewhere: NICHES.)
    for (const m of sim.moas) if (m.alive && !m._visit) out[m.speciesKey] = (out[m.speciesKey] || 0) + 1;
    for (const k in sim.otherEntities) { const n = sim.otherEntities[k].filter(b => b.alive && !b._visit).length; if (n) out[k] = n; }
    return out;
  },

  // ---- The start of a run ----------------------------------------------------------------------------
  // The quadrant in view already has its opening cast on the land (Simulation.init). Set it to
  // rights, and people the other three.
  begin(game) {
    const t = game.terrain, sim = game.simulation, C = this.cfg();
    this.game = game;
    this._quiet = this._quietGame(game);
    this._transit = []; this._flights = []; this._party = null; this._aside = null;
    this._seen = null;
    this._land = t.heightMap; this._size = { w: t.mapWidth, h: t.mapHeight, px: t._pitchX, py: t._pitchY };
    this.list = t._quadOrder.map(([col, row], i) => ({ i, col, row, state: null, region: {}, raids: [], phase: 'home', left: null, out: 0, in: 0,
      stats: Object.assign({}, sim.stats, { birthsBySpecies: {}, deathsBySpecies: {} }) }));
    this.here = t._quadOrder.findIndex(([c, r]) => c === t.activeCol && r === t.activeRow);
    for (const q of this.list) {
      if (q.i !== this.here) q.state = this._blank(game); else q.state = {};
      this.inside(q, (s) => {
        const cast = C.cast[q.i] || {};
        if (q.i !== this.here) {
          s.setActiveSpecies(game.activeSpecies);
          s.spawnPlants();
          this._spawnCast(s, game, cast);
          YEAR_CROSSING.openingHerds(s);
        }
        this._makeGlades(s, q);
        this._openingFlocks(s);
        this._openingAges(s);
        this._openingNests(s);
        this._openingStands(s);
        if (q.i !== this.here) s.dynamicFloors = this._floorsFor(s);
        this._tally(s, q);
        q.kinds = Object.keys(this._counts(s));   // (returns: what it held as the year began)
      });
    }
    if (C.keaDownhill) this._heights();
  },

  _spawnCast(s, game, cast) {
    const usable = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => game._speciesUsable(k)));
    s._spawnDistributedMoas(usable(cast.moa));
    for (const [k, n] of Object.entries(usable(cast.birds))) s._spawnOtherEntities(k, n);
    for (let i = 0; i < (cast.eagles ?? 2); i++) s.spawnEagle();
  },

  // Every flock starts with hens and cocks, as near half and half as it can be. (Sexed at random,
  // half the flocks of two could never breed, and some of the year's own kind couldn't.)
  _openingFlocks(s) {
    for (const key in s.otherEntities) {
      const flock = s.otherEntities[key].filter(b => b.alive), want = Math.ceil(flock.length / 2);
      let hens = flock.filter(b => b.isFemale).length;
      for (const b of flock) {
        if (hens < want && !b.isFemale) { b.isFemale = true; hens++; }
        else if (hens > want && b.isFemale) { b.isFemale = false; hens--; }
      }
    }
  },

  // The herds start as families, not as a crowd of grown birds: in each of four or more, one or
  // two are the young of a hen there, a year or two old. (A grown cock stays, if there is one.)
  _openingAges(s) {
    const turns = s.seasonTurns || 0;
    for (const [, herd] of this._herds(s)) {
      const hen = herd.find(m => m.isFemale);
      if (herd.length < 4 || !hen) continue;
      const cock = herd.find(m => !m.isFemale);
      const young = herd.filter(m => m !== hen && m !== cock).slice(-(herd.length >= 5 ? 2 : 1));
      young.forEach((m, i) => {
        const years = 2 - i;
        m._sim = s; m._bornTurn = turns - years * 4; m._bornYear = Math.floor(turns / 4) - years;
        m.mother = hen; hen.offspring = (hen.offspring || 0) + 1;
        m.updateAge(0);
      });
    }
  },

  _herds(s) {
    const by = new Map();
    for (const m of s.moas) if (m.alive) { if (!by.has(m.speciesKey)) by.set(m.speciesKey, []); by.get(m.speciesKey).push(m); }
    return by;
  },

  _floorsFor(s) {
    const out = {}, f = this.cfg().floor;
    if (this.cfg().returns) return out;   // (none: a kind that dies out is back next year, _quietReturns)
    if (f > 0) for (const k in this._counts(s)) out[k] = f;
    return out;
  },

  // Whether kinds other than the year's own go without a floor here (returns): Kereru's own floor
  // asks, and Game's year floors.
  noFloor(key) {
    if (!this.list || !this.on() || !this.cfg().returns) return false;
    return !!this._in || !(this.game.freeplayFocus || []).includes(key);
  },

  // ---- Quiet returns (returns { to }) ----------------------------------------------------------------
  // At the turn of each year, in every quadrant: a kind of moa or bird that lived there a year ago
  // and is gone now (hunted, starved) is back, `to` of it, a hen and a cock, coming in over an
  // edge the land doesn't share. Nothing is said. Then what each holds is noted for next year.
  _quietReturns() {
    const R = this.cfg().returns;
    if (!R) return;
    const wanted = [];
    for (const q of this.list) this.inside(q, (s) => {
      const now = this._counts(s);
      for (const key of q.kinds || []) {
        if (now[key] || !this.game._speciesUsable(key)) continue;
        if (YEAR_CROSSING.isMoa(key) && this.nextDoorOnly(key)) { wanted.push([q, key]); continue; }
        const sides = ['north', 'east', 'south', 'west'], shared = this._neighbours(q).map(o => o.side);
        const side = sides.filter(d => !shared.includes(d)).find(d => YEAR_CROSSING.entry(s, d, 0.5)) || sides.find(d => YEAR_CROSSING.entry(s, d, 0.5)) || 'north';
        if (YEAR_CROSSING.isMoa(key)) {
          const herd = [];
          YEAR_CROSSING.join(s, key, R.to ?? 2, herd);
          if (herd.length) YEAR_CROSSING.walkIn(s, herd, side, this._restingPlace(s, { side, u: 0.5, v: 0.5 }));
        } else YEAR_CROSSING.birdsArrive(s, [], { [key]: R.to ?? 2 }, side);
        q.returned = (q.returned || 0) + 1;
        s._invalidateCache();
      }
      q.kinds = Object.keys(this._counts(s));
    });
    // (Late in the hardening: a hen and a cock walk over from a neighbour with two to spare, or none come.)
    for (const [q, key] of wanted) if (this._pairFromNextDoor(q, key, R.to ?? 2)) q.returned = (q.returned || 0) + 1;
  },

  // A grown hen and cock of `key` sent walking to quadrant q from the first neighbour that keeps
  // `keep` of the kind after they go. Returns how many set off.
  _pairFromNextDoor(q, key, keep) {
    for (const o of this._neighbours(q)) {
      if (this._keptInView(o.q, key)) continue;
      const sent = this.inside(o.q, (s) => {
        const all = s.moas.filter(m => m.alive && m.speciesKey === key);
        if (all.length < keep + 2) return 0;
        let n = 0;
        for (const hen of [true, false]) {
          const m = all.filter(x => x.isFemale === hen && !x._leaving && !x._follow && x.canMateByAge() && this._free(s, x))
            .sort((a, b) => (a._homeNest ? 1 : 0) - (b._homeNest ? 1 : 0))[0];
          if (m && this._sendOver(s, o.q, m, { q, side: OPPOSITE[o.side] })) n++;
        }
        return n;
      });
      if (sent) return sent;
    }
    return 0;
  },

  // ---- Kea come down to nest (keaDownhill { above, pair }) ----------------------------------------------
  // The quadrants lower than the land's middle height (measured as the run begins: _heights).
  _heights() {
    for (const q of this.list) this.inside(q, (s) => {
      const t = s.terrain, W = t.mapWidth, H = t.mapHeight;
      let sum = 0, n = 0;
      for (let y = H * 0.1; y < H; y += H * 0.1) for (let x = W * 0.1; x < W; x += W * 0.1) { sum += t.getElevationAt(x, y); n++; }
      q.height = n ? sum / n : 0;
    });
    const mid = this.list.map(q => q.height).sort((a, b) => a - b)[Math.floor(this.list.length / 2)];
    for (const q of this.list) q.downhill = q.height < mid;
  },

  // As winter comes to the quadrant in view, if it is downhill: kea from each uphill neighbour with
  // more than `above` fly down to nest in its forest (kea lay in winter), a hen and a cock where two
  // can be spared. Where only one can, it comes only if there is a mate for it here: a hen where
  // there are cocks, else a cock where there are hens. They feed in the forest, whatever its height
  // (Kea._findFruitTree), and stay by their perch tree there (Kea._bandwardPoint). In spring they
  // fly home again, if home has room for them; their young stay.
  _keaDownhill(season) {
    const K = this.cfg().keaDownhill, q = this.list[this.here];
    if (!K || !q) return;
    if (season === 'winter' && q.downhill) {
      let came = 0;
      const from = new Set();
      for (const o of this._neighbours(q)) {
        const spare = this.count(o.q.i, 'kea') - (K.above ?? 4);
        if (o.q.downhill || spare <= 0) continue;
        const here = (this._stateOf(q.i).otherEntities.kea || []).filter(b => b.alive && b.mature);
        const hens = here.some(b => b.isFemale), cocks = here.some(b => !b.isFemale);
        this.inside(o.q, (s) => {
          const flock = (s.otherEntities.kea || []).filter(b => b.alive && b.isFlyer && b.mature && !b._away);
          const hen = flock.find(b => b.isFemale), cock = flock.find(b => !b.isFemale);
          const go = Math.min(K.pair ?? 2, spare) >= 2 ? [hen, cock] : [cocks ? hen : hens ? cock : null];
          for (const b of go.filter(Boolean)) { b._downhill = o.q.i; this._flyOver(b, o.q, { q, side: OPPOSITE[o.side] }); came++; from.add(this.said(o.q) || 'the tops'); }
        });
      }
      if (came) this.game.addNotification(`${came === 1 ? 'A kea comes' : came + ' kea come'} down from ${[...from].join(' and ')} to nest.`, 'info');
    }
    if (season === 'spring') {
      for (const qq of this.list) this.inside(qq, (s) => {
        for (const b of (s.otherEntities.kea || []).filter(b => b.alive && b._downhill != null && !b._away)) {
          const home = this.list[b._downhill], n = this._neighbours(qq).find(o => o.q === home);
          b._downhill = null;
          if (n && this.count(home.i, 'kea') < (K.above ?? 4) + 2) this._flyOver(b, qq, n);
        }
      });
    }
  },

  // ---- Each frame (Game.update, after the quadrant in view has stepped) -----------------------------------
  tick(game, dt) {
    if (!this.list || !this.on()) return;
    if (this.here < 0) {
      // The view is on its way: every quadrant lives on, the one it left and the one it is going to
      // among them. If the land has been made again, they are fitted to it first, one a frame.
      if (this._land !== game.terrain.heightMap) this._reshape();
      if (this._refits.length) this._refitNext();
      else for (const q of this.list) this.inside(q, (s) => { s.update(s.game.mauri, dt); RAIDS.update(s.game, dt); });
      return;
    }
    const turned = game.seasonManager.justChanged;
    for (const q of this.list) {
      if (q.i === this.here) continue;
      this.inside(q, (s) => {
        s.update(s.game.mauri, dt);
        RAIDS.update(s.game, dt);
      });
    }
    while (this._flights.length) this._flights.pop()();   // (birds that have flown over: see _flyOver)
    while (this._calls && this._calls.length) this._callMate(this._calls.shift());   // (wantMate)
    if (typeof NICHES !== 'undefined' && NICHES.on()) NICHES.sendDue();   // (one drawn by what the player planted)
    this._cross(dt);
    this._clock = (this._clock || 0) + dt;
    if (!turned && this._clock < 60) return;
    this._clock = 0;
    if (!game._yearTransition) this._watchKinds(game);
    const sm = game.seasonManager;
    for (const q of this.list) this.inside(q, (s) => {
      if (turned) { this._tally(s, q); this._seasonTurn(s, q, sm.currentKey); }
      if (typeof NICHES !== 'undefined' && NICHES.on()) NICHES.step(s, q);   // (those passing through: stay, or go home)
      this._settleHens(s, q);
      this._walks(s, q, sm);
      this._onward(s);
    });
    if (turned && sm.currentKey === 'autumn') this._matchLonely();
    if (turned) this._keaDownhill(sm.currentKey);
    if (turned && !game._yearTransition && typeof NICHES !== 'undefined' && NICHES.on()) NICHES.passing(sm.currentKey);
    if (!game._yearTransition) this._muster(game.simulation, this.list[this.here]);
  },

  _seasonTurn(s, q, season) {
    if (season === 'spring') {
      this._spill(s, q);
      for (const n of s.nestingSites) {   // (a nest no hen has come back to for years is gone)
        n._unused = this._hensAt(s, n).length ? 0 : (n._unused || 0) + 1;
        if (n._unused > this.cfg().nests.fadeYears) n.alive = false;
      }
    }
    if (season === 'autumn') this._spillBirds(s, q);
    // (mechanics.eagleLife: Pouākai live by their prey, and move between quadrants: mauri_eyrie.js.)
    if (typeof EAGLE_LIFE !== 'undefined' && EAGLE_LIFE.cfg()) { EAGLE_LIFE.seasonTurn(s, q, season); return; }
    // Pouākai breed only in pairs, so a last one could never be more than one. Where the moa would
    // feed another (eagleTargetRatio, which climbs each loop) and for half a year there is no egg
    // on the way, a young one from beyond takes the empty ground.
    const want = Math.max(1, Math.round(s.getMoaPopulation() * (LEVEL_MECHANICS.eagleTargetRatio ?? 0.1)));
    const room = s.countAliveEagles() < want && !s.eggs.some(e => e.alive && !e.hatched && e.offspringType === 'eagle');
    q.eagleRoom = room ? (q.eagleRoom || 0) + 1 : 0;
    if (q.eagleRoom >= 2) {
      q.eagleRoom = 0;
      s.spawnEagle();
      s.game.addNotification('A young Pouākai has come to hunt here.', 'info');
    }
  },

  // ---- Nests: where a hen belongs ----------------------------------------------------------------------
  _nestsOf(s, key) { return s.nestingSites.filter(n => n.alive && n.forSpecies === key); },
  _hensAt(s, site) { return s.moas.filter(m => m.alive && m._homeNest === site); },

  _makeNest(s, key, x, y) {
    const n = new NestingSite(x, y, { radius: this.cfg().nests.radius, habitat: s._inForest(x, y) ? 'forest' : 'open', reservedFor: key });
    n.forSpecies = key;
    n.scripted = true;   // (kept when the level's own nests are seeded again: Simulation._seedNestingSites)
    s.nestingSites.push(n);
    return n;
  },

  // Each herd starts with nests enough for its hens, where it lives.
  _openingNests(s) {
    const per = this.cfg().nests.hens;
    for (const [key, herd] of this._herds(s)) {
      const hens = herd.filter(m => m.isFemale && m.canMateByAge());
      for (let i = 0; i < hens.length; i += per) {
        const c = hens[i].homeRange, p = this._nestSpot(s, c.x, c.y) || { x: c.x, y: c.y };
        const site = this._makeNest(s, key, p.x, p.y);
        for (const h of hens.slice(i, i + per)) h._homeNest = site;
      }
    }
  },

  // The herd's own plant, growing wild round each of its nests as the run begins (`high.stands`). It
  // seeds itself and ages as what the player plants does (mechanics.favouredSpread, plantLife).
  _openingStands(s) {
    const H = this._high(), S = H && H.stands, t = s.terrain;
    if (!S) return;
    const biomes = (PLACEABLES[S.type] && PLACEABLES[S.type].allowedBiomes) || null, now = placeableWorldClock();
    for (const site of this._nestsOf(s, S.kind)) {
      for (let n = 0, tries = 0; n < S.plants && tries < S.plants * 12; tries++) {
        const a = random(TWO_PI), d = random(12, S.within || 45), x = site.pos.x + Math.cos(a) * d, y = site.pos.y + Math.sin(a) * d;
        if (!s.isInBounds(x, y, 10) || !t.isWalkable(x, y)) continue;
        const biome = t.getBiomeAt(x, y);
        if (!biome || !biome.canHavePlants || (biomes && !biomes.includes(biome.key))) continue;
        const p = new Plant(x, y, S.type, t, biome.key);
        p.favouredSpecies = S.kind; p.growth = 1; p._bornAt = now;
        s.addPlant(p); n++;
      }
    }
  },

  // Ground for a nest near (x, y), clear of the others and of the lakes; null if there is none.
  _nestSpot(s, x, y) {
    const t = s.terrain, gap = (this.cfg().nests.radius) * 2.2, id = t.regionNear ? t.regionNear({ x, y }) : -1;
    for (let r = 0; r <= 150; r += 15) {
      const n = r ? Math.ceil(TWO_PI * r / 30) : 1, a0 = random(TWO_PI);
      for (let i = 0; i < n; i++) {
        const px = x + Math.cos(a0 + i * TWO_PI / n) * r, py = y + Math.sin(a0 + i * TWO_PI / n) * r;
        if (!s.isInBounds(px, py, 40) || !t.canPlace(px, py) || (id >= 0 && t.regionAt(px, py) !== id)) continue;
        if (s.getNearestNestingSite(px, py, gap) || s.placeables.some(p => p.scenery && Math.hypot(p.pos.x - px, p.pos.y - py) < 45)) continue;
        return { x: px, y: py };
      }
    }
    return null;
  },

  // Every grown hen without a nest takes a place at one of her kind's, or waits. One who has gone
  // `settleYears` without makes her own. A hen who has one moves to a nest the player has founded
  // nearby, the best there is (nestingSites.founded), and one who shares moves to an empty one.
  // (nests.newest: to the newest the player founded near her, before any other, once her egg has
  // hatched.)
  _settleHens(s, q) {
    const N = this.cfg().nests, year = Math.floor((s.seasonTurns || 0) / 4);
    for (const m of s.moas) {
      if (!m.alive || !m.isFemale || m._leaving || m._follow || m._boundFor || !m.canMateByAge()) continue;
      const own = m._homeNest && m._homeNest.alive ? m._homeNest : null;
      const near = (n) => Math.hypot(n.pos.x - m.pos.x, n.pos.y - m.pos.y);
      if (own) {
        if (m.isPregnant) continue;
        const newest = N.newest ? this._newestNest(s, m, own.pos) : null;
        if (newest && newest !== own && !this._hasEgg(s, m)) { this._takeNest(m, newest); continue; }
        if (own.playerMade) continue;
        const shared = this._hensAt(s, own).length > 1;
        const better = this._nestsOf(s, m.speciesKey).filter(n => n !== own && near(n) < 240 &&
          this._hensAt(s, n).length < (n.playerMade ? N.hens : shared ? 1 : 0)).sort((a, b) => near(a) - near(b))[0];
        if (better) this._takeNest(m, better);
        continue;
      }
      m._homeNest = null;
      const late = this.layLate(m.speciesKey), reach = late && late.near ? late.near : Infinity;   // (high: none within reach, she makes her own)
      const free = (N.newest && this._newestNest(s, m, m.pos)) ||
        this._nestsOf(s, m.speciesKey).filter(n => near(n) < reach && this._hensAt(s, n).length < N.hens && s.terrain.regionNear(n.pos) === s.terrain.regionNear(m.pos))
        .sort((a, b) => near(a) - near(b))[0];
      if (free) { this._takeNest(m, free); continue; }
      if (m._noNestSince == null) { m._noNestSince = year; continue; }
      if (year - m._noNestSince < N.settleYears && !(reach < Infinity && this._atHome())) continue;
      const p = this._nestSpot(s, m.homeRange.x, m.homeRange.y) || this._nestSpot(s, m.pos.x, m.pos.y);
      if (!p) continue;
      this._takeNest(m, this._makeNest(s, m.speciesKey, p.x, p.y));
      s.game.addNotification(`${this._A(m.speciesKey)} has settled a nest of her own.`, 'success');
    }
  },
  // A grown hen the player has fed (mechanics.tendedPair.settle: Moa._noteTended) and who has no nest
  // takes a place at the nearest of her kind's with room, or makes one where she is, with no wait.
  settleTended(m) {
    if (!this.on() || !this.list || !m.canMateByAge() || m._leaving || m._follow || m._boundFor) return;
    const s = this.game.simulation, N = this.cfg().nests, now = this.game.playTime || 0;
    if (m._settleTry > now) return;   // (a meal is many frames: look again in five seconds at most)
    m._settleTry = now + 300;
    const near = (n) => Math.hypot(n.pos.x - m.pos.x, n.pos.y - m.pos.y);
    const free = (N.newest && this._newestNest(s, m, m.pos)) ||
      this._nestsOf(s, m.speciesKey).filter(n => near(n) < 300 && this._hensAt(s, n).length < N.hens).sort((a, b) => near(a) - near(b))[0];
    if (free) { this._takeNest(m, free); return; }
    const p = this._nestSpot(s, m.pos.x, m.pos.y);
    if (!p) return;
    this._takeNest(m, this._makeNest(s, m.speciesKey, p.x, p.y));
    if (!this._in) s.game.addNotification(`${this._A(m.speciesKey)} you fed has settled a nest.`, 'success');
  },
  // A grown hen in view the player has fed (mechanics.tendedPair.call: Moa._noteTended), in her laying
  // season or the one before, with no grown cock of her kind here but her own kin: one is called from
  // next door, once a year for each kind (_callMate, from tick, outside the Simulation's update).
  wantMate(m) {
    if (!this.on() || !this.list || this._in || this.here < 0 || !m.canMateByAge()) return;
    const s = this.game.simulation, cal = m._calendar && m._calendar(), sm = this.game.seasonManager;
    if (!cal || !sm) return;
    const order = ['summer', 'autumn', 'winter', 'spring'], i = order.indexOf(cal.lay);
    if (sm.currentKey !== cal.lay && sm.currentKey !== order[(i + 3) % 4] && !(this.layLate(m.speciesKey) && sm.currentKey === order[(i + 1) % 4])) return;
    const q = this.list[this.here], year = Math.floor((s.seasonTurns || 0) / 4), called = q.called || (q.called = {});
    if (called[m.speciesKey] === year) return;
    if (s.moas.some(c => c.alive && !c.isFemale && c.speciesKey === m.speciesKey && c.canMateByAge() && !m._isKin(c))) return;
    called[m.speciesKey] = year;
    (this._calls || (this._calls = [])).push(m);
  },
  _callMate(m) {
    const q = this.list[this.here], key = m.speciesKey;
    if (!q || !m.alive) return;
    const came = this._neighbours(q).find(o => this.inside(o.q, (s) => {
      const cocks = s.moas.filter(c => c.alive && !c.isFemale && c.speciesKey === key && c.canMateByAge());
      const c = cocks.filter(x => !x._leaving && !x._follow && this._free(s, x)).sort((a, b) => (a._homeNest ? 1 : 0) - (b._homeNest ? 1 : 0))[0];
      return cocks.length >= 2 && !!c && this._sendOver(s, o.q, c, { q, side: OPPOSITE[o.side] });
    }));
    if (came) this.game.addNotification(`${this._A(key)} is coming from ${this.said(came.q) || 'next door'}.`, 'success');
  },
  // The nest the player founded last for m's kind (Simulation._tryFoundNest: two patches of its
  // plant), within nests.newest of `from` on the same stretch of land, that has room for her (or is
  // hers already) and isn't the kea's; null if none. With room false (a cock, or the young: they
  // take no hen's place), any.
  _newestNest(s, m, from, room = true) {
    const N = this.cfg().nests, t = s.terrain;
    if (!N.newest || !from) return null;
    let best = null, id;
    for (const n of this._nestsOf(s, m.speciesKey)) {
      if (!n.playerMade || n.grove || Math.hypot(n.pos.x - from.x, n.pos.y - from.y) > N.newest) continue;
      if (best && (n.foundedAt ?? 0) < (best.foundedAt ?? 0)) continue;   // (a tie: the later in the list, founded since)
      if (room && n !== m._homeNest && this._hensAt(s, n).length >= N.hens) continue;
      if (s.keaHolds && s.keaHolds(n)) continue;
      if (id === undefined) id = t.regionNear({ x: from.x, y: from.y });
      if (id >= 0 && t.regionNear(n.pos) !== id) continue;
      best = n;
    }
    return best;
  },
  _takeNest(m, site) {
    m._homeNest = site;
    m._noNestSince = null;
    if (this._atHome()) m.homeRange.set(site.pos.x, site.pos.y);
  },
  _atHome() { const k = this.game.seasonManager.currentKey; return k === 'summer' || k === 'spring'; },

  _one(key) { return (this.game._freeplaySpeciesName(key) || key).toLowerCase(); },
  _A(key) { const n = this._one(key); return (/^[aeiou]/.test(n) ? 'An ' : 'A ') + n; },   // ("An upland moa")
  _many(n, key) { return `${n} ${this._one(key)}`; },

  // ---- The walks of the year: down to a glade in autumn, home in spring --------------------------------
  _walks(s, q, sm) {
    const G = this.cfg().glades, k = sm.currentKey, p = sm.progress;
    // (Where the snow lies late, the herd stays by its nests until the laying ends: high.lay.)
    const L = (this._high() || {}).lay, down = L ? Math.max(G.down, L.into) : G.down;
    const cold = (k === 'autumn' && p >= down) || k === 'winter';
    for (const g of s.placeables) {
      if (!g.alive || !g.scenery) continue;
      let n = 0;
      for (const m of s.moas) if (m.alive && g.isInRange(m.pos)) n++;
      g.def.feedingRate = g.def.baseFeedingRate = cold ? G.feed * Math.min(1, G.feeds / Math.max(1, n)) : 0;
    }
    if (cold && q.phase === 'home') { q.phase = 'glade'; this._toGlades(s, q); }
    else if (!cold && q.phase === 'glade') { q.phase = 'home'; this._toHomes(s); }
  },

  // Send a moa to a place between spread/2 and spread from (x, y), unless it is `near` enough already.
  _walkTo(m, x, y, spread, near, why) {
    const a = random(TWO_PI), d = random(spread * 0.5, spread);
    const t = m.terrain;
    let gx = x + Math.cos(a) * d, gy = y + Math.sin(a) * d;
    if (!t.isWalkable(gx, gy)) { gx = x; gy = y; }
    m.homeRange.set(x, y);
    if ((m.pos.x - x) ** 2 + (m.pos.y - y) ** 2 < near * near) return false;
    m._boundFor = { x: gx, y: gy, r: 26, tries: YEAR_CROSSING.WALK_TRIES, pace: this.cfg().glades.pace, why,
                    gain: (YEAR_CROSSING.cfg() || {}).walkGain };   // (Moa._keepWalking)
    m.isMigrating = false;   // (a drift of its own gives way to the walk: Moa._keepWalking)
    return true;
  },

  // Those who go together: a kind's birds round one nest.
  _toGlades(s, q) {
    const t = s.terrain, glades = s.placeables.filter(p => p.alive && p.scenery);
    if (!glades.length) return;
    const load = new Map(glades.map(g => [g, 0])), told = [];
    for (const [key, herd] of this._herds(s)) {
      const groups = new Map();
      for (const m of herd) {
        if (m._leaving || m._follow) continue;
        const n = this._homeOf(s, m);
        if (!groups.has(n)) groups.set(n, []);
        groups.get(n).push(m);
      }
      for (const [, group] of groups) {
        const c = group[0].pos, id = t.regionNear(c);
        const best = glades.filter(g => t.regionNear({ x: g.pos.x + G_SHORE, y: g.pos.y }, 'now', 4) === id)
          .map(g => ({ g, score: Math.hypot(g.pos.x - c.x, g.pos.y - c.y) + load.get(g) * 22 })).sort((a, b) => a.score - b.score)[0];
        if (!best || best.score > 420) continue;   // (too far, or too crowded: they winter where they are)
        load.set(best.g, load.get(best.g) + group.length);
        let off = 0;
        for (const m of group) if (this._walkTo(m, best.g.pos.x, best.g.pos.y, best.g.def.ring, best.g.radius * 0.9, 'glade')) off++;
        if (off && (this.game.freeplayFocus || []).includes(key)) told.push(key);
      }
    }
    if (told.length) s.game.addNotification(`The ${this._one(told[0])} set off for the glade.`, 'info');
  },

  // Where a moa belongs in the warm half of the year: its nest; its mother's while it is small;
  // else the newest nest the player founded near it (nests.newest), or the nearest nest of its
  // kind; else the ground it was on.
  _homeOf(s, m) {
    const own = m._homeNest && m._homeNest.alive ? m._homeNest : null;
    if (own) return own;
    const y = m._calYears(), mum = m.mother;
    if (y != null && y < 2 && mum && mum.alive && mum._homeNest && mum._homeNest.alive) return mum._homeNest;
    const from = m._summer || m.homeRange;
    const newest = this.cfg().nests.newest ? this._newestNest(s, m, from, false) : null;
    if (newest) return newest;
    const ns = this._nestsOf(s, m.speciesKey).sort((a, b) => Math.hypot(a.pos.x - from.x, a.pos.y - from.y) - Math.hypot(b.pos.x - from.x, b.pos.y - from.y));
    return ns[0] || null;
  },

  _toHomes(s) {
    for (const m of s.moas) {
      if (!m.alive || m._leaving || m._follow) continue;
      const n = this._homeOf(s, m);
      if (n) this._walkTo(m, n.pos.x, n.pos.y, n.radius * 0.8, n.radius + 12, 'home');
    }
  },

  // One who has come in over the edge and reached the glade goes on, rested, to the others of its
  // kind, if there are any.
  _onward(s) {
    if (!this._atHome()) return;
    for (const m of s.moas) {
      if (!m.alive || !m._newcomer || m._boundFor || m._leaving) continue;
      if ((m._newcomer += 1) < 8) continue;   // (about eight seconds by the water)
      m._newcomer = 0;
      const n = this._homeOf(s, m);
      if (n && s.terrain.regionNear(n.pos) === s.terrain.regionNear(m.pos)) this._walkTo(m, n.pos.x, n.pos.y, n.radius, n.radius + 12, 'home');
    }
  },

  // ---- The glades --------------------------------------------------------------------------------------
  // As the land is made (TerrainGenerator.featurePlanner): pick each quadrant's glades and return
  // them as lakes for the ground. Level ground in the forest belt, on the quadrant's main stretch
  // of land, well apart. When the ice has reshaped the land they stay where they were if that
  // ground still serves, and else the nearest that does.
  planGlades(t) {
    const G = this.cfg().glades, W = t.viewW, H = t.viewH, st = 10, out = [], was = this.glades;
    const cols = Math.floor(W / st), rows = Math.floor(H / st), N = cols * rows;
    const Z = this.cfg().trueGround && this._size;   // (trueGround: where they were on the land, not in the window)
    this.glades = [];
    t._quadOrder.forEach(([qc, qr], qi) => {
      const ox = qc * t._pitchX, oy = qr * t._pitchY, elev = new Float32Array(N), walk = new Uint8Array(N);
      for (let i = 0; i < N; i++) {
        const e = elev[i] = t.getElevation(ox + ((i % cols) + 0.5) * st, oy + (((i / cols) | 0) + 0.5) * st);
        walk[i] = t.getBiomeFromElevation(e).walkable ? 1 : 0;
      }
      const land = labelLandRegions(walk, cols, rows), mine = this.glades[qi] = [], m = Math.ceil(G.margin / st), rr = Math.ceil(G.r * 2 / st);
      for (let n = 0; n < G.count; n++) {
        const g0 = was && was[qi] && was[qi][n], want = G.heights[n % G.heights.length];
        const old = g0 && Z ? { u: (g0.u * Z.w + qc * (Z.px - t._pitchX)) / W, v: (g0.v * Z.h + qr * (Z.py - t._pitchY)) / H } : g0;
        let best = -1, bestScore = -Infinity;
        // (A steep or broken quadrant: the first one is looked for again with less asked of it.)
        for (let ease = 0; ease < (n ? 1 : 3) && best < 0; ease++) for (let r = m; r < rows - m; r++) for (let c = m; c < cols - m; c++) {
          const i = r * cols + c, e = elev[i];
          if (land.ids[i] !== land.largest || land.largest < 0 || e < 0.2 - ease * 0.04 || e > 0.5 + ease * 0.08) continue;
          const x = (c + 0.5) * st, y = (r + 0.5) * st;
          if (mine.some(g => Math.hypot(g.u * W - x, g.v * H - y) < G.apart)) continue;
          let rough = 0, shut = 0;
          for (let k = 0; k < 8; k++) {
            const j = (r + Math.round(Math.sin(k * 0.785) * rr)) * cols + c + Math.round(Math.cos(k * 0.785) * rr);
            rough = Math.max(rough, Math.abs(elev[j] - e));
            if (land.ids[j] !== land.largest) shut++;
          }
          if (shut > 1 + ease * 2) continue;
          const score = -rough * 25 - Math.abs(e - want) * 12 - (old ? Math.hypot(old.u * W - x, old.v * H - y) / 40 : 0);
          if (score > bestScore) { bestScore = score; best = i; }
        }
        if (best < 0) continue;
        const x = ((best % cols) + 0.5) * st, y = (((best / cols) | 0) + 0.5) * st;
        let level = 1;
        for (let k = 0; k < 16; k++) for (const d of [0, G.r * 0.5, G.r]) {
          level = Math.min(level, t.getElevation(ox + x + Math.cos(k / 16 * TWO_PI) * d, oy + y + Math.sin(k / 16 * TWO_PI) * d));
        }
        mine.push({ u: x / W, v: y / H, r: G.r });
        out.push({ type: 'tarn', x: ox + x, y: oy + y, r: G.r, level: level - 0.006 });
      }
    });
    return out;
  },

  // A glade's effect on the moa: a waterhole that belongs to the land. The water slows hunger and
  // draws moa in from close by in the cold months; the food is the plants round it.
  _makeGlades(s, q) {
    const G = this.cfg().glades, t = s.terrain, W = t.mapWidth, H = t.mapHeight;
    const base = Object.assign({}, PLACEABLES.waterhole, {
      name: 'Glade', description: 'Water and green food through the winter', cost: 0, hungerSlowdown: 0.7, feedingRate: 0, baseFeedingRate: 0,
      attractsMoa: true, attractionStrength: 1, attractsBirds: true, birdDrawRadius: 220, birdVisitChance: 0.2, birdHungerSlowdown: 0.6,
      minSpacing: 20, ring: 40, seasonalBonus: { summer: 0.3, autumn: 1, winter: 1, spring: 0.3 } });
    const mine = (this.glades && this.glades[q.i]) || [];
    // Open ground round the water: no tall tree stands there, nor to the south of it, where its
    // crown would hide the lake. None grows up there later either (Simulation.addPlant).
    const shut = (p) => PORTRAIT_PLANTS.has(p.type) && mine.some(g => {
      const dx = Math.abs(p.pos.x - g.u * W), dy = p.pos.y - g.v * H;
      return dx < G.reach * 0.8 && dy > -G.reach * 0.5 && dy < G.reach * 1.6;
    });
    for (const l of [s.plants, s.treePlants, s.groundPlants]) this._thin(l, p => !shut(p));
    s._openGround = shut;
    for (const g of mine) {
      const x = g.u * W, y = g.v * H;
      const w = s.addPlaceable(x, y, 'waterhole', { quiet: true });
      w.def = Object.assign({}, base); w.radius = G.reach; w.radiusSq = G.reach * G.reach;
      w.standing = w.scenery = true; w.life = w.maxLife = 1;
      w.updateSeasonalBonus();
      const kinds = Object.entries(G.food).flatMap(([k, n]) => Array(n).fill(k)), n = kinds.length, a0 = random(TWO_PI);
      // (Shuffled by hand: a sort on random() comes out differently in different browsers.)
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(random(i + 1)), k = kinds[i]; kinds[i] = kinds[j]; kinds[j] = k; }
      kinds.forEach((kind, i) => {
        for (let tries = 0; tries < 10; tries++) {
          const a = a0 + (i + random(0.1, 0.9)) / n * TWO_PI, d = random(g.r + 7, G.reach * 0.9);
          const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
          if (!t.isWalkable(px, py)) continue;
          const p = new Plant(px, py, kind, t, t.getBiomeAt(px, py).key);
          p.isSpawned = true; p.parentPlaceable = w;   // (it keeps through the winter, as planted food does)
          s.addPlant(p);   // (not one of w.spawnedPlants: the margin still feeds when these are eaten down)
          return;
        }
      });
    }
    s.markPlantGridDirty();
  },

  // ---- The spillover ------------------------------------------------------------------------------------
  // The quadrants that share an edge with q, as [{ q, side }] (the side of q they lie on).
  _neighbours(q) {
    return this.list.filter(o => Math.abs(o.col - q.col) + Math.abs(o.row - q.row) === 1)
      .map(o => ({ q: o, side: YEAR_CROSSING.sideOf(o.col, o.row, q.col, q.row) }));
  },

  _hasEgg(s, m) { return s.eggs.some(e => e.alive && !e.hatched && e.mother === m); },
  _small(m) { const y = m._calYears(); return y != null && y < 2; },
  _kids(s, m) { return s.moas.filter(k => k.alive && k.mother === m && this._small(k)); },
  _free(s, m) { return m.alive && !m._leaving && !m._follow && !m._boundFor && !m.isPregnant && m.canMateByAge() && !this._hasEgg(s, m); },

  // Each spring, the young who have come of age and have no nest to settle at, and some from any
  // herd that is full, go over to a neighbouring quadrant.
  _spill(s, q) {
    const S = this.cfg().spill, focus = (q.i === this.here && this.game.freeplayFocus) || [];
    for (const [key, herd] of this._herds(s)) {
      const limit = focus.includes(key) ? S.focusAbove : S.above;
      const bornHere = herd.filter(m => m._bornTurn != null && this._free(s, m) && !m._homeNest).sort((a, b) => a._bornTurn - b._bornTurn);
      let go = Math.max(0, herd.length - limit);
      if (!go && herd.length >= 4 && !focus.includes(key) && bornHere.length && random() < S.youngLeave) go = 1;
      go = Math.min(go, S.maxPerYear);
      const rest = herd.filter(m => !bornHere.includes(m) && this._free(s, m)).sort((a, b) => (a._homeNest ? 1 : 0) - (b._homeNest ? 1 : 0));
      // (With toFood, a place's favoured plants count as room: so many of them, one moa fewer.)
      const room = (i, n) => S.toFood ? n - this.favoured(i, key) / S.toFood : n;
      const here = room(q.i, herd.length);
      for (const m of bornHere.concat(rest).slice(0, go)) {
        const to = this._neighbours(q).map(n => ({ ...n, n: room(n.q.i, this.count(n.q.i, key)) })).sort((a, b) => a.n - b.n);
        for (const n of to) {
          if (n.n >= here) break;
          if (this._sendOver(s, q, m, n)) {
            if (typeof NICHES !== 'undefined') NICHES.setOut(m, q, n, 'grown');
            s.game.addNotification(`A grown ${this._one(key)} leaves for ${this.said(n.q) || 'the country to the ' + n.side}.`, 'info');
            break;
          }
        }
      }
    }
  },

  // Each autumn, as the herds gather at the glades: see "the lonely" at the top.
  _matchLonely() {
    const kinds = new Set((this.game.activeSpecies && this.game.activeSpecies.moa) || []);
    const grown = (s, key, hen) => s.moas.filter(m => m.alive && m.speciesKey === key && m.isFemale === hen && !m._leaving && !m._follow && m.canMateByAge());
    const kin = this.cfg().mates === 'kin';
    for (const key of kinds) for (const q of this.list) {
      let [hens, cocks] = this.inside(q, (s) => [grown(s, key, true).length, grown(s, key, false).length]);
      // (A settled hen with no cock but her own kin: a cock from next door, never from beyond.)
      let kinOnly = false;
      if (kin && hens && cocks) {
        kinOnly = this.inside(q, (s) => { const cs = grown(s, key, false); return grown(s, key, true).some(h => h._homeNest && h._homeNest.alive && !cs.some(c => !h._isKin(c))); });
        if (kinOnly) cocks = 0;
      }
      if (hens && cocks) continue;
      if (!hens && !cocks && !this.cfg().recolonise) continue;   // (none of the kind lives there)
      const hen = !hens;   // (the one that is missing)
      const told = (text) => { if (q.i === this.here) this.game.addNotification(text, 'info'); };
      const came = this._neighbours(q).find(o => !this._keptInView(o.q, key) && this.inside(o.q, (s) => {
        const some = grown(s, key, hen), mates = grown(s, key, !hen).length;
        if (!some.length || (some.length < 2 && mates)) return false;
        const m = some.filter(x => this._free(s, x)).sort((a, b) => (a._homeNest ? 1 : 0) - (b._homeNest ? 1 : 0))[0];
        return !!m && this._sendOver(s, o.q, m, { q, side: OPPOSITE[o.side] });
      }));
      if (came) { told(`${this._A(key)} is coming from ${this.said(came.q) || 'next door'}.`); continue; }
      if (kinOnly || this.nextDoorOnly(key)) continue;   // (late in the hardening, none come from far off)
      this.inside(q, (s) => {
        const m = s._createFromRegistry('moa', key, 0, 0, Moa);
        if (!m) return;
        m.isFemale = hen; m._sim = s; m.age = MOA_AGE.ADULT_MIN + 1;
        const shared = this._neighbours(q).map(o => o.side), sides = ['north', 'east', 'south', 'west'].sort((a, b) => shared.includes(a) - shared.includes(b));
        const side = sides.find(d => YEAR_CROSSING.entry(s, d, 0.5)) || sides[0];
        this._comeIn(s, m, 0.5, 0.5, side);
      });
      told(`${this._A(key)} has come from far off.`);
    }
  },

  // With keepHerd, the year's own kinds in the quadrant in view stay there: none is sent next door,
  // to a lonely moa (_matchLonely) or as a pair late in the hardening (_pairFromNextDoor). Without
  // it the herd the player is keeping can walk off the land, and the run ends with it: in Hard
  // years, seed 77, the last two little bush moa in view, a hen and her chick, left in autumn to be
  // a lonely cock's mate next door.
  _keptInView(q, key) { return !!this.cfg().keepHerd && q.i === this.here && (this.game.freeplayFocus || []).includes(key); },

  // Set a moa (and her chicks) walking for the edge on `side`, then over it. False if she can't get there.
  _sendOver(s, q, m, { q: to, side }) {
    const exit = this._exit(s, side, m);
    if (!exit) return false;
    for (const b of [m, ...this._kids(s, m)]) {
      b.beginLeaving(exit.x, exit.y);
      b._leaving.onEdge = (x) => this._overEdge(x, q, to, side);
    }
    return true;
  },

  // The point of the edge on `side` nearest the moa, on the stretch of land it stands on.
  _exit(s, side, m) {
    const t = s.terrain, W = t.mapWidth, H = t.mapHeight, id = t.regionNear(m.pos);
    const across = side === 'east' || side === 'west', len = across ? H : W;
    for (let inset = 14; inset <= 86; inset += 24) {
      let best = null, bestD = Infinity;
      for (let k = 16; k <= len - 16; k += 8) {
        const p = across ? { x: side === 'east' ? W - inset : inset, y: k } : { x: k, y: side === 'south' ? H - inset : inset };
        if (id < 0 ? !t.isWalkable(p.x, p.y) : t.regionAt(p.x, p.y) !== id) continue;
        const d = Math.hypot(p.x - m.pos.x, p.y - m.pos.y);
        if (d < bestD) { bestD = d; best = p; }
      }
      if (best) return best;
    }
    return null;
  },

  // At the edge: out of this quadrant. It comes in next door a moment later (_cross), once
  // nothing here is still after it or beside it.
  _overEdge(m, from, to, side) {
    const t = m.terrain;
    this._transit.push({ m, from, to, side: OPPOSITE[side], u: m.pos.x / t.mapWidth, v: m.pos.y / t.mapHeight, wait: 90 });
    m._leaving = null; m._leaveTarget = null;
    m.alive = false; m.causeOfDeath = 'crossed';
  },

  _cross(dt) {
    if (!this._transit.length) return;
    const due = [];
    for (const c of this._transit) if ((c.wait -= dt) <= 0) due.push(c);
    if (!due.length) return;
    this._transit = this._transit.filter(c => c.wait > 0);
    for (const c of due) {
      this.inside(c.from, (s) => { this._thin(s.moas, m => m !== c.m); s._invalidateCache(); });
      c.from.out++; c.to.in++;
      this.inside(c.to, (s) => {
        c.m.alive = true; c.m.causeOfDeath = null;
        const V = c.m._visit;   // (passing through, or on its way home from it: NICHES)
        if (V) c.m._visit = NICHES.landed(V, c.to);
        this._comeIn(s, c.m, c.u, c.v, c.side, c.m._visit && c.m._visit.goal);
        if (c.m._visit) NICHES.tellCome(s, c.m, c.side);
        else if (!this._small(c.m)) s.game.addNotification(`${this._A(c.m.speciesKey)} walks in from the ${c.side}.`, 'info');
      });
    }
  },

  // (goal { x, y, ring }: the patch it was drawn by, in place of a glade.)
  _comeIn(s, m, u, v, side, goal = null) {
    YEAR_CROSSING.walkIn(s, [{ m, u, v }], side, goal || this._restingPlace(s, { side, u, v }));
    m._newcomer = 1;
    s._invalidateCache();
  },

  // Where someone coming in over an edge makes for: the nearest glade to where they come in that
  // can be walked to. null: none can, and they look for ground their kind likes.
  _restingPlace(s, { side, u, v }) {
    const t = s.terrain, along = side === 'east' || side === 'west' ? v : u, e = YEAR_CROSSING.entry(s, side, along);
    if (!e) return null;
    const id = t.regionNear(e);
    const g = s.placeables.filter(p => p.alive && p.scenery && t.regionNear({ x: p.pos.x + G_SHORE, y: p.pos.y }, 'now', 4) === id)
      .sort((a, b) => Math.hypot(a.pos.x - e.x, a.pos.y - e.y) - Math.hypot(b.pos.x - e.x, b.pos.y - e.y))[0];
    return g ? { x: g.pos.x, y: g.pos.y, ring: g.def.ring } : null;
  },

  // Where those who come into the high quadrant with the view go (`high.lay.near`): the nearest nest of
  // their kind within reach of where they come in, or null: ground that suits them (YEAR_CROSSING.walkIn).
  _straightHome(s, key, { side, u, v }) {
    const t = s.terrain, e = YEAR_CROSSING.entry(s, side, side === 'east' || side === 'west' ? v : u);
    if (!e) return null;
    const id = t.regionNear(e), far = (n) => Math.hypot(n.pos.x - e.x, n.pos.y - e.y);
    const n = this._nestsOf(s, key).filter(n => far(n) < this.layLate(key).near && t.regionNear(n.pos) === id).sort((a, b) => far(a) - far(b))[0];
    return n ? { x: n.pos.x, y: n.pos.y } : null;
  },

  // Up to three birds from each full flock fly over to the neighbour with the fewest (the most room), or, when
  // the neighbours are as full, away over the edge of the land. (Not the year's own kind, in view.)
  _spillBirds(s, q) {
    const focus = (q.i === this.here && this.game.freeplayFocus) || [], flat = this.cfg().spill.birdsAbove;
    // (How many the place keeps: under Refugia, as many as its forest feeds. NICHES.flockRoom.)
    const room = (sim, key, q) => (typeof NICHES !== 'undefined' && NICHES.on() ? NICHES.flockRoom(sim, key, q) : null) ?? flat;
    for (const key in s.otherEntities) {
      const flock = s.otherEntities[key].filter(b => b.alive && !b._visit), most = room(s, key, q);
      if (flock.length <= most || focus.includes(key)) continue;
      const near = this._neighbours(q).map(o => ({ ...o, n: this.count(o.q.i, key), most: room(this._stateOf(o.q.i), key, o.q) })).sort((a, c) => (a.n - a.most) - (c.n - c.most));
      const away = { q: null, side: ['north', 'east', 'south', 'west'].find(d => !near.some(o => o.side === d)) };
      flock.filter(b => b.isFlyer && b.mature && !b._away).slice(0, Math.min(3, flock.length - most))
        .forEach((b, i) => {
          const to = near[0] && near[0].n + i < near[0].most ? near[0] : away;
          if (typeof NICHES !== 'undefined') NICHES.setOut(b, q, to, 'grown');
          this._flyOver(b, q, to);
        });
    }
  },

  // ---- Forest Seed (mechanics.forestSeed { step, cap, draw: { kind, perYear } }) --------------------
  // One set down by the player in the quadrant in view (Simulation.addPlaceable). The quadrant is
  // given forest: its forest band reaches `step` further, up to `cap`, from the next time the land is
  // made (TerrainGenerator.forestGain: an endless run's next loop, when the view is next here). And
  // its kind (kākā) come for it this year: one from the neighbour with the most to spare, flying in
  // over the edge, or else one from beyond the land; `perYear` at most, never past the ceiling.
  // (birds { kinds, full, least }: how far it spreads goes by the birds here that carry seed:
  // seedShare. draw.beyond false: a bird comes only from a neighbour with one to spare.)
  forestSeeded(s) {
    const F = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.forestSeed;
    const q = this.list && this.list[this.here], t = s.terrain;
    if (!F || !q || this._in) return;
    const area = q.col + ',' + q.row, G = t.forestGain || (t.forestGain = {});
    const share = this.seedShare(s);
    if (F.step) G[area] = Math.min(F.cap || 0.05, (G[area] || 0) + F.step * (share ? share.k : 1));
    const D = F.draw;
    if (!D) return;
    const key = D.kind || 'kaka', game = this.game;
    if (q._seedYear !== game.cycle) { q._seedYear = game.cycle; q._seedDraws = 0; }
    const flat = (LEVEL_MECHANICS.birdMaxPopulation || {})[key] || 9, cap = (typeof NICHES !== 'undefined' && NICHES.on() ? NICHES.flockRoom(s, key) : null) ?? flat;
    if (q._seedDraws >= (D.perYear || 2) || this.count(q.i, key) + q._seedDraws >= cap) return;
    q._seedDraws++;
    const floor = (YEAR_CROSSING.cfg().floors || {}).bird || 2, name = this._one(key);
    const near = this._neighbours(q).map(o => ({ ...o, n: this.count(o.q.i, key) })).filter(o => o.n > floor).sort((a, b) => b.n - a.n)[0];
    let sent = false;
    if (near) {
      this.inside(near.q, (n) => {
        const b = (n.otherEntities[key] || []).find(b => b.alive && b.isFlyer && b.mature && !b._away);
        if (b && typeof NICHES !== 'undefined') NICHES.setOut(b, near.q, { q, side: OPPOSITE[near.side] }, 'drawn');
        if (b) { this._flyOver(b, near.q, { q, side: OPPOSITE[near.side] }); sent = true; }
      });
    }
    if (sent) game.addNotification(`A ${name} from ${this.said(near.q) || 'the ' + near.side} is on its way.`, 'success');
    else if (D.beyond === false) q._seedDraws--;   // (none next door to spare: nobody comes)
    else {
      const side = ['north', 'east', 'south', 'west'].find(d => !this._neighbours(q).some(o => o.side === d)) || 'west';
      YEAR_CROSSING.birdsArrive(s, [{ key, who: null, u: random(0.2, 0.8), v: random(0.2, 0.8) }], {}, side);
      s._invalidateCache && s._invalidateCache();
      game.addNotification(`A ${name} comes in from beyond the land.`, 'success');
    }
  },

  // How far a Forest Seed can spread in this quadrant (forestSeed.birds { kinds, full, least }; null
  // where it isn't in force): by the birds in it that fly and carry seed. `full` of them spread it as far
  // as it goes; each fewer, less; with none it still takes `least` of that. { n, of, k }.
  seedShare(s) {
    const B = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.forestSeed && LEVEL_MECHANICS.forestSeed.birds;
    if (!B || !s) return null;
    let n = 0;
    for (const k of B.kinds) for (const b of s.otherEntities[k] || []) if (b.alive && b.isFlyer && !b._away) n++;
    const least = B.least ?? 0.25;
    return { n, of: B.full, k: least + (1 - least) * Math.min(1, n / B.full) };
  },

  _flyOver(b, from, { q: to, side }) {
    const t = b.terrain, W = t.mapWidth, H = t.mapHeight, all = this;
    const x = side === 'east' ? W - 6 : side === 'west' ? 6 : b.pos.x, y = side === 'south' ? H - 6 : side === 'north' ? 6 : b.pos.y;
    let left = 3000;   // (a bird that can't get there goes all the same)
    b._away = true;
    b.state = KERERU_STATE.FLYING;
    b.behave = function (s, mauri, sm, dt) {
      this._grounded = false;
      this.applyForce(this.seekPoint(x, y, 1));
      if ((left -= dt) > 0 && Math.hypot(this.pos.x - x, this.pos.y - y) > 24) return;
      this.alive = false;
      from.out++;
      if (!to) return;
      const who = YEAR_CROSSING.birdIdentity(this), u = this.pos.x / W, v = this.pos.y / H, key = this.speciesKey;
      const V = this._visit;
      to.in++;
      all._flights.push(() => all.inside(to, (n) => {
        if (V) who._visit = NICHES.landed(V, to);
        YEAR_CROSSING.birdsArrive(n, [{ key, who, u, v }], {}, OPPOSITE[side]);
        if (who._visit) NICHES.tellCome(n, n.otherEntities[key][n.otherEntities[key].length - 1], OPPOSITE[side]);
      }));
    };
  },

  // ---- The turn of the year: who comes on with you ------------------------------------------------------
  // From the middle of spring, in the quadrant in view: as many as the year has earned so far set
  // off for the edge the view will go over, and wait there. (breedersStay: once this spring's
  // pairs have hatched their eggs, and never one of those pairs.)
  _muster(s, q) {
    const game = this.game, F = this.cfg().followers, sm = game.seasonManager;
    if (sm.currentKey !== 'spring' || sm.progress < F.setOff) return;
    if (F.breedersStay && this._hatchWait(s, q, sm)) return;
    const next = this.list[(q.i + 1) % this.list.length];
    const side = YEAR_CROSSING.sideOf(next.col, next.row, q.col, q.row);
    const met = (game.goals || []).filter(g => g.achieved).length;
    const want = Math.min(F.max, F.base + F.perGoal * met);
    const party = s.moas.filter(m => m.alive && m._follow && !this._small(m));
    let sent = 0;
    while (party.length < want) {
      const m = this._pickFollower(s, party, side);
      if (!m) break;
      const exit = this._exit(s, side, m);
      if (!exit) break;
      for (const b of [m, ...this._kids(s, m)]) {
        b._follow = true;
        b._boundFor = null;
        b.beginLeaving(exit.x + random(-12, 12), exit.y + random(-12, 12));
        b._leaving.onEdge = (x) => { x._leaving = x._leaveTarget = null; x.homeRange.set(x.pos.x, x.pos.y); };   // (it feeds and hides there as anywhere)
      }
      party.push(m);
      sent++;
    }
    if (sent) {
      game.addNotification(party.length === sent
        ? `${sent === 1 ? 'A moa sets' : sent + ' moa set'} off for the ${side} edge, to go on with you.`
        : `${sent === 1 ? 'One more moa joins' : sent + ' more moa join'} you.`, 'success');
    }
  },

  // Who will go on with the view next summer, for the panel under the goals (GameUI.renderMigration-
  // Panel): those waiting at the edge, and, until as many as the year has earned have set off, who
  // would go if the year ended now (the choice _muster makes, bar finding a way to the edge).
  // { list: [{ m, set, kids }], want, max, perGoal }, worked out twice a second; null where no
  // quadrants live on.
  migrants() {
    const game = this.game, s = game && game.simulation;
    if (!this.on() || !this.list || this.here < 0 || this._in || !s) return null;
    const c = this._mig;
    if (c && c.s === s && c.cycle === game.cycle && frameCount >= c.at && frameCount - c.at < 30) return c.v;
    const F = this.cfg().followers;
    const met = (game.goals || []).filter(g => g.achieved).length;
    const want = Math.min(F.max, F.base + F.perGoal * met);
    const party = s.moas.filter(m => m.alive && m._follow && !this._small(m));
    const list = party.map(m => ({ m, set: true }));
    const skip = new Set(party), pick = party.slice();
    while (pick.length < want) {
      const m = this._pickFollower(s, pick, null, skip);
      if (!m) break;
      skip.add(m); pick.push(m); list.push({ m, set: false });
    }
    for (const o of list) o.kids = this._kids(s, o.m).length;
    // (breedersStay: the panel says the pairs that breed stay, and, while the muster waits on their
    // eggs, that the rest go as those hatch.)
    const B = F.breedersStay, sm = game.seasonManager;
    const v = { list, want, max: F.max, perGoal: F.perGoal, stay: !!B,
                waiting: !!B && sm.currentKey === 'spring' && sm.progress >= F.setOff && this._waiting(s, this.list[this.here], sm) };
    this._mig = { s, cycle: game.cycle, at: frameCount, v };
    return v;
  },

  // The next to go: of the kind next year is about if any can be spared, else of this year's.
  // Grown young without a nest before settled birds, and cocks and hens in turn. (With skip, a
  // look ahead for migrants(): those in it are taken as gone, and the way to the edge isn't sought.)
  _pickFollower(s, party, side, skip) {
    const game = this.game, F = this.cfg().followers;
    const zone = (c) => { const z = game._moaZoneForCycle(c); return z && z.moa; };
    const now = zone(game.cycle), next = zone(game.cycle + 1);
    const hens = party.filter(m => m.isFemale).length;
    const B = F.breedersStay, turns = s.seasonTurns || 0;
    for (const key of new Set([next, now])) {
      if (!key) continue;
      const herd = s.moas.filter(m => m.alive && m.speciesKey === key && !m._follow && !(skip && skip.has(m)));
      if (herd.length <= (key === now ? F.keep : F.keepOther)) continue;
      // (A moa courting or mating in spring still goes: going on with the view comes first, and it
      // lets its mate go. One carrying an egg, or with one in a nest, stays with it. With
      // breedersStay, mating comes first: a moa that has mated this spring, or is mating, stays,
      // and one courting goes last.)
      const c = herd.filter(m => !m._leaving && !m.isPregnant && !this._small(m) && !this._hasEgg(s, m) &&
        !(B && this._bred(m, turns)) && (skip || this._exit(s, side, m)));
      if (!c.length) continue;
      const rank = (m) => (m._homeNest ? 2 : 0) + (this._kids(s, m).length ? 2 : 0) + (m.isFemale === (hens * 2 <= party.length) ? 0 : 1) +
        (B && m.targetMate ? 4 : 0);
      return c.sort((a, b) => rank(a) - rank(b))[0];
    }
    return null;
  },

  // ---- A pair that breeds in spring stays behind (followers.breedersStay) ------------------------------
  // The kinds the followers come from in the quadrant in view: next year's moa, and this year's
  // (as _pickFollower). Worked out once a year.
  _herdKinds() {
    const g = this.game, c = this._hk;
    if (c && c.cycle === g.cycle) return c.kinds;
    const zone = (n) => { const z = g._moaZoneForCycle(n); return z && z.moa; };
    const kinds = [...new Set([zone(g.cycle + 1), zone(g.cycle)])].filter(Boolean);
    this._hk = { cycle: g.cycle, kinds };
    return kinds;
  },
  // Mated this season (Moa.completeMating), or mating now.
  _bred(m, turns) { return m._matedTurn === turns || !!m.matingPartner; },
  // Whether m, in the quadrant in view, may court from the first day of its spring laying season
  // (Moa._calendarAllows), not its calendar's usual start: so the herd's pairs form before the muster.
  mateEarly(m) {
    if (!this.on() || !this.list || this._in || this.here < 0) return false;
    return !!this.cfg().followers.breedersStay && this._herdKinds().includes(m.speciesKey);
  },
  // Whether m is one of a pair of the herd's kinds in view that has bred this spring, and so stays
  // when the others go on with the view (for its label: Moa.describe).
  staysToBreed(m) {
    if (!this.on() || !this.list || this._in || this.here < 0 || !this.cfg().followers.breedersStay) return false;
    const s = this.game.simulation, sm = this.game.seasonManager;
    return sm.currentKey === 'spring' && m._matedTurn === (s.seasonTurns || 0) && this._herdKinds().includes(m.speciesKey);
  },
  // As the muster comes due: the hens of the herd's kinds who mated this spring and have yet to hatch
  // an egg are noted, and the muster waits until the last of those eggs has hatched (or been lost),
  // or spring is `latest` of the way through. (A pair that mates later doesn't hold it back.) true
  // while it waits.
  _hatchWait(s, q, sm) {
    const B = this.cfg().followers.breedersStay, turns = s.seasonTurns || 0;
    if (sm.progress >= (B.latest ?? 0.7)) return false;
    let w = q._hatchWait;
    if (!w || w.turn !== turns) {
      const kinds = this._herdKinds();
      w = q._hatchWait = { turn: turns, told: false,
        hens: s.moas.filter(m => m.alive && m.isFemale && kinds.includes(m.speciesKey) && m._matedTurn === turns && (m.isPregnant || this._hasEgg(s, m))) };
    }
    if (!this._waiting(s, q, sm)) return false;
    if (!w.told) {
      w.told = true;
      this.game.addNotification('The moa that mated this spring stay with their nests. The others set off as the eggs hatch.', 'info');
    }
    return true;
  },
  _waiting(s, q, sm) {
    const B = this.cfg().followers.breedersStay, w = q && q._hatchWait;
    if (!B || !w || w.turn !== (s.seasonTurns || 0) || sm.progress >= (B.latest ?? 0.7)) return false;
    w.hens = w.hens.filter(h => h.alive && (h.isPregnant || this._hasEgg(s, h)));
    return w.hens.length > 0;
  },

  // The view moves on (Simulation.unloadAreaEntities, the old quadrant faded out): the followers
  // are taken up, and the rest are left to their lives.
  leave(sim) {
    const q = this.list[this.here], t = sim.terrain;
    const go = sim.moas.filter(m => m.alive && m._follow);
    this._party = { from: q, moas: go.map(m => ({ m, u: m.pos.x / t.mapWidth, v: m.pos.y / t.mapHeight })) };
    this._thin(sim.moas, m => !m._follow);
    for (const e of sim.eagles) if (e.target && e.target._follow) { e.target = null; e.hunting = false; }
    for (const m of sim.moas) for (const f of ['targetMate', 'matingPartner']) if (m[f] && m[f]._follow) m[f] = null;
    // What was the player's to mind is the place's own from here: storms blow over, raids are off.
    for (const r of RAIDS.list) { r.done = true; if (r.onCancel) r.onCancel(); }
    RAIDS.list = []; RAIDS.quiet = 0;
    q.raids = []; q.raidQuiet = 0;
    this._thin(sim.placeables, p => p.type !== 'Storm');
    sim.dynamicFloors = this._floorsFor(sim);
    sim.boomSpecies = null;
    q.region = t._regionCache; q.left = this._counts(sim); q.leftYear = Math.floor((sim.seasonTurns || 0) / 4);
    this._store(sim, q.state);
    this._load(sim, this._blank(this.game));
    t._regionCache = {};
    this.here = -1;
    this._seen = null;
    if (this.game.clearSelection) this.game.clearSelection();
  },

  // The view has come to rest over the next quadrant (Simulation.spawnAreaEntities).
  arrive(sim) {
    const game = this.game, t = sim.terrain, C = YEAR_CROSSING.cfg(), party = this._party;
    const i = t._quadOrder.findIndex(([c, r]) => c === t.activeCol && r === t.activeRow), q = this.list[i];
    if (this._land !== t.heightMap) this._reshape();
    while (this._refits.length) this._refitNext();
    this._load(sim, q.state);
    t._regionCache = q.region;
    // (A raid counting down here out of view goes on in view: its kea are still at it.)
    RAIDS.list = q.raids || []; RAIDS.quiet = q.raidQuiet || 0;
    q.raids = []; q.raidQuiet = 0;
    this.here = i;
    sim.dynamicFloors = this.yearFloors || {};   // (the year's own: Game._beginFreeplayYear)
    this._quietReturns();   // (returns: a kind gone from a quadrant this past year is quietly back)
    const side = YEAR_CROSSING.sideOf(party.from.col, party.from.row, q.col, q.row), focus = game.freeplayFocus || [];
    const residents = this._counts(sim);

    // The followers, and newcomers on the way with them if the year's own kind is nearly gone here.
    const groups = {};
    for (const p of party.moas) { p.m._follow = false; p.m._leaving = p.m._leaveTarget = null; (groups[p.m.speciesKey] || (groups[p.m.speciesKey] = [])).push(p); }
    const came = party.moas.filter(p => !this._small(p.m)).length;
    let joined = 0, lead = null;
    for (const key of focus) {
      if (!YEAR_CROSSING.isMoa(key)) continue;
      const herd = groups[key] || (groups[key] = []);
      joined += YEAR_CROSSING.join(sim, key, this.focusFloor(C.floors.focus) - (this.cfg().onTop ? 0 : herd.length) - (residents[key] || 0), herd);
    }
    for (const key in groups) {
      const herd = groups[key];
      if (!herd.length) continue;
      const from = { side, u: this._mean(herd, 'u'), v: this._mean(herd, 'v') };
      const route = YEAR_CROSSING.walkIn(sim, herd, side, (this.layLate(key) || {}).near ? this._straightHome(sim, key, from) : this._restingPlace(sim, from));
      for (const p of herd) p.m._newcomer = 1;
      if (!lead) lead = route;
    }
    const want = {};
    for (const key of focus) if (!YEAR_CROSSING.isMoa(key)) want[key] = this.focusFloor(C.floors.focus) - (residents[key] || 0);
    YEAR_CROSSING.birdsArrive(sim, this._kakapoMate(sim, want), want, side);
    for (const e of sim.eagles) e.hunger = Math.min(e.hunger, C.eagleHunger);
    if (C.storm && lead) {
      const s = sim.addStandingStorm(lead.entry.x, lead.entry.y, C.storm.radius);
      s.fadeOver(C.storm.sec);
      s.natural = true;   // (the sky's storm for now: the next gathers as it clears, STORM_SKY)
    }
    sim._invalidateCache();

    this.last = { side, came, joined, residents, i };   // (for tests)
    this._tellArrival(game, q, side, came, joined, residents);
    this._party = null;
  },
  _mean(herd, f) { return herd.reduce((a, p) => a + p[f], 0) / herd.length; },
  // Where the scramble calls the kākāpō (high.boom), a flock of cocks or of hens alone, in the year
  // that asks for more of them, is joined by one of the other sex: in place of one of the newcomers
  // `want` asks for, if any. (For YEAR_CROSSING.birdsArrive.)
  _kakapoMate(sim, want) {
    if (!this.boom() || want.kakapo === undefined) return [];
    const flock = (sim.otherEntities.kakapo || []).filter(b => b.alive && b.mature), hens = flock.filter(b => b.isFemale).length;
    if (!flock.length || (hens && hens < flock.length)) return [];
    want.kakapo = Math.max(0, want.kakapo - 1);
    return [{ key: 'kakapo', who: { isFemale: !hens }, u: random(0.2, 0.8), v: random(0.2, 0.8) }];
  },

  _tellArrival(game, q, side, came, joined, now) {
    const say = (text) => game.addNotification(text, 'info');
    say(came ? `${came === 1 ? 'One moa comes' : came + ' moa come'} in with you from the ${side}.${joined ? ` ${joined} more join.` : ''}`
      : `No moa could be spared to come with you.${joined ? ` ${joined} join from the ${side}.` : ''}`);
    const keys = [...new Set([...(game.freeplayFocus || []), ...(game.freeplayOffMoa || [])])];
    if (q.left) {
      const years = Math.floor((game.simulation.seasonTurns || 0) / 4) - q.leftYear;
      say(`${years} years on, here: ` + keys.map(k => `${this._one(k)} ${q.left[k] || 0} then, ${now[k] || 0} now`).join('; ') + '.');
    } else say('Living here already: ' + keys.map(k => this._many(now[k] || 0, k)).join(', ') + '.');
    const f = q.forest;
    if (f && !f.told && f.had) {
      f.told = true;
      say(`${f.stood} of the ${f.had} trees here stood through the ice${f.sown ? `, ${f.sownStood} of the ${f.sown} you planted` : ''}.`);
    }
  },

  // ---- The ice: the land has been made again, colder (and the window wider) ------------------------------
  // Every quadrant is fitted to its new ground: places keep their share of the window. Wild plants
  // grow anew for the colder land, planted stands and much of the forest stay where ground remains,
  // and whoever stands on ice or rock walks off it. Nests and eggs that the ice has taken are lost.
  // (`stale` until it is its turn: it still stands where it stood on the old land.)
  // (trueGround: each keeps to its own piece of land instead, which lies elsewhere in the wider window;
  // `by` is how far. The trees are gathered from every quadrant first: one near an edge may stand in
  // the next quadrant's window now.)
  _reshape() {
    const t = this.game.terrain, was = this._size, fx = t.mapWidth / was.w, fy = t.mapHeight / was.h, ground = !!this.cfg().trueGround;
    this._land = t.heightMap; this._size = { w: t.mapWidth, h: t.mapHeight, px: t._pitchX, py: t._pitchY };
    this._trees = [];
    for (const q of this.list) {
      q.region = {}; q.stale = true;
      const by = ground ? { x: q.col * (was.px - t._pitchX), y: q.row * (was.py - t._pitchY) } : null;
      this._refits.push({ q, fx, fy, by });
      if (!ground) continue;
      for (const p of this._stateOf(q.i).plants) if (p.alive && FOREST_TREES.has(p.type) && !p.parentPlaceable) {
        this._trees.push({ x: q.col * was.px + p.pos.x, y: q.row * was.py + p.pos.y, type: p.type, growth: p.growth, sown: p.sown });
      }
    }
  },
  _refits: [],
  refitting() { return !!(this.list && this.game && (this._refits.length || this._land !== this.game.terrain.heightMap)); },
  _refitNext() {
    const { q, fx, fy, by } = this._refits.shift();
    this.inside(q, (s) => this._refit(s, q, fx, fy, by));
    q.stale = false;
  },

  // The forest after the ice (trueGround): every tree whose own ground still grows forest stands where
  // it stood, sown or wild; the rest are gone. The wild trees the new land came with (spawnPlants) stay
  // only where no old one stands within `gap`: they are the forest's spread onto open ground.
  _standForest(s, q) {
    const t = s.terrain, W = t.mapWidth, H = t.mapHeight, gap = this.cfg().trueGround.gap ?? 40, cell = gap;
    const ox = q.col * t._pitchX, oy = q.row * t._pitchY, held = new Map(), stood = [];
    const f = q.forest = { year: (this.game.cycle || 0) + 1, had: 0, stood: 0, sown: 0, sownStood: 0, told: false };
    for (const o of this._trees || []) {
      const x = o.x - ox, y = o.y - oy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      f.had++; if (o.sown) f.sown++;
      const b = t.getBiomeAt(x, y);
      if (!b.walkable || !b.canHavePlants || !(b.plantTypes || []).some(k => FOREST_TREES.has(k))) continue;
      f.stood++; if (o.sown) f.sownStood++;
      stood.push({ x, y, o, b });
      const k = Math.floor(x / cell) + ',' + Math.floor(y / cell);
      if (!held.has(k)) held.set(k, []);
      held.get(k).push({ x, y });
    }
    const near = (p) => {
      const c = Math.floor(p.pos.x / cell), r = Math.floor(p.pos.y / cell);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const a of held.get((c + i) + ',' + (r + j)) || []) if ((a.x - p.pos.x) ** 2 + (a.y - p.pos.y) ** 2 < gap * gap) return true;
      }
      return false;
    };
    const gone = new Set(s.plants.filter(p => FOREST_TREES.has(p.type) && !p.parentPlaceable && near(p)));
    for (const l of [s.plants, s.treePlants, s.groundPlants]) this._thin(l, p => !gone.has(p));
    for (const { x, y, o, b } of stood) {
      const n = new Plant(x, y, o.type, t, b.key);
      n.growth = o.growth; n.sown = o.sown;
      s.addPlant(n);
    }
    s.markPlantGridDirty();
  },

  _refit(s, q, fx, fy, by = null) {
    const t = s.terrain, main = t.landRegions('now').largest, W = t.mapWidth, H = t.mapHeight;
    // (On its own ground, one whose ground lies past the edge of the window now comes in to the edge.)
    const to = by ? (v) => { v.x = Math.max(8, Math.min(W - 8, v.x + by.x)); v.y = Math.max(8, Math.min(H - 8, v.y + by.y)); }
                  : (v) => { v.x *= fx; v.y *= fy; };
    const at = (x, y) => by ? { x: x + by.x, y: y + by.y } : { x: x * fx, y: y * fy };
    const ground = (v) => {
      to(v);
      if (t.isWalkable(v.x, v.y) && (main < 0 || t.regionAt(v.x, v.y) === main)) return;
      const p = t.nearestInRegion(v, main);
      if (p) { v.x = p.x; v.y = p.y; }
    };
    s._rememberStands();   // (as shares of the window, with the old size)
    if (by) for (const r of (s._areaStands && s._areaStands[s._areaKey()]) || []) {
      const p = { x: r.u * s.worldWidth, y: r.v * s.worldHeight };
      to(p); r.u = p.x / W; r.v = p.y / H;
    }
    const trees = s.countForestTrees();
    // (Favoured plants that seeded themselves, mechanics.favouredSpread, are kept through the land's
    // remaking, where they stood, if their ground still takes them: what was tended stays tended.)
    const S = LEVEL_MECHANICS.favouredSpread;
    const wild = S ? s.plants.filter(p => p.alive && S[p.type] && p.favouredSpecies && !p.parentPlaceable)
      .map(p => ({ type: p.type, ...at(p.pos.x, p.pos.y), kind: p.favouredSpecies, matured: !!p.matured, growth: p.growth, born: p._bornAt || 0, eaten: p._eatenAt || 0 })) : [];
    s._buildSpatialGrids(t.mapWidth, t.mapHeight);
    for (const l of [s.plants, s.groundPlants, s.treePlants, s.placeables, s._lures, s._disturbances, s.scrambleSites]) l.length = 0;
    s._plantBatchIndex = 0;
    s.spawnPlants();
    this._makeGlades(s, q);
    s._replantStands();
    if (by) this._standForest(s, q);
    else {
      s._forestLegacyTarget = Math.round(Math.max(0, trees - s.countForestTrees()) * this.cfg().forestKept);
      s._restoreForestLegacy();
    }
    for (const w of wild) {
      if (by && (w.x < 0 || w.y < 0 || w.x >= W || w.y >= H)) continue;
      const R = S[w.type], b = t.isWalkable(w.x, w.y) ? t.getBiomeAt(w.x, w.y) : null;
      const biomes = R.biomes || (PLACEABLES[w.type] && PLACEABLES[w.type].allowedBiomes) || null;
      if (!b || !b.canHavePlants || (biomes && !biomes.includes(b.key))) continue;
      const n = new Plant(w.x, w.y, w.type, t, b.key);
      n.favouredSpecies = w.kind; n.growth = w.growth; n._bornAt = w.born; n._eatenAt = w.eaten;
      if (w.matured && n.mature) n.mature();
      s.addPlant(n);
    }

    for (const n of s.nestingSites) { to(n.pos); if (!t.canPlace(n.pos.x, n.pos.y)) n.alive = false; }
    this._thin(s.nestingSites, n => n.alive);
    for (const e of s.eggs) { to(e.pos); if (!t.isWalkable(e.pos.x, e.pos.y)) e.alive = false; }
    this._thin(s.eggs, e => e.alive);
    for (const m of s.moas) {
      const home = { x: m.homeRange.x, y: m.homeRange.y }, had = { x: m.pos.x, y: m.pos.y };
      ground(had); ground(home);
      const nest = m._homeNest;
      YEAR_CROSSING.settle(m, had, home);
      m._boundFor = null;
      m._homeNest = nest && nest.alive ? nest : null;
      if (nest && !nest.alive) m._noNestSince = -99;   // (the ice took it: she makes another straight away)
    }
    for (const e of s.eagles) { to(e.pos); ground(e.nest); ground(e.patrolCenter); e.target = null; e.hunting = false; }
    // (Birds are made again: their perches and courts were in trees that are gone.)
    const birds = [];
    for (const key in s.otherEntities) {
      for (const b of s.otherEntities[key]) if (b.alive) { const p = at(b.pos.x, b.pos.y); birds.push({ key, who: YEAR_CROSSING.birdIdentity(b), u: p.x / t.mapWidth, v: p.y / t.mapHeight }); }
      s.otherEntities[key] = [];
    }
    YEAR_CROSSING.birdsArrive(s, birds, {}, null);
    s.markPlantGridDirty(); s.markEggGridDirty();
    s._invalidateCache();
  }
};

const OPPOSITE = { north: 'south', south: 'north', east: 'west', west: 'east' };
const G_SHORE = 26;   // a step from a glade's middle that is clear of the water
