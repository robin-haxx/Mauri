// ============================================
// SIMULATION CLASS
// All coordinates are in WORLD space (game area, not canvas)
// ============================================
class Simulation {
  constructor(terrain, config, game, seasonManager) {
    this.terrain = terrain;
    this.config = config;
    this.game = game;
    this.seasonManager = seasonManager;
    this.moas = [];
    this.eagles = [];
    this.plants = [];
    // Render-only partition of `plants` by draw layer, so render() walks each layer
    // directly. Kept in sync by addPlant().
    this.groundPlants = [];   // drawn under entities
    this.treePlants = [];     // rimu / beech / fern; drawn above entities
    this.eggs = [];
    this.placeables = [];
    this.seasonTurns = 0;     // season changes since the level began (Game.onSeasonChange counts them)

    this.activeSpecies = {moa: {}, eagle: []};
    this.otherEntities = {};
    
    this.stats = {
      births: 0,
      deaths: 0,
      starvations: 0,
      birthsBySpecies: {},
      deathsBySpecies: {},
      anySpeciesExtinct: false,
      eagleBirths: 0,
      eagleDeaths: 0,
      eagleStrikes: 0,      // moa successfully caught by eagles (run total; see handleEagleCatch)
      nestingSitesMade: 0   // player-grown moa nesting sites (running total; see moaNestingWatch)

    };

    this.activeSpecies = { moa: [], eagle: [] };
    this.otherEntities = {};
    this._speciesStableTimes = {};
    this._speciesLastAlive = {};

    // Free Play Mast Year: set by Game while a mast year is live. The fruit-birds breed
    // harder (higher flock cap + shorter egg cooldown).
    this.mastYear = false;

    // Rimu Berry Scramble gather sites: {x, y, expireFrame}. A live site strongly draws the
    // kākāpō flock together (males re-form courts on it, females pair) so a mast-year glut
    // actually turns into chicks. Set by Game._triggerRimuScramble; pruned in update().
    this.scrambleSites = [];

    // The Pouākai pairs' eyries (mechanics.eagleLife, mauri_eyrie.js): drawn with the nests.
    this.eyries = [];

    // Butterflies about the flowering plants near the view (mauri_butterflies.js): scenery only.
    this.butterflies = [];

    this._speciesStableTimes = {};
    this.speciesLastAlive = {};

    const worldWidth = terrain.mapWidth;
    const worldHeight = terrain.mapHeight;
    this._buildSpatialGrids(worldWidth, worldHeight);

    // Population cache
    this._cachedAliveMoas = 0;
    this._cachedAliveEggs = 0;
    this._cacheFrame = -1;
    
    // Plant update batching
    this._plantBatchIndex = 0;
    this._plantBatchSize = 50;
    
    // Reusable position vector
    this._tempPos = null;
    
    this.spawnPadding = 30;
    
    // Viewport bounds (updated each frame for culling)
    this._viewLeft = 0;
    this._viewTop = 0;
    this._viewRight = worldWidth;
    this._viewBottom = worldHeight;
    this._viewMargin = 60;
    
    // Cached summary
    this._cachedSummary = {
      moaCount: 0,
      aliveMoas: [],
      migratingCount: 0,
      eggCount: 0,
      eagleCount: 0,
      plantCount: 0,
      dormantPlantCount: 0,
      births: 0,
      deaths: 0
    };
    this._summaryFrame = -1;
    
    // Timers for throttled updates
    this._placeableTimer = 0;
    this._cleanupTimer = 0;
    this._eagleRegTimer = 0;
    
    // Nest lookup cache
    this._nestCache = [];
    this._nestCacheValid = false;

    // Nest-disturbance field (LINK 2): decaying points seeded where kea rob moa eggs;
    // moa steer away from them so the flock vacates a raided nesting area. Each entry
    // { x, y, strength }; strength ebbs to 0 and is pruned. Read via disturbanceAt().
    this._disturbances = [];

    // Plants the player has tapped, drawing hungry plant-eaters for a few seconds (see
    // lurePlant). Each { plant, t } (frames left); the plant carries _lured while it lasts.
    this._lures = [];

    // Established moa nesting sites. Seeded in init() when the level opts in; moa lay at their nearest site.
    this.nestingSites = [];
    this._nestingRecomputeTimer = 0;

    // Player-grown moa nesting sites (endless "moa focus" year goal). While moaNestingWatch
    // is set, a dense patch of the moa's favoured plant with that moa drawn to it forms a
    // new site. Null outside a nesting-goal year.
    this.moaNestingWatch = null;
    this._moaNestTimer = 0;
  }

  // Spatial grids spanning the play window, with cell sizes per entity kind.
  _buildSpatialGrids(worldWidth, worldHeight) {
    this.worldWidth = worldWidth;
    this.worldHeight = worldHeight;

    this.moaGrid = new SpatialGrid(worldWidth, worldHeight, 60);
    this.eagleGrid = new SpatialGrid(worldWidth, worldHeight, 100);
    this.plantGrid = new SpatialGrid(worldWidth, worldHeight, 50);
    this.placeableGrid = new SpatialGrid(worldWidth, worldHeight, 80);
    this.eggGrid = new SpatialGrid(worldWidth, worldHeight, 40);

    // Grids are split by whether their entities move.
    //  • Moving grids (moa/eagle/placeable) are rebuilt every frame; only live entities
    //    are inserted, so a dead entity is never a phantom neighbour.
    //  • Static grids (plants/eggs) rebuild only when their list membership changes
    //    (a `dirty` bit), skipping an O(plants) rebuild every frame.
    this._movingGridPairs = [
      { grid: this.moaGrid, list: this.moas },
      { grid: this.eagleGrid, list: this.eagles },
      { grid: this.placeableGrid, list: this.placeables }
    ];
    // Independent dirty flags per static grid, so egg churn never forces a plant-grid rebuild.
    this._plantGridPair = { grid: this.plantGrid, list: this.plants, dirty: true };
    this._eggGridPair   = { grid: this.eggGrid,   list: this.eggs,   dirty: true };
    this._staticGridPairs = [this._plantGridPair, this._eggGridPair];

    this._dynamicGrids = {};   // per-other-entity-type spatial grids (kereru, kokako, ...)
  }

  // The play window changed size (an endless run widening its view between loops). Runs
  // inside an area transition, while the cast is unloaded; re-makes the grids at the new
  // extent and resets the (full-window) view bounds.
  resizeWorld(worldWidth, worldHeight) {
    this._buildSpatialGrids(worldWidth, worldHeight);
    this._viewRight = worldWidth;
    this._viewBottom = worldHeight;
  }

  init() {
    this._tempPos = createVector(0, 0);
    this.spawnPlants();
    
    // Check if the level defines a species distribution
    const level = this.game.currentLevel;
    
    if (level && level.initialSpeciesDistribution) {
      // Multi-species spawn: distribute according to weights
      this._spawnDistributedMoas(level.initialSpeciesDistribution);
    } else {
      // Single-species spawn (level 1 style)
      this.spawnMoas(this.config.initialMoaCount, this.config.startingSpecies || null);
    }

    // Founder sexing bias: the two closest same-species moa get a higher chance of being
    // opposite sex, so the likely first encounter can lead to a breeding pair.
    this._biasClosestPairSexes();

    this.spawnEagles(this.config.eagleCount);

    // Emergent eagles start as a breeding PAIR: the spawned founder plus one egg
    // of the opposite sex, laid at a crag eyrie and hatching after ~30s.
    if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.emergentEagles) {
      this._spawnFounderEagleEgg();
    }

    // Spawn other entity types if the level defines them
    if (level && level.initialEntityCounts) {
      for (const [type, count] of Object.entries(level.initialEntityCounts)) {
        if (type === 'moa' || type === 'eagle') continue; // Already handled
        this._spawnOtherEntities(type, count);
      }
    }

    this._seedNestingSites();
  }

  // ============================================
  // STANDING STORMS (module levels)
  // ============================================
  // Put down one standing storm: weather that stays where it is until the player moves it
  // or the level makes it fade (see PlaceableObject.makeStanding / fadeOver).
  addStandingStorm(x, y, radius) {
    const p = this.addPlaceable(x, y, 'Storm');
    p.makeStanding(radius);
    return p;
  }

  // The live storm covering the point (x, y), or null. The covered area is the storm's
  // radius x frac, plus pad. There are only ever a few storms, so a plain loop is fine.
  stormAt(x, y, pad = 0, frac = 1) {
    const ps = this.placeables;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (!p.alive || p.type !== 'Storm') continue;
      const r = p.radius * frac + pad, dx = x - p.pos.x, dy = y - p.pos.y;
      if (dx * dx + dy * dy < r * r) return p;
    }
    return null;
  }

  // ============================================
  // WORLD-GRID AREA CHANGE (endless "years" camera pan)
  // ============================================
  // The world is one continuous landmass, but only the active area is populated. At a year
  // boundary the camera pans to the next area; these calls unload the old area's trees/fauna
  // and regenerate them, carrying the living populations across.

  // Snapshot the living populations, then clear every spatial entity. Called as the pan begins.
  unloadAreaEntities() {
    // (mechanics.livingQuadrants: the area isn't cleared but set aside, and lives on.)
    if (typeof QUADRANTS !== 'undefined' && QUADRANTS.on()) { QUADRANTS.leave(this); return; }
    const snap = { moa: {}, eagles: 0, others: {} };
    for (const m of this.moas) if (m.alive) snap.moa[m.speciesKey] = (snap.moa[m.speciesKey] || 0) + 1;
    for (const e of this.eagles) if (e.alive) snap.eagles++;
    for (const type in this.otherEntities) {
      let n = 0; for (const e of this.otherEntities[type]) if (e.alive) n++;
      if (n) snap.others[type] = n;
    }
    this._areaSnapshot = snap;

    this.moas.length = 0;
    this.eagles.length = 0;
    this.eggs.length = 0;
    this.plants.length = 0;
    this.groundPlants.length = 0;
    this.treePlants.length = 0;
    for (const type in this.otherEntities) this.otherEntities[type].length = 0;
    if (this.nestingSites) this.nestingSites.length = 0;
    // Placed items don't travel with the flock; each new area is a fresh country, so
    // the player's placements (caches, shelters, storms …) are cleared too. Planted stands
    // that grow up (lancewood) are remembered with this area and come back on a return.
    // The placeable grid is a per-frame "moving" grid, so it rebuilds empty on its own.
    this._rememberStands();
    this.placeables.length = 0;
    this.markPlantGridDirty();
    this.markEggGridDirty();
  }

  // Regenerate the cast for the newly-framed area: fresh trees for its terrain, and the
  // snapshot populations re-placed on the new ground. Called when the pan settles.
  spawnAreaEntities() {
    if (typeof QUADRANTS !== 'undefined' && QUADRANTS.on()) { QUADRANTS.arrive(this); return; }
    const snap = this._areaSnapshot;
    this.spawnPlants();
    this._restoreForestLegacy();   // partly re-grow the forest you cultivated here last visit
    this._replantStands();         // and the lancewood you planted here
    const yp = this._yearStartPops;
    if (yp) {
      // Reset-to-default (+ per-area nudge): Game computed this year's starting counts, so
      // spawn exactly those on the fresh ground.
      if (yp.moa && Object.keys(yp.moa).length) this._spawnDistributedMoas(yp.moa);
      this._biasClosestPairSexes();
      for (let i = 0; i < (yp.eagles || 0); i++) this.spawnEagle();
      if (yp.others) for (const type in yp.others) this._spawnOtherEntities(type, yp.others[type]);
      this._yearStartPops = null;
    } else if (snap) {
      // Classic carry (non-endless levels): re-place the snapshot populations verbatim.
      if (Object.keys(snap.moa).length) this._spawnDistributedMoas(snap.moa);
      this._biasClosestPairSexes();
      for (let i = 0; i < snap.eagles; i++) this.spawnEagle();
      for (const type in snap.others) this._spawnOtherEntities(type, snap.others[type]);
    }
    this._seedNestingSites();
    this._areaSnapshot = null;
  }

  // ---- Remembered stands (world-grid levels) ----------------------------------------------
  // A planted stand that grows up (def.matureAfterYears; lancewood) is remembered with its
  // area: where it stood, as a fraction of the window (the window can be resized between
  // loops), and when it was planted. Its age runs on the world clock, so it keeps growing
  // while you're away and may come back mature.

  _areaKey() {
    const t = this.terrain;
    return t ? `${t.activeCol || 0},${t.activeRow || 0}` : '0,0';
  }

  // Record the active area's stands; called as the area is unloaded.
  _rememberStands() {
    const list = [];
    for (const p of this.placeables) {
      if (!p.alive || !p.def || !p.def.matureAfterYears) continue;
      list.push({ type: p.type, u: p.pos.x / this.worldWidth, v: p.pos.y / this.worldHeight,
                  plantedAt: p.plantedAt, nestFounded: !!p._nestFounded });
    }
    if (!this._areaStands) this._areaStands = {};
    this._areaStands[this._areaKey()] = list;
  }

  // Replant the newly-framed area's remembered stands. The land may have changed since
  // (a deepened glacial, a wider window), so each goes to the nearest spot it can still take
  // root, near where it stood; one whose ground is gone past that is lost.
  _replantStands() {
    const key = this._areaKey();
    const list = this._areaStands && this._areaStands[key];
    if (!list) return;
    delete this._areaStands[key];
    for (const rec of list) {
      const def = PLACEABLES[rec.type];
      if (!def) continue;
      const spot = this._nearestStandSpot(def, rec.u * this.worldWidth, rec.v * this.worldHeight);
      if (!spot) continue;
      const p = this.addPlaceable(spot.x, spot.y, rec.type, { quiet: true });
      p.plantedAt = rec.plantedAt;
      p._nestFounded = rec.nestFounded;
      p.checkMaturity();   // grew up while the area was away
    }
  }

  // The nearest point to (x, y) where a stand of `def` fits, searched in rings out to maxR;
  // null if there's none.
  _nearestStandSpot(def, x, y, maxR = 160) {
    const step = 10;
    for (let r = 0; r <= maxR; r += step) {
      const n = r === 0 ? 1 : Math.ceil(TWO_PI * r / step);
      const a0 = random(TWO_PI);
      for (let i = 0; i < n; i++) {
        const a = a0 + i * TWO_PI / n;
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (this.isInBounds(px, py, 10) && this._standFits(def, px, py)) return { x: px, y: py };
      }
    }
    return null;
  }

  // A stand can take root at (x, y): placeable ground, an allowed biome, and clear of the
  // stands already replanted (the same spacing rule as placing one).
  _standFits(def, x, y) {
    const t = this.terrain;
    if (!t.canPlace(x, y)) return false;
    if (def.allowedBiomes && !def.allowedBiomes.includes(t.getBiomeAt(x, y).key)) return false;
    const gap = def.minSpacing || 40;
    for (const p of this.placeables) {
      const need = (gap + ((p.def && p.def.minSpacing) || 40)) * 0.5;
      const dx = p.pos.x - x, dy = p.pos.y - y;
      if (dx * dx + dy * dy < need * need) return false;
    }
    return true;
  }

  // Count live podocarp forest trees (rimu/beech/fern); used for the forest legacy.
  countForestTrees() {
    if (typeof FOREST_TREES === 'undefined') return 0;
    let n = 0;
    for (let i = 0; i < this.plants.length; i++) {
      const p = this.plants[i];
      if (p.alive && FOREST_TREES.has(p.type)) n++;
    }
    return n;
  }

  // Forest legacy: after fresh plants are laid, grow back a fraction of the forest you had
  // here last visit (Game sets _forestLegacyTarget), a head start for areas you tended.
  _restoreForestLegacy() {
    const target = this._forestLegacyTarget || 0;
    this._forestLegacyTarget = 0;
    if (target <= 0 || !this.growForestAt) return;
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    const band = (M.forestContraction && M.forestBand) ||
                 (M.nestingSites && M.nestingSites.forestBand) || { min: 0.36, max: 0.48 };
    let grown = 0;
    for (let tries = 0; tries < target * 4 && grown < target; tries++) {
      const p = this.findWalkablePosition(band.min, band.max);
      if (p && this.growForestAt(p.x, p.y, 40, 99)) grown++;
    }
  }

  // ============================================
  // NESTING SITES (Kea Raid v2); see mauri_nesting.js
  // ============================================

  // Seed the established moa nests: some in the downslope forest, the rest across open moa
  // country. Count/placement from LEVEL_MECHANICS.nestingSites; inert when not opted in.
  _seedNestingSites() {
    // (Sites a level's script set down, addNestingSite, stay; the seeded ones are remade.)
    this.nestingSites = (this.nestingSites || []).filter(s => s.scripted);
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    const cfg = M.nestingSites;
    if (!cfg || typeof NestingSite === 'undefined') return;
    // Per-year override (from the schedule): fewer sites and/or a half-map region constraint.
    // Falls back to the level's defaults.
    const ov = this._nestingOverride || null;
    const forestBand = cfg.forestBand || { min: 0.36, max: 0.48 };
    const openBand = cfg.openBand || { min: 0.18, max: 0.34 };
    const radius = cfg.radius ?? 46;
    const forestCount = (ov && ov.forestCount != null) ? ov.forestCount : (cfg.forestCount ?? 2);
    const openCount = (ov && ov.openCount != null) ? ov.openCount : (cfg.openCount ?? 3);
    const region = ov && ov.region;
    const inRegion = (x) => {
      if (region === 'left')  return x < this.worldWidth * 0.5;
      if (region === 'right') return x >= this.worldWidth * 0.5;
      return true;
    };
    // Keep sites from overlapping: at least minGap from every existing one.
    const minGap = cfg.minGap != null ? cfg.minGap : radius * 2.6;
    const minGapSq = minGap * minGap;
    const farEnough = (x, y) => {
      for (let i = 0; i < this.nestingSites.length; i++) {
        const s = this.nestingSites[i];
        const dx = s.pos.x - x, dy = s.pos.y - y;
        if (dx * dx + dy * dy < minGapSq) return false;
      }
      return true;
    };
    const place = (band, habitat) => {
      for (let tries = 0; tries < 24; tries++) {
        const p = this.findWalkablePosition(band.min, band.max);
        if (!p) continue;
        // Reject the centre-of-map fallback and any out-of-band/unwalkable spot; if the area
        // has no room in the band, place fewer sites.
        const e = this.terrain.getElevationAt(p.x, p.y);
        if (e <= band.min || e >= band.max || !this.terrain.isWalkable(p.x, p.y)) continue;
        if (!inRegion(p.x)) continue;
        if (!farEnough(p.x, p.y)) continue;
        this.nestingSites.push(new NestingSite(p.x, p.y, { radius, habitat }));
        return;
      }
    };
    for (let i = 0; i < forestCount; i++) place(forestBand, 'forest');
    for (let i = 0; i < openCount; i++) place(openBand, 'open');

    // Designated nests: one per species Game lists (Free Play's off-focus zone moa, which can't
    // found its own nests that year), placed among that species' moa now on the ground.
    const designated = this._designatedNestSpecies || [];
    for (let i = 0; i < designated.length; i++) {
      this._placeDesignatedNest(designated[i], radius, forestBand, farEnough);
    }
  }

  // An established nest reserved for one moa species, set among its herd so their eggs gather
  // there: on the member standing most central to the rest (least total distance), in the
  // species' own country: the forest band for a forest moa (forestAffinity), open country for
  // the others, when any of the herd stands there. None when the species has no moa here.
  // The herd then makes it home for the year: set down around the nest with their home range on
  // it, so their eggs land in it from the first (a moa lays wherever it is ~1.5 s after mating,
  // so a nest across the map would never see them). Runs as a year's cast is placed, while it is
  // still faded out, so the move isn't seen.
  _placeDesignatedNest(speciesKey, radius, forestBand, farEnough) {
    const herd = [];
    for (let i = 0; i < this.moas.length; i++) {
      const m = this.moas[i];
      if (m.alive && m.speciesKey === speciesKey && this.terrain.isWalkable(m.pos.x, m.pos.y)) herd.push(m);
    }
    if (!herd.length) return;

    const inForest = (m) => {
      const e = this.terrain.getElevationAt(m.pos.x, m.pos.y);
      return e >= forestBand.min && e < forestBand.max;
    };
    const sp = (typeof MOA_SPECIES !== 'undefined' && MOA_SPECIES[speciesKey]) || {};
    const forestMoa = (sp.forestAffinity || 0) >= 0.5;
    const home = herd.filter(m => inForest(m) === forestMoa);
    // Keep the nest clear of the window edge where the herd allows.
    const inside = (home.length ? home : herd).filter(m => this.isInBounds(m.pos.x, m.pos.y, radius));
    const pool = inside.length ? inside : (home.length ? home : herd);

    let best = null, bestSum = Infinity;
    for (const c of pool) {
      if (!farEnough(c.pos.x, c.pos.y)) continue;
      let sum = 0;
      for (const m of herd) sum += Math.hypot(m.pos.x - c.pos.x, m.pos.y - c.pos.y);
      if (sum < bestSum) { bestSum = sum; best = c; }
    }
    if (!best) return;
    const site = new NestingSite(best.pos.x, best.pos.y,
      { radius, habitat: inForest(best) ? 'forest' : 'open', reservedFor: speciesKey });
    site.forSpecies = speciesKey;
    this.nestingSites.push(site);

    // Set-down spots stay within the species' own elevation band where the ground allows.
    const band = sp.preferredElevation || null;
    const sx = site.pos.x, sy = site.pos.y;
    for (const m of herd) {
      let spot = null;
      for (let tries = 0; tries < 12 && !spot; tries++) {
        const p = this.findWalkablePositionNear(sx, sy, radius * 1.3);
        if (!p) continue;
        const e = this.terrain.getElevationAt(p.x, p.y);
        if (!band || (e >= band.min && e <= band.max) || tries === 11) spot = { x: p.x, y: p.y };
      }
      if (spot) { m.pos.set(spot.x, spot.y); m.vel.mult(0); }
      m.homeRange.set(sx, sy);
    }
  }

  // Nearest ALIVE nesting site within radius (optionally only those whose habitat a
  // species favours; forest sites for the forest-dwelling little bush moa). With a species,
  // another species' designated nest is skipped; without one (eagles, spacing) every nest counts.
  // With `who` (the moa asking): a nest held for named birds (site.heldBy, a story's: 2f's home
  // nest for Pukepuke and Koukou) is theirs alone, and a bird with a home nest (_homeNest) has
  // that one and no other.
  getNearestNestingSite(x, y, radius = Infinity, speciesKey = null, who = null) {
    if (who && who._homeNest) {
      const h = who._homeNest;
      if (h.alive === false || (h.keaHeld && this.keaHolds(h))) return null;
      return (radius === Infinity || (h.pos.x - x) ** 2 + (h.pos.y - y) ** 2 <= radius * radius) ? h : null;
    }
    const forestSpecies = speciesKey === 'little_bush_moa';
    const rSq = radius === Infinity ? Infinity : radius * radius;
    let best = null, bestSq = rSq;
    for (let i = 0; i < this.nestingSites.length; i++) {
      const s = this.nestingSites[i];
      if (!s.alive) continue;
      // A designated nest is its own species': other moa neither gather nor lay there.
      if (speciesKey && s.reservedFor && s.reservedFor !== speciesKey) continue;
      if (who && s.heldBy && !s.heldBy.includes(who)) continue;
      if (speciesKey && s.keaHeld && this.keaHolds(s)) continue;   // (the kea's for now: keaTakeNest)
      const dx = s.pos.x - x, dy = s.pos.y - y, dSq = dx * dx + dy * dy;
      // Soft habitat preference: forest moa favour forest sites (feel them nearer).
      const eff = (forestSpecies && s.habitat === 'forest') ? dSq * 0.5 : dSq;
      if (eff < bestSq) { bestSq = eff; best = s; }
    }
    return best;
  }

  // A raid (or any cause) removes a site: consume the eggs inside it, drop the site,
  // and send moa that were nesting here off to another site (they migrate).
  destroyNestingSite(site) {
    if (!site || !site.alive) return 0;
    site.alive = false;
    let eaten = 0;
    const eggs = this.eggs;
    for (let i = 0; i < eggs.length; i++) {
      const e = eggs[i];
      if (!e.alive || e.hatched) continue;
      if (e.offspringType && e.offspringType !== 'moa') continue;
      if (site.isInRange(e.pos)) { e.alive = false; eaten++; }
    }
    if (eaten) this.markEggGridDirty();

    // Displace the moa that were here toward another surviving site (or just away).
    const alt = this.getNearestNestingSite(site.pos.x, site.pos.y, Infinity);
    const R2 = (site.radius * 2.2) * (site.radius * 2.2);
    for (let i = 0; i < this.moas.length; i++) {
      const m = this.moas[i];
      if (!m.alive) continue;
      const dx = m.pos.x - site.pos.x, dy = m.pos.y - site.pos.y;
      if (dx * dx + dy * dy > R2) continue;
      if (alt && alt !== site) {
        m.migrationTarget = alt.pos;
        m.isMigrating = true;
        m.migrationCooldown = 0;
      }
      // Seed a disturbance so they also steer away in the meantime (Link 2 reuse).
      if (m.isPregnant) { m.isPregnant = false; m.pregnancyTimer = 0; }
    }
    this._addDisturbance(site.pos.x, site.pos.y);
    this._invalidateCache();
    return eaten;
  }

  // Refresh each site's egg tally (for the raid indicator); throttled, cheap.
  _updateNestingSites(dt) {
    if (this.nestingSites.length === 0) return;
    this._nestingRecomputeTimer += dt;
    if (this._nestingRecomputeTimer < 20) return;
    this._nestingRecomputeTimer = 0;
    for (let i = 0; i < this.nestingSites.length; i++) this.nestingSites[i].eggCount = 0;
    const eggs = this.eggs;
    for (let i = 0; i < eggs.length; i++) {
      const e = eggs[i];
      if (!e.alive || e.hatched) continue;
      if (e.offspringType && e.offspringType !== 'moa') continue;
      for (let j = 0; j < this.nestingSites.length; j++) {
        const s = this.nestingSites[j];
        if (s.alive && s.isInRange(e.pos)) { s.eggCount++; break; }
      }
    }
  }

  _spawnDistributedMoas(distribution) {
    const pref = this.seasonManager.getPreferredElevation();
    
    for (const [speciesKey, count] of Object.entries(distribution)) {
      const species = MOA_SPECIES[speciesKey];
      if (!species) {
        console.warn(`Unknown moa species in distribution: ${speciesKey}`);
        continue;
      }
      
      // Use the species' preferred elevation if available, 
      // otherwise fall back to season default
      const minElev = species.preferredElevation?.min || pref.min;
      const maxElev = species.preferredElevation?.max || pref.max;
      
      for (let i = 0; i < count; i++) {
        const pos = this.findWalkablePosition(minElev, maxElev);
        const moa = this._createFromRegistry('moa', speciesKey, pos.x, pos.y, Moa);
        if (moa) {
          // Deterministic founder sexing: alternate F/M within each species so a
          // 2-count seeds 1+1 (not a 50% same-sex pair that forces outcrossing).
          moa.isFemale = (i % 2 === 0);
          this.moas.push(moa);
        }
      }
    }
  }

  // For each species, find the closest pair of founders; if same-sex, make them opposite
  // with 50% probability. Swapped with another founder where possible, so the overall sex
  // balance is unchanged.
  _biasClosestPairSexes() {
    const bySpecies = {};
    for (let i = 0; i < this.moas.length; i++) {
      const m = this.moas[i];
      if (!m.alive) continue;
      (bySpecies[m.speciesKey] || (bySpecies[m.speciesKey] = [])).push(m);
    }

    for (const key in bySpecies) {
      const list = bySpecies[key];
      if (list.length < 2) continue;

      // Closest pair; founder counts are tiny, O(n²) is fine here.
      let a = null, b = null, bestD2 = Infinity;
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const dx = list[i].pos.x - list[j].pos.x;
          const dy = list[i].pos.y - list[j].pos.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) { bestD2 = d2; a = list[i]; b = list[j]; }
        }
      }

      if (!a || a.isFemale !== b.isFemale) continue;  // already opposite
      if (random() >= 0.5) continue;                  // upgrade half the same-sex cases

      // Swap with an opposite-sex founder to keep the balance; flip if none.
      let donor = null;
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if (m !== a && m !== b && m.isFemale !== a.isFemale) { donor = m; break; }
      }
      if (donor) {
        const s = donor.isFemale;
        donor.isFemale = b.isFemale;
        b.isFemale = s;
      } else {
        b.isFemale = !b.isFemale;
      }
    }
  }

  _spawnOtherEntities(type, count) {
    // Hook for weka, kea, etc.; create the list and spawn via registry.
    if (!this.otherEntities[type]) {
      this.otherEntities[type] = [];
    }
    
    for (let i = 0; i < count; i++) {
      const pos = this.findWalkablePosition(0.15, 0.65);
      const entity = this._createFromRegistry(type, type, pos.x, pos.y, null);
      
      if (entity) {
        this.otherEntities[type].push(entity);
      } else {
        console.warn(`Could not create entity of type: ${type}. ` +
          `Register it in REGISTRY before the level loads.`);
      }
    }
  }
  
  // ============================================
  // REGISTRY HELPER (eliminates 3x duplication)
  // ============================================
  
  _createFromRegistry(type, speciesKey, x, y, FallbackClass) {
    if (typeof REGISTRY !== 'undefined') {
      if (speciesKey) {
        const entity = REGISTRY.createAnimal(speciesKey, x, y, this.terrain, this.config);
        if (entity) return entity;
      }
      const entity = REGISTRY.createRandomOfType(type, x, y, this.terrain, this.config);
      if (entity) return entity;
    }
    return new FallbackClass(x, y, this.terrain, this.config);
  }
  
  // ============================================
  // VIEWPORT MANAGEMENT
  // ============================================
  
  updateViewport() {
    const invZoom = 1 / this.config.zoom;
    // (`off`: how far the view still is from this window, on its way here: YEAR_VIEW.)
    const off = YEAR_VIEW.off, deep = off.x || off.y ? Projection.LIFT * 2 : 0;
    this._viewLeft = off.x;
    this._viewTop = off.y - deep;
    this._viewRight = this.config.gameAreaWidth * invZoom + off.x;
    this._viewBottom = this.config.gameAreaHeight * invZoom + off.y + deep;
  }
  
  // ============================================
  // SPAWNING
  // ============================================
  
  setActiveSpecies(species) {
    this.activeSpecies = species;
  
    // Initialize entity lists for non-moa/eagle types
    if (species.other) {
      for (const type of species.other) {
        if (!this.otherEntities[type]) {
          this.otherEntities[type] = [];
        }
      }
    }
    
    // Initialize per-species stats
    for (const key of (species.moa || [])) {
      this.stats.birthsBySpecies[key] = 0;
      this.stats.deathsBySpecies[key] = 0;
      this._speciesStableTimes[key] = 0;
      this._speciesLastAlive[key] = false;
    }
    if (species.other) {
      for (const key of species.other) {
        this._speciesStableTimes[key] = 0;
        this._speciesLastAlive[key] = false;
      }
    }
  }
  
  spawnPlants() {
    const spawnScale = 2;
    const spawnCols = Math.ceil(this.worldWidth / spawnScale);
    const spawnRows = Math.ceil(this.worldHeight / spawnScale);
    const density = this.config.plantDensity;
    const terrain = this.terrain;
    
    for (let row = 0; row < spawnRows; row++) {
      for (let col = 0; col < spawnCols; col++) {
        const x = col * spawnScale + random(-1, 1);
        const y = row * spawnScale + random(-1, 1);
        const biome = terrain.getBiomeAt(x, y);
        
        if (biome.canHavePlants && random() < density) {
          const plantTypes = biome.plantTypes;
          const plantType = biome.plantWeights
            ? Simulation._weightedPlant(plantTypes, biome.plantWeights)
            : plantTypes[(random() * plantTypes.length) | 0];
          this.addPlant(new Plant(x, y, plantType, terrain, biome.key));
        }
      }
    }
  }

  // One of `types`, picked by `weights` ({ type: weight }; a type not listed weighs 1). A biome
  // can set plantWeights to make a plant rarer (or commoner) than the others in its list.
  static _weightedPlant(types, weights) {
    let total = 0;
    for (const t of types) total += weights[t] ?? 1;
    let r = random() * total;
    for (const t of types) {
      r -= weights[t] ?? 1;
      if (r <= 0) return t;
    }
    return types[types.length - 1];
  }
  
  spawnMoas(count, speciesKey = null) {
    const pref = this.seasonManager.getPreferredElevation();
    
    for (let i = 0; i < count; i++) {
      const pos = this.findWalkablePosition(pref.min, pref.max);
      const moa = this._createFromRegistry('moa', speciesKey, pos.x, pos.y, Moa);
      if (moa) {
        // Deterministic founder sexing: alternate F/M so the starting flock is evenly
        // split (e.g. 6 founders → 3♀/3♂) instead of a lopsided random draw.
        moa.isFemale = (i % 2 === 0);
        this.moas.push(moa);
      }
    }
  }

  spawnEagles(count) {
    for (let i = 0; i < count; i++) {
      this.spawnEagle();
    }
    
    // Give non-first eagles a rest period
    for (let i = 1; i < this.eagles.length; i++) {
      const eagle = this.eagles[i];
      eagle.hunger = 0;
      eagle.hunting = false;
      eagle.state = 'patrolling';
      eagle.restTimer = eagle.restDuration || 200;
    }
  }

  spawnEagle(speciesKey = null) {
    let pos = this.findWalkablePosition(0.25, 0.7);
    const eagles = this.eagles;
    const minDistSq = 6400;
    
    for (let attempts = 0; attempts < 20; attempts++) {
      let tooClose = false;
      for (let i = 0, len = eagles.length; i < len; i++) {
        const dx = pos.x - eagles[i].pos.x;
        const dy = pos.y - eagles[i].pos.y;
        if (dx * dx + dy * dy < minDistSq) { tooClose = true; break; }
      }
      if (!tooClose) break;
      pos = this.findWalkablePosition(0.25, 0.7);
    }
    
    // Pick from active eagle species if no specific key given
    if (!speciesKey && this.activeSpecies.eagle.length > 0) {
      const eagleSpecies = this.activeSpecies.eagle;
      speciesKey = eagleSpecies[Math.floor(random() * eagleSpecies.length)];
    }
    
    const eagle = this._createFromRegistry('eagle', speciesKey, pos.x, pos.y, HaastsEagle);
    if (eagle) {
      if (eagle.emergent) this._assignEagleNest(eagle, pos.x, pos.y);
      this.eagles.push(eagle);
    }
  }

  // Choose a fixed nest site for an emergent eagle near the given point, and seed
  // patrolCenter so the bird orbits it.
  _assignEagleNest(eagle, x, y) {
    // Home near prey rather than the barren high crags, so glaciation doesn't strand eagles
    // in the empty alps. Falls back to the spawn point when no moa are near.
    let cx = x, cy = y;
    const prey = this.getClosestMoa(x, y, 600);
    if (prey) {
      const near = this.findWalkablePositionNear(prey.pos.x, prey.pos.y, 70);
      if (near) { cx = near.x; cy = near.y; }   // (none: prey on a scrap of ground, ice all round)
    }
    eagle.nest.set(cx, cy);
    eagle.patrolCenter.set(cx, cy);
  }

  // Highest walkable spot near (x,y): a crag eyrie. Samples several candidates and keeps
  // the highest, so the site sits at the alpine edge without stranding an egg on ice.
  _findCragEyrie(x, y, radius = 240) {
    let bx = x, by = y, bestE = this.terrain.getElevationAt(x, y);
    for (let i = 0; i < 12; i++) {
      const p = this.findWalkablePositionNear(x, y, radius);
      if (!p) continue;   // no walkable spot this sample (e.g. over water/ice); skip
      const e = this.terrain.getElevationAt(p.x, p.y);
      if (e > bestE) { bestE = e; bx = p.x; by = p.y; }
    }
    return { x: bx, y: by };
  }

  // Seed the founding eagle pair: one egg of the opposite sex to the spawned
  // founder, at a crag eyrie near it, hatching after ~30s.
  _spawnFounderEagleEgg() {
    const founder = this.eagles.find(e => e.alive);
    if (!founder) return;
    const site = this._findCragEyrie(founder.nest.x, founder.nest.y);
    const egg = this.addEgg(site.x, site.y);
    egg.offspringType = 'eagle';
    egg.parentSpecies = founder.speciesKey || null;
    egg.forcedSex = !founder.isFemale;            // opposite sex to the founder
    egg.isFounderEgg = true;                      // completes the starting pair; not a "new predator"
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS : {};
    egg.incubationTime = M.startingEagleEggHatchTime ?? 1800;   // ~30s at 60fps
  }

  countAliveEagles() {
    const eagles = this.eagles;
    let n = 0;
    for (let i = 0, len = eagles.length; i < len; i++) {
      if (eagles[i].alive) n++;
    }
    return n;
  }

  // Called by an emergent eagle when it starves. Keeps bookkeeping and player
  // feedback in one place; the dead bird is compacted out in cleanup().
  onEagleDeath(eagle) {
    if (this.stats && this.stats.eagleDeaths !== undefined) this.stats.eagleDeaths++;
    this._invalidateCache();
    if (this.game) {
      this.game.addNotification('A Pouākai starves as prey grows scarce.', 'info');
    }
  }

  // Hatch an eagle egg into a juvenile eagle at the nest (emergent reproduction).
  _hatchEagleEgg(egg) {
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS : {};
    const cap = M.eagleMaxPopulation ?? 12;
    if (this.countAliveEagles() >= cap) return;

    const eaglet = this._createFromRegistry('eagle', egg.parentSpecies, egg.pos.x, egg.pos.y, HaastsEagle);
    if (!eaglet) return;

    eaglet.emergent = true;
    eaglet.age = 0;
    eaglet.mature = false;
    eaglet.hunger = 30;
    eaglet.wingspan *= 0.6;              // juveniles are smaller until they mature
    eaglet.bodyLength = eaglet.wingspan * 0.45;

    // Sex: honour a forced sex (founding pair), else take the minority sex among
    // living eagles so the population keeps both sexes and stays able to breed.
    if (egg.forcedSex === true || egg.forcedSex === false) {
      eaglet.isFemale = egg.forcedSex;
    } else {
      let _f = 0, _m = 0;
      for (let i = 0; i < this.eagles.length; i++) {
        const e = this.eagles[i];
        if (e.alive) { e.isFemale ? _f++ : _m++; }
      }
      eaglet.isFemale = (_f < _m) ? true : (_m < _f ? false : random() < 0.5);
    }

    this._assignEagleNest(eaglet, egg.pos.x, egg.pos.y);
    // (eagleLife: it lives at its parents' eyrie till grown, at matureYears. mauri_eyrie.js)
    if (typeof EAGLE_LIFE !== 'undefined' && EAGLE_LIFE.cfg()) EAGLE_LIFE.hatched(this, eaglet, egg);
    this.eagles.push(eaglet);

    if (this.stats && this.stats.eagleBirths !== undefined) this.stats.eagleBirths++;
    if (this.game) this.game.addNotification('A Pouākai eaglet hatches.', 'success');

    // With emergent eagles there is no milestone spawner, so bred hatches are
    // what fire the "A New Predator Arrives" tutorial beat. The founder egg is
    // excluded; it completes the starting pair rather than growing the threat.
    if (!egg.isFounderEgg && this.game && this.game.tutorial) {
      this.game.tutorial.fireEvent(TUTORIAL_EVENTS.EAGLE_SPAWNED, { eagle: eaglet });
    }
  }

  // Hatch a flighted-bird egg into a juvenile in its flock (mirrors _hatchEagleEgg).
  // Cap-guarded by the species' maxPopulation; an over-cap egg is lost.
  // Diminishing per-hatch mauri. With LEVEL_MECHANICS.hatchReward: fullAmount at/under
  // `full`, reducedAmount up to `reduced`, then 0 (per species when `perSpecies`).
  _hatchRewardFor(speciesKey, mauri) {
    const t = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.hatchReward) || null;
    if (!t) {
      const pop = this.getSpeciesCount(speciesKey) - 1;
      return pop > 15 ? 0 : pop > 10 ? mauri.onEggHatch * 0.5 : mauri.onEggHatch;
    }
    const pop = (t.perSpecies ? this.getSpeciesCount(speciesKey) : this.getMoaPopulation()) - 1;
    const full = (t.fullAmount != null) ? t.fullAmount : mauri.onEggHatch;
    return pop > t.reduced ? 0 : pop > t.full ? (t.reducedAmount ?? 5) : full;
  }

  _hatchFlyerEgg(egg, type) {
    if (!this.otherEntities[type]) this.otherEntities[type] = [];
    const flock = this.otherEntities[type];

    // Flock cap: read the species config, else the kererū LEVEL_MECHANICS fallback.
    let cap = 16;
    const sp = (typeof REGISTRY !== 'undefined') ? REGISTRY.getSpecies(type) : null;
    if (sp && sp.config && sp.config.maxPopulation != null) cap = sp.config.maxPopulation;
    else if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.kereruMaxPopulation != null) cap = LEVEL_MECHANICS.kereruMaxPopulation;
    // Mast year: the flock is allowed to swell past its usual cap (the boom).
    if (this.mastYear) cap = Math.ceil(cap * ((typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.mastFlockMult) || 1.6));
    if (this.getSpeciesCount(type) >= cap) return;

    const chick = this._createFromRegistry(type, type, egg.pos.x, egg.pos.y, null);
    if (!chick) return;

    chick.age = 0;
    chick.mature = false;
    chick.hunger = 30;
    chick._bornYear = Math.floor((this.seasonTurns || 0) / 4);   // (the calendar's years to come of age)

    // Sex-balance the hatchling: take the minority sex of its own living flock so a
    // small population keeps both sexes and stays able to pair within itself.
    let _f = 0, _m = 0;
    for (let i = 0; i < flock.length; i++) {
      const o = flock[i];
      if (o.alive) { o.isFemale ? _f++ : _m++; }
    }
    chick.isFemale = (_f < _m) ? true : (_m < _f ? false : random() < 0.5);

    flock.push(chick);
    this._invalidateCache();
    if (this.game && this.game.module && this.game.module.onHatched) this.game.module.onHatched(chick, type);
    if (this.game && this.game.tutorial) {
      this.game.tutorial.fireEvent(TUTORIAL_EVENTS.BIRD_HATCHED, { egg, bird: chick, speciesKey: type });
    }

    if (this.stats && this.stats.births !== undefined) this.stats.births++;
    const name = (sp && sp.displayName) || (chick.species && chick.species.displayName) || type;
    if (this.game) this.game.addNotification(`A ${name} has hatched!`, 'success');

    // Small hatch bonus for flighted birds too, when the level opts in (hatchReward.allSpecies).
    const _t = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.hatchReward) || null;
    if (_t && _t.allSpecies && this.game && this.game.mauri) {
      const r = this._hatchRewardFor(type, this.game.mauri);
      if (r > 0) this.game.mauri.earn(r, egg.pos.x, egg.pos.y, 'hatch');
    }
  }

  findWalkablePosition(minElev, maxElev) {
    const terrain = this.terrain;
    const padding = this.spawnPadding;
    const maxX = this.worldWidth - padding;
    const maxY = this.worldHeight - padding;
    
    for (let attempts = 0; attempts < 100; attempts++) {
      const x = padding + random() * (maxX - padding);
      const y = padding + random() * (maxY - padding);
      const elev = terrain.getElevationAt(x, y);
      
      if (elev > minElev && elev < maxElev && terrain.isWalkable(x, y)) {
        this._tempPos.set(x, y);
        return this._tempPos;
      }
    }
    
    this._tempPos.set(this.worldWidth * 0.5, this.worldHeight * 0.5);
    return this._tempPos;
  }
  
  findWalkablePositionNear(x, y, radius) {
    for (let attempts = 0; attempts < 30; attempts++) {
      const angle = random(TWO_PI);
      const dist = random(radius * 0.3, radius);
      const px = x + cos(angle) * dist;
      const py = y + sin(angle) * dist;
      
      if (px < 0 || px >= this.worldWidth || py < 0 || py >= this.worldHeight) continue;
      
      if (this.terrain.isWalkable(px, py)) {
        this._tempPos.set(px, py);
        return this._tempPos;
      }
    }
    return null;
  }

  handleEagleCatch(eagle, moa, mauri) {
    // Protected floor species (e.g. the last Dinornis) can't be taken; the
    // eagle's strike fails and it breaks off.
    // (Nor one a story spares for now: Simulation.eagleSpare, a chapter's eagle { spare }.)
    if (this.isSpeciesProtected(moa.speciesKey) || (this.eagleSpare && this.eagleSpare.has(moa.speciesKey))) {
      eagle.hunting = false;
      eagle.target = null;
      eagle.huntSearchTimer = 0;
      return;
    }
    // coverBreaksLock (a chapter level's rule): a strike on a moa fully under cover fails and
    // the bird breaks off, as it does on a protected species.
    if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.coverBreaksLock &&
        moa.inShelter && !(moa.shelterSpotFrac > 0)) {
      eagle.hunting = false;
      eagle.target = null;
      eagle.huntSearchTimer = 0;
      return;
    }
    moa.alive = false;
    moa.causeOfDeath = 'eagle';
    if (audioManager) audioManager.playEagleCatch();
    // (A level whose camera goes to hunts says the catch in words: Game._onEagleCatch.)
    const _said = !!(this.game && this.game._onEagleCatch && this.game._onEagleCatch(eagle, moa));

    eagle.kills++;
    eagle._ateMoa = true;   // (eagleLife: a moa is a meal that lasts, EAGLE_LIFE.step)
    if (this.stats) this.stats.eagleStrikes = (this.stats.eagleStrikes || 0) + 1;
    eagle.hunger = Math.max(0, eagle.hunger - 90);
    eagle.vel.mult(0.1);
    eagle.hunting = false;
    eagle.target = null;
    eagle.huntSearchTimer = 0;
    eagle.state = 'resting';
    eagle.restTimer = eagle.restDuration;
    // Emergent birds keep their fixed nest and drift home to digest; the classic
    // controller-driven eagles recentre on the kill so they follow the prey.
    if (!eagle.emergent) {
      eagle.patrolCenter.set(eagle.pos.x, eagle.pos.y);
    } else {
      eagle.patrolCenter.set(eagle.nest.x, eagle.nest.y);
    }
    
    // Track per-species death
    const speciesKey = moa.speciesKey || 'unknown';
    if (this.stats.deathsBySpecies[speciesKey] !== undefined) {
      this.stats.deathsBySpecies[speciesKey]++;
    }
    
    const moaCount = this.getMoaPopulation();
    
    if (moaCount > this.eagles.length * 2) {
      const balanceReward = 5;
      mauri.earn(balanceReward, moa.pos.x, moa.pos.y, 'ecosystem_balance');
      this.game.addNotification(`Balanced ecosystem! Eagle fed. +${balanceReward} mauri`, 'info');
    } else if (!_said) {
      this.game.addNotification('Eagle caught a moa - population low!', 'error');
    }

    if (this.game.tutorial) {
      this.game.tutorial.fireEvent(TUTORIAL_EVENTS.MOA_KILLED, { moa, eagle });
    }
    
    this.stats.deaths++;
    this._invalidateCache();
  }

  // An eagle takes an adult flighted bird. Leaner than the moa catch: no mauri reward
  // and no MOA_KILLED event. Two floors shield the last few (the year's dynamic floor via
  // isSpeciesProtected, and the bird's own species populationFloor).
  // Whether a Pouākai may take this bird or moa now: not one held at a floor (the year's, through
  // isSpeciesProtected, or a bird's own populationFloor), nor one a story spares. The strike asks
  // this (handleEagleCatchFlyer, handleEagleCatch); with mechanics.eagleSparesFloor so does the
  // choice of prey, so a bird it would be refused isn't chased.
  eagleMayTake(prey) {
    const key = prey.speciesKey;
    if (this.eagleSpare && this.eagleSpare.has(key)) return false;
    if (this.isSpeciesProtected && this.isSpeciesProtected(key)) return false;
    const ownFloor = (typeof prey._populationFloor === 'function') ? prey._populationFloor() : 0;
    return !(ownFloor > 0 && this.getSpeciesCount(key) <= ownFloor);
  }

  handleEagleCatchFlyer(eagle, prey) {
    const key = prey.speciesKey;
    const ownFloor = (typeof prey._populationFloor === 'function') ? prey._populationFloor() : 0;
    if ((this.isSpeciesProtected && this.isSpeciesProtected(key)) ||
        (ownFloor > 0 && this.getSpeciesCount(key) <= ownFloor)) {
      eagle.hunting = false; eagle.target = null; eagle.huntSearchTimer = 0;
      return;
    }
    prey.alive = false;
    if (audioManager) audioManager.playEagleCatch();

    eagle.kills++;
    const feed = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.eagleFlyerFeed) || 60;
    eagle.hunger = Math.max(0, eagle.hunger - feed);   // a small bird is lighter fare than a moa
    eagle.vel.mult(0.1);
    eagle.hunting = false; eagle.target = null; eagle.huntSearchTimer = 0;
    eagle.state = 'resting'; eagle.restTimer = eagle.restDuration;
    if (eagle.emergent) eagle.patrolCenter.set(eagle.nest.x, eagle.nest.y);
    else eagle.patrolCenter.set(eagle.pos.x, eagle.pos.y);

    const name = (prey.species && prey.species.displayName) || (prey._label) || 'bird';
    // (A level whose camera goes to hunts says the catch in words: Game._onEagleCatch.)
    const said = !!(this.game && this.game._onEagleCatch && this.game._onEagleCatch(eagle, prey));
    if (this.game && !said) this.game.addNotification(`An eagle seized a ${name}!`, 'error');
    if (this.game && this.game.tutorial) {
      this.game.tutorial.fireEvent(TUTORIAL_EVENTS.BIRD_KILLED, { bird: prey, eagle, speciesKey: key });
    }
    this.stats.deaths++;
    this._invalidateCache();
  }
  // ============================================
  // ENTITY CREATION
  // ============================================
  
  addEgg(x, y, parentSpecies = null) {
    const egg = new Egg(x, y, this.terrain, this.config, parentSpecies);
    this.eggs.push(egg);
    this.markEggGridDirty();   // new egg → rebuild the static egg grid
    return egg;
  }

  // An egg set down at a point by a level's script (a chapter's `lay`): a moa species hatches
  // a moa, any other registered species its own kind. Not a laying event: it fires no EGG_LAID,
  // as a scripted `place` doesn't count as the player's placement.
  addEggAt(x, y, speciesKey, opts = {}) {
    const egg = this.addEgg(x, y, speciesKey);
    const isMoa = typeof MOA_SPECIES !== 'undefined' && !!MOA_SPECIES[speciesKey];
    egg.offspringType = isMoa ? 'moa' : speciesKey;
    egg.parentSpecies = speciesKey;
    if (opts.incubationFrames != null) egg.incubationTime = opts.incubationFrames;
    const ns = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.nestingSites) || null;
    egg.speedBonus = Math.max(egg.speedBonus || 1, opts.speedBonus ?? ((ns && ns.eggSpeedBonus) || 1));
    egg.scripted = true;
    // (A story egg: it hatches in a scene, rocking and cracking with the camera close in.)
    if (opts.hatchScene) egg.hatchScene = { frames: Math.round((opts.hatchScene.sec || 3) * 60) };
    return egg;
  }

  // An established nest at a chosen point (a chapter's `nest`). It survives _seedNestingSites,
  // which otherwise rebuilds the list when a level or an area starts.
  addNestingSite(x, y, opts = {}) {
    if (typeof NestingSite === 'undefined') return null;
    const cfg = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.nestingSites) || {};
    const forestBand = cfg.forestBand || { min: 0.36, max: 0.48 };
    const e = this.terrain.getElevationAt(x, y);
    const habitat = opts.habitat || ((e >= forestBand.min && e < forestBand.max) ? 'forest' : 'open');
    const site = new NestingSite(x, y, { radius: opts.radius ?? (cfg.radius ?? 46), habitat, reservedFor: opts.reservedFor || null });
    site.scripted = true;
    if (opts.hideClutch) site.hideClutch = true;
    if (!this.nestingSites) this.nestingSites = [];
    this.nestingSites.push(site);
    this._invalidateCache();
    return site;
  }

  // Moa within `radius` of a point; with `species`, only that kind (a nest is defended by its
  // own kind: another herd grazing by it is no help against the kea).
  moaNear(p, radius, species = null) {
    const rSq = radius * radius;
    let n = 0;
    for (let i = 0; i < this.moas.length; i++) {
      const m = this.moas[i];
      if (!m.alive || (species && m.speciesKey !== species)) continue;
      const dx = m.pos.x - p.x, dy = m.pos.y - p.y;
      if (dx * dx + dy * dy <= rSq) n++;
    }
    return n;
  }

  // The chance a kea raid on a nest succeeds right now: high with the moa away, falling with
  // every moa close by (they drive the kea off). One formula for the player's Nest Raid and
  // for kea raiding on their own (keaRaidsEggs: 'odds'); the numbers are mechanics.keaRaid.
  // `at` stands in for a site when an egg lies in the open. `species`: the nest's kind, so only
  // its own moa count (the egg's parentSpecies); without it, every moa near.
  // With keaRaid.margin { even, step } and `kea`, how many kea are at the nest, the kea's numbers
  // count as well: `even` when they match the moa, `step` more for each kea over them and less for
  // each one short (never better than baseSuccess, the odds at a nest with no moa by it).
  raidSuccessChance(site, at = null, species = null, kea = null) {
    const cfg = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.keaRaid) || {};
    const p = site ? site.pos : at;
    if (!p) return 1;
    const moa = this.moaNear(p, cfg.moaRadius ?? 90, species);
    const base = cfg.baseSuccess ?? 0.9, mg = cfg.margin;
    const prob = (mg && kea != null && moa > 0) ? Math.min(base, (mg.even ?? 0.48) + (mg.step ?? 0.12) * (kea - moa))
                                                : base - (cfg.moaPenalty ?? 0.12) * moa;
    return Math.max(cfg.minSuccess ?? 0.05, Math.min(1, prob));
  }

  // Kea that win a raid on a nest by `margin` or more over its moa take the nest (a level's rule,
  // keaRaid.takeover { margin, seasons, ring }): the rest of its clutch goes, its moa are sent to
  // another nest of theirs, and for this season and the next (`seasons` in all) it is the kea's:
  // no moa gathers or lays there (getNearestNestingSite), and kea feed round it as at a pātōtara
  // patch (Kea._cacheFeed). True when they took it.
  keaTakeNest(site, kea, moa) {
    const T = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.keaRaid && LEVEL_MECHANICS.keaRaid.takeover;
    if (!T || !site || site.alive === false || kea - moa < (T.margin ?? 2)) return false;
    site.keaHeld = { till: (this.seasonTurns || 0) + (T.seasons ?? 2) };
    let eaten = 0;
    for (const e of this.eggs) {
      if (!e.alive || e.hatched || (e.offspringType && e.offspringType !== 'moa') || e._story) continue;
      if (site.isInRange(e.pos)) { e.alive = false; eaten++; }
    }
    if (eaten) { this.markEggGridDirty(); if (this.stats) this.stats.eggsRaided = (this.stats.eggsRaided || 0) + eaten; }
    const R2 = (site.radius * 2.2) ** 2;
    for (const m of this.moas) {
      if (!m.alive || m.lifeScript || (m.pos.x - site.pos.x) ** 2 + (m.pos.y - site.pos.y) ** 2 > R2) continue;
      const alt = this.getNearestNestingSite(m.pos.x, m.pos.y, Infinity, m.speciesKey);
      if (alt) { m.migrationTarget = alt.pos.copy(); m.isMigrating = true; m.migrationCooldown = 0; }
    }
    this._addDisturbance(site.pos.x, site.pos.y);
    this._invalidateCache();
    return true;
  }

  // Do the kea hold this nest now (keaTakeNest)?
  keaHolds(site) { return !!(site && site.keaHeld && (this.seasonTurns || 0) < site.keaHeld.till); }

  // A kea raid that took an egg (keaRaidsEggs 'odds') unsettles that nest's herd: the grown moa
  // of the egg's species within keaRaid.unsettleRadius (110) of it walk off to a new home range
  // unsettleDist (220) away, on the far side from the nest. So berries set by a rival herd's nest
  // move that herd on (Kea._berryRaidEgg). Not the level's focus species (the player's families
  // keep their nests: the lost egg is their cost), nor a named bird, nor one on a story's walk or
  // a script. keaRaid.unsettle: false turns it off. Returns how many moved.
  unsettleHerd(egg) {
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS : {};
    const cfg = M.keaRaid || {};
    const sp = egg && egg.parentSpecies;
    if (cfg.unsettle === false || !sp) return 0;
    const g = this.game;
    const focus = (g && g.chapters && g.chapters.focus) || (g && g.freeplayFocus) || [];
    if (focus.includes(sp)) return 0;
    const R = cfg.unsettleRadius ?? 110, D = cfg.unsettleDist ?? 220, R2 = R * R;
    const herd = this.moas.filter(m => m.alive && m.speciesKey === sp && !m.castName && !m.lifeScript && !m._boundFor &&
      !m._leaving && (m.pos.x - egg.pos.x) ** 2 + (m.pos.y - egg.pos.y) ** 2 <= R2);
    if (!herd.length) return 0;
    // Away from the nest, on the herd's side of it (else any way), onto ground they can walk.
    let hx = 0, hy = 0;
    for (const m of herd) { hx += m.pos.x - egg.pos.x; hy += m.pos.y - egg.pos.y; }
    const a0 = (hx || hy) ? Math.atan2(hy, hx) : random(TWO_PI);
    const t = this.terrain, edge = 30;
    let to = null;
    for (const da of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, Math.PI]) {
      for (const d of [D, D * 0.75, D * 1.25]) {
        const x = egg.pos.x + Math.cos(a0 + da) * d, y = egg.pos.y + Math.sin(a0 + da) * d;
        if (x < edge || y < edge || x > t.mapWidth - edge || y > t.mapHeight - edge || !t.isWalkable(x, y)) continue;
        to = { x, y }; break;
      }
      if (to) break;
    }
    if (!to) return 0;
    for (const m of herd) {
      m.migrationTarget = createVector(to.x + random(-18, 18), to.y + random(-18, 18));
      m.isMigrating = true;
      m.migrationCooldown = 0;
    }
    return herd.length;
  }

  // A kea robs a moa nest: destroy the egg and seed a disturbance the moa avoid.
  // Only moa eggs are raidable.
  raidMoaEgg(egg, raider) {
    if (!egg || !egg.alive || egg.hatched) return;
    if (egg.offspringType && egg.offspringType !== 'moa') return;
    egg.alive = false;
    this.markEggGridDirty();
    this._addDisturbance(egg.pos.x, egg.pos.y);
    if (this.stats) this.stats.eggsRaided = (this.stats.eggsRaided || 0) + 1;
    this._invalidateCache();
  }

  // Disturbance field. Seeded by a raid; decays over disturbanceDecaySec.
  _addDisturbance(x, y) {
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    if (!M.moaNestDisturbance) return;
    this._disturbances.push({ x, y, strength: M.disturbancePerRaid ?? 1.0 });
    if (this._disturbances.length > 200) this._disturbances.shift();   // safety cap
  }

  // Summed disturbance at a point (each source falls off linearly to its radius).
  // 0 when the mechanic is off or nothing is near; moa scoring subtracts this.
  disturbanceAt(x, y) {
    const list = this._disturbances;
    if (!list || list.length === 0) return 0;
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    const R = M.disturbanceRadius ?? 75, R2 = R * R;
    let sum = 0;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      const dx = d.x - x, dy = d.y - y, dSq = dx * dx + dy * dy;
      if (dSq >= R2) continue;
      sum += d.strength * (1 - Math.sqrt(dSq) / R);
    }
    return sum;
  }

  // The player tapped `plant` (Game._tapPlant): for PLANT_LURE.sec it draws the hungry
  // plant-eaters near it a little. Their food searches weigh a lured plant as if it were nearer
  // (Moa.findPlant, the fruit birds' _findFruitTree), and the hungry ones within reach look
  // again now rather than carrying on to what they'd picked. A module family member walks over
  // to it itself (MoaLife._luredPlant). A plant with nothing to eat on it draws no one.
  lurePlant(plant) {
    if (!plant || !plant.hasFood()) return;
    const frames = PLANT_LURE.sec * 60;
    const had = this._lures.find(l => l.plant === plant);
    if (had) had.t = frames;
    else this._lures.push({ plant, t: frames });
    plant._lured = true;

    const R2 = PLANT_LURE.range * PLANT_LURE.range, px = plant.pos.x, py = plant.pos.y;
    const near = (e) => { const dx = e.pos.x - px, dy = e.pos.y - py; return dx * dx + dy * dy < R2; };
    for (const m of this.moas) {
      if (!m.alive || m.lifeScript || m.hunger <= m.hungerThreshold || !near(m)) continue;
      m.targetPlant = null;
      m._nextForageSearch = 0;
    }
    for (const type in this.otherEntities) {
      for (const b of this.otherEntities[type]) {
        // A fruit bird on the wing with an empty crop is the one out looking for food.
        if (!b.alive || !b._findFruitTree || b.state !== KERERU_STATE.FLYING || b.crop > 0 || !near(b)) continue;
        b._targetTree = null;
        b._treeSearchTimer = 0;
      }
    }
  }

  _updateLures(dt) {
    const list = this._lures;
    if (list.length === 0) return;
    let wi = 0;
    for (let i = 0; i < list.length; i++) {
      const l = list[i];
      l.t -= dt;
      if (l.t > 0 && l.plant.hasFood()) list[wi++] = l;
      else l.plant._lured = false;
    }
    list.length = wi;
  }

  // The lured plants (for a module family member's look round; see MoaLife._luredPlant).
  get lures() { return this._lures; }

  _decayDisturbances(dt) {
    const list = this._disturbances;
    if (list.length === 0) return;
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    const per = 1 / (((M.disturbanceDecaySec ?? 22) * 60) || 1);   // strength lost per tick
    let wi = 0;
    for (let i = 0; i < list.length; i++) {
      list[i].strength -= per * dt;
      if (list[i].strength > 0.01) list[wi++] = list[i];
    }
    list.length = wi;
  }
  
  addPlaceable(x, y, type, opts) {
    const placeable = new PlaceableObject(x, y, type, this.terrain, this, this.seasonManager, opts);
    this.placeables.push(placeable);
    if (type === 'nest') this._nestCacheValid = false;
    // A freshly placed Berry Cache clears every kea's cache-choice timer so they re-evaluate
    // this frame and pick it up, instead of drifting on their old target.
    if (type === 'keaLure' && this.otherEntities && this.otherEntities.kea) {
      for (const k of this.otherEntities.kea) { if (k && k.alive) k._lureChoiceTimer = 0; }
    }
    // A Forest Seed the player sets down where quadrants live on (mechanics.forestSeed): forest
    // for that quadrant's next loop, and kākā come for it.
    if (type === 'forestBoost' && !(opts && opts.quiet) && typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.forestSeed &&
        typeof QUADRANTS !== 'undefined' && QUADRANTS.on()) QUADRANTS.forestSeeded(this);
    // (What the player plants draws its kind in from next door, to look the place over: NICHES.)
    if (!(opts && opts.quiet) && typeof NICHES !== 'undefined' && NICHES.on()) NICHES.planted(this, placeable);
    return placeable;
  }
  
  // ============================================
  // POPULATION COUNTING (Cached)
  // ============================================
  
  _ensurePopulationCache() {
    if (this._cacheFrame === frameCount) return;
    
    let moaCount = 0, eggCount = 0;
    const sc = this._speciesCountCache || (this._speciesCountCache = {});
    for (const key in sc) sc[key] = 0;   // reset counts (keep the object)
    const moas = this.moas;
    for (let i = 0, len = moas.length; i < len; i++) {
      const m = moas[i];
      if (m.alive) {
        moaCount++;
        const k = m.speciesKey;
        if (k && !m._visit) sc[k] = (sc[k] || 0) + 1;   // (one only passing through isn't one of the place's own: NICHES)
      }
    }
    // Other entities counted into the per-species map too, so getCachedSpeciesCount /
    // isSpeciesProtected work for them. They do NOT add to moaCount (a moa-only tally).
    for (const type in this.otherEntities) {
      const list = this.otherEntities[type];
      let n = 0;
      for (let i = 0, l = list.length; i < l; i++) if (list[i].alive && !list[i]._visit) n++;
      sc[type] = n;
    }

    const eggs = this.eggs;
    for (let i = 0, len = eggs.length; i < len; i++) {
      if (eggs[i].alive && !eggs[i].hatched) eggCount++;
    }

    this._cachedAliveMoas = moaCount;
    this._cachedAliveEggs = eggCount;
    this._cacheFrame = frameCount;
  }

  // Per-species alive moa count, cached once per frame (cheap for hot paths like
  // eagle prey selection). Accurate to the last cache rebuild.
  getCachedSpeciesCount(speciesKey) {
    this._ensurePopulationCache();
    return (this._speciesCountCache && this._speciesCountCache[speciesKey]) || 0;
  }

  // A species is "protected" once it has fallen to its configured population floor;
  // its remaining members can't be hunted or starved.
  isSpeciesProtected(speciesKey) {
    const staticFloors = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.populationFloors) || null;
    const dynFloors = this.dynamicFloors || null;   // Free Play: this year's protected focus species
    let floor;
    if (staticFloors && staticFloors[speciesKey] !== undefined) floor = staticFloors[speciesKey];
    if (dynFloors && dynFloors[speciesKey] !== undefined) {
      floor = (floor === undefined) ? dynFloors[speciesKey] : Math.max(floor, dynFloors[speciesKey]);
    }
    if (floor === undefined) return false;
    return this.getCachedSpeciesCount(speciesKey) <= floor;
  }

  // Convenience getters for level 2 goal conditions
  get wekaStableTime() {
    return this._speciesStableTimes['weka'] || 0;
  }

  get keaStableTime() {
    return this._speciesStableTimes['kea'] || 0;
  }

  getSpeciesCount(speciesKey) {
    let count = 0;
    // Check moas
    for (let i = 0; i < this.moas.length; i++) {
      if (this.moas[i].alive && !this.moas[i]._visit && this.moas[i].speciesKey === speciesKey) count++;
    }
    // Check other entities
    if (this.otherEntities[speciesKey]) {
      for (let i = 0; i < this.otherEntities[speciesKey].length; i++) {
        if (this.otherEntities[speciesKey][i].alive && !this.otherEntities[speciesKey][i]._visit) count++;
      }
    }
    return count;
  }
  
  getMoaPopulation() {
    this._ensurePopulationCache();
    return this._cachedAliveMoas;
  }
  
  getAliveEggsCount() {
    this._ensurePopulationCache();
    return this._cachedAliveEggs;
  }
  
  _invalidateCache() {
    this._cacheFrame = -1;
    this._summaryFrame = -1;
  }

  // ============================================
  // SPATIAL GRID UPDATES 
  // ============================================
  
  updateSpatialGrids() {
    // Moving entities: rebuilt every frame. Only live entities are inserted, so
    // a starved eagle awaiting cleanup is never a phantom threat.
    for (const pair of this._movingGridPairs) {
      pair.grid.clear();
      const list = pair.list;
      for (let i = 0, len = list.length; i < len; i++) {
        const entity = list[i];
        if (entity.alive) {
          pair.grid.insert(entity);
        }
      }
    }

    // Static entities (plants, eggs): rebuild only when list membership changed (the `dirty`
    // bit). Insert all of them, including momentarily-eaten plants (consumers filter on
    // `.alive`), so a plant that regrows between rebuilds isn't missing from the grid.
    for (const pair of this._staticGridPairs) {
      if (!pair.dirty) continue;
      pair.grid.clear();
      const list = pair.list;
      for (let i = 0, len = list.length; i < len; i++) {
        pair.grid.insert(list[i]);
      }
      pair.dirty = false;
    }

    // Dynamic grids for other entity types
    for (const [type, list] of Object.entries(this.otherEntities)) {
      if (!this._dynamicGrids[type]) {
        this._dynamicGrids[type] = new SpatialGrid(
          this.worldWidth, this.worldHeight, 60
        );
      }
      const grid = this._dynamicGrids[type];
      grid.clear();
      for (let i = 0; i < list.length; i++) {
        if (list[i].alive) grid.insert(list[i]);
      }
    }
  }

  // Flag a static grid for a rebuild next frame. Call when a plant or egg is added or
  // removed. Not needed when a plant is merely eaten or regrows.
  markPlantGridDirty() { this._plantGridPair.dirty = true; }
  markEggGridDirty()   { this._eggGridPair.dirty = true; }

  // Single entry point for adding a plant: keeps the master list, render partition and
  // grid in sync. Use this instead of pushing to `this.plants` directly.
  addPlant(plant) {
    if (this._openGround && this._openGround(plant)) return;   // (a glade stays open: mauri_quadrants.js)
    this.plants.push(plant);
    if (FOREST_TREES.has(plant.type)) this.treePlants.push(plant);
    else this.groundPlants.push(plant);
    this.markPlantGridDirty();
  }

  // Cultivate forest: plant a podocarp/beech tree within radius, even where the biome
  // isn't already forest (the player expanding the forest downslope). Density-gated per
  // spot and capped per patch, so it grows a grove not a carpet. Distinct from disperseSeed
  // (natural recruitment, which refuses non-forest biomes).
  growForestAt(x, y, radius, patchCap = 8, sown = false) {
    if (typeof Plant === 'undefined' || typeof FOREST_TREES === 'undefined') return false;
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS : {};
    const cap = M.maxPlants ?? this.config.maxPlants ?? 1200;
    if (this.plants.length >= cap) return false;

    // Patch cap: stop once this grove already holds enough forest trees.
    const patch = this.getNearbyPlants(x, y, radius);
    let forestN = 0;
    for (let i = 0; i < patch.length; i++) if (patch[i].alive && FOREST_TREES.has(patch[i].type)) forestN++;
    if (forestN >= patchCap) return false;

    // (forestSeed.ownGround: a seed takes only where forest grows, or will once the ice next moves:
    // anywhere else a tree stands wilted from the start, and feeds nothing. Plant.update's band.)
    const own = !!(M.forestSeed && M.forestSeed.ownGround && typeof NICHES !== 'undefined');
    for (let tries = 0; tries < (own ? 14 : 6); tries++) {
      const a = random() * Math.PI * 2, rr = Math.sqrt(random()) * radius;
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      const biome = this.terrain.getBiomeAt(px, py);
      if (!biome || !biome.canHavePlants || !this.terrain.isWalkable(px, py)) continue;
      if (own && !NICHES.seedTakes(px, py, biome)) continue;
      // Local density gate so trees don't stack.
      const near = this.getNearbyPlants(px, py, 24);
      let n = 0;
      for (let i = 0; i < near.length; i++) if (near[i].alive && FOREST_TREES.has(near[i].type)) n++;
      if (n >= 2) continue;
      const type = random() < 0.6 ? 'rimu' : 'beech';   // podocarp-led
      const seedling = new Plant(px, py, type, this.terrain, biome.key);
      seedling.growth = 0.4;    // start as a visible young tree, not a tiny sprout (reads sooner)
      if (sown) seedling.sown = (this.seasonTurns || 0) + 1;   // (by the player, and when: see Kereru._fedByPlayer and the mast goal)
      this.addPlant(seedling);
      return true;
    }
    return false;
  }

  // "Does this spot read as podocarp forest?"; enough live forest trees within
  // radius. Used for kea perch selection (Slice C) and forest-site formation.
  isForestPatch(x, y, radius = 70, minTrees = 3) {
    if (typeof FOREST_TREES === 'undefined') return false;
    const near = this.getNearbyPlants(x, y, radius);
    let n = 0;
    for (let i = 0; i < near.length; i++) {
      if (near[i].alive && FOREST_TREES.has(near[i].type)) { n++; if (n >= minTrees) return true; }
    }
    return false;
  }

  disperseSeed(x, y) {
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS : {};
    if (M.seedDispersal === false) return false;

    // Density gate: don't carpet a stand that already holds enough live plants.
    const R = M.disperseDensityRadius ?? 26;
    const maxD = M.disperseDensityMax ?? 3;
    const near = this.getNearbyPlants(x, y, R);
    let n = 0;
    for (let i = 0; i < near.length; i++) if (near[i].alive) n++;
    if (n >= maxD) return false;

    // Must be plant-bearing ground whose biome actually grows a forest tree.
    const biome = this.terrain.getBiomeAt(x, y);
    if (!biome || !biome.canHavePlants || !biome.plantTypes) return false;
    const forestHere = biome.plantTypes.filter(t => FOREST_TREES.has(t));
    if (forestHere.length === 0) return false;

    // Soft total cap so runaway recruitment can't blow the plant budget.
    const cap = M.maxPlants ?? this.config.maxPlants ?? 1200;
    if (this.plants.length >= cap) return false;

    const type = forestHere[(random() * forestHere.length) | 0];
    const seedling = new Plant(x, y, type, this.terrain, biome.key);
    seedling.growth = 0.25;                              // a young recruit; handleGrowth() grows it in
    this.addPlant(seedling);
    return true;
  }

  // ============================================
  // SPATIAL QUERY METHODS
  // ============================================
  
  getNearbyMoas(x, y, radius) { return this.moaGrid.getInRadius(x, y, radius); }
  // Count-only query: returns a number and touches no shared result buffer, so it's safe
  // to call while a getNearbyMoas() list is still held.
  countNearbyMoas(x, y, radius, filter = null) { return this.moaGrid.countInRadius(x, y, radius, filter); }

  // How many live birds of the named kinds are within `radius` of a point (the flock a moa
  // feeds under: mechanics.flockStripsFloor).
  countFlockNear(x, y, radius, species) {
    const r2 = radius * radius;
    let n = 0;
    for (const k of species) {
      const list = (this.otherEntities && this.otherEntities[k]) || [];
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (!b.alive) continue;
        const dx = b.pos.x - x, dy = b.pos.y - y;
        if (dx * dx + dy * dy <= r2) n++;
      }
    }
    return n;
  }

  // Forest bounty: the fruiting trees on the land (grown rimu and beech, not dormant). The
  // measure the mast-years free play is won on. Counted afresh at most once a second.
  forestBounty() {
    const now = this.game ? this.game.playTime : 0;
    if (this._bountyAt != null && now - this._bountyAt < 60 && now >= this._bountyAt) return this._bounty;
    let n = 0;
    for (let i = 0; i < this.plants.length; i++) {
      const p = this.plants[i];
      if (p.alive && !p.dormant && (p.type === 'rimu' || p.type === 'beech') && p.growth >= 0.5) n++;
    }
    this._bountyAt = now; this._bounty = n;
    return n;
  }

  // A moa's meal was cut short ('crowded': by moa feeding beside it; 'stripped': by a flock
  // overhead). It carries a mark for a few seconds (Game._renderWorldSigns), and the level is
  // told, at most once every two seconds a bird. No roll is made, so a run replays the same.
  noteShortMeal(moa, why, n) {
    const now = this.game ? this.game.playTime : 0;
    moa._shortMeal = { why, until: now + 240 };
    if (now < (moa._shortMealTold || 0)) return;
    moa._shortMealTold = now + 120;
    const tut = this.game && this.game.tutorial;
    if (!tut || typeof TUTORIAL_EVENTS === 'undefined') return;
    if (why === 'crowded') tut.fireEvent(TUTORIAL_EVENTS.MOA_CROWDED, { moa, speciesKey: moa.speciesKey, others: n });
    else tut.fireEvent(TUTORIAL_EVENTS.FOREST_STRIPPED, { moa, speciesKey: moa.speciesKey, birds: n });
  }
  getNearbyEagles(x, y, radius) { return this.eagleGrid.getInRadius(x, y, radius); }
  getNearbyPlants(x, y, radius) { return this.plantGrid.getInRadius(x, y, radius); }
  getNearbyPlaceables(x, y, radius) { return this.placeableGrid.getInRadius(x, y, radius); }
  getNearbyEggs(x, y, radius) { return this.eggGrid.getInRadius(x, y, radius); }
  getClosestPlant(x, y, radius, filter = null) { return this.plantGrid.getClosest(x, y, radius, filter); }
  getClosestMoa(x, y, radius, filter = null) { return this.moaGrid.getClosest(x, y, radius, filter); }
  // Nearest un-hatched moa egg (a moa "nest"), so eagles patrol where moa breed.
  getClosestMoaNest(x, y, radius) {
    return this.eggGrid.getClosest(x, y, radius,
      e => e.alive && !e.hatched && (!e.offspringType || e.offspringType === 'moa'));
  }
  getClosestPlaceable(x, y, radius, filter = null) { return this.placeableGrid.getClosest(x, y, radius, filter); }
  // Query method for any entity type
  getNearbyOfType(type, x, y, radius) {
    const grid = this._dynamicGrids[type];
    if (!grid) return [];
    return grid.getInRadius(x, y, radius);
  }
  // ============================================
  // NEST CACHE
  // ============================================
  
  _updateNestCache() {
    this._nestCache.length = 0;
    const placeables = this.placeables;
    for (let i = 0, len = placeables.length; i < len; i++) {
      const p = placeables[i];
      if (p.alive && p.type === 'nest') this._nestCache.push(p);
    }
    this._nestCacheValid = true;
  }
  
  // ============================================
  // BOUNDS CHECKING
  // ============================================
  
  isInBounds(x, y, padding = 0) {
    return x >= padding && x < this.worldWidth - padding && 
           y >= padding && y < this.worldHeight - padding;
  }
  
  constrainToBounds(pos, padding = 5) {
    pos.x = constrain(pos.x, padding, this.worldWidth - padding);
    pos.y = constrain(pos.y, padding, this.worldHeight - padding);
    return pos;
  }
  
  // ============================================
  // MAIN UPDATE LOOP
  // ============================================
  
  update(mauri, dt = 1) {
    this.updateSpatialGrids();
    this.updatePlantsBatched(dt);

    // Prune expired Rimu Berry Scramble gather sites (see scrambleSites / Kakapo.behave).
    if (this.scrambleSites.length) {
      const now = (typeof frameCount !== 'undefined') ? frameCount : 0;
      this.scrambleSites = this.scrambleSites.filter(s => s.expireFrame > now);
    }
    
    if (this.seasonManager.justChanged) this.onSeasonChange();
    
    this._placeableTimer += dt;
    if (this._placeableTimer >= 2) {
      this._placeableTimer -= 2;
      this.updatePlaceables(dt);
    }
    
    this.updateEggs(mauri, dt);
    
    const aliveBeforeUpdate = this.getMoaPopulation();
    this.updateMoas(mauri, dt);
    
    this._invalidateCache();
    const aliveAfterUpdate = this.getMoaPopulation();
    const newDeaths = aliveBeforeUpdate - aliveAfterUpdate;
    if (newDeaths > 0) {
      this.stats.starvations += newDeaths;
      this.stats.deaths += newDeaths;
    }
    
    this.updateEagles(mauri, dt);
    
    // Update other entity types
    this._updateOtherEntities(mauri, dt);
    if (typeof BUTTERFLIES !== 'undefined') BUTTERFLIES.update(this, dt);

    this._updateSpeciesStability(dt);

    // Predator-prey coupling: the top-down eagle controller (eagle numbers track the moa
    // population). Skipped when emergentEagles is on (then the population is per-bird).
    if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.eaglePreyCoupling
        && !LEVEL_MECHANICS.emergentEagles) {
      this._eagleRegTimer += dt;
      const interval = LEVEL_MECHANICS.eagleAdjustInterval ?? 240;
      if (this._eagleRegTimer >= interval) {
        this._eagleRegTimer -= interval;
        this.regulateEagles();
      }
    }

    this._cleanupTimer += dt;
    if (this._cleanupTimer >= 512) {
      this._cleanupTimer -= 512;
      this.cleanup();
    }

    this._decayDisturbances(dt);   // age out raided-nest disturbance
    this._updateLures(dt);         // age out tapped-plant lures
    this._updateNestingSites(dt);  // refresh site egg tallies (raid indicator)
    this._updateMoaNestingFormation(dt);   // grow player nesting sites (moa focus year)
  }

  // ---- The lancewood grove (mechanics.lancewoodGrove: the journey) -----------------------
  // A lancewood stand planted in the forest (a forest biome, or beside forest trees) brings
  // up a few ferns round it: young, growing in where the stand shades the floor. Called for a
  // stand the player plants (Game.tryPlace), not for one replanted on a return to an area.
  seedGroveUnderstorey(stand) {
    const G = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.lancewoodGrove) || null;
    if (!G || !stand || !stand.def || stand.def.plantType !== 'lancewood' || typeof Plant === 'undefined') return 0;
    const t = this.terrain, x0 = stand.pos.x, y0 = stand.pos.y;
    if (!this._inForest(x0, y0)) return 0;
    const count = G.ferns ?? 5, [rIn, rOut] = G.fernRing || [16, (stand.radius || 40) + 14];
    let n = 0;
    const turn = random(TWO_PI);
    for (let tries = 0; tries < count * 8 && n < count; tries++) {
      // Spread round the stand: each fern its own slice of the circle, jittered.
      const a = (n + random(0.15, 0.85)) / count * TWO_PI + turn;
      const d = random(rIn, rOut);
      const x = x0 + Math.cos(a) * d, y = y0 + Math.sin(a) * d;
      if (!t.isWalkable(x, y)) continue;
      const p = new Plant(x, y, 'fern', t, t.getBiomeAt(x, y).key);
      if (p.unsprouted) p.sprout();
      p.growth = G.fernGrowth ?? 0.25;   // young: seen to grow in
      p.isSpawned = true;
      p.groveOf = stand;
      this.addPlant(p);
      n++;
    }
    return n;
  }

  // ---- Favoured plants that seed themselves (mechanics.favouredSpread) ------------------------
  // What a player plants for a moa outlives the year it was planted in. One entry for each plant
  // type that spreads: { kind, season, radius, crowd, chance, from, growUp, keep, biomes }.
  //   from 'grown'  only a grown plant seeds (lancewood: a stand's trees after their first year).
  //                 Young lancewood is the bush moa's favoured browse; grown, it is out of reach.
  //                 A young one left unbrowsed `growUp` years grows up and seeds in its turn, so
  //                 a grove spreads where few moa feed on it and holds where many do.
  //   from 'any'    every plant of the type seeds (speargrass). `keep` (Placeable._expire): a
  //                 patch that wears out leaves its plants standing, wild.
  // In its `season` each parent may (with `chance`) bring up one young plant within `radius`,
  // where fewer than `crowd` young of its type stand. The young are wild plants: eaten, they grow
  // back as any plant does, and they feed their own kind (`kind`) far better than others.
  _spreadFavoured(season) {
    const S = LEVEL_MECHANICS.favouredSpread, t = this.terrain, L = LEVEL_MECHANICS.plantLife || null;
    const cap = LEVEL_MECHANICS.maxPlants ?? this.config.maxPlants ?? 1200;
    const now = placeableWorldClock(), year = 4 * ((typeof CONFIG !== 'undefined' && CONFIG.seasonDuration) || 3600);
    for (const type in S) {
      const R = S[type];
      if (R.season !== season) continue;
      // (A plant of a patch that has gone is gone with it.)
      const all = this.plants.filter(p => p.type === type && (!p.parentPlaceable || p.parentPlaceable.alive));
      if (R.growUp) for (const p of all) if (!p.matured && !p.isSpawned && now - Math.max(p._eatenAt || 0, p._bornAt || 0) >= R.growUp * year) p.mature();
      // (plantLife: a seedling needs room among the grown wild ones as well as the young (crowdAll;
      // a stand's own trees don't count), and a quadrant holds no more than `cap` of a type that
      // seeded itself.)
      const young = all.filter(p => !p.matured || (L && L.crowdAll && !p.parentPlaceable));
      const parents = all.filter(p => R.from === 'any' || p.matured);
      const biomes = R.biomes || (PLACEABLES[type] && PLACEABLES[type].allowedBiomes) || null;
      let wild = L && L.cap ? all.filter(p => !p.parentPlaceable).length : 0;
      for (const p of parents) {
        if (this.plants.length >= cap) return;
        if (L && L.cap && wild >= L.cap) break;
        if (random() >= (R.chance ?? 0.5)) continue;
        const a = random(TWO_PI), d = random(10, R.radius);
        const x = p.pos.x + Math.cos(a) * d, y = p.pos.y + Math.sin(a) * d;
        if (!t.isWalkable(x, y)) continue;
        const biome = t.getBiomeAt(x, y);
        if (!biome || !biome.canHavePlants || (biomes && !biomes.includes(biome.key))) continue;
        const r2 = R.radius * R.radius;
        if (young.filter(q => (q.pos.x - x) ** 2 + (q.pos.y - y) ** 2 < r2).length >= R.crowd) continue;
        const n = new Plant(x, y, type, t, biome.key);
        n.favouredSpecies = R.kind;
        n.growth = 0.3;
        n._bornAt = now;
        const before = this.plants.length;
        this.addPlant(n);
        if (this.plants.length > before) { young.push(n); wild++; }
      }
    }
  }

  // ---- Plants with a life (mechanics.plantLife) --------------------------------------------------
  // { wild: { type: years }, stand: years, crowdAll, cap }. At each season's turn: a plant that
  // seeded itself (favouredSpread, or a speargrass patch's left standing) dies once it has lived
  // its type's years, give or take a quarter (each plant its own); a grown stand (a lancewood
  // stand) falls `stand` years after it grew up, its trees with it; and the plants of a patch
  // that has gone leave the lists. So what is planted lasts some years, and then wants planting
  // again, and the land doesn't fill up. (crowdAll and cap: _spreadFavoured.)
  _agePlants() {
    const L = LEVEL_MECHANICS.plantLife, now = placeableWorldClock();
    const year = 4 * ((typeof CONFIG !== 'undefined' && CONFIG.seasonDuration) || 3600);
    const gone = new Set();
    for (const p of this.plants) {
      if (p.parentPlaceable) { if (!p.parentPlaceable.alive) gone.add(p); continue; }
      const life = L.wild && p.favouredSpecies && L.wild[p.type];
      if (!life) continue;
      if (!p._bornAt) { p._bornAt = now; continue; }   // (one from before: its years count from now)
      const own = 0.75 + 0.5 * (((Math.floor(p.pos.x) * 73856093) ^ (Math.floor(p.pos.y) * 19349663)) >>> 0) / 4294967296;
      if (now - p._bornAt >= life * own * year) gone.add(p);
    }
    if (L.stand) for (const s of this.placeables) {
      if (!s.alive || !s.matured || !s.def || !s.def.matureAfterYears) continue;
      if (now - s.plantedAt >= (s.def.matureAfterYears + L.stand) * year) {
        for (const p of s.spawnedPlants || []) gone.add(p);
        s.destroy();
      }
    }
    this._dropPlants(gone);
  }

  // Take plants out of the Simulation for good: out of its lists and its grid (they don't grow back).
  _dropPlants(gone) {
    if (!gone.size) return;
    for (const p of gone) { p.alive = false; p.growth = 0; }
    const keep = (l) => { let w = 0; for (let i = 0; i < l.length; i++) if (!gone.has(l[i])) l[w++] = l[i]; l.length = w; };
    keep(this.plants); keep(this.groundPlants); keep(this.treePlants);
    this._plantBatchIndex = 0;
    this.markPlantGridDirty();
  }

  // Whether (x, y) is forest: a forest biome (mechanics.forestBiomes, else the podocarp and
  // montane belts and the glacial forest refuge), or a living forest tree within 45.
  _inForest(x, y) {
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) || {};
    const biomes = M.forestBiomes || ['forestRefuge', 'podocarp', 'montane'];
    if (biomes.includes(this.terrain.getBiomeAt(x, y).key)) return true;
    const tp = this.treePlants || [];
    for (let i = 0; i < tp.length; i++) {
      const p = tp[i];
      if (p.alive && p.type !== 'fern' && (p.pos.x - x) ** 2 + (p.pos.y - y) ** 2 < 45 * 45) return true;
    }
    return false;
  }

  // The nest-founding rules in force: the year's or chapter's (moaNestingWatch), and the
  // journey's standing lancewood grove (mechanics.lancewoodGrove: two stands found a bush moa
  // nest wherever bush moa live on the land). The grove's nests are its own: they are not the
  // year's or chapter's nests (stats.nestingSitesMade).
  _nestWatches() {
    const out = [];
    if (this.moaNestingWatch) out.push(this.moaNestingWatch);
    const G = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.lancewoodGrove) || null;
    if (G && G.nest !== false && !out.some(w => w.plantType === 'lancewood')) {
      out.push({ speciesKey: G.species || 'little_bush_moa', plantType: 'lancewood', drawRadius: Infinity, grove: true });
    }
    return out;
  }

  // The live, unspent placed patches of the watched moa's favoured plant (each with at least
  // one of its plants still standing). A patch that has founded a nest is spent (_nestFounded).
  _focusPlantPatches(watch = this.moaNestingWatch) {
    const out = [];
    if (!watch) return out;
    for (let i = 0; i < this.placeables.length; i++) {
      const p = this.placeables[i];
      if (!p.alive || p._nestFounded || p.matured || !p.def || p.def.plantType !== watch.plantType) continue;
      if (!p.spawnedPlants || !p.spawnedPlants.some(q => q.alive)) continue;
      out.push(p);
    }
    return out;
  }

  // How close placed patches must be to count together toward a nest (see nestingSites).
  _nestFoundRadius() {
    const nc = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.nestingSites) || {};
    return nc.foundRadius ?? 110;
  }

  // Endless: found a new nest where the player has placed foundPatches (2) patches of the
  // focus moa's favoured plant close together (centres within foundRadius) and that moa has
  // been drawn in. The nest sits between the patches, and each patch founds at most one nest.
  // One site per tick, each counting toward the nesting goal. Inert when moaNestingWatch is null.
  //
  // Each rule in force (_nestWatches) is tried in turn. The journey's lancewood grove founds
  // with bush moa anywhere on the land (they come to a stand on their own), and its nest is
  // kept for them (reservedFor) and counted apart (stats.groveNestsMade), so a chapter's
  // count of the nests its own rule founds is not swollen by the grove's.
  _updateMoaNestingFormation(dt) {
    if (typeof NestingSite === 'undefined') return;
    const watches = this._nestWatches();
    if (!watches.length) return;
    this._moaNestTimer -= dt;
    if (this._moaNestTimer > 0) return;
    this._moaNestTimer = 90;   // ~1.5s between attempts
    for (const w of watches) if (this._tryFoundNest(w)) return;   // one new site per tick
  }

  _tryFoundNest(watch) {
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    const nc = M.nestingSites || {};
    const radius = nc.radius ?? 46;
    const minGap = (nc.minGap != null) ? nc.minGap : radius * 2.6;
    const need = nc.foundPatches ?? 2;
    const foundR2 = this._nestFoundRadius() ** 2;
    const drawRadius = watch.drawRadius ?? 160;
    const forestBand = nc.forestBand || { min: 0.36, max: 0.48 };

    const patches = this._focusPlantPatches(watch);
    if (patches.length < need) return false;
    const d2 = (a, b) => (a.pos.x - b.pos.x) ** 2 + (a.pos.y - b.pos.y) ** 2;

    for (let i = 0; i < patches.length; i++) {
      const a = patches[i];
      // This patch and its nearest neighbours in reach.
      const group = patches.filter(b => d2(a, b) <= foundR2).sort((b, c) => d2(a, b) - d2(a, c)).slice(0, need);
      if (group.length < need) continue;
      let cx = 0, cy = 0;
      for (const g of group) { cx += g.pos.x / group.length; cy += g.pos.y / group.length; }
      if (!this.terrain.isWalkable(cx, cy)) { cx = a.pos.x; cy = a.pos.y; }

      // Don't crowd an existing site.
      if (this.getNearestNestingSite(cx, cy, minGap)) continue;

      // The focus moa must actually be drawn to the patches (the grove's: living on the land).
      let moaNear = false;
      const moas = drawRadius === Infinity ? this.moas : this.getNearbyMoas(cx, cy, drawRadius);
      for (let j = 0; j < moas.length; j++) {
        if (moas[j].alive && moas[j].speciesKey === watch.speciesKey) { moaNear = true; break; }
      }
      if (!moaNear) continue;

      for (const g of group) g._nestFounded = true;
      const e = this.terrain.getElevationAt(cx, cy);
      const habitat = (e >= forestBand.min && e < forestBand.max) ? 'forest' : 'open';
      const site = new NestingSite(cx, cy, { radius, habitat, reservedFor: watch.grove ? watch.speciesKey : null });
      site.playerMade = true;
      site.forSpecies = watch.speciesKey;
      site.createdCycle = this.game ? this.game.cycle : 0;
      site.foundedAt = this.game ? (this.game.playTime || 0) : 0;   // (the newest is preferred: QUADRANTS._newestNest)
      this.nestingSites.push(site);
      this._invalidateCache();
      if (watch.grove) {
        site.grove = true;
        this.stats.groveNestsMade = (this.stats.groveNestsMade || 0) + 1;
      } else {
        this.stats.nestingSitesMade = (this.stats.nestingSitesMade || 0) + 1;
      }
      if (this.game && this.game.addNotification) {
        const name = this.game._freeplaySpeciesName ? this.game._freeplaySpeciesName(watch.speciesKey) : 'moa';
        this.game.addNotification(`The ${name} settle a new nesting site in the grove.`, 'success');
      }
      return true;
    }
    return false;
  }

  _updateOtherEntities(mauri, dt) {
    for (const [type, list] of Object.entries(this.otherEntities)) {
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        if (!entity.alive) continue;
        
        // Each entity type must implement behave() and update()
        // just like moa and eagle do
        if (entity.behave) entity.behave(this, mauri, this.seasonManager, dt);
        if (entity.update) entity.update(dt);
        this.constrainToBounds(entity.pos);
      }
    }
  }

  _updateSpeciesStability(dt) {
    // Only needed if the level tracks species stability
    if (Object.keys(this._speciesStableTimes).length === 0) return;
    
    // Count alive moa by species
    const speciesCounts = {};
    const moas = this.moas;
    for (let i = 0, len = moas.length; i < len; i++) {
      const m = moas[i];
      if (!m.alive) continue;
      const key = m.speciesKey || 'unknown';
      speciesCounts[key] = (speciesCounts[key] || 0) + 1;
    }
    
    // Count other entities
    for (const [type, list] of Object.entries(this.otherEntities)) {
      let count = 0;
      for (let i = 0; i < list.length; i++) {
        if (list[i].alive) count++;
      }
      speciesCounts[type] = count;
    }
    
    // Update stability timers
    let anyExtinct = false;
    for (const key of Object.keys(this._speciesStableTimes)) {
      const count = speciesCounts[key] || 0;
      const wasAlive = this._speciesLastAlive[key];
      
      if (count >= 2) {
        // Species is stable (2+ individuals)
        this._speciesStableTimes[key] += dt;
        this._speciesLastAlive[key] = true;
      } else if (count === 0) {
        // Species extinct
        this._speciesStableTimes[key] = 0;
        this._speciesLastAlive[key] = false;
        if (wasAlive) anyExtinct = true;
      } else {
        // Only 1; not stable but not extinct
        this._speciesLastAlive[key] = true;
        // Don't increment stability timer
      }
    }
    
    this.stats.anySpeciesExtinct = anyExtinct || this.stats.anySpeciesExtinct;
  }

  updatePlantsBatched(dt = 1) {
    const plants = this.plants;
    const len = plants.length;
    if (len === 0) return;
    
    const batchSize = Math.ceil(this._plantBatchSize * Math.min(dt, 2));
    const endIdx = Math.min(this._plantBatchIndex + batchSize, len);
    
    for (let i = this._plantBatchIndex; i < endIdx; i++) {
      plants[i].update(this.seasonManager, dt);
    }
    
    this._plantBatchIndex = endIdx >= len ? 0 : endIdx;
  }

  updatePlaceables(dt = 1) {
    const placeables = this.placeables;
    let writeIdx = 0;
    let nestRemoved = false;
    
    for (let i = 0, len = placeables.length; i < len; i++) {
      const p = placeables[i];
      p.update(dt);
      if (p.alive) {
        placeables[writeIdx++] = p;
      } else if (p.type === 'nest') {
        nestRemoved = true;
      }
    }
    
    if (placeables.length !== writeIdx) {
      placeables.length = writeIdx;
      if (nestRemoved) this._nestCacheValid = false;
    }
  }

  updateEggs(mauri, dt = 1) {
    // The shells story eggs leave behind (EggShell), until they fade.
    const sh = this.shells;
    if (sh && sh.length) {
      for (let i = 0; i < sh.length; i++) sh[i].update(dt);
      this.shells = sh.filter(s => s.alive);
    }
    const eggs = this.eggs;
    if (eggs.length === 0) return;

    if (!this._nestCacheValid) this._updateNestCache();
    
    const nests = this._nestCache;
    const config = this.config;
    let writeIdx = 0;
    
    for (let i = 0, len = eggs.length; i < len; i++) {
      const egg = eggs[i];
      
      // Apply nest bonus
      for (let j = 0, nLen = nests.length; j < nLen; j++) {
        const nest = nests[j];
        if (nest.isInRange(egg.pos)) {
          const bonus = nest.def.eggSpeedBonus;
          if (bonus > egg.speedBonus) egg.speedBonus = bonus;
          break;
        }
      }
      
      const _wasRocking = egg.hatchProgress != null;
      egg.update(dt);
      // A story egg's hatching (Egg.hatchScene) begins, or its egg is lost while it rocks: the
      // game's camera closes in on it, or lets it go (Game.onHatchScene).
      if (egg.hatchScene && this.game && this.game.onHatchScene) {
        if (!_wasRocking && egg.hatchProgress != null) this.game.onHatchScene(egg, 'start');
        else if (!egg.alive && _wasRocking && !egg.hatched) this.game.onHatchScene(egg, 'end');
      }

      if (egg.hatched && egg.alive) {
        if (egg.offspringType === 'eagle') {
          // Emergent eagle reproduction: hatch a juvenile Pouākai, then consume
          // the egg (over-cap eggs are simply lost rather than lingering).
          this._hatchEagleEgg(egg);
          egg.alive = false;
        } else if (typeof FLYER_TYPES !== 'undefined' && FLYER_TYPES.has(egg.offspringType)) {
          // Emergent flighted-bird reproduction (kererū / kōkako / …): hatch a
          // juvenile into its flock, then consume the egg.
          this._hatchFlyerEgg(egg, egg.offspringType);
          egg.alive = false;
        } else if (this.getMoaPopulation() < config.maxMoaPopulation) {
          const offspringSpecies = egg.getOffspringSpecies();
          const _perSpeciesCap = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.maxPerSpecies) || Infinity;
          if (this.getSpeciesCount(offspringSpecies) >= _perSpeciesCap) {
            eggs[writeIdx++] = egg;   // species at its hard cap; hold this egg until there's room
            continue;
          }
          const newMoa = this._createFromRegistry('moa', offspringSpecies, egg.pos.x, egg.pos.y, Moa);

          if (newMoa) {
            // Sex-balance the hatchling: take the minority sex of its own living species so
            // small populations keep both sexes (else the constructor's coin flip stands).
            let _sf = 0, _sm = 0;
            for (let mi = 0; mi < this.moas.length; mi++) {
              const _m = this.moas[mi];
              if (_m.alive && _m.speciesKey === newMoa.speciesKey) { _m.isFemale ? _sf++ : _sm++; }
            }
            if (_sf < _sm) newMoa.isFemale = true;
            else if (_sm < _sf) newMoa.isFemale = false;

            newMoa.hunger = 35;
            newMoa._bornYear = Math.floor((this.seasonTurns || 0) / 4);   // (a species on the calendar matures by the year)
            newMoa._bornTurn = (this.seasonTurns || 0) + ((this.seasonManager && this.seasonManager.progress) || 0);
            newMoa._sim = this;
            if (egg.atFounded && this.game) this.game._foundedHatch = (this.game._foundedHatch || 0) + 1;   // (a goal's: YEAR_CROSSING.yearGoals)
            // Its family: the hen that laid the egg and her mate. An egg set down by a level
            // (addEggAt) takes the nearest hen of its kind as its mother where the level links
            // families (mechanics.familyLinks).
            newMoa.mother = (egg.mother && egg.mother.alive) ? egg.mother : null;
            newMoa.father = (egg.father && egg.father.alive) ? egg.father : null;
            if (!newMoa.mother && typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.familyLinks) {
              let _best = null, _bd = 160 * 160;
              for (let mi = 0; mi < this.moas.length; mi++) {
                const _m = this.moas[mi];
                if (!_m.alive || !_m.isFemale || _m.speciesKey !== newMoa.speciesKey || _m.isJuvenile()) continue;
                const _d = (_m.pos.x - egg.pos.x) ** 2 + (_m.pos.y - egg.pos.y) ** 2;
                if (_d < _bd) { _bd = _d; _best = _m; }
              }
              newMoa.mother = _best;
            }
            if (newMoa.mother) newMoa.mother.offspring = (newMoa.mother.offspring || 0) + 1;
            newMoa.size *= 0.6;
            newMoa._cacheSizeMultipliers();
            newMoa.homeRange.set(egg.pos.x, egg.pos.y);
            this.moas.push(newMoa);
            this.stats.births++;
            if (this.game && this.game.module && this.game.module.onHatched) this.game.module.onHatched(newMoa, newMoa.speciesKey);
            // Track per-species birth
            const offspringKey = newMoa.speciesKey || offspringSpecies || 'unknown';
            if (this.stats.birthsBySpecies[offspringKey] !== undefined) {
              this.stats.birthsBySpecies[offspringKey]++;
            }
            this._invalidateCache();
            // Diminishing per-hatch mauri (see _hatchRewardFor).
            const _hatchReward = this._hatchRewardFor(newMoa.speciesKey, mauri);
            if (_hatchReward > 0) mauri.earn(_hatchReward, egg.pos.x, egg.pos.y, 'hatch');

            // A story egg: the shell left in pieces, and the camera eased back out (before the
            // hatch is told, so a moment on the chick returns to the wide view).
            if (egg.hatchScene) {
              (this.shells || (this.shells = [])).push(new EggShell(egg.pos.x, egg.pos.y, egg.size));
              if (audioManager && audioManager.playPlantRustle) audioManager.playPlantRustle();
              if (this.game && this.game.onHatchScene) this.game.onHatchScene(egg, 'end');
            }

            if (this.game.tutorial) {
              this.game.tutorial.fireEvent(TUTORIAL_EVENTS.EGG_HATCHED, { egg, moa: newMoa });
            }
            
            const speciesName = newMoa.species?.displayName || 'moa';
            this.game.addNotification(`A ${speciesName} has hatched!`, 'success');
          }
          
          egg.alive = false;
        }
      }
      
      if (egg.alive) eggs[writeIdx++] = egg;
    }

    if (writeIdx !== eggs.length) {
      eggs.length = writeIdx;
      this.markEggGridDirty();   // egg(s) hatched/removed → rebuild egg grid
    }
  }

  updateMoas(mauri, dt = 1) {
    const moas = this.moas;
    const seasonManager = this.seasonManager;
    
    for (let i = 0, len = moas.length; i < len; i++) {
      const moa = moas[i];
      if (moa.alive) {
        moa.behave(this, mauri, seasonManager, dt);
        moa.update(dt);
        // A module's outro walks its family off the bottom of the map (MoaLife.offMap).
        if (!(moa.lifeScript && moa.lifeScript.offMap)) this.constrainToBounds(moa.pos);
      }
    }
  }

  updateEagles(mauri, dt = 1) {
    const eagles = this.eagles;
    for (let i = 0, len = eagles.length; i < len; i++) {
      const eagle = eagles[i];
      if (!eagle.alive) continue;   // starved emergent birds await cleanup()
      eagle.behave(this, mauri, dt);
      eagle.update(dt);
      // (Its quarry knows it is hunted: drawn with a pulsing red outline, huntedOutline.)
      if (eagle.hunting && eagle.target) eagle.target._huntedBy = eagle;
      // A module's eagle can fly off the map and back (EagleLife.offMap).
      // (Or a chapter's eagle on an errand off the land: HaastsEagle.sendAway.)
      if (!(eagle.lifeScript && eagle.lifeScript.offMap) && !eagle._away && !eagle._carry) this.constrainToBounds(eagle.pos);
    }
  }
  
  cleanup() {
    
    const moas = this.moas;
    let writeIdx = 0;
    for (let i = 0, len = moas.length; i < len; i++) {
      if (moas[i].alive) moas[writeIdx++] = moas[i];
    }
    if (writeIdx !== moas.length) {
      moas.length = writeIdx;
      this._invalidateCache();
    }

    // Emergent eagles can starve; compact the list just like the moa list so
    // dead birds stop being drawn, queried, and counted.
    const eagles = this.eagles;
    let eWrite = 0;
    for (let i = 0, len = eagles.length; i < len; i++) {
      if (eagles[i].alive) eagles[eWrite++] = eagles[i];
    }
    if (eWrite !== eagles.length) {
      eagles.length = eWrite;
      this._invalidateCache();
    }

    // Other entity cleanup
    for (const [type, list] of Object.entries(this.otherEntities)) {
      let wi = 0;
      for (let i = 0; i < list.length; i++) {
        if (list[i].alive) list[wi++] = list[i];
      }
      list.length = wi;
    }

    // Nesting-site cleanup (raided/destroyed sites drop out).
    if (this.nestingSites.length) {
      let wi = 0;
      for (let i = 0; i < this.nestingSites.length; i++) {
        if (this.nestingSites[i].alive) this.nestingSites[wi++] = this.nestingSites[i];
      }
      this.nestingSites.length = wi;
    }
  }

  // ============================================
  // PREDATOR-PREY COUPLING (opt-in per level)
  // ============================================

  regulateEagles() {
    const M = LEVEL_MECHANICS;
    const moa = this.getMoaPopulation();
    const perMoa = M.eaglesPerMoa ?? 0.09;
    const minE = M.minEagles ?? 1, maxE = M.maxEagles ?? 6;
    let target = Math.round(moa * perMoa);
    if (target < minE) target = minE;
    if (target > maxE) target = maxE;

    const season = this.seasonManager.currentKey;
    const n = this.eagles.length;
    // Prey scarce + cold season -> an eagle starves or leaves.
    if (n > target && (season === 'winter' || season === 'autumn')) {
      this._removeWeakestEagle();
    // Prey plentiful + warm season -> an eagle establishes / breeds.
    } else if (n < target && (season === 'spring' || season === 'summer')) {
      this.spawnEagle();
    }
  }

  _removeWeakestEagle() {
    const eagles = this.eagles;
    if (eagles.length <= 1) return;
    // Prefer a resting / non-hunting eagle so we never cut off a live swoop.
    let idx = -1;
    for (let i = 0; i < eagles.length; i++) {
      const e = eagles[i];
      if (!e.hunting && e.state !== 'hunting') { idx = i; break; }
    }
    if (idx < 0) {
      let worst = -Infinity;
      for (let i = 0; i < eagles.length; i++) {
        const h = eagles[i].hunger || 0;
        if (h > worst) { worst = h; idx = i; }
      }
    }
    if (idx >= 0) {
      eagles.splice(idx, 1);
      if (this.game) this.game.addNotification("An eagle leaves as prey grows scarce.", 'info');
    }
  }

  onEagleStartHunt(eagle, target) {
    if (this.game._onHuntStart) this.game._onHuntStart(eagle, target);   // (the player's camera: mechanics.huntCamera)
    if (this.game.tutorial) {
      this.game.tutorial.fireEvent(TUTORIAL_EVENTS.EAGLE_HUNTING, { eagle, target });
    }
  }
  
  onSeasonChange() {
    if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.plantLife) this._agePlants();
    if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.favouredSpread) this._spreadFavoured(this.seasonManager.currentKey);
    const plants = this.plants;
    const seasonManager = this.seasonManager;
    const dormancyChance = seasonManager.getDormancyChance();
    
    let dormantCount = 0, wokeCount = 0;
    
    for (let i = 0, len = plants.length; i < len; i++) {
      const plant = plants[i];
      if (plant.isSpawned || plant.evergreen) continue;

      const shouldBeDormant = seasonManager.shouldPlantBeDormant(plant.elevation, plant.biomeKey);
      
      if (shouldBeDormant && !plant.dormant && plant.alive) {
        if (random() < dormancyChance) { plant.goDormant(); dormantCount++; }
      } else if (!shouldBeDormant && plant.dormant) {
        if (random() < 0.5) { plant.dormant = false; plant.growth = 0.3; wokeCount++; }
      }
    }
    
    if (CONFIG.debugMode) {
      console.log(`Season change: ${dormantCount} plants went dormant, ${wokeCount} plants woke up`);
    }
  }

  // ============================================
  // RENDER (unified viewport culling)
  // ============================================

  render() {
    this.updateViewport();

    // Reused viewport-cull test (created once, not per frame — it was a per-frame closure
    // allocation). Reads the _view* bounds updateViewport() just refreshed on `this`.
    const inView = this._inView || (this._inView = (px, py, extra) => {
      const m = this._viewMargin;
      return px >= this._viewLeft - m - extra && px <= this._viewRight + m + extra &&
             py >= this._viewTop - m - extra && py <= this._viewBottom + m + extra;
    });

    const placeables = this.placeables;
    const eggs = this.eggs;
    const moas = this.moas;
    const eagles = this.eagles;

    // Fixed-3D: billboard the cast onto the relief terrain and depth-sort it
    // front-to-back. The layered 2D path below is left untouched for 2D mode.
    if (typeof CONFIG !== 'undefined' && CONFIG.view3D &&
        typeof Projection !== 'undefined' && Projection.relief) {
      this._render3D(inView);
      if (CONFIG.debugMode && CONFIG.showGridStats) this.renderGridStats();
      return;
    }

    // What isn't in this window but is on screen while the view moves from one quadrant to the next
    // (mauri_landview.js), and how much of this window's own cast shows meanwhile.
    ALPINE_FLORA.render(this.game);   // (the scree's cushions and mats: scenery, under everything)
    this._renderBeyondFlat();
    const _own = this.game._ownCast(), _ga = drawingContext.globalAlpha;
    if (_own.cast < 1) drawingContext.globalAlpha = _ga * _own.cast;

    // DRAW ORDER Z INDEX

    // Layer 0: Nesting sites (ground scrapes, under everything else).
    if (this.nestingSites.length) this._renderFiltered(this.nestingSites, 0, null, true, inView);
    if (this.eyries.length) this._renderFiltered(this.eyries, 0, null, true, inView);

    // Layer 1: Ground plants (pre-partitioned; no per-plant type filter)
    this._renderOwnPlants(this.groundPlants, 0, inView, _own, _ga);

    // Layer 2: Placeables (not Storms)
    this._renderFiltered(placeables, 50, p => p.type !== 'Storm', true, inView);

    // Layer 3: Eggs (and the shells story eggs leave)
    this._renderFiltered(eggs, 0, null, true, inView);
    if (this.shells && this.shells.length) this._renderFiltered(this.shells, 0, null, true, inView);

    // Layer 4: Moas (body)
    this._renderFiltered(moas, 0, null, true, inView, 'render');
    // (A Pouākai about to take its prey is down at the moa's level, under the canopy: layer 6.)
    this._renderFiltered(eagles, 30, Simulation._eagleLow, true, inView);

    // Ground-dwelling other entities render here (below the trees); flighted birds are held
    // back to a pass above the trees.
    for (const [type, list] of Object.entries(this.otherEntities)) {
      this._renderFiltered(list, 0, e => !e.isFlyer, true, inView, 'render');
    }

    // Layer 5: Trees (rimu, beech, fern; pre-partitioned)
    this._renderOwnPlants(this.treePlants, 30, inView, _own, _ga);
    // Layer 5b: plants outlined over the foliage (PLANT_OVER_OUTLINE: wharariki).
    if (_own.plants >= 1) this._renderFiltered(this.groundPlants, 0, Simulation._overOutline, false, inView, 'renderOverOutline');
    // Layer 5c: butterflies (mauri_butterflies.js), over the shrubs they flutter round.
    if (this.butterflies.length) this._renderFiltered(this.butterflies, 30, null, true, inView, 'render');

    // Layer 6: Eagles, over the trees in flight (aliveCheck true so a just-starved bird stops
    // drawing immediately instead of lingering until the next cleanup pass). One about to take
    // its prey was drawn with the moas, under the canopy (HaastsEagle.isStriking).
    this._renderFiltered(eagles, 30, Simulation._eagleHigh, true, inView);

    // Layer 6b: Flighted other entities (kererū, kōkako); above the trees like the
    // eagles, since they fly over and perch in the canopy.
    for (const [type, list] of Object.entries(this.otherEntities)) {
      this._renderFiltered(list, 30, e => e.isFlyer, true, inView, 'render');
    }

    // Layer 7: Storms
    this._renderFiltered(placeables, 80, p => p.type === 'Storm', true, inView);
    this._renderOverStorms(inView, 0);

    // GL_PORT.md Phase 2: every sprite pass above enqueued GPU quads. Composite the
    // WebGL entity layer HERE; after all sprites, before the indicator over-pass;
    // so hearts/rings (and the HUD, later) stay on top. No-op when GL is off; when
    // on it also drew the shadow/halo discs underneath during the passes above.
    if (typeof GLBatch !== 'undefined' && GLBatch.enabled && GLBatch._open) {
      GLBatch.composite(drawingContext);
    }

    // Layer 8: Moa indicators
    this._renderFiltered(moas, 0, null, true, inView, 'renderIndicators');

    // Layer 9: Nest-raid hover overlay (tint + success%); on TOP so foliage never hides it.
    this._renderFiltered(this.nestingSites, 100, s => s._raidHover, true, inView, 'renderRaidOverlay');
    drawingContext.globalAlpha = _ga;

    if (CONFIG.debugMode && CONFIG.showGridStats) this.renderGridStats();
  }
  
  // Render entities that pass the filter and viewport check. extraMargin widens the cull;
  // aliveCheck skips dead; method is the render method name (default 'render').
  _renderFiltered(list, extraMargin, filter, aliveCheck, inView, method = 'render') {
    for (let i = 0, len = list.length; i < len; i++) {
      const e = list[i];
      if (aliveCheck && !e.alive) continue;
      if (filter && !filter(e)) continue;
      const q = e._dragPos || e.pos;   // a storm being moved draws under the pointer
      if (inView(q.x, q.y, extraMargin)) {
        e[method]();
      }
    }
  }

  // This window's plants, seen from above: all of them, or as many as have come in yet while the
  // view moves here (Game._ownCast). `full` is the alpha they would have then.
  _renderOwnPlants(list, extraMargin, inView, own, full) {
    const dc = drawingContext, was = dc.globalAlpha;
    dc.globalAlpha = full;
    if (own.plants >= 1) this._renderFiltered(list, extraMargin, null, true, inView);
    else {
      const t = this.terrain, part = this._beyondLow || (this._beyondLow = []);
      part.length = 0;
      SCENERY.alpha = full;
      SCENERY.collect(this.game, { ox: t._activeOriginX, oy: t._activeOriginY }, list, part, own.plants, true);
      for (let i = 0; i < part.length; i++) SCENERY.draw(part[i]);
    }
    dc.globalAlpha = was;
  }

  // ============================================
  // FIXED-3D RENDER
  // ============================================
  // Each entity draws relative to its own pos, so wrapping its render in translate(0, dy)
  // lifts its feet onto the relief; an upright sprite pinned to the projected ground point.
  // The cast is painted back-to-front by projected ground y so nearer things overlap farther.

  _render3D(inView) {
    const P = Projection;
    // Far entities lift UP into the frame by up to LIFT, so widen the cull test.
    const lift = P.LIFT;

    // What stands beyond the window (mauri_landview.js), drawn in with this window's own: the same
    // passes, the same sorting. `own`: how much of this window's own animals and plants shows (all
    // of them, but as the view comes to a new year's quadrant).
    const game = this.game, dc = drawingContext, full = SCENERY.alpha = dc.globalAlpha;
    const own = game._ownCast(), beyond = SCENERY.groups(game), low = this._beyondLow || (this._beyondLow = []);
    const part = own.plants < 1 ? { ox: this.terrain._activeOriginX, oy: this.terrain._activeOriginY } : null;

    // Ground detail sits under the cast, billboarded but not depth-sorted (it is
    // low and dense; sorting ~1000 tussocks each frame buys nothing visible).
    ALPINE_FLORA.render(game);   // (the scree's cushions and mats: mauri_alpineflora.js)
    low.length = 0;
    for (const g of beyond) { SCENERY.collect(game, g, g.nests, low, g.cast01); SCENERY.collect(game, g, g.low, low, g.shown, true); }
    for (let i = 0; i < low.length; i++) SCENERY.draw(low[i]);
    dc.globalAlpha = full * own.cast;
    if (this.nestingSites.length) this._billboardList(this.nestingSites, 0, null, inView, lift, 'render');
    if (this.eyries.length) this._billboardList(this.eyries, 0, null, inView, lift, 'render');
    dc.globalAlpha = full;
    if (part) {
      low.length = 0;
      SCENERY.collect(game, part, this.groundPlants, low, own.plants, true);
      for (let i = 0; i < low.length; i++) SCENERY.draw(low[i]);
    } else this._billboardList(this.groundPlants, 0, null, inView, lift, 'render');

    // The depth-sorted cast: everything with real height, back-to-front.
    const cast = this._cast || (this._cast = []);
    cast.length = 0;
    for (const g of beyond) {
      for (const l of g.cast || []) SCENERY.collect(game, g, l, cast, g.cast01);
      SCENERY.collect(game, g, g.trees, cast, g.shown, true);
    }
    this._collectCast(this.placeables, cast, inView, lift, p => p.type !== 'Storm');
    this._collectCast(this.eggs, cast, inView, lift, null);
    if (this.shells && this.shells.length) this._collectCast(this.shells, cast, inView, lift, null);
    this._collectCast(this.moas, cast, inView, lift, null);
    if (this.butterflies.length) this._collectCast(this.butterflies, cast, inView, lift, null);
    for (const type in this.otherEntities) {
      this._collectCast(this.otherEntities[type], cast, inView, lift, null);
    }
    if (part) SCENERY.collect(game, part, this.treePlants, cast, own.plants, true);
    else this._collectCast(this.treePlants, cast, inView, lift, null);
    // (A Pouākai about to take its prey is down among the trees: sorted with them and the bird.)
    this._collectCast(this.eagles, cast, inView, lift, Simulation._eagleLow);
    cast.sort(Simulation._castCmp);
    for (let i = 0; i < cast.length; i++) {
      const e = cast[i];
      if (e.beyond) { SCENERY.draw(e); continue; }
      if (own.cast < 1) dc.globalAlpha = e instanceof Plant ? full : full * own.cast;
      this._drawLifted(e, e._py - e.pos.y, 'render');
    }
    dc.globalAlpha = full;

    // A tarn's water, half-seen through the trees standing up in front of it (GL terrain only).
    if (typeof GLTerrain !== 'undefined' && typeof GLBatch !== 'undefined' && GLBatch._open) {
      GLTerrain.drawWaterOverlay(this.game);
    }

    // Plants outlined over the foliage (PLANT_OVER_OUTLINE: wharariki), over the trees and water.
    if (!part) this._billboardList(this.groundPlants, 0, Simulation._overOutline, inView, lift, 'renderOverOutline');

    // A terrain style's weather and air (mist, rain or snow, grain): over the land and the cast on
    // it, under the Pouākai in flight. Nothing in Classic. (mauri_glstyles.js)
    if (typeof GLStyle !== 'undefined' && typeof GLBatch !== 'undefined' && GLBatch._open) GLStyle.drawOverlay(this.game);

    // The Pouākai in flight, over the trees (and the water), back-to-front among themselves. One
    // about to strike was in the cast above (HaastsEagle.isStriking).
    const high = this._eagleScratch || (this._eagleScratch = []);
    high.length = 0;
    this._collectCast(this.eagles, high, inView, lift, Simulation._eagleHigh);
    for (const g of beyond) SCENERY.collect(game, g, g.high, high, g.cast01);
    if (high.length > 1) high.sort(Simulation._castCmp);
    for (let i = 0; i < high.length; i++) {
      if (high[i].beyond) { SCENERY.draw(high[i]); continue; }
      dc.globalAlpha = full * own.cast;
      this._drawLifted(high[i], high[i]._py - high[i].pos.y, 'render');
    }
    dc.globalAlpha = full * own.cast;

    // Overlays on top: storms, then moa indicators (hunger bars / halos), then the
    // nest-raid hover cue (tint + success%) so it reads above the foliage.
    this._billboardList(this.placeables, 80, p => p.type === 'Storm', inView, lift, 'render');
    this._renderOverStorms(inView, lift);
    this._billboardList(this.moas, 0, null, inView, lift, 'renderIndicators');
    this._billboardList(this.nestingSites, 100, s => s._raidHover, inView, lift, 'renderRaidOverlay');
    dc.globalAlpha = full;
  }

  // The same for the top-down view, where only the view's moves show anything beyond the window.
  _renderBeyondFlat() {
    if (!YEAR_VIEW.on && !YEAR_VIEW.left) return;
    const game = this.game, list = this._beyondLow || (this._beyondLow = []);
    SCENERY.alpha = drawingContext.globalAlpha;
    for (const g of SCENERY.groups(game)) {
      list.length = 0;
      SCENERY.collect(game, g, g.nests, list, g.cast01);
      SCENERY.collect(game, g, g.low, list, g.shown, true);
      for (const l of g.cast || []) SCENERY.collect(game, g, l, list, g.cast01);
      SCENERY.collect(game, g, g.trees, list, g.shown, true);
      SCENERY.collect(game, g, g.high, list, g.cast01);
      for (let i = 0; i < list.length; i++) SCENERY.draw(list[i]);
    }
  }

  // Moa under a storm's clouds get their outline drawn over the storms (Moa.renderOverStorm):
  // a silhouette of the hidden bird, so the player can still see where it is. A storm's clouds
  // spread to about 1.3x its radius. `lift` widens the cull in the 3D view, where the birds
  // stand on the relief.
  _renderOverStorms(inView, lift) {
    const storms = this._stormScratch || (this._stormScratch = []);
    storms.length = 0;
    for (const p of this.placeables) if (p.alive && p.type === 'Storm') storms.push(p);
    if (!storms.length) return;
    const relief = CONFIG.view3D && typeof Projection !== 'undefined' && Projection.relief;
    const moas = this.moas;
    for (let i = 0; i < moas.length; i++) {
      const m = moas[i];
      if (!m.alive || !m.renderOverStorm || !inView(m.pos.x, m.pos.y, lift)) continue;
      let under = null;
      for (const s of storms) {
        const q = s._dragPos || s.pos, r = (s.radius || 56) * 1.3;
        const dx = q.x - m.pos.x, dy = q.y - m.pos.y;
        if (dx * dx + dy * dy < r * r) { under = s; break; }
      }
      if (!under) continue;
      if (relief) {
        // (No 2D clip in the 3D view: the storm's circle isn't where it's drawn on the relief.)
        const elev = this.terrain.paintElevationAt(m.pos.x, m.pos.y);
        this._drawLifted(m, Projection.groundY(m.pos.y, elev) - m.pos.y, 'renderOverStorm');
      } else {
        m.renderOverStorm(under);
      }
    }
  }

  // Draw a list billboarded (feet on the relief) in its existing order.
  _billboardList(list, extraMargin, filter, inView, lift, method) {
    const P = Projection;
    for (let i = 0, len = list.length; i < len; i++) {
      const e = list[i];
      if (!e.alive) continue;
      if (filter && !filter(e)) continue;
      const q = e._dragPos || e.pos;   // a storm being moved draws under the pointer
      if (!inView(q.x, q.y, extraMargin + lift)) continue;
      const elev = this.terrain.paintElevationAt(q.x, q.y);
      this._drawLifted(e, P.groundY(q.y, elev) - q.y, method);
    }
  }

  // Draw one entity's `method` with its feet lifted dy onto the relief. Isolated exactly as
  // push(); translate(0, dy); …; pop(); would, but through the light style stack (liftPush /
  // liftPop): this wraps every billboarded entity, every frame.
  _drawLifted(e, dy, method) {
    const R = (typeof _renderer !== 'undefined') ? _renderer : null;
    if (!R || !R._pInst || !R.drawingContext) {
      push(); translate(0, dy); e[method](); pop();
      return;
    }
    liftPush(R);
    R.drawingContext.translate(0, dy);   // what p5's 2D translate() does
    e[method]();
    liftPop(R);
  }

  // Push in-view entities onto the cast, tagging each with its projected ground y.
  _collectCast(list, cast, inView, lift, filter) {
    const P = Projection;
    for (let i = 0, len = list.length; i < len; i++) {
      const e = list[i];
      if (!e.alive) continue;
      if (filter && !filter(e)) continue;
      if (!inView(e.pos.x, e.pos.y, 30 + lift)) continue;
      const elev = this.terrain.paintElevationAt(e.pos.x, e.pos.y);
      e._py = P.groundY(e.pos.y, elev);
      cast.push(e);
    }
  }
  
  renderGridStats() {
    const grids = {
      Moas: this.moaGrid, Eagles: this.eagleGrid,
      Plants: this.plantGrid, Placeables: this.placeableGrid
    };
    
    push();
    fill(0, 0, 0, 150);
    noStroke();
    rect(5, 100, 140, 100, 5);
    
    fill(255);
    textSize(8);
    textAlign(LEFT, TOP);
    let y = 105;
    
    text(`World: ${this.worldWidth}x${this.worldHeight}`, 10, y); y += 12;
    
    let maxInCell = 0;
    for (const [name, grid] of Object.entries(grids)) {
      const s = grid.getStats();
      text(`${name}: ${s.totalEntities} in ${s.nonEmptyCells} cells`, 10, y); y += 12;
      maxInCell = Math.max(maxInCell, s.maxInCell);
    }
    text(`Max/cell: ${maxInCell}`, 10, y);
    pop();
  }
  
  // ============================================
  // DATA FOR UI (Cached)
  // ============================================
  
  getSummary() {
    if (this._summaryFrame === frameCount) return this._cachedSummary;
    
    const summary = this._cachedSummary;
    const moas = this.moas;
    const plants = this.plants;
    
    summary.aliveMoas.length = 0;
    let migratingCount = 0;
    
    for (let i = 0, len = moas.length; i < len; i++) {
      const m = moas[i];
      if (m.alive) {
        summary.aliveMoas.push(m);
        if (m.isMigrating) migratingCount++;
      }
    }
    
    summary.moaCount = summary.aliveMoas.length;
    summary.migratingCount = migratingCount;
    
    let activePlants = 0, dormantPlants = 0;
    for (let i = 0, len = plants.length; i < len; i++) {
      const p = plants[i];
      if (p.dormant) dormantPlants++;
      else if (p.alive) activePlants++;
    }
    
    summary.plantCount = activePlants;
    summary.dormantPlantCount = dormantPlants;
    summary.eggCount = this.getAliveEggsCount();
    summary.eagleCount = this.countAliveEagles();
    summary.births = this.stats.births;
    summary.deaths = this.stats.deaths;
    
    // Other entity counts
    if (!summary.otherCounts) summary.otherCounts = {};
    for (const [type, list] of Object.entries(this.otherEntities)) {
      let count = 0;
      for (let i = 0; i < list.length; i++) {
        if (list[i].alive) count++;
      }
      summary.otherCounts[type] = count;
    }
    
    // Per-species moa breakdown
    if (!summary.moaBySpecies) summary.moaBySpecies = {};
    for (const key of (this.activeSpecies.moa || [])) {
      summary.moaBySpecies[key] = 0;
    }
    for (let i = 0; i < summary.aliveMoas.length; i++) {
      const key = summary.aliveMoas[i].speciesKey;
      if (key && summary.moaBySpecies[key] !== undefined) {
        summary.moaBySpecies[key]++;
      }
    }
    
    this._summaryFrame = frameCount;
    return summary;
  }
}

// Depth comparator for the fixed-3D cast: ascending projected ground y, so
// farther (higher on screen) entities paint first and nearer ones over them.
// Module-level so the per-frame sort allocates no comparator closure.
Simulation._castCmp = (a, b) => a._py - b._py;

// The Pouākai's two draw passes (render, _render3D): over the trees in flight (_eagleHigh), and
// down among them, with the moa, only while it is about to take its prey (_eagleLow).
Simulation._eagleLow = (e) => !!(e.isStriking && e.isStriking());
Simulation._eagleHigh = (e) => !(e.isStriking && e.isStriking());

// The plants outlined over the foliage (PLANT_OVER_OUTLINE, mauri_plant.js), drawn after the trees.
Simulation._overOutline = (p) => typeof PLANT_OVER_OUTLINE !== 'undefined' && !!PLANT_OVER_OUTLINE[p.type];

// ---- light push()/pop() for the billboard lift (Simulation._drawLifted) ----------------------
// p5's push()/pop() allocate fresh style objects and read two colour strings back off the canvas
// on every pair (~5 µs); wrapped around each billboarded entity that was a large share of the 3D
// sprite pass. These save and restore exactly what p5's pair does (every style field
// p5.Renderer.push saves, the colour mode, and the canvas state via save()/restore()), into a
// reused stack. p5's fill/stroke caches are cleared rather than read back off the canvas: p5
// re-sends the colour on its next fill()/stroke(), and the canvas already holds the restored one.
const _liftStack = [];
let _liftDepth = 0;

function liftPush(R) {
  const s = _liftStack[_liftDepth] || (_liftStack[_liftDepth] = {});
  _liftDepth++;
  s.colorMode = R._pInst._colorMode;
  s.doStroke = R._doStroke; s.strokeSet = R._strokeSet;
  s.doFill = R._doFill; s.fillSet = R._fillSet;
  s.tint = R._tint; s.imageMode = R._imageMode;
  s.rectMode = R._rectMode; s.ellipseMode = R._ellipseMode;
  s.textFont = R._textFont; s.textLeading = R._textLeading; s.leadingSet = R._leadingSet;
  s.textSize = R._textSize; s.textAlign = R._textAlign; s.textBaseline = R._textBaseline;
  s.textStyle = R._textStyle; s.textWrap = R._textWrap;
  R.drawingContext.save();
}

function liftPop(R) {
  const s = _liftStack[--_liftDepth];
  R.drawingContext.restore();
  R._cachedFillStyle = undefined; R._cachedStrokeStyle = undefined;
  R._doStroke = s.doStroke; R._strokeSet = s.strokeSet;
  R._doFill = s.doFill; R._fillSet = s.fillSet;
  R._tint = s.tint; R._imageMode = s.imageMode;
  R._rectMode = s.rectMode; R._ellipseMode = s.ellipseMode;
  R._textFont = s.textFont; R._textLeading = s.textLeading; R._leadingSet = s.leadingSet;
  R._textSize = s.textSize; R._textAlign = s.textAlign; R._textBaseline = s.textBaseline;
  R._textStyle = s.textStyle; R._textWrap = s.textWrap;
  R._pInst._colorMode = s.colorMode;
}