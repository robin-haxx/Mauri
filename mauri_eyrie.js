// ============================================================================
// EAGLE LIFE: Pouākai whose numbers follow their prey, each pair with an eyrie
// ============================================================================
// What this is. Elsewhere a level's Pouākai are counted out as a share of the moa: a pair breeds
// toward eagleTargetRatio, a bird over the ratio holds off hunting, and a quadrant short of its
// share is sent a young one. On a level with `mechanics.eagleLife` (Endless Simulation's Emergent
// rules) none of that is asked. A Pouākai lives by what it catches, and the numbers rise and fall
// with the prey because of it:
//   - each pair has an eyrie, the highest ground near where it hunts. It flies home there after a
//     kill, and roosts until it is getting hungry again;
//   - straight after a kill it lands where the prey fell, for a moment, before it flies home;
//   - a hen lays only in her season, at the eyrie, with her mate there, once she has eaten enough
//     since the last (`breed.fed` kills), and only where the hunting is good: as many moa within
//     reach of the eyrie for each Pouākai that hunts there as `breed.prey`. Where the prey is thin,
//     no egg. (A kill alone tells her little: a hungry Pouākai finds something, if only a bird, so
//     how often she eats hardly changes with the moa's numbers. What she can see from her eyrie does.);
//   - a hungry bird still starves (HaastsEagle: eagleStarveThreshold, eagleStarveTimeout), and an
//     old one dies, at about `lifeYears` (so with no young, the Pouākai dwindle);
//   - a grown young bird with no mate leaves for the neighbouring quadrant where the moa are most
//     for each Pouākai, or where a mate is; and a quadrant with moa and no Pouākai at all is found
//     by one from next door, or after two seasons by one from beyond the land.
// The flock cap (eagleMaxPopulation) still stands: a territory has room for so many.
//
// Level settings, mechanics.eagleLife:
//   eyrie        { radius, apart }: an eyrie is the highest walkable ground within `radius` of
//                where its pair hunts, `apart` or more from any other
//   perchSec     how long it stands where its prey fell
//   meal         a moa feeds it this much more than its hunger shows: it carries it, and grows no
//                hungrier till that is gone (a bird is a small meal, and doesn't)
//   roost        it roosts at the eyrie until its hunger is this share of the way to a hunt
//   matureYears  a young one is grown, and can breed, at this age
//   lifeYears    and dies of age at about this (a founder has lived part of it already)
//   breed        { lay, from, to, fed, prey, range, clutch, wait }: in season `lay` (from..to of
//                the way through it), a grown hen with a mate, who has eaten `fed` times since
//                she last laid, and sees `prey` moa or more within `range` of her eyrie for each
//                grown Pouākai whose eyrie is in that range, flies to the eyrie and waits there up
//                to `wait` seconds for him; with both there she lays `clutch`
//   colonise     { moa }: a quadrant with this many moa and no Pouākai is found by one
//
// Called from: HaastsEagle.behave (step, breedCheck), HaastsEagle._relocateTerritory (moveRange),
// Simulation._hatchEagleEgg (hatched), QUADRANTS._seasonTurn (seasonTurn), Simulation.render (the
// eyries are drawn with the nests).
// ============================================================================

const EAGLE_LIFE = {
  cfg() { return (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS && LEVEL_MECHANICS.eagleLife) || null; },

  // ---- Eyries -----------------------------------------------------------------------------------
  // A new eyrie near (x, y): the highest walkable ground found within `radius`, and `apart` from the
  // others. (Simulation._findCragEyrie samples; a few tries for one far enough from the rest.)
  makeEyrie(sim, x, y) {
    const E = this.cfg().eyrie || {}, R = E.radius ?? 220, apart = E.apart ?? 90;
    const list = sim.eyries || (sim.eyries = []), t = sim.terrain, inset = 40;
    // (Not hard on an edge, where the land runs on into the next quadrant.)
    const inside = (p) => p.x > inset && p.y > inset && p.x < t.mapWidth - inset && p.y < t.mapHeight - inset;
    let best = null, fallback = null;
    for (let i = 0; i < 6 && !best; i++) {
      const p = sim._findCragEyrie(x, y, R);
      if (!inside(p)) continue;
      fallback = fallback || p;
      if (!list.some(o => o.alive && Math.hypot(o.pos.x - p.x, o.pos.y - p.y) < apart)) best = p;
    }
    if (!best) best = fallback || { x: Math.max(inset, Math.min(t.mapWidth - inset, x)), y: Math.max(inset, Math.min(t.mapHeight - inset, y)) };
    const ey = new Eyrie(best.x, best.y);
    list.push(ey);
    return ey;
  },

  // A bird with no eyrie yet (a founder, one come over an edge): its mate's, if it has one, else a
  // new one near where it hunts.
  settle(sim, e) {
    const mate = e.partner && e.partner.alive ? e.partner : null;
    e.eyrie = (mate && mate.eyrie && mate.eyrie.alive) ? mate.eyrie : this.makeEyrie(sim, e.nest.x, e.nest.y);
    e.nest.set(e.eyrie.pos.x, e.eyrie.pos.y);
  },

  // Its hunting range moves over (x, y) (where the prey went: HaastsEagle.hunt). The eyrie stays,
  // unless the range is now far from it: then the pair makes a new one there.
  moveRange(e, c) {
    e.patrolCenter.set(c.x, c.y);
    const R = (this.cfg().eyrie || {}).radius ?? 220, ey = e.eyrie, sim = e._simRef;
    if (!ey || !sim || Math.hypot(ey.pos.x - c.x, ey.pos.y - c.y) <= R * 2) return;
    const now = this.makeEyrie(sim, c.x, c.y);
    for (const b of [e, e.partner]) if (b && b.alive) this._home(b, now);
  },

  _home(e, ey) { e.eyrie = ey; e._natal = null; e.nest.set(ey.pos.x, ey.pos.y); },

  // A chick hatched at its parents' eyrie: it lives there till it is grown.
  hatched(sim, eaglet, egg) {
    const L = this.cfg(), years = L.matureYears ?? 2;
    eaglet._hatched = true;
    eaglet.eyrie = egg._eyrie || null;
    eaglet._natal = eaglet.eyrie;
    if (eaglet.eyrie) eaglet.nest.set(eaglet.eyrie.pos.x, eaglet.eyrie.pos.y);
    eaglet.maturityAge = Math.round(years * 4 * ((typeof CONFIG !== 'undefined' && CONFIG.seasonDuration) || 3600));
  },

  // ---- Each frame (HaastsEagle.behave): true when its life took the frame over ---------------------
  _year() { return 4 * ((typeof CONFIG !== 'undefined' && CONFIG.seasonDuration) || 3600); },

  step(e, sim, dt) {
    const L = this.cfg();
    e._simRef = sim;   // (moveRange is called without one)
    // Old age. (A founder, or one met over an edge for the first time, has lived some of its life.)
    if (e._dieAt == null) e._dieAt = e.age + this._year() * (L.lifeYears ?? 8) * (e._hatched ? random(0.8, 1.2) : random(0.3, 1.1));
    if (e.age >= e._dieAt) {
      e.alive = false;
      if (sim.stats && sim.stats.eagleDeaths !== undefined) sim.stats.eagleDeaths++;
      sim._invalidateCache();
      if (sim.game) sim.game.addNotification('An old Pouākai dies.', 'info');
      return true;
    }
    if (!e.eyrie || !e.eyrie.alive) this.settle(sim, e);
    // A pair keeps one eyrie: the cock goes to the hen's. A young hen who pairs while still at her
    // parents' makes one of her own, near where she hunts.
    const mate = e.partner && e.partner.alive ? e.partner : null;
    if (mate && e.isFemale && e._natal && e.eyrie === e._natal) this._home(e, this.makeEyrie(sim, e.patrolCenter.x, e.patrolCenter.y));
    if (mate && !e.isFemale && mate.eyrie && mate.eyrie !== e.eyrie && mate.eyrie.alive && !(mate._natal && mate.eyrie === mate._natal)) this._home(e, mate.eyrie);

    // What it carries of its last moa: taken first, before it grows hungry again.
    if (e._full > 0) {
      const pace = typeof QUADRANTS !== 'undefined' ? QUADRANTS.huntPace() : 1, d = Math.min(e._full, e.hungerRate * pace * dt);
      e._full -= d;
      e.hunger = Math.max(0, e.hunger - d);
    }
    // A kill since last frame: it stands where the prey fell, then goes home.
    if (e._killsSeen == null) e._killsSeen = e.kills;
    if (e.kills !== e._killsSeen) {
      e._killsSeen = e.kills;
      if (e._ateMoa) e._full = L.meal ?? 0;
      e._ateMoa = false;
      e._meals = (e._meals || 0) + 1;
      e._life = { phase: 'perch', t: (L.perchSec ?? 2) * 60, x: e.pos.x, y: e.pos.y };
      e.restTimer = 0;
    }
    const life = e._life;
    if (!life || e.aimAt) { e._life = null; return false; }
    const ey = e.eyrie.pos, still = () => { e.vel.set(0, 0); if (e.acc) e.acc.set(0, 0); };
    e.hunting = false; e.target = null; e._chaseLoop = null; e.distractedTimer = 0;
    const hungry = e.hunger > e.huntThreshold;
    switch (life.phase) {
      case 'perch':
        still();
        e.state = 'resting';
        if ((life.t -= dt) <= 0) life.phase = 'home';
        return true;
      case 'home': case 'nest': {
        const d = Math.hypot(e.pos.x - ey.x, e.pos.y - ey.y);
        if (life.phase === 'nest' && (life.t -= dt) <= 0) { e._life = null; return false; }   // (no mate came)
        if (hungry && life.phase === 'home') { e._life = null; return false; }
        if (d > 4) {
          e.state = 'patrol';
          e.maxSpeed = e.baseSpeed * 1.2;
          e.applyForce(e.seekPoint(ey.x, ey.y, 1, 30));
          return true;
        }
        still();
        e.pos.set(ey.x, ey.y);
        e.state = 'resting';
        if (life.phase === 'home') life.phase = 'roost';
        else if (e.isFemale) this._layIfMateHome(e, sim);
        return true;
      }
      case 'roost':
        still();
        e.state = 'resting';
        if (e.hunger >= e.huntThreshold * (L.roost ?? 0.6)) e._life = null;   // (off to its range: getting hungry)
        return true;
      case 'leave':
        return this._leaveStep(e, sim, life, dt);
    }
    e._life = null;
    return false;
  },

  // ---- Breeding (in place of HaastsEagle._tryReproduce) ------------------------------------------
  breedCheck(e, sim) {
    const B = this.cfg().breed;
    if (!B || !e.mature || !e.isFemale || e._life) return;
    const sm = sim.seasonManager;
    if (!sm || sm.currentKey !== B.lay || sm.progress < (B.from ?? 0) || sm.progress > (B.to ?? 1)) return;
    const year = Math.floor((sim.seasonTurns || 0) / 4);
    if (e._laidYear === year || (e._meals || 0) < (B.fed ?? 2) || e.hunger > e.huntThreshold) return;
    const mate = e.partner;
    if (!mate || !mate.alive || !mate.mature || mate._life && mate._life.phase === 'leave') return;
    if (mate.state === 'hunting' && mate.target) return;   // (not called home from a chase: it broke off mid-dive. Asked again later)
    if (B.prey && this.preyPer(e, sim) < B.prey) return;   // (the hunting round her eyrie is too thin)
    const cap = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.eagleMaxPopulation) ?? 12;
    const pending = sim.eggs.filter(g => g.alive && !g.hatched && g.offspringType === 'eagle').length;
    if (sim.countAliveEagles() + pending >= cap) return;
    const t = (B.wait ?? 20) * 60;
    e._life = { phase: 'nest', t };
    mate._life = { phase: 'nest', t };
  },

  // Moa within `breed.range` of her eyrie, for each grown Pouākai whose eyrie is in that range.
  // (A hen just flown in has no eyrie until `step` settles her, later in the same frame: from where she is.)
  preyPer(e, sim) {
    const B = this.cfg().breed, R = B.range ?? 300, ey = (e.eyrie || e).pos, near = (p) => Math.hypot(p.x - ey.x, p.y - ey.y) <= R;
    let moa = 0, hunters = 0;
    for (const m of sim.moas) if (m.alive && near(m.pos)) moa++;
    for (const b of sim.eagles) if (b.alive && b.mature && near(b.eyrie ? b.eyrie.pos : b.pos)) hunters++;
    return moa / Math.max(1, hunters);
  },

  _layIfMateHome(e, sim) {
    const mate = e.partner, ey = e.eyrie.pos, B = this.cfg().breed;
    if (!mate || !mate.alive || Math.hypot(mate.pos.x - ey.x, mate.pos.y - ey.y) > 30) return;
    for (let i = 0; i < (B.clutch ?? 1); i++) {
      const egg = sim.addEgg(ey.x + random(-3, 3), ey.y + random(-3, 3));
      egg.offspringType = 'eagle';
      egg.parentSpecies = e.speciesKey || egg.parentSpecies || null;
      egg.incubationTime *= 1.6;   // (Pouākai brood longer than moa)
      egg.forcedSex = null;
      egg._eyrie = e.eyrie;
    }
    e._laidYear = Math.floor((sim.seasonTurns || 0) / 4);
    e._meals = 0;
    e.hunger = Math.min(e.maxHunger, e.hunger + 20);   // (laying costs her)
    e._life = { phase: 'roost' };
    if (mate._life && mate._life.phase === 'nest') mate._life = { phase: 'roost' };
    if (sim.game) sim.game.addNotification('A Pouākai pair lays at their eyrie.', 'info');
  },

  // ---- Each season's turn, in each quadrant (QUADRANTS._seasonTurn) -----------------------------------
  // Eyries no Pouākai holds are gone; in autumn a grown young bird without a mate may leave; and a
  // quadrant with moa enough and no Pouākai (or none that could pair) is found by one.
  // (Called while q is being stepped: its neighbours are read where they lie, QUADRANTS._stateOf,
  // never opened, since QUADRANTS.inside can't be called within itself. A bird next door sent on
  // its way is only told to go: it flies when its own quadrant is stepped.)
  seasonTurn(s, q, season) {
    const L = this.cfg(), Q = QUADRANTS;
    if (s.eyries) Q._thin(s.eyries, ey => s.eagles.some(e => e.alive && e.eyrie === ey) || s.eggs.some(g => g.alive && !g.hatched && g._eyrie === ey));
    const state = (i) => Q._stateOf(i);
    const moa = (i) => state(i).moas.filter(m => m.alive).length;
    const eagles = (i) => state(i).eagles.filter(e => e.alive).length;
    const going = (e) => e._life && e._life.phase === 'leave';
    const free = (e) => e.alive && e.mature && !(e.partner && e.partner.alive) && !going(e);
    if (season === 'autumn') {
      for (const e of s.eagles.filter(free)) {
        // (A mate here: they pair (HaastsEagle._refreshPartner) and stay.)
        if (s.eagles.some(o => o !== e && free(o) && o.isFemale !== e.isFemale)) continue;
        const per = (n, k) => n / Math.max(1, k);
        const herePer = per(s.getMoaPopulation(), s.countAliveEagles() - 1);
        const options = Q._neighbours(q).map(o => ({ ...o, mateThere: state(o.q.i).eagles.some(b => free(b) && b.isFemale !== e.isFemale), per: per(moa(o.q.i), eagles(o.q.i)) }))
          .sort((a, b) => (b.mateThere - a.mateThere) || (b.per - a.per));
        const go = options.find(o => o.mateThere || o.per > herePer * 1.25);
        if (go) { this._sendOver(e, q, go); break; }   // (one a season from a quadrant)
      }
    }
    // Moa and no Pouākai, or none that could ever pair (all hens, or all cocks, and no egg): one from
    // next door with more than a pair, else, after two seasons, a young one from beyond the land.
    const C = L.colonise || {}, live = s.eagles.filter(e => e.alive && !going(e));
    const sexes = new Set(live.map(e => e.isFemale));
    const want = live.length === 0 ? null : sexes.size === 1 ? !live[0].isFemale : undefined;   // (null: either; undefined: no need)
    if (want === undefined || s.getMoaPopulation() < (C.moa ?? 8) || s.eggs.some(g => g.alive && !g.hatched && g.offspringType === 'eagle')) { q.eagleRoom = 0; return; }
    q.eagleRoom = (q.eagleRoom || 0) + 1;
    if (Q._neighbours(q).some(o => state(o.q.i).eagles.some(b => going(b) && b._life.to === q))) return;   // (one is on its way)
    const fits = (x) => x.alive && x.mature && !going(x) && (want === null || x.isFemale === want);
    const from = Q._neighbours(q).map(o => ({ ...o, n: eagles(o.q.i) })).filter(o => o.n > 2 && state(o.q.i).eagles.some(fits)).sort((a, b) => b.n - a.n)[0];
    if (from) {
      const b = state(from.q.i).eagles.filter(fits).sort((a, c) => !!(a.partner && a.partner.alive) - !!(c.partner && c.partner.alive))[0];
      this._sendOver(b, from.q, { q, side: OPPOSITE[from.side] });
      q.eagleRoom = 0;
      return;
    }
    if (q.eagleRoom >= 2) {
      q.eagleRoom = 0;
      const n = s.eagles.length;
      s.spawnEagle();
      const e = s.eagles[n];
      if (e && want !== null) e.isFemale = want;
      s.game.addNotification('A young Pouākai has come to hunt here.', 'info');
    }
  },

  // ---- Over an edge ------------------------------------------------------------------------------
  // It flies for the edge on `side` and over it, and comes in next door a moment later (QUADRANTS'
  // flights: the next quadrant can't be opened while this one is being stepped).
  _sendOver(e, from, { q: to, side }) {
    const t = e.terrain, W = t.mapWidth, H = t.mapHeight;
    const x = side === 'east' ? W - 6 : side === 'west' ? 6 : e.pos.x, y = side === 'south' ? H - 6 : side === 'north' ? 6 : e.pos.y;
    e._life = { phase: 'leave', x, y, from, to, side, t: 3000 };
    if (e.partner && e.partner.partner === e) e.partner.partner = null;
    e.partner = null;
  },

  _leaveStep(e, sim, life, dt) {
    e.state = 'patrol';
    e.maxSpeed = e.baseSpeed * 1.3;
    e.applyForce(e.seekPoint(life.x, life.y, 1));
    if ((life.t -= dt) > 0 && Math.hypot(e.pos.x - life.x, e.pos.y - life.y) > 24) return true;
    e.alive = false;
    e._crossed = true;
    sim._invalidateCache();
    const Q = QUADRANTS, t = e.terrain;
    life.from.out++; life.to.in++;
    const who = { isFemale: e.isFemale, age: e.age, _dieAt: e._dieAt, _hatched: e._hatched, mature: e.mature, maturityAge: e.maturityAge, hunger: Math.min(e.hunger, 60),
                  wingspan: e.wingspan, adultWingspan: e.adultWingspan, speciesKey: e.speciesKey, _meals: e._meals || 0, u: e.pos.x / t.mapWidth, v: e.pos.y / t.mapHeight };
    const side = OPPOSITE[life.side], to = life.to;
    Q._flights.push(() => Q.inside(to, (n) => this._comeIn(n, who, side)));
    return true;
  },

  _comeIn(n, who, side) {
    const t = n.terrain, W = t.mapWidth, H = t.mapHeight, inset = 30;
    const x = side === 'east' ? W - inset : side === 'west' ? inset : Math.max(inset, Math.min(W - inset, who.u * W));
    const y = side === 'south' ? H - inset : side === 'north' ? inset : Math.max(inset, Math.min(H - inset, who.v * H));
    const e = n._createFromRegistry('eagle', who.speciesKey, x, y, HaastsEagle);
    if (!e) return;
    Object.assign(e, { isFemale: who.isFemale, age: who.age, _dieAt: who._dieAt, _hatched: who._hatched, mature: who.mature, maturityAge: who.maturityAge, hunger: who.hunger, _meals: who._meals,
                       wingspan: who.wingspan, adultWingspan: who.adultWingspan, bodyLength: who.wingspan * 0.45, emergent: true });
    n._assignEagleNest(e, x, y);
    n.eagles.push(e);
    n._invalidateCache();
    if (n.game) n.game.addNotification('A Pouākai flies in over the edge.', 'info');
  }
};

// ---- A pair's eyrie: a nest of sticks on the high ground, drawn with the moa's nests ----------------
class Eyrie {
  constructor(x, y) {
    this.pos = createVector(x, y);
    this.alive = true;
  }

  render() {
    push();
    translate(this.pos.x, this.pos.y);
    noStroke();
    fill(70, 70, 74, 120);                 // the rock it sits on
    ellipse(0, 2, 26, 14);
    fill(92, 72, 50, 220);                 // the bowl of sticks
    ellipse(0, 0, 18, 10);
    fill(54, 42, 30, 230);
    ellipse(0, -0.5, 11, 5.5);
    stroke(120, 94, 62, 220);              // a few sticks across the rim
    strokeWeight(1.3);
    line(-10, -1, -3, 2); line(4, -3, 10, 1); line(-6, 3, 2, 4); line(-2, -4, 6, -3);
    pop();
  }
}
