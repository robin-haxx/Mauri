// ============================================================
// KEA; the alpine parrot  (extends Kereru)
// Nestor notabilis, the world's only alpine parrot and kākā's sister. A strong,
// wide-ranging generalist that forages the high country rather than podocarp fruit.
// Mechanically a flyer (same FLYING → FEEDING → PERCHED → lay loop) with three kea
// differences on the Kereru base:
//   · RANGE. Kea live high by default but DESCEND to the forest in the cold (winter
//     + the deepening coldIndex). _preferredElevBand() slides the target band down;
//     foraging and drifting steer toward it. The Free Play Year-1 hook.
//   · DIET. A generalist: forages any grown plant near it (no FOREST_TREES filter).
//   · NO DISPERSAL. Not a large-seed disperser, so _disperseChance is 0.
// Class declared before its species object so KEA_SPECIES's typeof guard is safe.
// ============================================================

// Berry/browse plants a kea takes as cache food (besides forest fruit); the species a
// Berry Cache seeds across its habitats, so a cache draws the flock wherever it's placed.
const KEA_BERRY_PLANTS = new Set(['coprosma', 'patotara', 'dracophyllum', 'toatoa', 'pohuehue']);

// How far from the berries it is drawn to a kea goes for a moa nest (Kea._berryRaidEgg):
// mechanics.keaRaid.lureReach, 150 by default; 0 leaves berries out of it (a kea raids only
// what it comes across).
function keaBerryRaidReach() {
  const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS : {};
  return (M.keaRaid && M.keaRaid.lureReach != null) ? M.keaRaid.lureReach : 150;
}

// The un-hatched moa egg nearest (x, y) within `reach`, or null (kea rob moa nests only).
// How long a kea raid at the odds counts down before it is rolled, in seconds
// (mechanics.keaRaid.rollSec; 4 by default, 0 to roll the moment the kea reach the egg). While
// it counts, the player can lean on the odds with mana (RAIDS, mauri_raid.js).
function keaRaidRollSec() {
  const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) || {};
  return (M.keaRaid && M.keaRaid.rollSec != null) ? M.keaRaid.rollSec : 4;
}

// A nest that has just been raided, won or lost, is let be for mechanics.keaRaid.nestRest seasons
// (1 by default): without it the kea of a flock took turns at the same nest, one raid after
// another. Kept on the nesting site, and on the egg where it has none. (A raid the player sends a
// kea on, by tapping an egg, isn't held back.)
function keaNestRestUntil(sim) {
  const M = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS ? LEVEL_MECHANICS : {};
  const seasons = (M.keaRaid && M.keaRaid.nestRest != null) ? M.keaRaid.nestRest : 1;
  const season = (typeof CONFIG !== 'undefined' && CONFIG.seasonDuration) || 2100;
  return keaRaidNow(sim) + seasons * season;
}
function keaRaidNow(sim) { return (sim && sim.game && sim.game.playTime != null) ? sim.game.playTime : frameCount; }
function keaRestNest(sim, site, egg) {
  const until = keaNestRestUntil(sim);
  if (site) site._raidRestUntil = until;
  if (egg) egg._raidRestUntil = until;
}
function keaNestRested(sim, egg) {
  const now = keaRaidNow(sim);
  if ((egg._raidRestUntil || 0) > now) return true;
  const sites = sim.nestingSites;
  if (sites) for (const s of sites) {
    if ((s._raidRestUntil || 0) > now && s.alive !== false && s.isInRange && s.isInRange(egg.pos)) return true;
  }
  return false;
}

// One raid at a time (mechanics.keaRaid.oneAtATime: the seconds after a raid ends before another
// may open; null, the default, leaves raids free to overlap). While a raid counts down, the kea go
// only for its nest, to join it, and when it has ended none opens until those seconds are up.
// Without it each egg had a raid of its own, so two eggs in one nest, or nests side by side,
// counted down on top of each other. (RAIDS is the quadrant's own: QUADRANTS.inside.)
function keaRaidOneAtATime() {
  const M = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS ? LEVEL_MECHANICS : {};
  return (M.keaRaid && M.keaRaid.oneAtATime != null) ? M.keaRaid.oneAtATime : null;
}
// The raid counting down at this egg's nest (or at the egg, where it has none), or null.
function keaRaidAtNest(egg) {
  for (const r of RAIDS.list) {
    if (r.done) continue;
    if (r.egg === egg || (r.site && r.site.alive !== false && r.site.isInRange && r.site.isInRange(egg.pos))) return r;
  }
  return null;
}
// True when the rule keeps the kea off this egg: another nest has a raid on, or one has just ended.
function keaRaidHeld(egg) {
  if (keaRaidOneAtATime() == null || typeof RAIDS === 'undefined' || !RAIDS.busy()) return false;
  return !keaRaidAtNest(egg);
}

function nearestRaidableEgg(sim, x, y, reach) {
  if (!sim || !sim.getNearbyEggs) return null;
  const eggs = sim.getNearbyEggs(x, y, reach);
  let best = null, bestSq = reach * reach;
  for (let i = 0; i < eggs.length; i++) {
    const e = eggs[i];
    if (!e.alive || e.hatched || e._story) continue;   // (a story's egg is the story's: 2f's Pipi)
    if (e.offspringType && e.offspringType !== 'moa') continue;
    if (keaNestRested(sim, e) || keaRaidHeld(e)) continue;
    const dx = e.pos.x - x, dy = e.pos.y - y, d2 = dx * dx + dy * dy;
    if (d2 <= bestSq) { bestSq = d2; best = e; }
  }
  return best;
}

class Kea extends Kereru {
  constructor(x, y, terrain, config, speciesData) {
    super(x, y, terrain, config, speciesData);
    const sp = (speciesData && speciesData.config) ? speciesData.config : KEA_SPECIES;
    this._bandWarm = sp.bandWarm || { lo: 0.48, hi: 0.66 };
    this._bandCold = sp.bandCold || { lo: 0.34, hi: 0.50 };
    this._descendWinter = sp.descendFromWinter ?? 0.7;
    this._descendCold   = sp.descendFromCold ?? 0.6;
    this._sm = null;   // season manager, stashed each tick so the band helper can read it

    // Egg-raiding: kea rob moa nests, destroying the egg, feeding a little, and seeding
    // a disturbance moa steer away from. A cooldown keeps it opportunistic. The mode and the
    // numbers are read when they're used (_raidMode, _raidCfg), so a chapter can switch them.
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    this._raidCooldown = random() * this._raidCfg().cooldown;
    this._shoo = null;   // { x, y, t }: driven off a nest by its moa, flying clear for t frames

    // Berry Cache choice (emergent flock spread): a kea commits to one cache for a beat,
    // chosen by relative nutrition-per-bird and distance (see _chooseLure).
    this._lureChoice = null;
    this._lureChoiceTimer = random() * 90;         // stagger the first pick across the flock
    this._lureChoiceFrames = (sp.lureChoiceSec ?? 2.5) * 60;
    this._lureBaseNutrition = sp.lureBaseNutrition ?? 6; // a placed cache attracts even before its berries grow
    this._lureCrowdWeight   = sp.lureCrowdWeight ?? 1.0; // ↑ = the flock spreads harder off a crowded cache

    // Perch-tree spread: kea penalise a tree already crowded with kea and favour trees near
    // a moa nesting site, so the flock fans out and stations where a raid can happen.
    this._perchCrowdWeight = sp.perchCrowdWeight ?? 4.0; // ↑ = spread harder off a crowded tree
    this._perchCrowdRadius = sp.perchCrowdRadius ?? 90;  // a tree this close to another kea's perch is "crowded"
    this._perchSiteBonus   = sp.perchSiteBonus ?? 6;     // score bonus for a tree near a nesting site
    this._perchLureBonus   = sp.perchLureBonus ?? 8;     // score bonus for a tree inside a berry cache's patch
    // A tree counts as "near a site" out to the raid station radius, so a preferred perch
    // also counts as stationed.
    this._perchSiteRadius  = sp.perchSiteRadius ?? ((M.keaRaid && M.keaRaid.stationRadius) || 240);

    // Social mate-seek (cache flock cascade): a kea not being pulled to a cache drifts
    // toward a nearby cache-bound flockmate, so the cache's draw chains outward through the flock.
    this._mateSeekRadius = sp.mateRadius ?? 220;
    this._mateSeekBoost  = sp.mateSeekBoost ?? 2.4;   // cache-bound leaders draw from this× farther
    this._mateSeekWeight = sp.mateSeekWeight ?? 0.5;  // gentle; below the direct cache pull

    // Spacing: an unpartnered kea pushes off other kea (not its mate) while airborne, so the flock
    // spreads across trees instead of stacking on one. A mate is exempt — a pair settles together.
    this._separateRadius = sp.separateRadius ?? 70;
    this._separateWeight = sp.separateWeight ?? 0.8;  // below forage-seek, so it still reaches food

    // Focus-year survival shield (Year of the Kea): a starving kea clings on instead of dying
    // while the flock is at/below this count, so the player can grow it past the danger zone
    // (see _starveImmune). Above the count, hunger is mortal again.
    this._starveShieldCount = sp.starveShieldCount ?? 4;
    this._shielded = false;   // recomputed each behave tick; drives the security bar

    // Tiny-flock sex-agnostic mate-seeking is handled by the base (Kereru), keyed off the
    // sexAgnosticBelow knob in KEA_SPECIES; see _isViableMate / _hasMateNear there.

    // Berry Cache passive feed: standing in a cache's ring cancels the hunger tick AND drains a
    // little more, so net hunger falls while the kea is in the ring (the flock fattens and breeds
    // on the patch you place). Stored per-frame; this is the net gain rate (see _cacheFeed).
    this._cacheFeedBonus = (sp.cacheNetFeedPerSec ?? 1.2) / 60;
  }

  // Stash the season manager so _preferredElevBand can read winterness/coldIndex. After
  // the base loop steers, add a gentle drift toward the preferred elevation band while
  // airborne (the alpine↔forest migration), weak enough that a kea still detours to food.
  behave(sim, mauri, seasonManager, dt) {
    // A kea on a script (a module level's story; see KeaLife in mauri_module_patotara.js)
    // skips its own life entirely.
    if (this.lifeScript) { this.lifeScript.behave(sim, mauri, seasonManager, dt); return; }
    this._sm = seasonManager;
    this._simRef = sim;   // (for the storm checks in helpers that aren't passed it)
    this._shielded = this._starveImmune(sim);   // for the security bar (see _renderExtra)
    if (this._raidCooldown > 0) this._raidCooldown -= dt;
    this._checkStormDrop(sim);

    // Perch tree: each kea holds a fruiting forest tree (chosen by nearby food) as its home
    // perch, refreshed when lost or on a timer. _anchorPoint() feeds it to the base loop.
    this._perchSearchTimer = (this._perchSearchTimer || 0) - dt;
    if (this._perchValid() && this._stormAt(sim, this._perchTree.pos.x, this._perchTree.pos.y)) this._perchTree = null;   // (a storm over it)
    if (!this._perchValid() || this._perchSearchTimer <= 0) {
      this._perchSearchTimer = 120;
      this._choosePerchTree(sim);
    }

    super.behave(sim, mauri, seasonManager, dt);
    this._watchTarget(dt);

    // Berry Cache feed: in a cache's ring the cache tops the kea up, so net hunger goes DOWN
    // (overrides the base hunger tick, see _cacheFeed). Keeps the flock fed and breeding where
    // you place the cache. Skipped for a bird that died this tick.
    if (this.alive) {
      const fed = this._cacheFeed(sim);
      if (fed > 0) { this.hunger = Math.max(0, this.hunger - fed * dt); this._treatedTurn = sim.seasonTurns || 0; }
      // (Where a patch is a nesting ground, mechanics.berryPatch.nest: a hen in its ring is fed
      // enough to lay, and may, perched or on the wing, as one perched at her own tree may.)
      const BP = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.berryPatch;
      this._patchFed = !!(fed > 0 && BP && BP.nest);
      if (this._patchFed && this.state !== KERERU_STATE.PERCHED && (this._reproCheckTimer -= dt) <= 0) {
        this._reproCheckTimer = this._reproCheckFrames;
        this._tryReproduce(sim);
      }
    }

    if (!this._grounded && !this._fleeingStorm && !this._refuge && this.state === KERERU_STATE.FLYING) {
      // Spacing: push off nearby non-mate kea so unpartnered birds spread across trees instead of
      // stacking on one. A mate is exempt (they may pair and breed). Below the forage/cache pulls.
      const away = this._separateAway(sim);
      if (away) this.applyForce(this.seekPoint(away.x, away.y, this._separateWeight));

      // A Berry Cache pulls the flock onto the forest patch. The bird holds a committed cache
      // choice (re-picked on a jittered timer), so the flock spreads across caches rather than
      // all chasing the nearest. With no cache and no perch, drift toward the elevation band.
      this._lureChoiceTimer -= dt;
      if (!this._lureValid() || this._lureChoiceTimer <= 0) {
        const prev = this._lureChoice;
        this._lureChoice = this._chooseLure(sim);
        this._lureChoiceTimer = this._lureChoiceFrames * (0.75 + random() * 0.5);
        // Newly committed to a (different) cache → drop the old perch so it re-homes near the cache.
        if (this._lureChoice && this._lureChoice !== prev) {
          this._perchTree = null;
          this._perchSearchTimer = 0;
        }
      }
      const lure = this._lureChoice;
      if (lure && this._raiding) {
        // (Off to the nest by the berries: the berries' own pull waits till it's back.)
      } else if (lure) {
        const lr = (lure.def && lure.def.radius) || 70;
        const dx = lure.pos.x - this.pos.x, dy = lure.pos.y - this.pos.y;
        // Only pull toward the cache while still arriving; once on the patch, let the perch
        // anchor + crowd-spread fan the flock across the trees.
        if (dx * dx + dy * dy > lr * lr) {
          this.applyForce(this.seekPoint(lure.pos.x, lure.pos.y, 1.1, lr));
        }
      } else {
        // No cache in reach: follow a nearby cache-bound flockmate (the social cascade), else drift to band.
        const leader = this._seekCacheFlockmate(sim);
        if (leader) {
          this.applyForce(this.seekPoint(leader.pos.x, leader.pos.y, this._mateSeekWeight));
        } else if (!this._perchValid()) {
          const pt = this._bandwardPoint();
          if (pt) this.applyForce(this.seekPoint(pt.x, pt.y, 0.6));
        }
      }
    }
  }

  // The nearest cache-bound flockmate (live _lureChoice) within the boosted mate-seek
  // reach; following it chains the cache's draw outward through the flock. null if none.
  _seekCacheFlockmate(sim) {
    const flock = sim.otherEntities && sim.otherEntities.kea;
    if (!flock || flock.length < 2) return null;
    const r = this._mateSeekRadius * this._mateSeekBoost, rSq = r * r;
    const px = this.pos.x, py = this.pos.y;
    let best = null, bestSq = rSq;
    for (let i = 0; i < flock.length; i++) {
      const o = flock[i];
      if (o === this || !o.alive) continue;
      const c = o._lureChoice;
      if (!c || !c.alive) continue;                 // only a cache-bound leader counts
      const dx = o.pos.x - px, dy = o.pos.y - py, dSq = dx * dx + dy * dy;
      if (dSq < bestSq) { bestSq = dSq; best = o; }
    }
    return best;
  }

  // A point in the direction away from nearby non-mate kea (closer birds weigh more), or null when
  // none is in range. Seeking it spreads unpartnered kea apart; a viable mate is skipped so a pair
  // stays together to breed.
  _separateAway(sim) {
    const list = sim.otherEntities && sim.otherEntities.kea;
    if (!list || list.length < 2) return null;
    const px = this.pos.x, py = this.pos.y, rSq = this._separateRadius * this._separateRadius;
    let ax = 0, ay = 0, n = 0;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o === this || !o.alive) continue;
      if (this._isViableMate(o)) continue;
      const dx = px - o.pos.x, dy = py - o.pos.y, dSq = dx * dx + dy * dy;
      if (dSq < rSq && dSq > 0.0001) { const inv = 1 / Math.sqrt(dSq); ax += dx * inv; ay += dy * inv; n++; }
    }
    if (!n) return null;
    const m = Math.hypot(ax, ay);
    if (m < 0.0001) return null;
    return { x: px + (ax / m) * 60, y: py + (ay / m) * 60 };
  }

  _perchValid() {
    const p = this._perchTree;
    return !!(p && p.alive && !p._consumed);
  }

  // Kea don't starve to DEATH during the Year of the Kea (their Free Play focus year) WHILE the
  // flock is still small (at/below _starveShieldCount): the year's task is to GROW the flock, so
  // a starving kea clings on at max hunger instead of dying until the population is safely past
  // the danger zone. Hunger still bites — breeding needs a fed bird and winter still thins the
  // food — only the starvation death is removed. Above the count, or other years, hunger is
  // mortal again under the normal population-floor rule.
  _starveImmune(sim) {
    const g = sim && sim.game;
    if (!(g && g.freeplayFocus && g.freeplayFocus.includes('kea'))) return false;
    return !sim.getSpeciesCount || sim.getSpeciesCount('kea') <= this._starveShieldCount;
  }

  // Home anchor for the base flight loop. While commuting to a committed cache the cache IS
  // home, so _pickHop's dispersal orbit and _landward pull the bird onto the patch; otherwise
  // its perch tree (kererū is free-ranging).
  _anchorPoint() {
    const c = this._commuteCache();
    if (c) return c.pos;
    return this._perchValid() ? this._perchTree.pos : null;
  }

  // A strong flier: a kea crosses alpine scree and glacier to relocate, so only open water
  // bars it (frees a kea stranded on a walkable pocket ringed by alpine rock).
  _passable(x, y) {
    const t = this.terrain;
    if (!t) return true;
    if (typeof t.isWater === 'function') return !t.isWater(x, y);
    return typeof t.isWalkable !== 'function' || t.isWalkable(x, y);
  }

  // Pick the best nearby fruiting forest tree to perch in ("best" = most food around it),
  // so kea gather where the player has grown forest/berries.
  _choosePerchTree(sim) {
    if (!sim.getNearbyPlants) return;
    const isForest = (typeof FOREST_TREES !== 'undefined') ? FOREST_TREES : null;
    if (!isForest) return;
    const trees = sim.getNearbyPlants(this.pos.x, this.pos.y, this._feedRadius * 2.0);
    const flock = (sim.otherEntities && sim.otherEntities.kea) || [];
    const sites = sim.nestingSites || [];
    const crowdR2 = this._perchCrowdRadius * this._perchCrowdRadius, siteR2 = this._perchSiteRadius * this._perchSiteRadius;

    // If committed to a cache, prefer perches near it so the flock re-homes onto the patch.
    const lure = this._lureValid() ? this._lureChoice : null;
    const lureR2 = lure ? (((lure.def && lure.def.radius) || 70) * 2.2) ** 2 : 0;

    let best = null, bestScore = -Infinity;
    for (let i = 0; i < trees.length; i++) {
      const p = trees[i];
      if (!p.alive || p._consumed || p.dormant || p.unsprouted || p.growth < 0.5 || !isForest.has(p.type)) continue;
      if (this._stormAt(sim, p.pos.x, p.pos.y)) continue;   // it would only be flushed off it
      const near = sim.getNearbyPlants(p.pos.x, p.pos.y, 60);
      let food = 0;
      for (let j = 0; j < near.length; j++) {
        const q = near[j];
        if (q.alive && q.growth >= 0.4 && (isForest.has(q.type) || q.type === 'coprosma')) food++;
      }
      let crowd = 0;
      for (let k = 0; k < flock.length; k++) {
        const o = flock[k];
        if (o === this || !o.alive || !o._perchTree) continue;
        if (this._isViableMate(o)) continue;   // a mate may share/adjoin its tree; don't repel
        const dx = o._perchTree.pos.x - p.pos.x, dy = o._perchTree.pos.y - p.pos.y;
        if (dx * dx + dy * dy < crowdR2) crowd++;
      }
      let siteBonus = 0, heldBonus = 0;
      for (let s = 0; s < sites.length; s++) {
        const st = sites[s];
        // (A nest the kea hold draws them as a berry patch does: Simulation.keaTakeNest.)
        if (st.keaHeld && sim.keaHolds && sim.keaHolds(st) && (st.pos.x - p.pos.x) ** 2 + (st.pos.y - p.pos.y) ** 2 < siteR2) heldBonus = this._perchLureBonus;
        if (!st.alive || (st.eggCount || 0) <= 0) continue;
        const dx = st.pos.x - p.pos.x, dy = st.pos.y - p.pos.y;
        if (dx * dx + dy * dy < siteR2) { siteBonus = this._perchSiteBonus; break; }
      }
      // Cache proximity bonus: a tree within the cache's patch is strongly favoured.
      let lureBonus = 0;
      if (lure) {
        const dx = lure.pos.x - p.pos.x, dy = lure.pos.y - p.pos.y;
        if (dx * dx + dy * dy < lureR2) lureBonus = this._perchLureBonus;
      }
      // Small jitter breaks ties so kea choosing at the same moment don't all land on one tree.
      const score = food + siteBonus + Math.max(lureBonus, heldBonus) - crowd * this._perchCrowdWeight + random() * 0.5;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    if (best) this._perchTree = best;
  }

  // What draws a kea from afar: a Berry Cache, or (keaBerryLureRadius, a level flag) a patch of
  // pātōtara the player has grown and sprouted, whose berries kea come for. 0 = not a lure.
  // (mechanics.berryPatch.placed: a patch draws them from the moment it is set down, sprouted or
  // not, as a Berry Cache does.)
  _lureRange(p) {
    if (!p || !p.alive) return 0;
    if (p.type === 'keaLure') return (p.def && p.def.keaAttractRadius) || 520;
    const berryR = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.keaBerryLureRadius) || 0;
    const placed = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.berryPatch && LEVEL_MECHANICS.berryPatch.placed;
    if (berryR && p.type === 'patotara' && (!p.unsprouted || placed)) return berryR;
    return 0;
  }

  // Is the committed lure still a valid target; alive, a lure, and within pull range?
  _lureValid() {
    const c = this._lureChoice;
    const r = this._lureRange(c);
    if (!r) return false;
    if (this._stormAt(this._simRef, c.pos.x, c.pos.y)) return false;   // a storm over it: no draw until it clears
    const dx = c.pos.x - this.pos.x, dy = c.pos.y - this.pos.y;
    return dx * dx + dy * dy <= r * r;
  }

  // The committed Berry Cache while the kea is still ARRIVING (outside its patch); null once
  // on the patch or with no commitment. While commuting, the cache becomes the kea's home
  // anchor and drift target (below), so the flock RELOCATES onto the patch instead of orbiting
  // a local perch that local food alone chose. Without this the perch always re-homes on the
  // nearest food and the wide cache draw never wins — the bug where kea cluster on a far tree
  // and even fly back to it after a storm. The patch (perch-anchored foraging) resumes inside.
  _commuteCache() {
    if (!this._lureValid()) return null;
    const c = this._lureChoice;
    const r = (c.def && c.def.radius) || 70;
    const dx = c.pos.x - this.pos.x, dy = c.pos.y - this.pos.y;
    return (dx * dx + dy * dy > r * r) ? c : null;
  }

  // Feed-per-frame a kea gets from standing in a Berry Cache's ring; 0 outside every cache. The
  // ring is the cache's visible coverage radius. The amount cancels the base hunger tick
  // (this.hungerRate) plus a net bonus, so hunger falls net-positive while inside any cache.
  // (A level with mechanics.berryPatch { ring }: a pātōtara patch is the berry cache, and feeds
  // kea out to `ring` from it.)
  _cacheFeed(sim) {
    const list = sim.placeables;
    if (!list) return 0;
    const px = this.pos.x, py = this.pos.y;
    const BP = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.berryPatch;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p.alive || (p.type !== 'keaLure' && !(BP && p.type === 'patotara'))) continue;
      const r = p.type === 'patotara' ? (BP.ring || 90) : (p.def && (p.def.coverRadius || p.def.radius)) || 150;
      const dx = p.pos.x - px, dy = p.pos.y - py;
      if (dx * dx + dy * dy <= r * r) return this.hungerRate + this._cacheFeedBonus;
    }
    // (A nest the kea have taken, Simulation.keaTakeNest, feeds them as a patch does while they hold it.)
    const held = this._heldNestNear(sim);
    if (held) return this.hungerRate + this._cacheFeedBonus;
    return 0;
  }

  // A nest the kea hold (Simulation.keaTakeNest) within keaRaid.takeover.ring (90) of this kea, or null.
  _heldNestNear(sim) {
    const T = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.keaRaid && LEVEL_MECHANICS.keaRaid.takeover;
    if (!T || !sim.keaHolds) return null;
    const r = T.ring ?? 90, sites = sim.nestingSites || [];
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      if (!s.keaHeld || !sim.keaHolds(s)) continue;
      if ((s.pos.x - this.pos.x) ** 2 + (s.pos.y - this.pos.y) ** 2 <= r * r) return s;
    }
    return null;
  }

  // Choose which in-range Berry Cache to head for. Each is scored by nutrition per bird
  // (food ÷ kea committed) times a distance falloff, so the nearest usually wins but a
  // crowded one sheds birds to emptier/richer/nearer caches.
  _chooseLure(sim) {
    const list = sim.placeables;
    if (!list) return null;
    const px = this.pos.x, py = this.pos.y;
    const caches = [];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const r = this._lureRange(p);
      if (!r) continue;
      if (this._stormAt(sim, p.pos.x, p.pos.y)) continue;   // under a storm
      const dx = p.pos.x - px, dy = p.pos.y - py, d2 = dx * dx + dy * dy;
      if (d2 <= r * r) caches.push({ c: p, d: Math.sqrt(d2), r });
    }
    if (!caches.length) return null;
    if (caches.length === 1) return caches[0].c;   // one cache in reach; no balancing to do

    // Crowd = kea committed to each cache (a kea en route already counts).
    const flock = (sim.otherEntities && sim.otherEntities.kea) || [];
    const crowd = new Map();
    for (let i = 0; i < flock.length; i++) {
      const k = flock[i];
      if (!k.alive) continue;
      const c = k._lureChoice;
      if (c && c.alive) crowd.set(c, (crowd.get(c) || 0) + 1);
    }

    let best = null, bestScore = -Infinity;
    for (let i = 0; i < caches.length; i++) {
      const cand = caches[i], c = cand.c;
      this._refreshLureFood(sim, c);
      const base = (c.def && c.def.keaLureNutrition != null) ? c.def.keaLureNutrition : this._lureBaseNutrition;
      const nutrition = base + (c._keaFood || 0);
      let n = crowd.get(c) || 0;
      if (c === this._lureChoice && n > 0) n--;             // don't let self count against staying put
      const perCapita = nutrition / (1 + this._lureCrowdWeight * n);
      const distFactor = Math.max(0.08, 1 - cand.d / cand.r); // near → ~1, edge of range → 0.08
      let score = perCapita * distFactor;
      if (c === this._lureChoice) score *= 1.15;            // stickiness: only switch if clearly better
      if (score > bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  // Available nutrition at a cache = grown, unconsumed food in its radius. Counted at most
  // ~twice a second and cached on the placeable, so depletion lowers the cache's draw.
  _refreshLureFood(sim, cache) {
    if (!sim.getNearbyPlants) { cache._keaFood = 0; return; }
    const now = (typeof frameCount !== 'undefined') ? frameCount : 0;
    if (cache._keaFoodFrame != null && now - cache._keaFoodFrame < 30) return;
    cache._keaFoodFrame = now;
    const rad = ((cache.def && cache.def.radius) || 70) * 1.5;
    const near = sim.getNearbyPlants(cache.pos.x, cache.pos.y, rad);
    const isForest = (typeof FOREST_TREES !== 'undefined') ? FOREST_TREES : null;
    let food = 0;
    for (let i = 0; i < near.length; i++) {
      const q = near[i];
      if (!q.alive || q._consumed || q.dormant || q.unsprouted || q.growth < 0.4) continue;
      // Count the cache's berries and forest fruit, so a cache in any habitat draws the flock.
      if (KEA_BERRY_PLANTS.has(q.type) || (isForest && isForest.has(q.type))) food++;
    }
    cache._keaFood = food;
  }

  // The raid mode: false (none), true (the legacy auto-raid: a kea that reaches an egg always
  // takes it), or 'odds' (it rolls Simulation.raidSuccessChance against the moa around the
  // nest, and is driven off when it loses). Read each tick, so a chapter's overlay reaches
  // every kea.
  _raidMode() {
    return (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? (LEVEL_MECHANICS.keaRaidsEggs || false) : false;
  }
  _raidCfg() {
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS : {};
    return { radius: M.keaRaidRadius ?? 95, nutrition: M.keaRaidNutrition ?? 46, cooldown: (M.keaRaidCooldownSec ?? 5) * 60,
             lureReach: keaBerryRaidReach() };
  }

  // Berries direct a raid: a kea drawn to berries (its committed lure: a Berry Cache, or
  // sprouted pātōtara where keaBerryLureRadius is set) goes for the moa egg nearest those
  // berries, within keaRaid.lureReach of them, from wherever it is. So berries set beside a nest
  // bring the kea down on it, whoever's nest it is: a tool against a rival herd (a raid that
  // takes an egg moves that herd off: Simulation.unsettleHerd), and a risk beside the player's
  // own, answered by the moa gathered there (the odds), by moving the berries, or by a storm
  // over them (berries under a storm draw no kea). With no berries drawing it, a kea still takes
  // an egg it comes across (_findMoaEgg).
  _berryRaidEgg(sim) {
    const reach = this._raidCfg().lureReach;
    if (!reach || !sim.getNearbyEggs || !this._lureValid()) return null;
    const c = this._lureChoice;
    return nearestRaidableEgg(sim, c.pos.x, c.pos.y, reach);
  }

  // Driven off a nest: fly clear of it for a moment (no feeding, no raiding).
  _shooStep(dt) {
    const s = this._shoo;
    s.t -= dt;
    if (s.t <= 0) { this._shoo = null; return; }
    let dx = this.pos.x - s.x, dy = this.pos.y - s.y, m = Math.hypot(dx, dy);
    if (m < 1) { dx = 1; dy = 0; m = 1; }
    const t = this.terrain, edge = this._edgeMargin ? this._edgeMargin() : 20;
    const fx = constrain(this.pos.x + dx / m * 90, edge, t.mapWidth - edge), fy = constrain(this.pos.y + dy / m * 90, edge, t.mapHeight - edge);
    this.state = KERERU_STATE.FLYING;
    this._targetTree = null;
    const base = this.speciesData?.config?.baseSpeed || 0.42;
    this.maxSpeed = base * 1.15;
    this._target.set(fx, fy);
    this.applyForce(this.seek(this._target, 1.4));
    this.edges();
  }

  // A storm deters a kea only when it is set down or moved onto it. A storm already standing
  // is no wall: a kea on its way to berries flies straight through one (though it still won't
  // choose to feed, perch or land under one). So a kea only looks at the storms dropped since
  // its last tick (PlaceableObject.stormDrops; each storm keeps its own _dropN), and one that
  // lands on it (its flush range covers the kea) flushes it: _flushedBy, until it is clear.
  _checkStormDrop(sim) {
    const n = (typeof PlaceableObject !== 'undefined') ? PlaceableObject.stormDrops : 0;
    const since = this._stormDropsSeen;
    if (n === since) return;
    this._stormDropsSeen = n;
    if (since === undefined) return;   // its first look: storms already standing aren't drops on it
    const list = sim.placeables;
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.alive && p.type === 'Storm' && p._dropN > since && this._inFlush(p)) this._flushedBy = p;
    }
  }

  // Is the kea inside this storm's flush range (see _stormFlushMult)?
  _inFlush(p) {
    const r = (p.radius || 70) * this._stormFlushMult(), dx = p.pos.x - this.pos.x, dy = p.pos.y - this.pos.y;
    return dx * dx + dy * dy <= r * r;
  }

  // The storm the kea is fleeing: only the one dropped on it (_checkStormDrop), while it is
  // still under it. (The base's nearest covering storm, which made every storm a wall.)
  _nearestStorm(sim) {
    const p = this._flushedBy;
    if (!p) return null;
    if (p.alive && p.type === 'Storm' && this._inFlush(p)) return p;
    this._flushedBy = null;
    return null;
  }

  // A storm dropped on it flushes the kea (the base _fleeStorm carries it out from under the cloud). Then it
  // picks a REFUGE outside the storm, somewhere to land (_findStormRefuge), and flies on to it
  // (_refugeStep). Without one it got just clear of the cloud, its food, perch or lure pulled
  // it straight back under, and it was flushed again, hovering at the storm's edge until it
  // starved. Also chosen when it is under a storm with no straight way out (pinned against
  // the edge of the land), so it can go round.
  _fleeStorm(sim, dt) {
    // Escaping to a refuge because the straight flush got nowhere (below): keep to that route,
    // through the cloud if it must, rather than being flushed back to where it was stuck.
    if (this._refuge && this._refuge.escape) return false;
    const fled = super._fleeStorm(sim, dt);
    // A flush that gets no further from the storm for STUCK_SEC (its way out blocked: the
    // land's edge, water) gives up and heads for a refuge instead.
    if (fled) {
      const s = this._nearestStorm(sim);
      const d = s ? Math.hypot(this.pos.x - s.pos.x, this.pos.y - s.pos.y) : 0;
      const pr = this._fleeProgress || (this._fleeProgress = { best: d, t: 0 });
      if (d > pr.best + 2) { pr.best = d; pr.t = 0; }
      else if ((pr.t += dt) > Kea.REFUGE.stuckSec * 60) {
        this._fleeProgress = null;
        const r = this._findStormRefuge(sim);
        if (r) { r.escape = true; this._refuge = r; this._fledStorm = false; return false; }
      }
    } else this._fleeProgress = null;
    if (!fled && !this._refuge && this._nearestStorm(sim)) {   // flushed, but no straight way out
      this._refugeSearch = (this._refugeSearch || 0) - dt;
      if (this._refugeSearch <= 0) { this._refugeSearch = 30; this._refuge = this._findStormRefuge(sim); }
    }
    if (fled) this._fledStorm = true;
    else if (this._fledStorm) {   // just out from under it: where to land (kept if it had one)
      this._fledStorm = false;
      if (!this._refuge) this._refuge = this._findStormRefuge(sim);
    }
    return fled;
  }

  // Somewhere outside every storm (with a margin) for a flushed kea to land: the nearest grown
  // plant it could feed on or perch in (food first, then any), else a clear spot on the land
  // further round from the storm. { x, y, plant, t } (t: frames before it gives up), or null.
  static REFUGE = { radius: 420, pad: 30, giveUpSec: 25, stuckSec: 0.75 };
  _findStormRefuge(sim) {
    const R = Kea.REFUGE, px = this.pos.x, py = this.pos.y;
    const t = this.terrain, W = t.mapWidth, H = t.mapHeight, edge = Math.max(this._edgeMargin(), Kereru.REACH_EDGE);
    const ins = (typeof CONFIG !== 'undefined' && CONFIG.viewInsetX) ? CONFIG.viewInsetX : 0;
    const inside = (x, y) => x >= ins + edge && x <= W - ins - edge && y >= edge && y <= H - edge;
    let best = null, bestScore = Infinity;
    const plants = sim.getNearbyPlants ? sim.getNearbyPlants(px, py, R.radius) : [];
    for (let i = 0; i < plants.length; i++) {
      const p = plants[i];
      if (!p.alive || p._consumed || p.unsprouted || p.growth < 0.5) continue;
      if (!inside(p.pos.x, p.pos.y) || !this._passable(p.pos.x, p.pos.y)) continue;
      if (this._stormAt(sim, p.pos.x, p.pos.y, R.pad)) continue;
      const d = Math.hypot(p.pos.x - px, p.pos.y - py);
      let score = d * (p.dormant ? 1.6 : 1);   // a plant in fruit over a bare perch
      // One whose straight way there crosses a storm only if nothing better: it would be
      // flushed again on the way.
      if (!this._clearWay(sim, p.pos.x, p.pos.y)) score *= 3;
      if (score < bestScore) { bestScore = score; best = p; }
    }
    const frames = R.giveUpSec * 60;
    if (best) return { x: best.pos.x, y: best.pos.y, plant: best, t: frames };
    // No plant clear of it: a clear spot, out from the storm and fanning round, nearest first.
    const storm = this._nearestStorm(sim) || this._stormAt(sim, px, py, R.radius);
    const cx = storm ? storm.pos.x : px, cy = storm ? storm.pos.y : py;
    const base = Math.atan2(py - cy, px - cx);
    for (const dist of [90, 160, 240, 340]) {
      for (const a of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.3, -2.3, Math.PI]) {
        const r = (storm ? (storm.radius || 70) * this._stormFlushMult() : 0) + dist;
        const x = cx + Math.cos(base + a) * r, y = cy + Math.sin(base + a) * r;
        if (inside(x, y) && this._passable(x, y) && !this._stormAt(sim, x, y, R.pad)) return { x, y, plant: null, t: frames };
      }
    }
    return null;
  }

  // On the way to the refuge; on arrival it lands: feeding if the plant there is in fruit and
  // it is hungry, else perching for a rest. Re-chosen when a storm moves over it or the plant
  // goes; dropped after giveUpSec. Returns true while it takes the tick.
  _refugeStep(sim, dt) {
    const r = this._refuge;
    r.t -= dt;
    const gone = r.plant && (!r.plant.alive || r.plant._consumed);
    if (r.t <= 0) { this._refuge = null; return false; }
    if (gone || this._stormAt(sim, r.x, r.y, Kea.REFUGE.pad * 0.5)) {
      const next = this._findStormRefuge(sim);
      this._refuge = next ? Object.assign(next, { t: r.t, escape: r.escape }) : null;
      return !!this._refuge;
    }
    this.state = KERERU_STATE.FLYING;
    this.maxSpeed = this.speciesData?.config?.baseSpeed || 1.4;
    const dx = r.x - this.pos.x, dy = r.y - this.pos.y;
    if (dx * dx + dy * dy < 14 * 14) {
      this._refuge = null;
      if (r.plant && this._treeValid(r.plant) && this.crop <= 0) {
        this._targetTree = r.plant;
        this.state = KERERU_STATE.FEEDING;
        this._feedTimer = this._feedFrames;
      } else {
        this._targetTree = null;
        this.state = KERERU_STATE.PERCHED;
        this._restTimer = this._restFrames;
      }
      return true;
    }
    this._target.set(r.x, r.y);
    this.applyForce(this.seek(this._target, 1.2, 24));
    return true;
  }

  // A safety net under the storm and edge checks: a kea flying at a food plant that gets no
  // closer to it for STALL_SEC (something holds it off: an edge, water, a storm's flush) gives
  // that plant up for AVOID_SEC and looks for another, instead of hovering short of it until
  // it starves.
  static STALL_SEC = 3;
  static AVOID_SEC = 10;
  _watchTarget(dt) {
    if (this._avoidT > 0 && (this._avoidT -= dt) <= 0) this._avoidTree = null;
    const tr = this._targetTree;
    if (!this.alive || !tr || this.state !== KERERU_STATE.FLYING) { this._stall = null; return; }
    const d = Math.hypot(tr.pos.x - this.pos.x, tr.pos.y - this.pos.y);
    const s = (this._stall && this._stall.tree === tr) ? this._stall : (this._stall = { tree: tr, best: d, t: 0 });
    if (d < s.best - 1) { s.best = d; s.t = 0; return; }
    if ((s.t += dt) > Kea.STALL_SEC * 60) {
      this._avoidTree = tr; this._avoidT = Kea.AVOID_SEC * 60;
      this._targetTree = null; this._treeSearchTimer = 0; this._stall = null;
    }
  }

  // Is the straight way from here to (x, y), and (x, y) itself, clear of every storm?
  _clearWay(sim, x, y) {
    const px = this.pos.x, py = this.pos.y;
    for (let f = 0.25; f <= 1; f += 0.25) {
      if (this._stormAt(sim, px + (x - px) * f, py + (y - py) * f)) return false;
    }
    return true;
  }

  // A dispersal hop never sets down under a storm or flies through one (it would only be
  // flushed again): a few tries for a clear one, else it flies to a refuge outside the storm.
  _pickHop() {
    const sim = this._simRef;
    for (let i = 0; i < 5; i++) {
      super._pickHop();
      if (this._clearWay(sim, this._target.x, this._target.y)) return;
    }
    const r = sim && this._findStormRefuge(sim);
    if (r) { this._refuge = r; this._target.set(r.x, r.y); }
  }

  // Raiding overrides foraging: while airborne and off cooldown, a moa egg in reach makes
  // the kea divert to rob it. Inside _runState so the base bookkeeping still runs.
  _runState(sim, dt) {
    this._raiding = false;   // (set by _raidStep: behave leaves the lure's pull off while it raids)
    if (this._shoo) { this._shooStep(dt); return; }
    // Player-directed egg raid (tap a moa egg): the assigned kea flies to it and eats it.
    if (this._directedEgg) {
      if (!this._directedEgg.alive || this._directedEgg.hatched) {
        this._directedEgg = null;
      } else {
        this.state = KERERU_STATE.FLYING;
        this._raidStep(sim, this._directedEgg, dt);
        return;
      }
    }
    // Flushed by a storm: on to somewhere outside it to land (see _fleeStorm). (A kea flushed
    // while it waited on a raid's count has left that raid.)
    // (While a lesson holds the raid's count, its kea stay put: the lesson is about that raid.)
    if (this._refuge && this._standoff) {
      if (this._standoff.hold && this._standoff.hold()) this._refuge = null;
      else this._leaveStandoff();
    }
    if (this._refuge && this._refugeStep(sim, dt)) return;
    // At a nest, waiting on a raid's count (RAIDS): it hovers over the egg until the roll.
    if (this._standoff) {
      const st = this._standoff;
      if (st.done || !st.egg.alive || st.egg.hatched) { this._leaveStandoff(); }
      else {
        this._raiding = true;
        this.state = KERERU_STATE.FLYING;
        this.maxSpeed = ((this.speciesData && this.speciesData.config && this.speciesData.config.baseSpeed) || 0.4) * 0.6;
        const slot = this._slot || { x: 0, y: 0 };
        this._target.set(st.egg.pos.x + slot.x, st.egg.pos.y + slot.y);
        this.applyForce(this.seek(this._target, 1.0, 12));
        return;
      }
    }
    // A raid of its own (keaRaidsEggs: true, or 'odds'). OFF in Free Play, where the player raids.
    // The nest by the berries it is drawn to first (_berryRaidEgg), else one it has come across.
    if (this._raidMode() && this._raidCooldown <= 0 && this.state === KERERU_STATE.FLYING) {
      const egg = this._berryRaidEgg(sim) || this._findMoaEgg(sim);
      if (egg) { this._raidStep(sim, egg, dt); return; }
    }
    super._runState(sim, dt);
  }

  // Nearest un-hatched MOA egg within raid range (kea target moa nests, not other birds').
  _findMoaEgg(sim) {
    if (!sim.getNearbyEggs) return null;
    const eggs = sim.getNearbyEggs(this.pos.x, this.pos.y, this._raidCfg().radius);
    const px = this.pos.x, py = this.pos.y;
    let best = null, bestSq = Infinity;
    for (let i = 0; i < eggs.length; i++) {
      const e = eggs[i];
      if (!e.alive || e.hatched || e._story) continue;
      if (e.offspringType && e.offspringType !== 'moa') continue;   // only moa nests
      if (keaNestRested(sim, e)) continue;                          // (raided a moment ago)
      if (keaRaidHeld(e)) continue;                                 // (a raid on elsewhere: one at a time)
      const dx = e.pos.x - px, dy = e.pos.y - py, d2 = dx * dx + dy * dy;
      if (d2 < bestSq) { bestSq = d2; best = e; }
    }
    return best;
  }

  // Fly to the egg; on arrival, rob it, take the meal, start the cooldown, and perch.
  _raidStep(sim, egg, dt) {
    this._raiding = true;
    this.maxSpeed = (this.speciesData && this.speciesData.config && this.speciesData.config.baseSpeed) || 0.4;
    const dx = egg.pos.x - this.pos.x, dy = egg.pos.y - this.pos.y;
    if (dx * dx + dy * dy < 13 * 13) {
      const mode = this._raidMode();
      const site = (sim.nestingSites || []).find(s => s.alive !== false && s.isInRange && s.isInRange(egg.pos)) || null;
      // At the odds with a count (keaRaid.rollSec): the kea gather over the nest and the raid
      // is rolled when the count runs out, with whatever mana the player gave each side.
      if (mode === 'odds' && !this._directedEgg && keaRaidRollSec() > 0 && sim.game && typeof RAIDS !== 'undefined') {
        this._joinStandoff(sim, egg, site);
        return;
      }
      // At the odds: the moa around the nest decide it. A kea that loses is driven off.
      const success = mode === 'odds' && sim.raidSuccessChance ? random() < sim.raidSuccessChance(site, egg.pos, egg.parentSpecies, 1) : true;
      if (mode === 'odds') keaRestNest(sim, site, egg);
      if (success) this._raidWon(sim, egg, mode);
      else this._raidLost(sim, egg);
      if (mode === 'odds') this._raidEvent(sim, site, success, egg);
      return;
    }
    this._target.set(egg.pos.x, egg.pos.y);
    this.applyForce(this.seek(this._target, 1.2, 20));
  }

  // The raid worked: the egg is taken, the herd that laid it may move on, and the kea feeds.
  _raidWon(sim, egg, mode) {
    const cfg = this._raidCfg();
    if (sim.raidMoaEgg) sim.raidMoaEgg(egg, this);
    // (The herd whose egg it was moves off, unless it is one the player keeps.)
    const moved = mode === 'odds' && sim.unsettleHerd ? sim.unsettleHerd(egg) : 0;
    if (moved && sim.game && sim.game.addNotification) {
      const g = sim.game, name = g._freeplaySpeciesName ? g._freeplaySpeciesName(egg.parentSpecies) : 'moa';
      g.addNotification(`The kea raid moved the ${name} herd on.`, 'info');
    }
    const scale = (typeof CONFIG !== 'undefined' && CONFIG.faunaNutritionScale) ? CONFIG.faunaNutritionScale : 1;
    this.hunger = Math.max(0, this.hunger - cfg.nutrition * scale);
    this._raidCooldown = cfg.cooldown;
    this.state = KERERU_STATE.PERCHED;
    this._restTimer = this._restFrames;
  }

  // The raid failed: driven off the nest, and slower to try again.
  _raidLost(sim, egg) {
    const cfg = this._raidCfg();
    this._raidCooldown = cfg.cooldown * 2;
    this._shoo = { x: egg.pos.x, y: egg.pos.y, t: 150 };
    this.state = KERERU_STATE.FLYING;
    if (sim.game && sim.game.addNotification) sim.game.addNotification("The moa drove a kea off the nest.", 'info');
  }

  _raidEvent(sim, site, success, egg) {
    if (sim.game && sim.game.tutorial && typeof TUTORIAL_EVENTS !== 'undefined') {
      sim.game.tutorial.fireEvent(TUTORIAL_EVENTS.NEST_RAID, { site, success, kea: this, egg });
    }
  }

  // Into the raid counting down at this egg (RAIDS), or one opened here now. The first kea
  // there opens it; others that come while it counts join it. At nought one roll decides it
  // for all of them: the first takes the egg, or every one of them is driven off.
  _joinStandoff(sim, egg, site) {
    const g = sim.game, moaR = (LEVEL_MECHANICS.keaRaid && LEVEL_MECHANICS.keaRaid.moaRadius) ?? 90;
    // (One at a time, keaRaidOneAtATime: the raid at this nest whichever egg it is on, and none
    // opened while another counts or has only just ended; a kea that came anyway lets it be.)
    const alone = keaRaidOneAtATime();
    let raid = alone != null ? keaRaidAtNest(egg) : RAIDS.find(egg);
    if (!raid && alone != null && RAIDS.busy()) { this._raidCooldown = Math.max(this._raidCooldown, 60); return; }
    if (!raid) {
      const at = site ? { x: site.pos.x, y: site.pos.y } : { x: egg.pos.x, y: egg.pos.y };
      const kea = [];
      const rc = LEVEL_MECHANICS.keaRaid || {};
      raid = RAIDS.open(g, {
        key: egg, egg, site, kea, at, radius: moaR, sec: keaRaidRollSec(), attacker: 'kea', defender: egg.parentSpecies || 'upland_moa',
        after: alone || 0,
        mana: rc.mana, quiet: !!rc.teach,   // (keaRaid.mana: the level's own; teach: it says how itself)
        attackers: () => kea.filter(k => k.alive && k._standoff === raid).length,
        // (Only the nest's own kind defend it, and are shown: another herd by it is no help.)
        defenders: () => sim.moaNear(at, moaR, egg.parentSpecies),
        chance: () => sim.raidSuccessChance(site, egg.pos, egg.parentSpecies, kea.filter(k => k.alive && k._standoff === raid).length),
        alive: () => egg.alive && !egg.hatched && kea.some(k => k.alive && k._standoff === raid),
        onRoll: (success) => {
          keaRestNest(sim, site, egg);
          const here = kea.filter(k => k.alive && k._standoff === raid);
          for (const k of here) { k._standoff = null; k._slot = null; }
          if (!here.length) return;
          if (success) {
            const guard = sim.moaNear(at, moaR, egg.parentSpecies);
            here[0]._raidWon(sim, egg, 'odds');
            for (const k of here.slice(1)) { k._raidCooldown = k._raidCfg().cooldown; }
            // (Enough of them over the nest's moa: they take the nest, Simulation.keaTakeNest.)
            if (sim.keaTakeNest && sim.keaTakeNest(site, here.length, guard) && g && g.addNotification) {
              const name = g._freeplaySpeciesName ? g._freeplaySpeciesName(egg.parentSpecies) : 'moa';
              g.addNotification(`${here.length} kea took the ${name} nest from ${guard}.`, 'error');
            }
          } else {
            for (const k of here) k._raidLost(sim, egg);
          }
          here[0]._raidEvent(sim, site, success, egg);
        },
        // (Called off, the kea flushed by a storm or the egg gone: the nest is let be all the same.)
        onCancel: () => { keaRestNest(sim, site, egg); for (const k of kea) if (k._standoff === raid) { k._standoff = null; k._slot = null; } }
      });
    }
    // (A level that teaches the raid, keaRaid.teach: its first raid waits, count held, until
    // the lesson has been given: RAIDS.lessonDone, set by the level's own reaction.)
    const rc2 = LEVEL_MECHANICS.keaRaid || {};
    if (rc2.teach && !RAIDS.lessonDone && !raid.hold) raid.hold = () => !RAIDS.lessonDone;
    if (!raid.kea.includes(this)) raid.kea.push(this);
    this._standoff = raid;
    const i = raid.kea.indexOf(this);
    this._slot = { x: Math.cos(i * 2.4) * 9, y: Math.sin(i * 2.4) * 6 - 4 };
  }

  _leaveStandoff() {
    this._standoff = null;
    this._slot = null;
  }

  // The nearest walkable step (of 8) whose elevation is closer to the band centre; one
  // pace uphill in the warm, downhill in the cold. null when in-band or nowhere better.
  _bandwardPoint() {
    const t = this.terrain;
    if (!t || typeof t.getElevationAt !== 'function') return null;
    // (Come down from the tops to nest in this quadrant's forest for the winter, it stays by its
    // perch tree till spring, whatever the height: QUADRANTS._keaDownhill.)
    if (this._downhill != null) return null;
    const band = this._preferredElevBand();
    const here = t.getElevationAt(this.pos.x, this.pos.y);
    if (here >= band.lo && here <= band.hi) return null;
    const R = 70;
    let best = null, bestScore = Math.abs(here - band.center);
    for (let i = 0; i < 8; i++) {
      const a = i * (Math.PI / 4);
      const rx = this.pos.x + Math.cos(a) * R, ry = this.pos.y + Math.sin(a) * R;
      if (!this._passable(rx, ry)) continue;   // a kea may step across alpine rock, not water
      if (this._stormAt(this._simRef, rx, ry)) continue;   // nor into a storm
      const e = t.getElevationAt(rx, ry);
      const s = Math.abs(e - band.center);
      if (s < bestScore) { bestScore = s; best = { x: rx, y: ry }; }
    }
    return best;
  }

  // The elevation band the kea wants right now: high (subalpine) in the warm, dragged
  // down toward the forest refuge in the cold. Blends winterness and coldIndex.
  _preferredElevBand() {
    const sm = this._sm;
    const winter = (sm && typeof sm.getWinterness === 'function') ? sm.getWinterness() : 0;
    const cold   = (sm && typeof sm.coldIndex === 'number') ? sm.coldIndex : 0;
    let descend = this._descendWinter * winter + this._descendCold * cold;
    if (descend < 0) descend = 0; else if (descend > 1) descend = 1;
    const w = this._bandWarm, c = this._bandCold;
    const lo = lerp(w.lo, c.lo, descend);
    const hi = lerp(w.hi, c.hi, descend);
    return { lo, hi, center: (lo + hi) * 0.5 };
  }

  // Generalist forage: any grown plant, but the elevation band decides where it will
  // feed. Overrides the base's FOREST_TREES-only search.
  //   · In-band food is always taken (nearest wins).
  //   · Only out-of-band food + a comfortable bird well outside its band → null, so
  //     _flying falls through to _driftHome and relocates toward the band.
  //   · A hungry bird (or one near its band) eats whatever is closest.
  _findFruitTree(sim) {
    if (!sim.getNearbyPlants) return null;
    // Commuting to a committed cache: the kea skips local grazing and heads for the patch (its
    // cache anchor + the cache pull carry it there). Only a near-starving bird still diverts to
    // local food, so hunger rarely interrupts being led — it feeds on the cache's berries on arrival.
    if (this._commuteCache() && this.hunger < this.maxHunger * 0.9) return null;
    const plants = sim.getNearbyPlants(this.pos.x, this.pos.y, this._feedRadius);
    const band = this._preferredElevBand();
    const t = this.terrain;
    const canElev = t && typeof t.getElevationAt === 'function';
    const px = this.pos.x, py = this.pos.y;
    let bestIn = null, bestInSq = Infinity, bestOut = null, bestOutSq = Infinity;
    // Nor a plant too near the map's edge to reach (to within the 14 it lands from): the edge
    // steering (Boid.edges at 25, _landward at the level's margin) holds the bird off it, and it
    // hovered there, trying, until it starved.
    const W = t.mapWidth, H = t.mapHeight, ins = (typeof CONFIG !== 'undefined' && CONFIG.viewInsetX) ? CONFIG.viewInsetX : 0;
    const E = Math.max(18, this._edgeMargin() - 12);
    for (let i = 0; i < plants.length; i++) {
      const p = plants[i];
      if (!p.alive || p._consumed || p.dormant || p.unsprouted || p.growth < 0.5) continue;
      if (p.pos.x < ins + E || p.pos.x > W - ins - E || p.pos.y < E || p.pos.y > H - E) continue;
      if (p === this._avoidTree) continue;   // it stalled short of this one (_watchTarget)
      if (this._stormAt(sim, p.pos.x, p.pos.y)) continue;   // under a storm: it would only be flushed off it
      const dx = p.pos.x - px, dy = p.pos.y - py;
      let dSq = dx * dx + dy * dy;
      if (p._lured) dSq *= PLANT_LURE.pull * PLANT_LURE.pull;   // tapped by the player (Simulation.lurePlant)
      let inBand = true;
      // (One come down from the tops to nest in this forest feeds in it, whatever the height:
      // QUADRANTS._keaDownhill. A hen lays only with food in her crop.)
      if (canElev && this._downhill == null) { const e = t.getElevationAt(p.pos.x, p.pos.y); inBand = (e >= band.lo && e <= band.hi); }
      if (inBand) { if (dSq < bestInSq) { bestInSq = dSq; bestIn = p; } }
      else        { if (dSq < bestOutSq) { bestOutSq = dSq; bestOut = p; } }
    }
    if (bestIn) return bestIn;                                   // in-band food always preferred
    // Only out-of-band food in reach: a comfortable bird well outside its band returns null
    // (relocate toward the band); a hungry one eats what's here.
    const hungry = this.hunger >= this.maxHunger * 0.7;
    const here = canElev ? t.getElevationAt(px, py) : band.center;
    const farOutside = here < band.lo - 0.05 || here > band.hi + 0.05;
    if (!hungry && farOutside) return null;
    return bestOut;
  }

  // No fruit within reach: while commuting, fly to the committed cache; otherwise climb or
  // descend toward the preferred elevation band (the alpine↔forest migration).
  _driftHome(sim, dt) {
    const c = this._commuteCache();
    if (c) {
      const r = (c.def && c.def.radius) || 70;
      this.applyForce(this.seekPoint(c.pos.x, c.pos.y, 1.2, r));
      return;
    }
    const pt = this._bandwardPoint();
    if (pt) this.applyForce(this.seekPoint(pt.x, pt.y, 1.1));
    else this.applyForce(this.wander(dt));
  }

  update(dt = 1) {
    super.update(dt);
    this._stepWings(dt);
  }

  // The kea's wings: which sprite it shows in the air. Perched, its perched pose. Leaving a
  // perch, the two takeoff frames, then a few flaps; once it is up at its cruising height it
  // SOARS, holding the wings-out frame for a few seconds, with a short burst of flaps between
  // soars. Still climbing, or flying from a storm or a moa, it flaps without a break. Landing,
  // the takeoff plays backward. It runs on its own clock (not animTime), so a soar can hold
  // its frame for as long as it lasts. Visual only: Math.random, so the sim's random() is not
  // disturbed.
  static WINGS = {
    takeoffSpeed: 0.055,      // takeoff frames a tick: ~18 ticks (0.3 s) each
    flapSpeed:    0.07,       // flap frames a tick: ~14 ticks each, a wingbeat in about a second
                              // (as slow as the upland moa's walk, 0.06; the eagle's flap is 0.15)
    soarFrame:    2,          // keaAnim.fly[2], wings out level: held while soaring
    soarSec:      [1.5, 4],   // how long a soar lasts
    beats:        [1, 3],     // wingbeats between soars
    climbBy:      4,          // further than this below its cruising height: still climbing
  };

  _stepWings(dt) {
    const K = Kea.WINGS, perched = this._isPerched();
    let w = this._wings;
    if (!w) {   // (a kea spawned in the air starts somewhere in a flap, so a flock isn't in step)
      w = this._wings = { mode: perched ? 'perch' : 'flap', t: 0, phase: Math.random() * 4, beats: 1, hold: 0 };
    }
    const rnd = (r) => r[0] + Math.random() * (r[1] - r[0]);

    if (perched) {
      // (Landing partway through a takeoff runs it back from where it got to.)
      if (w.mode !== 'perch' && w.mode !== 'land') { w.t = w.mode === 'takeoff' ? Math.min(1.999, w.t) : 1.999; w.mode = 'land'; }
      if (w.mode === 'land') {
        w.t -= dt * K.takeoffSpeed;
        if (w.t <= 0) w.mode = 'perch';
      }
      return;
    }

    if (w.mode === 'perch' || w.mode === 'land') { w.t = w.mode === 'land' ? Math.max(0, w.t) : 0; w.mode = 'takeoff'; }
    if (w.mode === 'takeoff') {
      w.t += dt * K.takeoffSpeed;
      if (w.t < 2) return;
      w.mode = 'flap'; w.phase = 0; w.beats = 2;
    }

    const busy = this._altitude < this._cruiseAlt - K.climbBy || this._fleeingStorm || !!this._shoo || !!this._refuge;
    if (w.mode === 'soar') {
      w.hold -= dt;
      if (w.hold > 0 && !busy) return;
      w.mode = 'flap'; w.phase = K.soarFrame + 1; w.beats = Math.round(rnd(K.beats));
    }

    // Flapping: a beat ends each time the cycle wraps. With its beats done and nothing to hurry
    // it, it holds the wings-out frame the next time the cycle comes round to it, and soars.
    w.phase += dt * K.flapSpeed;
    if (w.phase >= 4) { w.phase -= 4; w.beats--; }
    if (w.beats <= 0 && !busy && Math.floor(w.phase) === K.soarFrame) {
      w.mode = 'soar'; w.hold = rnd(K.soarSec) * 60;
    }
  }

  _getSprite(perched) {
    const E = (typeof EntitySprites !== 'undefined') ? EntitySprites : null;
    if (!E || !E.getKeaSprite) return null;
    const w = this._wings;
    if (!w || w.mode === 'perch') return E.getKeaSprite();
    if (w.mode === 'takeoff' || w.mode === 'land') return E.getKeaFlightSprite('takeoff', Math.max(0, Math.min(1, Math.floor(w.t))));
    return E.getKeaFlightSprite('fly', w.mode === 'soar' ? Kea.WINGS.soarFrame : Math.floor(w.phase) % 4);
  }

  // Status bars above each kea: a HUNGER bar (its length how fed, its colour green → pink as it
  // comes ready to breed) and, when the
  // bird is starvation-shielded (the Year of the Kea, flock at/below _starveShieldCount), a blue
  // SECURITY pip below it so the player can see which kea can't be lost yet. Drawn in the body's
  // lifted frame; the sprite flip is undone so the bars always read left→right.
  _renderExtra(s, perched) {
    const f = Math.max(0, Math.min(1, this.hunger / this.maxHunger));
    const w = s * 1.9, h = Math.max(1.5, s * 0.22), y = -s * 1.7;
    // Square-cornered in performance mode (see Moa._drawBar).
    const bar = (typeof CONFIG !== 'undefined' && CONFIG.perfMode)
      ? (bx, by, bw, bh) => rect(bx, by, bw, bh)
      : (bx, by, bw, bh) => rect(bx, by, bw, bh, 1);
    push();
    if (this._flip < 0 && this._getSprite(perched)) scale(-1, 1);   // cancel the sprite mirror
    noStroke();
    rectMode(CORNER);
    // Hunger: track + fill; the fill shrinks as hunger climbs, and turns from green to pink as the
    // bird comes ready to breed (_mateLevel), as the moa's does.
    fill(20, 20, 20, 150);
    bar(-w / 2, y, w, h);
    const m = this._mateLevel();
    fill(110 + 145 * m, 225 - 85 * m, 120 + 80 * m);
    bar(-w / 2, y, w * (1 - f), h);
    // Security: a short blue bar when this kea is currently shielded from starving to death.
    if (this._shielded) {
      fill(90, 170, 255, 235);
      bar(-w / 2, y + h + 1.2, w, Math.max(1, h * 0.7));
    }
    pop();
  }
}

// ------------------------------------------------------------
// SPECIES DATA; Nestor notabilis. Registered in initializeRegistry.
// ------------------------------------------------------------
const KEA_SPECIES = {
  displayName:    'Kea',
  scientificName: 'Nestor notabilis',
  label:          'kea',
  class:          (typeof Kea !== 'undefined') ? Kea : undefined,
  description:    'The bold alpine parrot; a strong, wide-ranging generalist that drops to the forest in the cold.',
  rarity:         'uncommon',
  highlightColor: SPECIES_UI_COLORS.kea,  // player highlight

  // Movement / render; a strong flier, wider-ranging than the kererū, but below eagle
  // hunt speed so a chase resolves.
  baseSpeed:        0.24,
  maxForce:         0.05,
  size:             8,
  perceptionRadius: 80,
  cruiseAlt:        30,     // soars higher than the kererū (24)
  perchAlt:         8,

  // Wide-ranging: long legs, not tree-to-tree hops.
  hopRadius:        90,
  feedRadius:       150,
  homeLeash:        0,      // free-ranging (no fixed territory)

  // Generalist forager (the crop is a mouthful of browse, not carried fruit).
  cropCapacity:     1,
  feedSec:          4,
  disperseEverySec: 18,
  restSec:          6,
  disperseChance:   0,      // kea plant no forest; not a large-seed disperser

  // Survival; hardy in the high country; a deep glacial still thins the flock.
  maxHunger:        100,
  hungerRatePerSec: 0.9,
  feedRelief:       68,
  starveSec:        20,
  starveShieldCount: 4,   // Year of the Kea: no starvation death while the flock is at/below this
  sexAgnosticBelow:  4,   // under this population, mate-seeking ignores sex (rescue a tiny flock)
  cacheNetFeedPerSec: 1.2, // net hunger DROP per second while inside a Berry Cache's ring

  // Reproduction; sexual, emergent (the Kereru loop).
  maturitySec:      30,
  eggCooldownSec:   45,
  // The breeding year (seasonalBirdBreeding: 'calendar'): nest from late winter, 2 to 4 eggs,
  // first breed at about 3; a hen lays every year or two.
  calendar: { lay: 'winter', layFrom: 0.35, layTo: 0.6, clutch: [2, 4], maturityYears: 3, every: [1, 2], success: 1 },
  mateRadius:       220,
  reproCheckSec:    3.5,
  maxPopulation:    14,
  populationFloor:  2,

  // Kea-specific: the elevation band the flock targets, and how far the cold drags it
  // down toward the forest.
  bandWarm:   { lo: 0.48, hi: 0.66 },   // subalpine tussock & scrub
  bandCold:   { lo: 0.34, hi: 0.50 },   // dropped down into the forest refuge
  descendFromWinter: 0.7,               // how much seasonal winter pulls it down
  descendFromCold:   0.6,               //   ... and how much the glacial coldIndex does

  // Berry Cache choice; how the flock spreads across multiple caches (see _chooseLure).
  lureChoiceSec:     2.5,               // re-pick a cache at most this often (jittered per bird)
  lureBaseNutrition: 6,                 // a freshly placed cache draws kea even before its berries grow
  lureCrowdWeight:   1.0,               // ↑ = the flock balances harder off a crowded cache

  // Spacing; unpartnered kea spread across trees instead of stacking (see _separateAway / _choosePerchTree).
  perchCrowdWeight:  7,                 // ↑ = avoid a tree near another kea's perch harder
  perchCrowdRadius:  90,                // a tree this close to another kea's perch counts as crowded
  separateRadius:    70,                // push off a non-mate kea within this range while airborne
  separateWeight:    0.8                // strength of that push (below forage/cache pulls)
};

// Register the kea as a flighted-bird type.
if (typeof FLYER_TYPES !== 'undefined') FLYER_TYPES.add('kea');

if (typeof window !== 'undefined') {
  window.Kea = Kea;
  window.KEA_SPECIES = KEA_SPECIES;
}
