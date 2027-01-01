// ============================================================================
// NICHES: what each kind needs to stay, those passing through, and what the next ice will leave
// ============================================================================
// Endless Simulation's Refugia rules (levels/level_endless_simulation.js). Five things, all read from
// what already drives the land and its animals, so that what the player is told is the cause itself:
//
//   needs      An animal has room where its share of the food within reach is enough: `each` plants.
//              What counts as food is what its kind looks for (KINDS below: the reach its search uses,
//              the plants it takes). Birds share trees with their own kind. Moa share what grows wild
//              with every moa there, but a favoured plant feeds its own kind alone: that is a niche,
//              and planting one makes room for that kind whoever else is about. To breed it needs a
//              mate near, its season, and (moa) a nest. (mechanics.niches { each })
//   cover      The plants of its own kind hide a moa from the Pouākai, the more the better, whether the
//              player is there or not. (niches.cover)
//   visitors   Some animals only pass through the quadrant in view, of the kinds the player can make a
//              home for (upland and little bush moa, kākā, kōkako, kea): one from next door in spring,
//              summer and autumn, where a neighbour has some to spare; one drawn by what the player
//              has just planted for its kind; grown young who have left home. A visitor looks the
//              place over for a season or so. If it finds food enough (two and a half times a resident's share, for
//              twenty seconds together) and, for a bird of the forest, room in the flock, it stays, and is one of the
//              quadrant's own; if not, it goes home. Nothing is made or lost: it lives next door until
//              it settles. (niches.visit)
//   the flock  A quadrant's forest keeps so many kākā, and as many kōkako: one to every `trees` grown
//              trees, whoever sowed them. More than that, and grown birds leave. (niches.flock)
//   the ice    With a tool in hand that leaves something standing, the ground that will still take it
//              after the ice next remakes the land is outlined in gold, and each tree is marked by
//              whether it will stand. It is the same reckoning the land is made by (TerrainGenerator),
//              asked early: only the lakes, which move a little, are left out. (niches.forecast)
//
// And Forest Seed, where birds carry it (mechanics.forestSeed.birds, QUADRANTS.seedShare): how wide a
// grove spreads and how many trees it comes to go by the kākā and kōkako in the quadrant.
//
// Called from: QUADRANTS (step, passing, setOut, landed, tellCome), Simulation.addPlaceable (planted),
// PlaceableObject (grove), Game (render: signs, preview, words), MauriUI (card).
// ============================================================================

const NICHES = {
  // What each kind feeds on, and from how far. `trees`: grown forest trees (rimu, beech, fern), which
  // the forest birds eat from (Kereru._findFruitTree); kea take any grown plant at the height they keep
  // to (Kea._findFruitTree), or a pātōtara patch; moa any plant with something to eat on it
  // (Moa.findPlant), but not another kind's favourite.
  KINDS: {
    kaka:   { food: 'trees', word: 'grown trees' },
    kokako: { food: 'trees', word: 'grown trees' },
    kakapo: { food: 'trees', word: 'grown trees' },
    kea:    { food: 'high', word: 'plants on the tops, or a pātōtara patch' }
  },
  MOA_REACH: 150,         // (what a hungry moa searches: Moa.findPlant)
  FAVOURED: 2,            // a favoured plant is worth this many others (three of them: room for one moa, as spill.toFood has it)
  PATCH: 6,               // each plant of a sprouted pātōtara patch, to a kea
  THICK: 2,               // how thick a sown grove can stand: trees to each 49th of its ground (as measured)

  cfg() { return (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS && LEVEL_MECHANICS.niches) || null; },
  on() { return !!(this.cfg() && typeof QUADRANTS !== 'undefined' && QUADRANTS.on() && QUADRANTS.list); },
  each(key) { const E = (this.cfg() || {}).each || {}; return (this._isMoa(key) ? E.moa : E.bird) ?? 5; },
  // (One passing through wants more, before it gives up the place it has: visit.newcomer times as much.)
  _wants(a) { const V = (this.cfg() || {}).visit; return this.each(a.speciesKey) * (a._visit && V ? V.newcomer ?? 1 : 1); },
  _isMoa(key) { return typeof MOA_SPECIES !== 'undefined' && !!MOA_SPECIES[key]; },
  _name(key) { return QUADRANTS._one(key); },

  // ---- Needs ------------------------------------------------------------------------------------------
  reach(key) {
    if (this._isMoa(key)) return this.MOA_REACH;
    const reg = typeof REGISTRY !== 'undefined' && REGISTRY.getSpecies ? REGISTRY.getSpecies(key) : null;
    return (reg && reg.config && reg.config.feedRadius) || 130;
  },

  // The food for `key` within its reach of (x, y): { all, own }, `own` being what only its kind takes.
  food(s, key, x, y) {
    const R = this.reach(key), R2 = R * R, moa = this._isMoa(key), K = this.KINDS[key];
    const band = !moa && K && K.food === 'high' ? this._keaBand(s) : null, F = { all: 0, own: 0 };
    const berries = (LEVEL_MECHANICS.berryPatch && LEVEL_MECHANICS.berryPatch.feedsMoa) || 1;
    for (const p of s.getNearbyPlants(x, y, R)) {
      if (!p.alive || p.growth < 0.5 || (p.pos.x - x) ** 2 + (p.pos.y - y) ** 2 > R2) continue;
      if (moa) {
        if (p.matured || p.winterInedible || p.isBare() || !(p.nutrition > 0)) continue;
        // (Grown pātōtara berries are worth more to any moa: mechanics.berryPatch.feedsMoa, as in Moa._berryMeal.)
        if (!p.favouredSpecies) F.all += p.type === 'patotara' && p.isSpawned && !p.unsprouted ? berries : 1;
        else if (p.favouredSpecies === key) F.own += this.FAVOURED;
      } else if (p.dormant || p.suppressed || p.unsprouted) continue;   // (suppressed: a tree wilted, off the forest's ground)
      else if (band) {
        if (p.type === 'patotara' && p.parentPlaceable) { F.own += this.PATCH; continue; }
        const e = s.terrain.getElevationAt(p.pos.x, p.pos.y);
        if (e >= band.lo && e <= band.hi) F.own++;
      } else if (FOREST_TREES.has(p.type)) F.own++;
    }
    return F;
  },
  // (The heights kea keep to now: a bird's own reckoning, or the warm band if there is no bird to ask.)
  _keaBand(s) {
    const b = (s.otherEntities.kea || []).find(k => k.alive && k._preferredElevBand);
    return b ? b._preferredElevBand() : { lo: 0.48, hi: 0.66 };
  },

  // Who feeds there already, `but` aside: { own } of its kind, { all } who take the same food.
  sharers(s, key, x, y, but = null) {
    const R2 = this.reach(key) ** 2, moa = this._isMoa(key), n = { own: 0, all: 0 };
    for (const a of moa ? s.moas : s.otherEntities[key] || []) {
      if (a === but || !a.alive || a._away || a._leaving || (a.pos.x - x) ** 2 + (a.pos.y - y) ** 2 > R2) continue;
      n.all++;
      if (a.speciesKey === key) n.own++;
    }
    return n;
  },
  // One animal's share of food F, with n others there.
  _share(F, n) { return F.all / (n.all + 1) + F.own / (n.own + 1); },
  // How many of a kind that food keeps, with the other kinds there as they are.
  capacity(key, F, n) {
    const each = this.each(key), rest = n.all - n.own;
    let c = 0;
    while (c < 40 && F.all / (rest + c + 1) + F.own / (c + 1) >= each) c++;
    return c;
  },

  // Whether an animal has room where it is: { ok, short, cap, here }. `short`: how many more plants it
  // would take (of its favourite, if its kind has one the player can plant).
  room(s, a) {
    const key = a.speciesKey, F = this.food(s, key, a.pos.x, a.pos.y), n = this.sharers(s, key, a.pos.x, a.pos.y, a);
    const want = this._wants(a) - this._share(F, n), own = !this._isMoa(key) || this.PLANT[key];
    const short = want <= 0 ? 0 : Math.max(1, Math.ceil(own ? want * (n.own + 1) / (this._isMoa(key) ? this.FAVOURED : 1) : want * (n.all + 1)));
    return { ok: want <= 0, short, cap: this.capacity(key, F, n), here: n.own + 1 };
  },
  PLANT: { upland_moa: 'speargrass', little_bush_moa: 'lancewood' },
  // ---- Cover ----------------------------------------------------------------------------------------------
  // A niche hides its own kind as well as feeding it (niches.cover { from, full, spot }): with `from` or
  // more grown plants of its own about it (within 60: Moa's look at the food near it, once a second), a
  // Pouākai sees a moa only from nearer to, down to `spot` of its reach among `full` of them. In view or
  // out of it: what the player plants goes on keeping its kind through the years they are away.
  // Returns that share of a Pouākai's reach; 1: no cover.
  spot(n) {
    const C = n > 0 && (this.cfg() || {}).cover;
    return !C || n < (C.from ?? 3) ? 1 : 1 - (1 - (C.spot ?? 0.3)) * Math.min(1, n / (C.full ?? 8));
  },
  // How many plants of its own stand about (x, y), as a moa there counts them; and whether one is well hidden.
  thicket(s, key, x, y) {
    let n = 0;
    for (const p of s.getNearbyPlants(x, y, 60)) if (p.alive && p.growth >= 0.5 && p.favouredSpecies === key) n++;
    return n;
  },
  hidden(m) { return (m._nicheSpot ?? 1) <= 0.5; },
  // Whether the player can make a home for this kind, with a plant or trees of its own. Only these come
  // to look a place over; the other moa, who share what grows wild, move house as they always have.
  hosts(key) { return !!(this.PLANT[key] || this.KINDS[key]); },
  _word(key, n) { return this.PLANT[key] || (this._isMoa(key) ? 'plant' : key === 'kea' ? 'alpine plant' : 'tree') + (n === 1 ? '' : 's'); },
  // The same in words: what is missing.
  shortOf(key, r) {
    const n = r.short, K = this.KINDS[key];
    if (this._isMoa(key)) return this.PLANT[key] ? `${n} more ${this.PLANT[key]} in reach` : `${n} more plant${n === 1 ? '' : 's'} to eat in reach`;
    if (K && K.food === 'high') return `${n} more plant${n === 1 ? '' : 's'} on the tops, or a pātōtara patch`;
    return `${n} more grown tree${n === 1 ? '' : 's'} in reach`;
  },

  // How many of a forest bird the quadrant's forest keeps (niches.flock { trees, least }): one to every
  // `trees` grown trees standing, whoever sowed them, up to the most its kind gathers in. A flock past
  // it sends its grown young away (QUADRANTS._spillBirds), and it may breed up to it. Null where it
  // isn't in force, or for a kind that doesn't live by the forest: those keep the flat numbers. (s: the
  // Simulation, or what a quadrant out of view holds, QUADRANTS._stateOf; q: which quadrant; more: so many trees besides.)
  flockRoom(s, key, q = QUADRANTS._in || QUADRANTS.list[QUADRANTS.here], more = 0) {
    const F = (this.cfg() || {}).flock, K = this.KINDS[key];
    if (!F || !K || K.food !== 'trees' || key === 'kakapo') return null;
    if (!q || !s) return null;
    const now = this._game().playTime;
    let R = q._forest;   // (counted afresh every five seconds)
    if (!R || now - R.at >= 300 || now < R.at) {
      R = q._forest = { at: now, trees: 0 };
      for (const p of s.plants) if (p.alive && !p.suppressed && p.growth >= 0.5 && FOREST_TREES.has(p.type)) R.trees++;
    }
    const reg = REGISTRY.getSpecies(key), most = (reg && reg.config && reg.config.maxPopulation) || 14;
    return Math.max(F.least ?? 2, Math.min(most, Math.round((R.trees + more) / F.trees)));
  },

  // A kind in the quadrant in view, for its card: [{ ok, text }], the first what it needs to stay, then to breed.
  needs(s, key) {
    const moa = this._isMoa(key), all = (moa ? s.moas.filter(m => m.speciesKey === key) : s.otherEntities[key] || []).filter(a => a.alive && !a._away && !a._leaving);
    const own = all.filter(a => !a._visit), out = [], each = this.each(key), plant = this.PLANT[key];
    const fed = own.filter(a => this.room(s, a).ok).length;
    const what = moa ? `Food in reach: ${each} plants each${plant ? `, or ${Math.ceil(each / this.FAVOURED)} ${plant}` : ''}` : key === 'kea' ? `Food in reach: ${each} plants each on the tops, or pātōtara` : `Food in reach: ${each} grown trees each`;
    out.push({ ok: own.length > 0 && fed >= own.length / 2, text: what, now: own.length ? `${fed} of ${own.length} have it` : 'none here' });
    const keeps = this.flockRoom(s, key);
    if (keeps != null) out.push({ ok: own.length <= keeps, text: `Forest for a flock: ${this.cfg().flock.trees} trees to a bird`, now: `${own.length} here, room for ${keeps}${own.length > keeps && !(this._game().freeplayFocus || []).includes(key) ? ': some will leave' : ''}` });
    if (moa && plant && this.cfg().cover) {
      const hid = own.filter(a => this.hidden(a)).length;
      out.push({ ok: own.length > 0 && hid >= own.length / 2, text: `Cover from Pouākai: ${this.cfg().cover.full ?? 8} ${plant} round it`, now: own.length ? `${hid} of ${own.length} well hidden` : '' });
    }
    const grown = (a) => moa ? a.canMateByAge() : a.mature, hens = own.filter(a => a.isFemale && grown(a)), cocks = own.filter(a => !a.isFemale && grown(a));
    const pairs = hens.filter(h => cocks.some(c => !(moa && h._isKin && h._isKin(c)))).length;
    out.push({ ok: pairs > 0, text: moa ? 'A mate that isn\'t its kin' : 'A mate', now: `${hens.length} female, ${cocks.length} male` });
    if (moa) {
      const nested = hens.filter(h => h._homeNest && h._homeNest.alive).length;
      out.push({ ok: hens.length > 0 && nested === hens.length, text: plant ? `A nest: two ${plant} patches found one` : 'A nest', now: hens.length ? `${nested} of ${hens.length} females have one` : '' });
    }
    const cal = this._calendar(key), F = (LEVEL_MECHANICS.fedClutch || {})[key];
    if (cal) {
      const best = { kaka: `surest with ${F && F.trees || 5} trees you planted near`, kokako: `surest with ${F && F.trees || 5} trees you planted near`,
                     kakapo: QUADRANTS.boom() ? 'only in a mast year, surest after a Rimu Scramble' : 'only in a mast year', kea: 'at a berry patch' }[key];
      const at = this._game().seasonManager, late = QUADRANTS.layLate(key);   // (late snow: from later in summer into autumn)
      const now = late ? (at.currentKey === 'summer' && at.progress >= late.from) || (at.currentKey === 'autumn' && at.progress <= late.into)
        : at.currentKey === cal.lay && (key !== 'kakapo' || !!s.mastYear);
      out.push({ ok: now, text: `Lays in ${late ? 'late summer and autumn' : cal.lay}${best ? `, ${best}` : ''}`, now: '' });
    }
    return out;
  },
  _calendar(key) {
    const c = this._isMoa(key) ? MOA_SPECIES[key] : (REGISTRY.getSpecies(key) || {}).config;
    return (c && c.calendar) || null;
  },
  _game() { return QUADRANTS.game; },

  // ---- Those passing through -----------------------------------------------------------------------------
  // `a` is about to cross from quadrant `from` to `n` ({ q, side }), to look it over. Only into the
  // quadrant in view: between the others they move house as they always have.
  setOut(a, from, n, why, goal = null) {
    if (!this.on() || !this.cfg().visit || !n || !n.q || n.q.i !== QUADRANTS.here || !this.hosts(a.speciesKey)) return;
    a._visit = { from: from.i, side: OPPOSITE[n.side], why, goal, at: n.q.i, until: null, ok: 0 };
  },
  // It has come over the edge. (One on its way home is home: no visit any more.)
  landed(v, q) {
    if (!v || v.going) return null;
    return Object.assign({}, v, { at: q.i, since: this._game().playTime, until: this._game().playTime + (this.cfg().visit.seasons ?? 1.25) * CONFIG.seasonDuration, ok: 0 });
  },
  tellCome(s, a, side) {
    const why = a._visit.why === 'drawn' ? `, drawn by what you planted` : '';
    s.game.addNotification(`${QUADRANTS._A(a.speciesKey)} is looking for a home, from ${QUADRANTS.said({ i: a._visit.from }) || 'the ' + side}${why}.`, 'info');
  },

  // Once a second, in every quadrant: each visitor there stays, goes home, or looks on.
  step(s, q) {
    const V = this.cfg().visit;
    if (!V) return;
    for (const m of s.moas) if (m._visit) this._look(s, q, m, V);
    for (const k in s.otherEntities) for (const b of s.otherEntities[k]) if (b._visit) this._look(s, q, b, V);
  },
  _look(s, q, a, V) {
    const v = a._visit, now = this._game().playTime;
    if (a._follow) { a._visit = null; return; }   // (taken up by the herd that goes on with the player)
    if (!a.alive || a._away || a._leaving) return;
    if (v.until == null || v.going) { a._visit = null; return; }   // (it set out and was turned back: it lives where it is)
    const r = v.room = this.room(s, a);
    // (A bird of the forest wants room in the flock too: settled where the forest keeps no more, it would only be sent on in autumn.)
    const keeps = this.flockRoom(s, a.speciesKey, q);
    v.full = keeps != null && s.otherEntities[a.speciesKey].filter(b => b.alive && !b._visit && !b._away).length >= keeps;
    v.ok = r.ok && !v.full ? v.ok + 1 : 0;
    v.best = Math.min(v.best ?? Infinity, r.short);   // (the nearest it has come to what it wants)
    const name = this._name(a.speciesKey);
    const bred = !a.isFlyer && (a.isPregnant || QUADRANTS._hasEgg(s, a));   // (she has a family here now)
    if (bred || v.ok >= (V.settle ?? 20)) {
      a._visit = null;
      q.settled = (q.settled || 0) + 1;
      s._invalidateCache();
      s.game.addNotification(`The visiting ${name} stays: ${bred ? 'it has bred here' : 'food enough'}.`, 'success');
      return;
    }
    if (now < v.until) return;
    const home = QUADRANTS.list[v.from];
    // (The reason first: the side panel's log shows only the start of a line.)
    s.game.addNotification(`${v.best ? `Wanted ${v.best} more ${this._word(a.speciesKey, v.best)}` : v.full ? 'The forest keeps no more' : 'Food enough only for a while'}: the visiting ${name} went home.`, 'info');
    q.passed = (q.passed || 0) + 1;
    a._visit = Object.assign({}, v, { going: true });
    const to = { q: home, side: v.side };
    if (a.isFlyer) QUADRANTS._flyOver(a, q, to);
    else if (!QUADRANTS._sendOver(s, q, a, to)) a._visit = null;   // (no way to the edge from here: it lives here now)
  },

  // As a season turns: one from next door comes to look at the quadrant in view, of a kind its own
  // quadrant has more than `keep` of, the likelier the more there are.
  passing(season) {
    const V = this.cfg().visit, Q = QUADRANTS, q = Q.list[Q.here];
    if (!V || !q || !(V.passing || []).includes(season)) return;
    const from = [];
    let all = 0;
    for (const o of Q._neighbours(q)) for (const [key, n] of Object.entries(this._residents(o.q.i))) {
      const spare = n - (V.keep ?? 2);
      if (spare > 0) { from.push({ o, key, spare }); all += spare; }
    }
    let r = random(all);
    for (const f of from) if ((r -= f.spare) <= 0) { this._send(f.o, q, f.key, 'passing'); return; }
  },
  _residents(i) {
    const s = QUADRANTS._stateOf(i), out = {};
    for (const m of s.moas) if (m.alive && !m._visit && this.hosts(m.speciesKey) && !QUADRANTS._small(m)) out[m.speciesKey] = (out[m.speciesKey] || 0) + 1;
    for (const k of ['kea', 'kaka', 'kokako']) { const n = (s.otherEntities[k] || []).filter(b => b.alive && b.mature && !b._visit && !b._away).length; if (n) out[k] = n; }
    return out;
  },
  // One of `key` sent over from neighbour `o` ({ q, side }: the side of `to` it lies on). False if none could go.
  _send(o, to, key, why, goal = null) {
    const Q = QUADRANTS, n = { q: to, side: OPPOSITE[o.side] };
    return Q.inside(o.q, (s) => {
      if (this._isMoa(key)) {
        const m = s.moas.filter(m => m.speciesKey === key && !m._visit && Q._free(s, m)).sort((a, b) => (a._homeNest ? 1 : 0) - (b._homeNest ? 1 : 0))[0];
        if (!m) return false;
        this.setOut(m, o.q, n, why, goal);
        if (Q._sendOver(s, o.q, m, n)) return true;
        m._visit = null;
        return false;
      }
      const b = (s.otherEntities[key] || []).find(b => b.alive && b.isFlyer && b.mature && !b._away && !b._visit && b._downhill == null);
      if (!b) return false;
      this.setOut(b, o.q, n, why, goal);
      Q._flyOver(b, o.q, n);
      return true;
    });
  },
  // The player has set down something for a kind (visit.draw { type: kind }; Forest Seed has its own,
  // QUADRANTS.forestSeeded): one of them comes from next door to see, once a year for each kind.
  planted(s, p) {
    const Q = QUADRANTS, V = this.cfg().visit, key = V && V.draw && V.draw[p.type];
    if (!key || Q._in || Q.here < 0 || !this._game()._speciesUsable(key)) return;
    const q = Q.list[Q.here], year = this._game().cycle, drawn = q.drawn || (q.drawn = {});
    if (drawn[key] === year) return;
    const from = Q._neighbours(q).map(o => ({ o, n: this._residents(o.q.i)[key] || 0 })).filter(f => f.n > (V.keep ?? 2)).sort((a, b) => b.n - a.n);
    // (Sent on the next step, not from inside the Simulation's own.)
    if (from.length) { drawn[key] = year; (this._due || (this._due = [])).push({ o: from[0].o, q, key, goal: { x: p.pos.x, y: p.pos.y, ring: 26 } }); }
  },
  sendDue() {
    while (this._due && this._due.length) {
      const d = this._due.shift();
      if (QUADRANTS.list[QUADRANTS.here] === d.q) this._send(d.o, d.q, d.key, 'drawn', d.goal);
    }
  },

  // ---- Forest Seed by its birds ------------------------------------------------------------------------------
  // How a Forest Seed set down in this quadrant spreads: { k, radius, initial, cap, n, of }; null where it
  // isn't by the birds. (The trees go by the area, so a small grove is as thick as a large one.)
  grove(s, type, def) {
    if (type !== 'forestBoost' || typeof QUADRANTS === 'undefined' || !QUADRANTS.on()) return null;
    const B = QUADRANTS.seedShare(s);
    if (!B) return null;
    return { k: B.k, n: B.n, of: B.of, radius: Math.round(def.radius * Math.sqrt(B.k)), initial: Math.ceil(def.growInitial * B.k), cap: Math.round(def.growCap * B.k) };
  },

  // ---- What the next ice will leave ---------------------------------------------------------------------------
  // The land as it will next be made: { land, year, ice }, or null if it will change no more.
  next() {
    const g = game, t = g.terrain;
    if (!t || !t.hasWorldGrid || !g._landChangeAt) return null;
    const sig = [g.cycle, t._forestSig(), t.glacialAdvance, t.mapWidth, t.seed, t._forestBuiltSig].join('|');
    if (this._next && this._next.sig === sig) return this._next.land ? this._next : null;
    let want = null, c = g.cycle + 1;
    for (; c <= g.cycle + t._quadOrder.length; c++) if ((want = g._landChangeAt(c))) break;
    const N = this._next = { sig, land: null, year: c + 1, ice: false };
    if (!want) return null;
    const land = N.land = Object.assign(Object.create(Object.getPrototypeOf(t)), t);
    land._morph = null; land._pan = null; land.features = [];
    N.ice = want.advance > (t.glacialAdvance || 0) + 1e-4;
    land.glacialAdvance = want.advance;
    if (want.zoom != null) land._setWindowSize(want.zoom);
    if (t.forestGain) land.forestGain = Object.assign({}, t.forestGain);
    land._beginForestMix();
    return N;
  },
  // The biome the ground at (x, y) of the window in view will be. (Asked at the corner of the land's own
  // cell, as the land itself will be: TerrainGenerator._heightSteps.)
  biomeNext(N, x, y) {
    const t = game.terrain, L = N.land, c = L.scale;
    const wx = Math.floor((x + t._activeOriginX) / c) * c, wy = Math.floor((y + t._activeOriginY) / c) * c;
    return L.biomeAt(L.getElevation(wx, wy), wx, wy);
  },
  _forest(b) { return !!(b && b.walkable && b.canHavePlants && (b.plantTypes || []).some(k => FOREST_TREES.has(k))); },
  // Whether a seed sown here takes (Simulation.growForestAt; forestSeed.ownGround).
  // (And on the map: sown past its edge, as it was, a tree is there for nothing to see, count or eat.)
  seedTakes(x, y, biome) {
    if (!this._game().terrain.isInBounds(x, y)) return false;
    if (this._forest(biome)) return true;
    const N = this.next();
    return !!N && this._forest(this.biomeNext(N, x, y));
  },
  // Whether what `def` leaves will still stand on ground of this biome.
  _takes(def, b) { return def.growsForest ? this._forest(b) : !!(b && b.walkable && b.canHavePlants && (!def.allowedBiomes || def.allowedBiomes.includes(b.key))); },
  // Tools that leave something for the years to come: groves, stands, and what seeds itself.
  lasts(def, type) { return !!(def.growsForest || def.matureAfterYears || (LEVEL_MECHANICS.favouredSpread || {})[type]); },

  // The ground in view that will still take what `def` leaves, as a grid over the window (step S), kept
  // until the land, the seeds sown or the tool change. The land's part of it is the same for every
  // tool, and slow to ask (some 25 ms), so it is read over a few frames (_layNext). Until then: the
  // last one for this tool, if it was of this window, or null.
  ground(type, def, S) {
    const N = this.next();
    if (!N) return null;
    const t = game.terrain, key = `${N.sig}|${type}|${t._activeOriginX},${t._activeOriginY}|${S}`;
    if (this._ground && this._ground.key === key) return this._ground;
    const of = `${type}|${t._activeOriginX},${t._activeOriginY}|${t.mapWidth}x${t.mapHeight}|${S}`, L = this._layNext(N, S), was = this._ground;
    if (!L) return was && was.of === of ? was : null;
    const { cols, rows, biomes } = L, ok = new Uint8Array(cols * rows);
    for (let i = 0; i < ok.length; i++) if (biomes[i] && this._takes(def, biomes[i])) ok[i] = 1;
    return (this._ground = { key, of, ok, cols, rows, S, N });
  },
  BUDGET: 4,   // (ms a frame)
  // The biome each point of that grid will be: { cols, rows, biomes }, or null while it is being read.
  _layNext(N, S) {
    const t = game.terrain, key = `${N.sig}|${t._activeOriginX},${t._activeOriginY}|${S}`;
    let L = this._lay;
    if (!L || L.key !== key) {
      const cols = Math.ceil(t.mapWidth / S) + 2, rows = Math.ceil(t.mapHeight / S) + 2;
      L = this._lay = { key, cols, rows, biomes: new Array(cols * rows).fill(null), r: 0, f: -1 };
    }
    if (L.r < L.rows && L.f !== frameCount) {   // (once a frame, however many ask)
      L.f = frameCount;
      for (const t0 = performance.now(); L.r < L.rows && performance.now() - t0 < this.BUDGET; L.r++) {
        const y = (L.r - 0.5) * S;
        for (let c = 0; c < L.cols; c++) { const x = (c - 0.5) * S; if (t.isInBounds(x, y)) L.biomes[L.r * L.cols + c] = this.biomeNext(N, x, y); }
      }
    }
    return L.r >= L.rows ? L : null;
  },
  _holds(G, x, y) { return !!G.ok[Math.round(y / G.S + 0.5) * G.cols + Math.round(x / G.S + 0.5)]; },

  // What a seed sown at (x, y) would come to: { grove, there, trees, any, now, held }: the trees in reach
  // already, the new ones, how much of its ground takes a seed (of 49 points) and grows forest now, and
  // the share of that which will after the ice.
  sowing(type, def, x, y) {
    const s = game.simulation, t = game.terrain, grove = this.grove(s, type, def), R = grove ? grove.radius : def.radius || 40;
    const G = this.cfg().forecast ? this.ground(type, def, PLACE_AREA_STEP) : null;
    let any = 0, now = 0, later = 0;
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
      if (i * i + j * j > 16) continue;
      const px = x + i * R / 4, py = y + j * R / 4;
      if (!t.isInBounds(px, py) || !t.isWalkable(px, py) || !t.getBiomeAt(px, py).canHavePlants) continue;
      const a = this._forest(t.getBiomeAt(px, py)), b = !!G && this._holds(G, px, py);
      if (a || b) any++;
      if (a) now++;
      if (b) later++;
    }
    const cap = grove ? grove.cap : def.growCap ?? 8;
    const there = s.getNearbyPlants(x, y, R).filter(p => p.alive && FOREST_TREES.has(p.type) && (p.pos.x - x) ** 2 + (p.pos.y - y) ** 2 <= R * R).length;
    // (No more than its ground has room for.)
    const trees = Math.max(0, Math.round(Math.min(cap - there, any * this.THICK - there)));
    return { grove, there, trees, any, now, held: !G ? 1 : any ? later / any : 0 };
  },

  // What a tool set down at (x, y) would come to: the lines by the ghost. Each { text, tone }.
  outlook(type, def, x, y) {
    const s = game.simulation, out = [], C = this.cfg();
    const G = C.forecast && this.lasts(def, type) ? this.ground(type, def, PLACE_AREA_STEP) : null;
    const { grove, there, trees, any, now, held } = def.growsForest ? this.sowing(type, def, x, y) : { trees: 0, any: 0, now: 0, held: 1 };
    if (def.growsForest) {
      out.push({ text: trees ? `About ${trees} new tree${trees === 1 ? '' : 's'}` : there ? 'As much forest as it can hold' : 'No ground here for trees', tone: 'head' });
      if (grove) out.push({ text: `${Math.min(grove.n, grove.of)} of ${grove.of} kākā and kōkako to spread it`, tone: grove.n >= grove.of ? 'good' : 'low' });
    }
    if (C.forecast && this.lasts(def, type)) {
      const N = this.next();
      if (!N) out.push({ text: 'No more ice to come: this ground stays', tone: 'good' });
      else {
        const by = `${N.ice ? 'the ice' : 'the change'} of year ${N.year}`;
        if (def.growsForest && trees && G) out.push({ text: held > 0.02 ? `${Math.max(1, Math.round(trees * held))} still standing after ${by}` : `None would outlast ${by}`, tone: held >= 0.6 ? 'good' : held > 0.02 ? 'low' : 'bad' });
        else if (G) out.push({ text: this._holds(G, x, y) ? `This ground outlasts ${by}` : `This ground is lost to ${by}`, tone: this._holds(G, x, y) ? 'good' : 'bad' });
      }
    }
    // Food for its kinds within reach of here, now and with it.
    const fed = any ? Math.round(trees * now / any) : 0;   // (those on ground forest will only reach later stand and wait)
    if (def.growsForest && C.flock) {
      const n = this.flockRoom(s, 'kaka'), will = this.flockRoom(s, 'kaka', undefined, fed);
      out.push({ text: `Forest for flocks of ${n}${will > n ? ` → ${will}` : ''}`, tone: will > n ? 'good' : 'low' });
    }
    const adds = { forestBoost: { kaka: fed, kokako: fed }, speargrass: { upland_moa: (def.plantSpawnCount || 4) * this.FAVOURED },
      lancewood: { little_bush_moa: (def.plantSpawnCount || 4) * this.FAVOURED }, patotara: { kea: (def.plantSpawnCount || 4) * this.PATCH } }[type] || {};
    for (const key in adds) {
      if (!game._speciesUsable(key)) continue;
      const F = this.food(s, key, x, y), n = this.sharers(s, key, x, y), was = this.capacity(key, F, n), will = this.capacity(key, { all: F.all, own: F.own + adds[key] }, n);
      out.push({ text: `${this._cap(this._name(key))}: food for ${was}${will > was ? ` → ${will}` : ''}${type === 'patotara' ? ' once sprouted' : ''}, ${n.own || 'none'} here`, tone: will > n.own ? 'good' : 'low' });
      if (this.PLANT[key] === type && C.cover) {
        const full = C.cover.full ?? 8, t = this.thicket(s, key, x, y), to = t + (def.plantSpawnCount || 4);
        out.push({ text: `Cover from Pouākai: ${Math.min(t, full)}${t < full ? ` → ${Math.min(to, full)}` : ''} of ${full} ${type}`, tone: to >= full ? 'good' : 'low' });
      }
    }
    return out;
  },
  _cap(w) { return w.charAt(0).toUpperCase() + w.slice(1); },

  // ---- Drawing (in the world pass) ----------------------------------------------------------------------------
  TONES: { head: [236, 240, 220], good: [168, 236, 170], low: [255, 220, 130], bad: [176, 210, 250] },

  // The gold outline and the trees' marks, with a tool in hand that leaves something standing.
  renderForecast(g, type, def) {
    if (!this.on() || !this.cfg().forecast || !this.lasts(def, type)) return;
    const A = g._placeableArea(type), G = this.ground(type, def, PLACE_AREA_STEP);
    if (!A || !A.ok || !G || G.cols !== A.cols || G.rows !== A.rows) return;
    if (this._gold == null || this._gold.a !== A || this._gold.g !== G) {
      const both = new Uint8Array(A.ok.length);
      for (let i = 0; i < both.length; i++) both[i] = A.ok[i] & G.ok[i];
      this._gold = Object.assign({ a: A, g: G }, g._traceGround(both, A.cols, A.rows, PLACE_AREA_STEP));
    }
    g._drawGroundOutline(this._gold, '255, 212, 104', 0.24);
    if (!def.growsForest) return;
    // Each tree: gold at its foot if its ground will still grow forest, ice blue if not.
    const k = Math.pow(Math.max(1, g.camera ? g.camera.zoom : 1), -0.5), ctx = drawingContext;
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineWidth = k; ctx.strokeStyle = 'rgba(10, 20, 14, 0.67)';
    for (const p of g.simulation.plants) {
      if (!p.alive || p.parentPlaceable || !FOREST_TREES.has(p.type)) continue;
      ctx.fillStyle = this._holds(G, p.pos.x, p.pos.y) ? 'rgb(255, 212, 104)' : 'rgb(150, 200, 255)';
      ctx.beginPath();
      ctx.ellipse(p.pos.x, g._groundPaintY(p.pos.x, p.pos.y), 2.5 * k, 1.8 * k, 0, 0, TWO_PI);
      ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },

  // The lines beside the ghost.
  renderOutlook(g, type, def, x, y) {
    if (!this.on()) return;
    if (this.cfg().forecast && this.lasts(def, type) && this.next() && !this.ground(type, def, PLACE_AREA_STEP)) return;   // (a few frames, the first time)
    const at = `${type}|${Math.round(x / 4)}|${Math.round(y / 4)}`;
    // (Worked out again as the pointer moves, and four times a second while it rests.)
    if (!this._look0 || this._look0.at !== at || frameCount - this._look0.f > 15) this._look0 = { at, f: frameCount, lines: this.outlook(type, def, x, y) };
    const lines = this._look0.lines;
    if (!lines.length) return;
    const R = (this.grove(g.simulation, type, def) || def).radius || 40;
    this._box(g, x, g._groundPaintY(x, y), Math.min(R, 60) + 10, lines);
  },

  // A small panel of lines beside (x, y), `gap` off it, kept inside the view.
  _box(g, x, y, gap, lines) {
    const k = Math.pow(Math.max(1, g.camera ? g.camera.zoom : 1), -0.75), sz = 7.6 * k, lh = 10.4 * k, pad = 5 * k;
    push();
    textSize(sz);
    let w = 0;
    for (const l of lines) w = Math.max(w, textWidth(l.text));
    w += pad * 2;
    // (Inside what is in view, and clear of the right-hand column in full screen.)
    const h = lh * lines.length + pad * 1.4, Z = CONFIG.viewZoom || 1;
    const from = Math.max(0, -CONFIG.viewX / Z) + 4, end = CONFIG.fullscreen && g.ui ? g.ui.columnLeft(CONFIG.viewY + Math.max(4, y - h / 2) * Z) - 8 : CONFIG.gameAreaWidth;
    const W = Math.min(g.terrain.mapWidth, (end - CONFIG.viewX) / Z) - 4;
    let left = x + gap;
    if (left + w > W) left = x - gap - w;
    if (left < from) left = Math.max(from, Math.min(W - w, x - w / 2));
    const top = Math.max(4, y - h / 2);
    noStroke();
    fill(14, 22, 18, 222);
    rect(left, top, w, h, 3 * k);
    textAlign(LEFT, CENTER);
    lines.forEach((l, i) => {
      const c = this.TONES[l.tone] || this.TONES.head;
      fill(c[0], c[1], c[2]);
      text(l.text, left + pad, top + pad * 0.7 + lh * (i + 0.5));
    });
    pop();
  },

  // Those passing through: a dashed ring at the foot of each, run down as its time does, green once it
  // has what it needs; and, with the pointer by one, what it is after.
  renderSigns(g) {
    if (!this.on() || !this.cfg().visit) return;
    const s = g.simulation, k = Math.pow(Math.max(1, g.camera ? g.camera.zoom : 1), -0.6), now = g.playTime;
    const total = (this.cfg().visit.seasons ?? 1.25) * CONFIG.seasonDuration;
    const at = g.isInGameArea(mouseX, mouseY) && !g._pointerOverChrome(mouseX, mouseY) ? g._pointerWorld(mouseX, mouseY) : null;
    let near = null, nearD = 26 * 26;
    const mark = (a) => {
      const v = a._visit;
      if (!a.alive || !v || v.until == null || v.going) return;
      const y = g._groundPaintY(a.pos.x, a.pos.y), left = Math.max(0, Math.min(1, (v.until - now) / total)), ok = v.room && v.room.ok;
      noFill();
      strokeWeight(3.4 * k); stroke(10, 20, 14, 130);
      ellipse(a.pos.x, y, 30 * k, 19 * k);
      strokeWeight(1.8 * k);
      if (ok) stroke(150, 240, 160, 240); else stroke(255, 220, 130, 235);
      drawingContext.setLineDash([4 * k, 3 * k]);
      arc(a.pos.x, y, 30 * k, 19 * k, -HALF_PI, -HALF_PI + TWO_PI * Math.max(0.02, left));
      drawingContext.setLineDash([]);
      if (at) { const d = (a.pos.x - at.x) ** 2 + (a.pos.y - at.y) ** 2; if (d < nearD) { nearD = d; near = a; } }
    };
    push();
    for (const m of s.moas) mark(m);
    for (const key in s.otherEntities) for (const b of s.otherEntities[key]) mark(b);
    pop();
    if (near && !g.selectedPlaceable && g._selected !== near) {
      this._box(g, near.pos.x, g._groundPaintY(near.pos.x, near.pos.y) - 22 * k, 18 * k, [{ text: `${this._cap(this._name(near.speciesKey))}, looking for a home`, tone: 'head' }, ...this.words(near).map(text => ({ text, tone: near._visit.room && near._visit.room.ok ? 'good' : 'low' }))]);
    }
  },

  // The card for a kind, with the pointer on its tile (MauriUI): what it needs, and which of that it has.
  renderCard(ui, key, x, y, w) {
    if (!this.on() || !(this._isMoa(key) || this.KINDS[key])) return;
    if (!this._card || this._card.key !== key || frameCount - this._card.f > 30) this._card = { key, f: frameCount, rows: this.needs(this._game().simulation, key) };
    const rows = this._card.rows, pad = 12, lh = 17, visiting = this._visiting(key);
    push();
    textAlign(LEFT, TOP);
    // (Each need on a line or two, and how it stands now on the line under.)
    const lines = [];
    smallTextSize(11);
    for (const r of rows) {
      let line = '', first = true;
      const put = () => { lines.push({ text: line, ok: r.ok, dot: first }); first = false; line = ''; };
      for (const word of r.text.split(' ')) { const t = line ? line + ' ' + word : word; if (line && textWidth(t) > w - pad * 2 - 16) { put(); line = word; } else line = t; }
      put();
      if (r.now) lines.push({ text: r.now, ok: r.ok, now: true });
    }
    if (visiting) lines.push({ text: `${visiting} more passing through`, visit: true });
    const h = pad * 2 + 22 + lines.length * lh;
    fill(25, 40, 30, 244); stroke(110, 150, 120); strokeWeight(1.5);
    rect(x, y, w, h, 8);
    noStroke();
    fill(200, 240, 210); smallTextSize(14);
    text(`What the ${this._name(key)} needs here`, x + pad, y + pad);
    smallTextSize(11);
    lines.forEach((l, i) => {
      const ly = y + pad + 22 + i * lh;
      if (l.dot) { if (l.ok) { fill(150, 225, 150); ellipse(x + pad + 5, ly + 8, 8, 8); } else { noFill(); stroke(255, 210, 120); strokeWeight(1.5); ellipse(x + pad + 5, ly + 8, 7, 7); noStroke(); } }
      if (l.visit) fill(255, 220, 130); else if (l.now) fill(150, 175, 158); else fill(215, 230, 215);
      text(l.text, x + pad + (l.visit ? 0 : 16), ly);
    });
    pop();
  },
  _visiting(key) {
    const s = this._game().simulation;
    return (this._isMoa(key) ? s.moas : s.otherEntities[key] || []).filter(a => a.alive && a.speciesKey === key && a._visit && !a._visit.going).length;
  },

  // What to say of one animal, under who it is (Game._renderSelection): what it is after, or whether
  // it has food enough where it is.
  words(a) {
    if (!this.on() || !a || !a.alive || !(this._isMoa(a.speciesKey) || this.KINDS[a.speciesKey])) return [];
    const v = a._visit, s = this._game().simulation;
    if (v && v.going) return ['on its way home'];
    if (v && v.until != null) {
      const r = v.room || this.room(s, a);
      return [r.ok ? (v.full ? 'food enough, but the forest keeps no more of them' : 'food enough here: it will stay if this lasts') : `would stay for ${this.shortOf(a.speciesKey, r)}`];
    }
    if (!this._said || this._said.a !== a || frameCount - this._said.f > 30) this._said = { a, f: frameCount, r: this.room(s, a) };
    const r = this._said.r;
    return [r.ok ? `food in reach for ${r.cap}, ${r.here} here` : `short of food: wants ${this.shortOf(a.speciesKey, r)}`]
      .concat(this.PLANT[a.speciesKey] && this.hidden(a) ? [`hidden among the ${this.PLANT[a.speciesKey]}`] : []);
  }
};
