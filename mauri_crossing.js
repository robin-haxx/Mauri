// ============================================================================
// THE YEAR CROSSING: walking in over the edge of a quadrant
// ============================================================================
// What this is. On a level whose quadrants all live on (mechanics.livingQuadrants,
// mauri_quadrants.js), moa and birds go from one quarter of the land to the next. This file is
// the arrival: they are set down on the edge they would have come over, at about the height on
// the screen they left from, and walk in from there to a glade or to country that suits their
// kind. It is used for the few who come on with the view each summer, for anyone who wanders over
// from a neighbouring quadrant, and for newcomers who make up a failing herd.
//
// What is real and what is not. The animals are real: the same birds, with their sex, age, mother
// and hunger. The walk in is real: storms bend it and hide it, food delays it, the Pouākai can
// break it. The step between the two edges is not simulated; they are simply moved.
//
// Level settings, mechanics.yearCrossing:
//   floors        { focus, other, bird }: the fewest of the year's focus kinds the new quadrant
//                 opens with; newcomers from over the edge make up the rest. (The safety net, to be
//                 leaned on less in later phases.) `other` and `bird` are asked only of year 1.
//   walk          [min, max]: how far in from the edge a herd heads, where there is no glade (world units)
//   arriveHunger  the hungriest a bird can arrive: it fed on the way
//   storm         { radius, sec }: weather that comes over with the followers, for the player to
//                 lead them with; null for none
//   eagleHunger   how hungry the new quadrant's Pouākai can be as the view arrives
//   goalGrowth    { moa, bird }: the year's goal for a focus kind is what it opens with plus this many
//   goalCap       { species: n }: ...but never more than this
//   goals         'ways': the year's goals are one for each way of helping (yearGoals below), in
//                 place of the first level's two
//
// Every call is behind cfg(), so no other level is touched.
// ============================================================================

const YEAR_CROSSING = {
  DEFAULTS: {
    floors: { focus: 4, other: 2, bird: 2 },
    walk: [110, 210],
    arriveHunger: 40,
    storm: { radius: 64, sec: 45 },
    eagleHunger: 8,
    goalGrowth: { moa: 2, bird: 2 },
    goalCap: {},
    walkGain: 0,         // a walk counts as getting on when it is this much nearer (Moa._keepWalking; 0: as first built)
    entryReach: 0        // a way in over the edge must lead this far onto the land, by a fine flood (_leadsIn; 0: as first built)
  },
  EDGE_INSET: 16,      // how far in from the edge the first of them stands
  ARRIVE_WITHIN: 50,   // a walker this near the place it was going is home
  WALK_TRIES: 3,       // how often a walker put off its way starts again (Moa._keepWalking)

  // This level's settings, or null when its years don't cross.
  cfg() {
    const M = typeof LEVEL_MECHANICS !== 'undefined' ? LEVEL_MECHANICS : null;
    const own = M && M.yearCrossing;
    return own ? Object.assign({}, YEAR_CROSSING.DEFAULTS, own === true ? {} : own) : null;
  },

  isMoa(key) { return typeof MOA_SPECIES !== 'undefined' && !!MOA_SPECIES[key]; },

  // ---- The year's numbers (Game._beginFreeplayYear, the years after the first) ----------------
  // Who the year opens with, as { moa, others, eagles }: those who live in the quadrant the view is
  // going to and the followers on their way there, the year's focus kinds no fewer than the floor.
  // (The followers count, or their walking in would meet the year's goal by itself.)
  startPops(game, entry, focus) {
    const C = this.cfg(), i = game.terrain._quadIndexForCycle(game.cycle), focusSet = new Set(focus || []);
    const floor = QUADRANTS.focusFloor(C.floors.focus);   // (less as the land hardens)
    const of = (keys) => {
      const out = {};
      for (const k of keys || []) {
        const n = game._speciesUsable(k) ? QUADRANTS.count(i, k) + QUADRANTS.followers(k) : 0;
        if (n || focusSet.has(k)) out[k] = focusSet.has(k) ? Math.max(n, floor) : n;
        if (focusSet.has(k) && this.isMoa(k) && QUADRANTS.cfg().onTop) out[k] = Math.max(QUADRANTS.count(i, k), floor) + QUADRANTS.followers(k);
      }
      return out;
    };
    const A = game.activeSpecies || {};
    return { moa: of(A.moa), others: of(A.other), eagles: 0 };
  },

  // A focus kind's goal for the year: more than it opened with.
  goalTarget(key, arrived) {
    const C = this.cfg(), isMoa = this.isMoa(key);
    const want = arrived + ((isMoa ? C.goalGrowth.moa : C.goalGrowth.bird) ?? 2);
    let cap = C.goalCap && C.goalCap[key];
    // (Under Refugia, as far as the forest would keep the flock: NICHES.flockRoom.)
    const room = cap != null && typeof NICHES !== 'undefined' && NICHES.on() ? NICHES.flockRoom(NICHES._game().simulation, key) : null;
    if (room != null) cap = Math.max(cap, room);
    return cap != null ? Math.min(want, cap) : want;   // (a full flock has only to stay full)
  },

  // The year's goals, where the level asks for one for each way of helping (goals: 'ways'). Each is
  // met by a different tool, and they are judged in spring, as the followers set off, so a birth in
  // the first weeks doesn't settle the year:
  //   grow    the herd ends the year bigger          (food, storms, and all the rest)
  //   found   a chick hatches at a nest of yours     (two patches of their plant)
  //   bird    the year's bird breeds                 (its own tool: mechanics.fedClutch)
  // (There was a fourth, none of the herd caught by the Pouākai. It isn't served: one catch, often
  // out of the player's hands, lost it for the year, so it was missed nearly every year in play.)
  // `goals`: the first level's, of which the birds' are kept.
  yearGoals(game, goals, moa, opened, reward) {
    const sim = game.simulation, sm = game.seasonManager, name = game._freeplaySpeciesName(moa);
    const spring = (from) => sm.currentKey === 'spring' && sm.progress >= from;
    const target = this.goalTarget(moa, opened);
    game._foundedHatch = 0;
    const own = [
      { way: 'grow', name: `${name} ≥ ${target} in spring`, condition: () => spring(0) && sim.getSpeciesCount(moa) >= target },
      { way: 'found', name: 'A chick at a nest you founded', condition: () => game._foundedHatch > 0 }
    ];
    for (const g of own) Object.assign(g, { reward, achieved: false });
    if (!reward) for (const g of own.concat(goals)) g.prize = '+1 moa';   // (each goal met, one more goes on with you)
    // (A flock that opens the year as big as it can be has to last till spring.)
    const birds = goals.filter(g => g.bird);
    for (const g of birds) if (g.full) { const there = g.condition; g.name += ' in spring'; g.condition = () => spring(0) && there(); }
    return own.concat(birds);
  },

  // ---- The first year --------------------------------------------------------------------------
  // Nobody has crossed yet: the opening cast is already on the land, scattered. Each kind is
  // gathered into a herd on ground that suits it, so its pairs start within reach of each other
  // (a hen lays once a year or two; a year spent looking for a mate is a year lost).
  openingHerds(sim) {
    const t = sim.terrain, W = t.mapWidth, H = t.mapHeight, by = {}, homes = [];
    for (const m of sim.moas) if (m.alive) (by[m.speciesKey] || (by[m.speciesKey] = [])).push(m);
    for (const key in by) {
      const herd = by[key];
      const mid = t.nearestInRegion({ x: W / 2, y: H / 2 }, t.landRegions('now').largest) || { x: W / 2, y: H / 2 };
      const home = this._homeFor(sim, key, mid, null, homes);
      if (!home) continue;
      homes.push({ key, x: home.x, y: home.y });
      for (const m of herd) {
        const p = sim.findWalkablePositionNear(home.x, home.y, 45);
        if (!p) continue;
        this.settle(m, p, home);
        m._boundFor = null;   // (they live here already)
      }
    }
    sim._invalidateCache();
    this.last = { homes, crossed: 0, joined: 0, hatched: 0, side: null };
  },

  // What makes a bird itself. (Birds are made anew from this, since a bird's own perches,
  // courts and groves belong to the ground it left.)
  BIRD_FIELDS: ['isFemale', 'age', 'mature', 'hunger', '_bornYear', '_bornTurn', '_nextClutchYear', '_eggCooldown', '_downhill', '_visit'],
  birdIdentity(b) {
    const who = {};
    for (const f of this.BIRD_FIELDS) if (b[f] !== undefined) who[f] = b[f];
    return who;
  },

  // The side of the new quadrant its arrivals come over: the one it shares with the last. (Rows
  // run from north to south, columns from west to east.)
  sideOf(fromCol, fromRow, col, row) {
    if (fromCol !== col) return fromCol > col ? 'east' : 'west';
    return fromRow < row ? 'north' : 'south';
  },

  // Newcomers of a kind, grown, pairing up whatever sexes are there already.
  join(sim, key, n, herd) {
    let made = 0;
    for (; made < n; made++) {
      const m = sim._createFromRegistry('moa', key, 0, 0, Moa);
      if (!m) break;
      const hens = herd.filter(p => p.m.isFemale).length;
      m.isFemale = hens * 2 <= herd.length;
      m._sim = sim;
      m.age = MOA_AGE.ADULT_MIN + 1;
      const like = herd.length ? herd[0] : { u: random(0.25, 0.75), v: random(0.25, 0.75) };
      herd.push({ m, u: like.u, v: like.v, joined: true });
    }
    return made;
  },

  // One kind's herd ([{ m, u, v }]: each moa and where it left from, as shares of the window): set
  // down together at the edge and sent to `place` ({ x, y, ring }: a glade), or, with none, to
  // ground that suits them. Returns { entry, home } (points); put anywhere walkable when the edge
  // is shut.
  walkIn(sim, herd, side, place = null) {
    const C = this.cfg(), t = sim.terrain, key = herd[0].m.speciesKey;
    const along = herd.reduce((s, p) => s + (side === 'east' || side === 'west' ? p.v : p.u), 0) / herd.length;
    const entry = this.entry(sim, side, along) || this._anywhere(sim);
    const home = place || this._homeFor(sim, key, entry, side, []) || { x: entry.x, y: entry.y };

    const spread = 10 + Math.sqrt(herd.length) * 7;
    for (const p of herd) {
      const m = p.m;
      let spot = entry;
      for (let i = 0; i < 12; i++) {
        const a = random(TWO_PI), d = Math.sqrt(random()) * spread;
        const x = entry.x + Math.cos(a) * d, y = entry.y + Math.sin(a) * d;
        if (sim.isInBounds(x, y, 10) && t.isWalkable(x, y)) { spot = { x, y }; break; }
      }
      this.settle(m, spot, home);
      sim.moas.push(m);
    }
    return { entry, home };
  },

  // Put a moa down at `spot`, bound for `home`, with nothing in its head from where it was: its
  // plants, nest, mate and cover are all back there.
  settle(m, spot, home) {
    const C = this.cfg();
    m.pos.set(spot.x, spot.y);
    m.vel.set(0, 0);
    if (m.acc) m.acc.set(0, 0);
    m.hunger = Math.min(m.hunger, C.arriveHunger);
    m.homeRange.set(home.x, home.y);
    m.homeRangeRadiusSq = m.homeRangeRadius * m.homeRangeRadius;
    m.currentState = MOA_STATE.IDLE;
    m.targetPlant = m.feedingAt = m._tgtPlant = m._attrTarget = null;
    m.targetMate = m.matingPartner = null;
    m.migrationTarget = m._stayAt = m._homeNest = m._huntedBy = null;
    m.isFeeding = m.isMigrating = m.inShelter = false;
    m.matingTimer = m.migrationCooldown = m.panicLevel = m.foodCheckTimer = m._nextForageSearch = 0;
    m._nearFavouredPlant = m._nearPlacedPlant = false;
    m.shelterSpotFrac = 0;
    m.localFoodScore = 1;
    m._threateningEagles.length = 0;
    m._unreachable = null;
    const a = random(TWO_PI), d = home.ring ? random(home.ring * 0.6, home.ring) : random(0, 22);
    m._boundFor = { x: home.x + Math.cos(a) * d, y: home.y + Math.sin(a) * d, r: home.ring ? 26 : this.ARRIVE_WITHIN,
                    tries: this.WALK_TRIES, why: home.ring ? 'glade' : 'home', gain: C.walkGain };
  },

  _anywhere(sim) {
    const p = sim.findWalkablePosition(0.2, 0.6);
    return { x: p.x, y: p.y };
  },

  // Where on `side` a herd that was `along` it (0..1) comes in: the nearest point of the edge that
  // can be stood on and leads somewhere (its walkable ground is a fair share of the quadrant's).
  entry(sim, side, along) {
    const t = sim.terrain, W = t.mapWidth, H = t.mapHeight;
    const R = t.landRegions('now');
    const walkable = R.sizes.reduce ? R.sizes.reduce((a, b) => a + b, 0) : 0;
    const vertical = side === 'east' || side === 'west', len = vertical ? H : W;
    const reach = (this.cfg() || {}).entryReach || 0;
    let best = null, bestD = Infinity;
    for (let inset = this.EDGE_INSET; inset <= 88 && !best; inset += 24) {   // (sea or ice on the edge: a little further in)
      const ways = [];
      for (let s = 24; s <= len - 24; s += 8) {
        const p = vertical ? { x: side === 'east' ? W - inset : inset, y: s } : { x: s, y: side === 'south' ? H - inset : inset };
        if (!t.isWalkable(p.x, p.y)) continue;
        const id = t.regionAt(p.x, p.y);
        if (id < 0 || R.sizes[id] < walkable * 0.15) continue;
        const d = Math.abs(s / len - along);
        if (reach) ways.push({ p, d });
        else if (d < bestD) { bestD = d; best = p; }
      }
      // (With entryReach, the nearest that leads onto the land: the regions are coarse, and take a
      // pocket behind a thin ridge, or a sliver by a corner, for open ground. Hard years, seed 62: a
      // made-up pair brought into a walled pocket of the south-east starved there; seed 67, a pair
      // set down by the north-east corner never moved from it.)
      if (reach) best = (ways.sort((a, b) => a.d - b.d).find(w => this._leadsIn(sim, w.p, reach)) || {}).p || null;
    }
    return best;
  },

  // Whether walkable ground leads from p to somewhere `reach` away from it: a flood over the land in
  // six-unit steps, given up as leading somewhere after 4000 of them.
  _leadsIn(sim, p, reach) {
    const t = sim.terrain, step = 6, far = (reach / step) ** 2, seen = new Set([0]), todo = [[0, 0]];
    for (let k = 0; k < todo.length && seen.size < 4000; k++) {
      const [i, j] = todo[k];
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        const key = a * 4096 + b;
        if (seen.has(key)) continue;
        seen.add(key);
        const x = p.x + a * step, y = p.y + b * step;
        if (!sim.isInBounds(x, y, 4) || !t.isWalkable(x, y)) continue;
        if (a * a + b * b >= far) return true;
        todo.push([a, b]);
      }
    }
    return seen.size >= 4000;
  },

  // The ground a herd heads for: within the walk's reach of the edge, joined to where it stands
  // by walkable ground, at the height and in the country its kind likes, with a clear way to it,
  // and not on top of another herd.
  _homeFor(sim, key, entry, side, taken) {
    const C = this.cfg(), t = sim.terrain, W = t.mapWidth, H = t.mapHeight;
    const sp = (typeof MOA_SPECIES !== 'undefined' && MOA_SPECIES[key]) || {};
    const band = sp.preferredElevation || { min: 0.25, max: 0.6 }, mid = (band.min + band.max) / 2, half = (band.max - band.min) / 2 || 0.1;
    const id = t.regionAt(entry.x, entry.y), [near, far] = C.walk;
    let best = null, bestScore = -Infinity;
    for (let y = 30; y < H - 30; y += 12) {
      for (let x = 30; x < W - 30; x += 12) {
        if (id < 0 ? !t.isWalkable(x, y) : t.regionAt(x, y) !== id) continue;
        const d = Math.hypot(x - entry.x, y - entry.y);
        if (side) {
          const inward = side === 'east' ? W - x : side === 'west' ? x : side === 'south' ? H - y : y;
          if (inward < near * 0.8 || d < near || d > far * 1.4) continue;
        } else if (Math.min(x, W - x, y, H - y) < 45) continue;   // (the first year: anywhere inland)
        const elev = t.getElevationAt(x, y);
        let score = -Math.max(0, Math.abs(elev - mid) / half - 0.5) * 1.6;
        if (side && d > far) score -= (d - far) / 60;
        if ((sp.forestAffinity || 0) > 0 && sim._inForest(x, y)) score += sp.forestAffinity;
        for (const q of taken) {
          const gap = Math.hypot(q.x - x, q.y - y);
          if (gap < 90) score -= (90 - gap) / 60;
        }
        if (score + 0.2 <= bestScore) continue;   // (the way there is the dear part: only for a contender)
        if (!side) { score += random(0.2); if (score > bestScore) { bestScore = score; best = { x, y }; } continue; }
        const steps = Math.ceil(d / 10);
        let blocked = 0;
        for (let i = 1; i < steps; i++) if (!t.isWalkable(entry.x + (x - entry.x) * i / steps, entry.y + (y - entry.y) * i / steps)) blocked++;
        score += random(0.2) - blocked / steps * 4;
        if (score > bestScore) { bestScore = score; best = { x, y }; }
      }
    }
    return best;
  },

  // Birds: `birds` ([{ key, who, u, v }]), each the bird it was (BIRD_FIELDS), and `want` new ones
  // of each kind. Those that fly start over the edge on `side` and make for a place inland (side
  // null: where they were); the kākāpō, who can't, are set down in the forest.
  birdsArrive(sim, birds, want, side) {
    const t = sim.terrain, W = t.mapWidth, H = t.mapHeight, C = this.cfg();
    const list = birds.slice();
    for (const key in want) {
      for (let i = 0; i < want[key]; i++) list.push({ key, who: { isFemale: i % 2 === 0 }, u: random(0.2, 0.8), v: random(0.2, 0.8) });
    }
    for (const b of list) {
      const place = sim.findWalkablePosition(0.2, 0.6);
      const e = sim._createFromRegistry(b.key, b.key, place.x, place.y, null);
      if (!e) continue;
      Object.assign(e, b.who);
      e.hunger = Math.min(e.hunger, C.arriveHunger);
      if (e.isFlyer) {
        const inset = 34;   // (clear of the band that turns a bird back: Kereru.REACH_EDGE)
        const x = side === 'east' ? W - inset : side === 'west' ? inset : constrain(b.u * W, inset, W - inset);
        const y = side === 'south' ? H - inset : side === 'north' ? inset : constrain(b.v * H, inset, H - inset);
        e.pos.set(x, y);
      }
      (sim.otherEntities[b.key] || (sim.otherEntities[b.key] = [])).push(e);
    }
  },

  // ---- Newcomers during the year (the floor watch, Game._checkFreeplayYear) -----------------------
  // A kind that has fallen below its floor is joined by others, who walk in from the nearest
  // edge to the land's middle that can be walked, like anyone else.
  newcomers(sim, key, n) {
    const sides = ['north', 'east', 'south', 'west'], first = Math.floor(random(4));
    const herd = [];
    this.join(sim, key, n, herd);
    if (!herd.length) return 0;
    let side = null;
    for (let i = 0; i < 4 && !side; i++) if (this.entry(sim, sides[(first + i) % 4], 0.5)) side = sides[(first + i) % 4];
    this.walkIn(sim, herd, side || 'north');
    sim._invalidateCache();
    return herd.length;
  }
};
