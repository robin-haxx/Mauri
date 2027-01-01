// ============================================================================
// STAND-IN PLAYERS FOR ENDLESS SIMULATION (used by tools/ecobench.js)
// ============================================================================
// A stand-in is a set of skills, each one thing a player can do with the mode's tools:
//
//   cover   a moa of the year's kind is hunted: after `react` seconds, a storm over it (the nearest
//           one moved, else a new one: where the sky keeps the storms, the year's call, STORM_SKY)
//   guide   as the herd sets off for the glade or for home, a storm ahead of it on its way
//   feed    a hungry moa of the year's kind with nothing grown near it: a patch of the season's
//           food beside it, sprouted at once
//   nest    two patches of the kind's own plant by its herd, early in the year: a nest is founded
//   raid    kea at a nest of the year's kind: mana to the moa while the odds are worth paying for.
//           Where kea take a nest (keaRaid.takeover): mana to the kea at a rival herd's nest they
//           are two up on
//   bird    the year's bird: berries by a rival nest for the kea, Forest Seed for the kākā and
//           kōkako, the Rimu Berry Scramble for the kākāpō. Where kea take a nest: berries by a
//           rival herd's nest only with the flock to take it, else where no moa nest (to grow it)
//   tend    what lasts: stands of the year's moa's own plant (lancewood, speargrass) round its herd's
//           home, in autumn and spring, with mauri to spare (up to three a year)
//   wide    cover and food for every kind of moa with few left, not only the year's
//   pair    either zone moa (upland, little bush) down to three grown or fewer in view: in the season
//           before it lays and in its laying season, a patch of the season's food by each of them
//           (wharariki in winter, else pātōtara), sprouted, so they are fed (mechanics.tendedPair).
//           What a player does for the kind being out-competed
//   refuge  reads what Refugia shows (NICHES): Forest Seed only where the birds can spread it, on the
//           ground of the most trees that will outlast the ice (three a year); and a visitor short of
//           food gets its own plant beside it (two a season). Nothing under the other rule sets
//   niche   makes niches: looks over who lives here and what each is short of (NICHES), and sets down the
//           plant, trees or berries that make room for most, where they live, on ground that outlasts the
//           ice, by a pair with no nest first (two things a season, six a year)
//           'scatter': buys the same things at the same moments, and sets them down anywhere: what the
//           spending is worth without the thought
//   waste   spends whatever it has on any tool, anywhere it is allowed to go
//   idleFrom  from this year on (counted from 0), it does nothing more: a player who built the land
//           up and then left it to run (the user's 82-year Emergent run stopped at year 44)
//
// Everything goes through the game's own doors (Game.tryPlace, tryDropMove, _sprout), so it costs
// what a player pays and is refused where a player is refused. A stand-in acts at most once every
// `pace` seconds, and looks round every half second.
// ============================================================================
/* global game, QUADRANTS, RAIDS, Plant, LEVEL_MECHANICS, YEAR_CROSSING, STORM_SKY, NICHES, FOREST_TREES, random */
'use strict';

const all = { cover: 1, guide: 1, feed: 1, nest: 1, raid: 1, bird: 1 };
const but = (...k) => { const o = Object.assign({}, all); for (const x of k) delete o[x]; return o; };

const PLAYERS = {
  none: {},
  // One skill alone: what it is worth by itself.
  cover: { cover: 1 }, guide: { guide: 1 }, feed: { feed: 1 }, nest: { nest: 1 }, raid: { raid: 1 }, bird: { bird: 1 },
  // All of them, and all but one: what it is worth to someone who does the rest.
  good: all,
  'good-cover': but('cover', 'guide'), 'good-guide': but('guide'), 'good-feed': but('feed'), 'good-nest': but('nest'),
  'good-raid': but('raid'), 'good-bird': but('bird'),
  wide: Object.assign({ wide: 1 }, all),
  // ...and someone who also plants for the years after (tend).
  tender: Object.assign({ tend: 1 }, all), 'learner+tend': { cover: 1, feed: 1, tend: 1, react: 3.5, pace: 3 },
  // ...who plays twelve years well and then leaves the land to itself.
  'tender-idle12': Object.assign({ tend: 1, idleFrom: 12 }, all),
  // ...who also feeds the last few of either zone moa before and as they lay (round 2 of Hard years).
  'tender+pair': Object.assign({ tend: 1, pair: 1 }, all), 'learner+pair': { cover: 1, feed: 1, tend: 1, pair: 1, react: 3.5, pace: 3 },
  // ...and who plays by what Refugia shows: groves that will stand, and homes for visitors.
  keeper: Object.assign({ tend: 1, pair: 1, refuge: 1 }, all), 'keeper-host': Object.assign({ tend: 1, pair: 1, refuge: 'groves' }, all),
  // Does it pay to think in niches? Quick hands alone; with niches made on top; with the same spending, set down
  // anywhere; and all the skills, with niches in place of the tender's stands. (ENDLESS_BENCH.md section 16.)
  react: { cover: 1, guide: 1, feed: 1, raid: 1 },
  'react+niche': { cover: 1, guide: 1, feed: 1, raid: 1, niche: 1 },
  'react+scatter': { cover: 1, guide: 1, feed: 1, raid: 1, niche: 'scatter' },
  'good+niche': Object.assign({ niche: 1 }, all), 'good+scatter': Object.assign({ niche: 'scatter' }, all),
  // The same skills, slower hands. (react: seconds to answer a hunt; pace: seconds between acts.)
  slow: Object.assign({ react: 4, pace: 3 }, all), late: Object.assign({ react: 7, pace: 6 }, all),
  // Learners: what a player knows first.
  learner: { cover: 1, feed: 1, react: 3.5, pace: 3 },
  waste: { waste: 1, pace: 4 }
};

class Player {
  constructor(name, opts = {}) {
    this.name = name;
    this.k = Object.assign({ react: 1.5, pace: 1 }, PLAYERS[name] || {}, opts);
    this.next = 0;            // when it can act again (Game.playTime, in frames)
    this.seen = new Map();    // hunted moa → when the hunt was first seen
    this.spent = {};          // tool → mauri
    this.did = {};            // tool → times
    this.done = {};           // what it has seen to this season or year
  }

  // ---- What it sees ----------------------------------------------------------------------------
  get sim() { return game.simulation; }
  moaOf(keys) { return this.sim.moas.filter(m => m.alive && keys.includes(m.speciesKey)); }
  focusMoa() { return (game.freeplayFocus || []).find(k => YEAR_CROSSING.isMoa(k)); }
  focusBird() { return (game.freeplayFocus || []).find(k => !YEAR_CROSSING.isMoa(k)); }
  mine() {   // the moa it looks after
    const keys = [this.focusMoa()];
    if (this.k.wide) { const c = {}; for (const m of this.sim.moas) if (m.alive) c[m.speciesKey] = (c[m.speciesKey] || 0) + 1; for (const k in c) if (c[k] <= 4) keys.push(k); }
    return this.moaOf(keys);
  }
  patches(type) { return this.sim.placeables.filter(p => p.alive && p.type === type && !p.matured); }

  // ---- What it does ----------------------------------------------------------------------------
  has(type) { return !!(game.activePlaceables && game.activePlaceables[type]) && !game.isToolLocked(type); }
  cost(type) { return (game.activePlaceables[type] && game.activePlaceables[type].cost) || 0; }
  pay(what, fn) {
    const m = game.mauri, before = m.totalSpent;
    const ok = fn();
    if (ok) {
      this.spent[what] = (this.spent[what] || 0) + (m.totalSpent - before);
      this.did[what] = (this.did[what] || 0) + 1;
      this.next = game.playTime + this.k.pace * 60;
    }
    return ok;
  }
  place(type, x, y) {
    if (!this.has(type) || game.mauri.mauri < this.cost(type) || !game._canPlaceAt(type, x, y)) return false;
    return this.pay(type, () => { game.selectedPlaceable = type; const ok = game.tryPlace(x, y); game.selectedPlaceable = null; return ok; });
  }
  // As near (x, y) as it may go, from `from` to `to` away; the spot farthest from `off`, if given.
  near(type, x, y, from = 0, to = 90, off = null) {
    if (!this.has(type)) return null;
    for (let r = from; r <= to; r += 15) {
      let best = null, score = -Infinity;
      for (let i = 0; i < (r ? 12 : 1); i++) {
        const a = i / 12 * Math.PI * 2, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (!game._canPlaceAt(type, px, py)) continue;
        const s = off ? Math.hypot(px - off.x, py - off.y) : -i;
        if (s > score) { score = s; best = { x: px, y: py }; }
      }
      if (best) return best;
    }
    return null;
  }
  storm(x, y) {   // a storm here: the nearest moved, else a new one (the year's call, where the sky keeps them)
    const s = this.patches('Storm').sort((a, b) => Math.hypot(a.pos.x - x, a.pos.y - y) - Math.hypot(b.pos.x - x, b.pos.y - y))[0];
    if (s && game.mauri.canAfford(game._moveCost(s))) {
      return this.pay('move Storm', () => { game.movingPlaceable = s; const ok = game.tryDropMove(x, y); game.movingPlaceable = null; return ok; });
    }
    if (this.skyStorms()) return STORM_SKY.callsLeft(game) > 0 && game.terrain.canPlace(x, y) && this.pay('call Storm', () => !!STORM_SKY.call(game, x, y));
    if (game.playTime < game._stormCooldownUntil) return false;
    return this.place('Storm', x, y);
  }
  skyStorms() { return typeof STORM_SKY !== 'undefined' && STORM_SKY.on(); }
  // (Someone who covers keeps enough by for a storm.)
  spare(type) { return game.mauri.mauri - this.cost(type) >= (this.k.cover ? 45 : 0); }

  // ---- Half a second of play ---------------------------------------------------------------------
  step() {
    if (game._yearTransition || !this.sim.moas.length) return;
    if (this.k.idleFrom != null && game.cycle >= this.k.idleFrom) return;
    const now = game.playTime, sm = game.seasonManager, key = sm.currentKey, K = this.k;
    const turn = this.sim.seasonTurns || 0;
    if (this.turn !== turn) { this.turn = turn; this.done.season = {}; if (key === 'summer') this.done.year = {}; }
    const S = this.done.season, Y = this.done.year || (this.done.year = {});

    if (K.cover) this.watch(now);
    // (Sprouting is free, and one tap after another.)
    if (K.feed || K.bird || K.pair) for (const p of this.sim.placeables) if (p.alive && p.unsprouted && Plant.canSproutIn(p.type, key)) game._sprout(p);
    if (now < this.next) return;
    if (K.cover && this.hide(now)) return;
    if (K.raid && this.mana()) return;
    if (K.guide && this.guide(S, key, sm.progress)) return;
    if (K.nest && this.nest(Y, key)) return;
    if (K.pair && this.pair(S, key)) return;
    if (K.feed && this.feed(key, sm.progress)) return;
    if (K.refuge && this.refuge(S, Y)) return;
    if (K.niche && this.niche(S, Y, key)) return;
    if (K.bird && this.bird(S, Y, key, sm.progress)) return;
    if (K.tend && this.tend(S, Y, key)) return;
    if (K.waste) this.waste();
  }

  watch(now) {
    const hunted = new Set();
    const mine = new Set(this.mine());
    for (const e of this.sim.eagles) if (e.alive && e.hunting && e.target && e.target.alive && mine.has(e.target)) hunted.add(e.target);
    for (const t of hunted) if (!this.seen.has(t)) this.seen.set(t, now);
    for (const t of [...this.seen.keys()]) if (!hunted.has(t)) this.seen.delete(t);
  }
  hide(now) {
    for (const [t, since] of this.seen) {
      if (now - since < this.k.react * 60 || this.patches('Storm').some(s => Math.hypot(s.pos.x - t.pos.x, s.pos.y - t.pos.y) < s.radius * 0.75)) continue;
      if (this.storm(t.pos.x + t.vel.x * 20, t.pos.y + t.vel.y * 20) || this.storm(t.pos.x, t.pos.y)) return true;
    }
    return false;
  }

  guide(S, key, prog) {
    if (S.guide || !(key === 'autumn' || key === 'summer') || !(this.has('Storm') || this.skyStorms()) || !this.spare('Storm')) return false;
    const walkers = this.moaOf([this.focusMoa()]).filter(m => m._boundFor && (m._boundFor.why === 'glade' || m._boundFor.why === 'home'));
    if (walkers.length < 2) return false;
    const c = { x: 0, y: 0, gx: 0, gy: 0 };
    for (const m of walkers) { c.x += m.pos.x / walkers.length; c.y += m.pos.y / walkers.length; c.gx += m._boundFor.x / walkers.length; c.gy += m._boundFor.y / walkers.length; }
    const d = Math.hypot(c.gx - c.x, c.gy - c.y);
    if (d < 90) return false;
    const k = 60 / d;
    if (!this.storm(c.x + (c.gx - c.x) * k, c.y + (c.gy - c.y) * k)) return false;
    S.guide = true;
    return true;
  }

  feed(key, prog) {
    const cold = key === 'winter' || (key === 'autumn' && prog > 0.5);
    let type = cold && this.has('wharariki') ? 'wharariki' : 'patotara';
    // (Where kea take a nest, keaRaid.takeover, and four or more are about: another food than berries.)
    if (type === 'patotara' && this.manyKea()) {
      const own = this.sim.moaNestingWatch && this.sim.moaNestingWatch.plantType;
      type = this.has('wharariki') ? 'wharariki' : own && this.has(own) ? own : null;
      if (!type) return false;
    }
    if (!this.has(type) || !this.spare(type)) return false;
    const fed = this.patches('patotara').concat(this.patches('wharariki')).filter(p => !p.unsprouted);
    const hungry = this.mine().filter(m => m.hunger > (cold ? 45 : 52) && !fed.some(p => Math.hypot(p.pos.x - m.pos.x, p.pos.y - m.pos.y) < 85))
      .sort((a, b) => b.hunger - a.hunger)[0];
    if (!hungry) return false;
    const p = this.near(type, hungry.pos.x, hungry.pos.y, 15, 60);
    // (Where pātōtara draws kea, mechanics.berryPatch, not by the year's own nests while kea are about.)
    if (p && type === 'patotara' && LEVEL_MECHANICS.berryPatch && ((this.sim.otherEntities || {}).kea || []).some(b => b.alive)) {
      const moa = this.focusMoa();
      if (this.sim.nestingSites.some(n => n.alive && n.forSpecies === moa && Math.hypot(n.pos.x - p.x, n.pos.y - p.y) < 140)) return false;
    }
    return !!p && this.place(type, p.x, p.y);
  }

  // The last few of either zone moa, in the season before they lay and as they lay: a patch of the
  // season's food by each grown one that has none near, four a season at most.
  pair(S, key) {
    const lays = { upland_moa: 'summer', little_bush_moa: 'spring' }, before = { summer: 'spring', spring: 'winter' };
    const type = key === 'winter' ? 'wharariki' : 'patotara';
    if ((S.pair || 0) >= 4 || !this.has(type) || !this.spare(type)) return false;
    const fed = this.patches('patotara').concat(this.patches('wharariki'));
    for (const kind of Object.keys(lays)) {
      if (key !== lays[kind] && key !== before[lays[kind]]) continue;
      const grown = this.moaOf([kind]).filter(m => m.canMateByAge());
      if (!grown.length || grown.length > 3) continue;
      for (const m of grown) {
        if (fed.some(p => Math.hypot(p.pos.x - m.pos.x, p.pos.y - m.pos.y) < 70)) continue;
        const p = this.near(type, m.pos.x, m.pos.y, 10, 50);
        if (p && this.place(type, p.x, p.y)) { S.pair = (S.pair || 0) + 1; return true; }
      }
    }
    return false;
  }

  // Two patches close together, by the year's herd and clear of the nests it has, in summer (the
  // upland moa lay then) or spring (the bush moa). (Until 2027-01-01 it looked no further than 99 px from
  // the hen's home for a spot 110 px clear of her nest, so while she was at home it found none, and it
  // planted as she left, her egg laid. And it paired with a patch beside an old nest, where none is founded.)
  nest(Y, key) {
    const moa = this.focusMoa(), plant = this.sim.moaNestingWatch && this.sim.moaNestingWatch.plantType;
    if (!moa || !plant || !this.has(plant) || key === 'winter') return false;
    const herd = this.moaOf([moa]), hens = herd.filter(m => m.isFemale && m.canMateByAge());
    const housed = this.sim.nestingSites.filter(n => n.alive && n.playerMade && n.forSpecies === moa).length * 2;
    if ((Y.nests || 0) >= 2 || (Y.nests >= 1 && housed >= hens.length)) return false;
    if (!this.spare(plant)) return false;
    // (One already in the ground waits for a second, if a nest between them would stand clear of the others.)
    const gap = (LEVEL_MECHANICS.nestingSites || {}).minGap || 72;
    for (const mate of this.sim._focusPlantPatches()) {
      const by = this.sim.getNearestNestingSite(mate.pos.x, mate.pos.y, 200);
      const p = this.near(plant, mate.pos.x, mate.pos.y, 45, 90, by && by.pos);
      if (!p || this.sim.getNearestNestingSite((p.x + mate.pos.x) / 2, (p.y + mate.pos.y) / 2, gap + 5)) continue;
      if (this.place(plant, p.x, p.y)) { Y.nests = (Y.nests || 0) + 1; return true; }
      return false;
    }
    const at = (hens[0] || herd[0]);
    if (!at) return false;
    for (const [dx, dy] of [[0, 0], [90, 0], [-90, 0], [0, 90], [0, -90], [70, 70], [-70, 70], [70, -70], [-70, -70],
      [130, 0], [-130, 0], [0, 130], [0, -130], [92, 92], [-92, 92], [92, -92], [-92, -92]]) {
      const x = at.homeRange.x + dx, y = at.homeRange.y + dy;
      if (this.sim.getNearestNestingSite(x, y, 110)) continue;
      const p = this.near(plant, x, y, 0, 30);
      if (p && !this.sim.getNearestNestingSite(p.x, p.y, 100) && this.place(plant, p.x, p.y)) return true;
    }
    return false;
  }

  // A stand of the year's moa's own plant round the middle of its herd's home ranges, clear of the
  // stands there already: one a season in autumn and spring, while mauri is to spare.
  tend(S, Y, key) {
    const moa = this.focusMoa(), plant = this.sim.moaNestingWatch && this.sim.moaNestingWatch.plantType;
    if (!moa || !plant || !this.has(plant) || S.tend || (Y.tend || 0) >= 3 || !(key === 'autumn' || key === 'spring')) return false;
    if (game.mauri.mauri - this.cost(plant) < (this.k.cover ? 90 : 40)) return false;
    const herd = this.moaOf([moa]);
    if (!herd.length) return false;
    const c = { x: 0, y: 0 };
    for (const m of herd) { c.x += m.homeRange.x / herd.length; c.y += m.homeRange.y / herd.length; }
    const stands = this.sim.placeables.filter(p => p.alive && p.type === plant);
    for (const [dx, dy] of [[0, 0], [70, 0], [-70, 0], [0, 70], [0, -70], [60, 60], [-60, 60], [60, -60], [-60, -60], [130, 0], [-130, 0], [0, 130], [0, -130]]) {
      const x = c.x + dx, y = c.y + dy;
      if (stands.some(s => Math.hypot(s.pos.x - x, s.pos.y - y) < 55)) continue;
      const p = this.near(plant, x, y, 0, 30);
      if (p && this.place(plant, p.x, p.y)) { Y.tend = (Y.tend || 0) + 1; S.tend = true; return true; }
    }
    return false;
  }

  refuge(S, Y) {
    if (typeof NICHES === 'undefined' || !NICHES.on()) return false;
    NICHES.BUDGET = Infinity;   // (the forecast all at once: the same run each time)
    const s = this.sim;
    if (this.k.refuge !== 'groves' && (S.host || 0) < 2) {
      for (const a of s.moas.concat(s.otherEntities.kea || [])) {
        const v = a._visit, type = NICHES.PLANT[a.speciesKey] || (a.speciesKey === 'kea' ? 'patotara' : null);
        if (!a.alive || !v || v.until == null || v.going || !v.room || v.room.ok || !type || !this.has(type) || !this.spare(type)) continue;
        if (this.patches(type).some(p => Math.hypot(p.pos.x - a.pos.x, p.pos.y - a.pos.y) < 80)) continue;
        const p = this.near(type, a.pos.x, a.pos.y, 15, 60);
        if (p && this.place(type, p.x, p.y)) { S.host = (S.host || 0) + 1; this.did.host = (this.did.host || 0) + 1; return true; }
      }
    }
    // (Looked over once every ten seconds.)
    if (S.seed || (Y.seed || 0) >= 3 || !this.has('forestBoost') || !this.spare('forestBoost') || game.playTime < (this.lookAt || 0)) return false;
    this.lookAt = game.playTime + 600;
    const share = QUADRANTS.seedShare(s), def = game.activePlaceables.forestBoost;
    if (share && share.n < 2) return false;
    // (In the year of a bird of the forest, the first by its hens: trees sown near feed her clutch, fedClutch.)
    const bird = this.focusBird(), hens = Y.seed || !(bird === 'kaka' || bird === 'kokako') ? [] : (s.otherEntities[bird] || []).filter(b => b.alive && b.isFemale && b.mature);
    let best = null, most = 5;
    const trees = s.plants.filter(p => p.alive && !p.suppressed && !p.parentPlaceable && FOREST_TREES.has(p.type));
    for (let i = 0; i < 24 && trees.length; i++) {
      const c = trees[Math.floor(i * trees.length / 24)].pos, a = i * 2.4, x = c.x + Math.cos(a) * 45, y = c.y + Math.sin(a) * 45;
      if (!game._canPlaceAt('forestBoost', x, y) || (hens.length && !hens.some(h => Math.hypot(h.pos.x - x, h.pos.y - y) < 110))) continue;
      const o = NICHES.sowing('forestBoost', def, x, y), n = o.trees * o.held;
      if (n > most) { most = n; best = { x, y }; }
    }
    if (!best || !this.place('forestBoost', best.x, best.y)) return false;
    Y.seed = (Y.seed || 0) + 1; S.seed = true;
    this.did['carriers met'] = (this.did['carriers met'] || 0) + (share ? share.n : 0);
    return true;
  }

  // The niche that makes room for most, if any is worth its price: looked for every five seconds.
  niche(S, Y, key) {
    if (typeof NICHES === 'undefined' || !NICHES.on() || (S.niche || 0) >= 2 || (Y.niche || 0) >= 6 || game.playTime < (this.lookAt || 0)) return false;
    this.lookAt = game.playTime + 300;
    NICHES.BUDGET = Infinity;   // (the forecast all at once: the same run each time)
    const best = this.moaNiches(S, Y, key).concat(this.birdNiches(S, Y, key)).sort((a, b) => b.worth - a.worth)[0];
    if (!best || best.worth < 1) return false;
    const at = this.k.niche === 'scatter' ? this.anywhere(best.type) : best;
    if (!at || !this.place(best.type, at.x, at.y)) return false;
    S.niche = (S.niche || 0) + 1; Y.niche = (Y.niche || 0) + 1;
    S['n ' + best.type] = (S['n ' + best.type] || 0) + 1;
    this.did['niche ' + best.type] = (this.did['niche ' + best.type] || 0) + 1;
    return true;
  }
  anywhere(type) {
    for (let i = 0; i < 40; i++) { const x = Math.random() * game.terrain.mapWidth, y = Math.random() * game.terrain.mapHeight; if (game._canPlaceAt(type, x, y)) return { x, y }; }
    return null;
  }
  // For the year's moa: its own plant where hens, visitors and the hungry live. Worth: how many more it
  // would keep there, up to those who want it and one to grow by; more where it founds a nest for a hen
  // without one; less on ground the ice will take.
  moaNiches(S, Y, key) {
    const s = this.sim, moa = this.focusMoa(), type = NICHES.PLANT[moa], out = [];
    if (!type || !this.has(type) || !this.spare(type) || key === 'winter') return out;
    const def = game.activePlaceables[type], herd = this.moaOf([moa]), T = s.placeables.filter(p => p.alive && p.type === type);
    const own = (def.plantSpawnCount || 4) * NICHES.FAVOURED, G = NICHES.ground(type, def, 20);
    const nestless = herd.filter(m => m.isFemale && m.canMateByAge() && !(m._homeNest && m._homeNest.alive && m._homeNest.playerMade)).length;
    const wild = s._focusPlantPatches ? s._focusPlantPatches() : [];
    const at = herd.map(m => m._visit ? m.pos : m.homeRange || m.pos).concat(s.nestingSites.filter(n => n.alive && n.forSpecies === moa).map(n => n.pos), wild.map(p => p.pos)).slice(0, 14);
    for (const c of at) for (let i = 0; i < 7; i++) {
      const a = i * 1.05, r = i ? 55 : 0, x = c.x + Math.cos(a) * r, y = c.y + Math.sin(a) * r;
      if (T.some(p => Math.hypot(p.pos.x - x, p.pos.y - y) < 45) || !game._canPlaceAt(type, x, y)) continue;
      const F = NICHES.food(s, moa, x, y), n = NICHES.sharers(s, moa, x, y);
      const was = NICHES.capacity(moa, F, n), will = NICHES.capacity(moa, { all: F.all, own: F.own + own }, n);
      let worth = Math.max(0, Math.min(will, n.own + 1) - Math.min(was, n.own));
      if (nestless && !s.getNearestNestingSite(x, y, 100)) worth += wild.some(p => { const d = Math.hypot(p.pos.x - x, p.pos.y - y); return d > 40 && d < 100; }) ? 3 : 1;
      if (G && !NICHES._holds(G, x, y)) worth *= 0.6;
      out.push({ type, x, y, worth });
    }
    return out;
  }
  // For the birds: berries for the kea where no moa nest, and trees where birds can carry the seed and the
  // ice will leave them. Worth: the birds the ground would keep besides; double for the year's own.
  birdNiches(S, Y, key) {
    const s = this.sim, bird = this.focusBird(), O = s.otherEntities || {}, out = [];
    const kea = (O.kea || []).filter(b => b.alive);
    if (kea.length && this.has('patotara') && this.spare('patotara') && !S['n patotara'] && !this.patches('patotara').some(p => kea.some(k => Math.hypot(k.pos.x - p.pos.x, k.pos.y - p.pos.y) < 150))) {
      const short = kea.filter(b => !NICHES.room(s, b).ok).length, p = (bird === 'kea' || short) && this.emptySpot('patotara', kea);
      if (p) out.push({ type: 'patotara', x: p.x, y: p.y, worth: (bird === 'kea' ? 2 : 0) + Math.min(2, short) });
    }
    if (this.has('forestBoost') && this.spare('forestBoost') && !S['n forestBoost']) {
      const share = QUADRANTS.seedShare(s), def = game.activePlaceables.forestBoost, per = ((NICHES.cfg().flock || {}).trees) || 12;
      if (!share || share.n >= 2) {
        const hens = !(bird === 'kaka' || bird === 'kokako') ? [] : (O[bird] || []).filter(b => b.alive && b.isFemale && b.mature);
        const trees = s.plants.filter(p => p.alive && !p.suppressed && !p.parentPlaceable && FOREST_TREES.has(p.type));
        for (let i = 0; i < 24 && trees.length; i++) {
          const c = trees[Math.floor(i * trees.length / 24)].pos, a = i * 2.4, x = c.x + Math.cos(a) * 45, y = c.y + Math.sin(a) * 45;
          if (!game._canPlaceAt('forestBoost', x, y)) continue;
          const o = NICHES.sowing('forestBoost', def, x, y);
          out.push({ type: 'forestBoost', x, y, worth: o.trees * o.held / per * 2 * (hens.length ? 2 : 1) + (hens.some(h => Math.hypot(h.pos.x - x, h.pos.y - y) < 110) ? 1 : 0) });
        }
      }
    }
    return out;
  }

  mana() {
    const moa = this.focusMoa(), T = this.takeover();
    for (const r of RAIDS.list) {
      // (Where kea take a nest: a rival herd's, the kea two up on its moa, a mana to them.)
      if (T && !r.done && r.attacker === 'kea' && r.defender !== moa && r.mana.att < 1 && game.mauri.mauri >= r.manaCfg.cost + 40 &&
          r.attackers() - r.defenders() >= (T.margin ?? 2) && RAIDS.chance(r) < 0.85) {
        if (this.pay('mana', () => { if (!game.mauri.spend(r.manaCfg.cost)) return false; r.mana.att++; return true; })) return true;
      }
      if (r.done || r.defender !== moa || r.mana.def >= r.manaCfg.max || game.mauri.mauri < r.manaCfg.cost + 20) continue;
      const p = RAIDS.chance(r);
      if (p < 0.15) continue;
      if (this.pay('mana', () => { if (!game.mauri.spend(r.manaCfg.cost)) return false; r.mana.def++; return true; })) return true;
    }
    return false;
  }

  bird(S, Y, key, prog) {
    const kind = this.focusBird(), flock = ((this.sim.otherEntities || {})[kind] || []).filter(b => b.alive);
    // (Where the pātōtara patch is the berry cache, mechanics.berryPatch: one a season, up to two a year.)
    const lure = this.has('keaLure') ? 'keaLure' : (kind === 'kea' && LEVEL_MECHANICS.berryPatch && this.has('patotara')) ? 'patotara' : null;
    // (Where the patch is a nesting ground, berryPatch.nest: the second one late in autumn, to stand into
    // the winter, when kea lay.)
    const late = !(lure === 'patotara' && LEVEL_MECHANICS.berryPatch && LEVEL_MECHANICS.berryPatch.nest) || (Y.lure || 0) < 1 || (key === 'autumn' && prog > 0.5);
    const room = lure === 'keaLure' ? this.patches('keaLure').length < 1 && (Y.lure || 0) < 3 : Y.lureIn !== key && (Y.lure || 0) < 2 && late;
    if (lure && flock.length && this.spare(lure) && room) {
      // By a rival herd's nest, as far as can be from the year's own.
      const moa = this.focusMoa(), own = this.sim.nestingSites.filter(n => n.alive && n.forSpecies === moa);
      const gap = (n) => Math.min(999, ...own.map(o => Math.hypot(o.pos.x - n.pos.x, o.pos.y - n.pos.y)));
      let p = null;
      const T = lure === 'patotara' && this.takeover();
      if (T) {
        // (Where kea take a nest: a rival herd's nest well clear of the year's own, if the flock is
        // two up on its moa with one to spare; else a spot no moa nest near, to gather and grow it.)
        const R = (LEVEL_MECHANICS.keaRaid && LEVEL_MECHANICS.keaRaid.moaRadius) ?? 95;
        const take = this.sim.nestingSites.filter(n => n.alive && n.forSpecies !== moa && !this.sim.keaHolds(n) && gap(n) > 260)
          .map(n => ({ n, guard: this.sim.moaNear(n.pos, R, n.forSpecies) }))
          .filter(o => flock.length >= o.guard + (T.margin ?? 2) + 1).sort((a, b) => a.guard - b.guard)[0];
        p = take ? this.near(lure, take.n.pos.x, take.n.pos.y, 30, 90) : this.emptySpot(lure, flock);
      } else {
        const rival = this.sim.nestingSites.filter(n => n.alive && n.forSpecies !== moa).sort((a, b) => gap(b) - gap(a))[0];
        p = rival && this.near(lure, rival.pos.x, rival.pos.y, 30, 90);
      }
      if (p && this.place(lure, p.x, p.y)) { Y.lure = (Y.lure || 0) + 1; Y.lureIn = key; return true; }
    }
    if (this.has('forestBoost') && this.spare('forestBoost') && (Y.seed || 0) < 3 && !S.seed) {
      const c = flock[0] ? flock[0].pos : { x: game.terrain.mapWidth / 2, y: game.terrain.mapHeight / 2 };
      const p = this.near('forestBoost', c.x, c.y, 0, 240);
      if (p && this.place('forestBoost', p.x, p.y)) { Y.seed = (Y.seed || 0) + 1; S.seed = true; return true; }
    }
    if (this.has('rimuScramble') && game.mauri.mauri >= this.cost('rimuScramble') && (key === 'summer' ? prog > 0.15 : key === 'winter') && !S.shake) {
      if (this.pay('rimuScramble', () => game._useGlobalInteractable('rimuScramble', game.activePlaceables.rimuScramble))) { S.shake = true; return true; }
    }
    return false;
  }

  // Kea take a nest here (mechanics.keaRaid.takeover), or null.
  takeover() { return (LEVEL_MECHANICS.keaRaid && LEVEL_MECHANICS.keaRaid.takeover) || null; }
  // Enough kea about that berries by the year's moa would be asked for trouble (where kea take a nest).
  manyKea() { return !!this.takeover() && ((this.sim.otherEntities || {}).kea || []).filter(b => b.alive).length >= 4; }
  // Somewhere for berries within the kea's reach (the draw, from the middle of the flock) as far from
  // every moa nest and egg as it can find, the kea's raid reach (150) and a little at least: forest
  // first, then nearest the flock. null when nowhere is that clear (counted as `no spot`).
  emptySpot(type, flock) {
    const c = { x: 0, y: 0 };
    for (const b of flock) { c.x += b.pos.x / flock.length; c.y += b.pos.y / flock.length; }
    const draw = LEVEL_MECHANICS.keaBerryLureRadius || 300, need = 170;
    const marks = this.sim.nestingSites.filter(n => n.alive).map(n => n.pos)
      .concat(this.sim.eggs.filter(e => e.alive && !e.hatched && (!e.offspringType || e.offspringType === 'moa')).map(e => e.pos));
    let best = null, score = Infinity;
    for (let r = 0; r <= draw * 0.85; r += 30) for (let i = 0; i < (r ? 16 : 1); i++) {
      const a = i / 16 * Math.PI * 2, x = c.x + Math.cos(a) * r, y = c.y + Math.sin(a) * r;
      const clear = Math.min(999, ...marks.map(p => Math.hypot(p.x - x, p.y - y)));
      if (clear < need || !game._canPlaceAt(type, x, y)) continue;
      const b = game.terrain.getBiomeAt(x, y), s = r * (b && b.key === 'forestRefuge' ? 0.5 : 1);
      if (s < score) { score = s; best = { x, y }; }
    }
    if (!best) this.did['no spot'] = (this.did['no spot'] || 0) + 1;
    return best;
  }

  waste() {
    const tools = Object.keys(game.activePlaceables || {}).filter(t => this.has(t) && game.mauri.mauri >= this.cost(t));
    if (!tools.length) return;
    const t = tools[(Math.random() * tools.length) | 0], def = game.activePlaceables[t];
    if (def.global) { this.pay(t, () => game._useGlobalInteractable(t, def)); return; }
    if (t === 'Storm' && game.playTime < game._stormCooldownUntil) return;
    for (let i = 0; i < 12; i++) if (this.place(t, Math.random() * game.terrain.mapWidth, Math.random() * game.terrain.mapHeight)) return;
  }
}

module.exports = { PLAYERS, Player };
