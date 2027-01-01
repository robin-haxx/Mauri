// ============================================================================
// ECOBENCH: hundreds of runs of Endless Simulation, played by stand-ins, to tune it by
// ============================================================================
// What this is for. To see what the mode's goals, its populations and the player's tools are worth:
// the same seeds are played by stand-ins with different skills (tools/ecobench_players.js), under
// different settings, and every year of every run is written down.
//
//   node tools/ecobench.js run --name baseline             (a plan from tools/ecobench_plans.js)
//   node tools/ecobench.js run --players none,good --seeds 1-20 --years 12 --set goalGrowth.moa=2
//   node tools/ecobench.js report --name baseline          (who does how well; --by variant,player)
//   node tools/ecobench.js detail --name baseline          (where the skill tells: goals, herds, the land)
//   node tools/ecobench.js away --name tend                (what became of each quadrant while you were gone)
//   node tools/ecobench.js compare --name niche1 --pairs "react>react+niche"   (one player against another, seed by seed)
//   node tools/ecobench.js niches --name niche1            (Refugia: who has food enough, who laid, who stayed)
//
// Each run is its own Node process with the real game in it (tools/node_game.js); as many go at
// once as there are cores to spare. Results: _bench/<name>.jsonl, a line for each run (the folder
// is not for the repository). A run already in the file is not played again, so a stopped bench
// carries on where it was.
//
// A variant is a set of changes: { 'goalGrowth.moa': 2, 'cast.0.moa.upland_moa': 6,
// 'mech.maxPerSpecies': 20, 'econ.startingMauri': 120 }. A bare path is the level's dial
// (ENDLESS_SIM_DIAL), `cast` its opening populations, `mech` the level's mechanics, `econ` its
// economy, `moa` / `bird` a species' own numbers ('moa.upland_moa.calendar.every': [1, 1]).
// `rules` is the level's rule set (ENDLESS_SIM_RULES: 'first', 'tuned', 'tended'; the changes go on
// top of it), `hook` a rule not yet in the game.
// What was found with it: ENDLESS_BENCH.md.
// ============================================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '_bench');
const LEVEL = 'endless_simulation', YEAR = 14400;
const SHAPES = path.join(OUT, 'shapes.json');   // (see tools/node_game.js; learnt by the first bench)

const set = (o, p, v) => {
  const ks = Array.isArray(p) ? p : p.split('.');
  for (const k of ks.slice(0, -1)) o = o[k] == null ? (o[k] = {}) : o[k];
  o[ks[ks.length - 1]] = v;
};

// ---- One run -----------------------------------------------------------------------------------
// `seen` is what a season or a year is judged by; sampled each second in the quadrant in view.
// (zoom: a notch of the start zoom, START_ZOOM; the levels' own when left out.)
function play({ seed, player, years, set: changes = {}, hook = null, rules = null, zoom = null }) {
  const { Player } = require('./ecobench_players.js');
  const G = require('./node_game.js').boot({
    shapes: SHAPES,
    // (The level is built from the dial and the cast as its file runs: the rule set and the
    // changes are put in force there, in place of the player's choice.)
    patch: (file, src) => /level_endless_simulation\.js$/.test(file)
      ? src.replace('ENDLESS_SIM.use(ENDLESS_SIM.chosen());', 'ENDLESS_SIM.use(__rules, __dial);') : src,
    before: () => {
      globalThis.__rules = rules || 'first';
      globalThis.__dial = (dial, cast) => {
        for (const p in changes) {
          const ks = p.split('.');
          if (ks[0] === 'cast') set(cast, ks.slice(1), changes[p]);
          else if (!['mech', 'econ', 'moa', 'bird', 'level'].includes(ks[0])) set(dial, ks, changes[p]);
        }
      };
    }
  });
  // (Only the second screen and the stand-ins that waste use Math.random: theirs is seeded too.)
  let s = seed * 7919 + 13; Math.random = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff; };

  G.start(LEVEL, seed, () => {
    const L = game.currentLevel;
    if (zoom != null) game._replayZoom = zoom;
    for (const p in changes) {
      const ks = p.split('.');
      if (ks[0] === 'mech') { set(L.mechanics, ks.slice(1), changes[p]); if (LEVEL_MECHANICS !== L.mechanics) set(LEVEL_MECHANICS, ks.slice(1), changes[p]); }
      if (ks[0] === 'econ') { set(L.economy, ks.slice(1), changes[p]); }
      if (ks[0] === 'level') { set(L, ks.slice(1), changes[p]); }
      if (ks[0] === 'moa') set(MOA_SPECIES, ks.slice(1), changes[p]);
    }
    for (const h of [].concat(hook || [])) require('./ecobench_plans.js').HOOKS[h](G);
  });

  const sim = game.simulation, P = new Player(player), out = { seed, player, years: [], lost: null };
  // Deaths and hunts, told apart by kind and by whether anyone was watching.
  const isMoa = (k) => YEAR_CROSSING.isMoa(k);
  let Y = null;
  const here = () => !QUADRANTS.on() || !QUADRANTS._in;
  const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
  const proto = Simulation.prototype, wrap = (name, before, after) => {
    const f = proto[name];
    proto[name] = function (...a) { const b = before ? before.apply(this, a) : null; const r = f.apply(this, a); if (after) after.call(this, b, ...a); return r; };
  };
  wrap('handleEagleCatch', (e, m) => m.alive, (was, e, m) => { if (Y && was) bump(here() ? (m.alive ? Y.spared : Y.hunted) : Y.away, (here() ? '' : m.alive ? 'spared ' : 'hunted ') + m.speciesKey); });
  wrap('handleEagleCatchFlyer', (e, m) => m.alive, (was, e, m) => { if (Y && was && here() && !m.alive) bump(Y.hunted, m.speciesKey); });
  wrap('onEagleStartHunt', null, function (_, e, t) { if (Y && here() && t) bump(Y.hunts, t.speciesKey); });
  wrap('_hatchRewardFor', null, function (_, k) { if (Y && here()) bump(Y.hatched, k); });
  // (An egg laid at a nest the player founded.)
  const lay = Moa.prototype.layEgg;
  Moa.prototype.layEgg = function (s2, m2) {
    const n = s2.eggs.length; lay.call(this, s2, m2);
    if (Y && here()) for (const e of s2.eggs.slice(n)) { bump(Y.laid, this.speciesKey); if (s2.nestingSites.some(x => x.alive && x.playerMade && Math.hypot(x.pos.x - e.pos.x, x.pos.y - e.pos.y) < x.radius)) Y.atFounded++; }
  };
  const starve = Moa.prototype.behave;
  Moa.prototype.behave = function (...a) { const was = this.alive; starve.apply(this, a); if (was && !this.alive && this.causeOfDeath === 'starved' && Y) { bump(here() ? Y.starved : Y.away, (here() ? '' : 'starved ') + this.speciesKey); qBump('starved', this.speciesKey); } };
  // (Each quadrant's own: what died there and how, this year.)
  let QD = null;
  const qBump = (what, k) => { if (!QD || !QUADRANTS.list) return; const i = QUADRANTS._in ? QUADRANTS._in.i : QUADRANTS.here; if (i < 0) return; const o = QD[i] || (QD[i] = {}); bump(o[what] || (o[what] = {}), k); };
  const caught = proto.handleEagleCatch;
  proto.handleEagleCatch = function (e, m, ...more) { const was = m.alive; const r = caught.call(this, e, m, ...more); if (was && !m.alive) qBump('hunted', m.speciesKey); return r; };
  // (A nest the kea took, Simulation.keaTakeNest: whose, and whether it was in view.)
  const take = proto.keaTakeNest;
  if (take) proto.keaTakeNest = function (site, ...a) { const r = take.call(this, site, ...a); if (r && Y) bump(Y.taken || (Y.taken = {}), (here() ? '' : 'away ') + (site.forSpecies || 'moa')); return r; };
  const join = YEAR_CROSSING.join;
  // (Made up as the year turns, before it opens: the year's herd brought to its floor in view, and the
  // quiet returns out of it. Counted into the year that opens next, as madeUp.)
  let made0 = {};
  YEAR_CROSSING.join = function (s2, key, n, herd) { const made = join.call(this, s2, key, n, herd); if (Y) bump(here() ? Y.rescued : Y.away, (here() ? '' : 'rescued ') + key, made); else if (made) bump(made0, (here() ? '' : 'away ') + key, made); return made; };

  const counts = () => QUADRANTS._counts(sim);
  const births = () => Object.assign({}, sim.stats.birthsBySpecies);
  const bornAll = () => { const c = {}; for (const q of QUADRANTS.list) { const b = q.i === QUADRANTS.here ? sim.stats.birthsBySpecies : q.stats.birthsBySpecies; for (const k in b) bump(c, k, b[k]); } return c; };
  // Each quadrant as the year closes: who lives there, what was born and died there this year, and
  // what the player has left in it (nests founded, trees sown, stands planted, food standing).
  const quads = () => QUADRANTS.list.map(q => QUADRANTS.inside(q, s2 => {
    const b = q.i === QUADRANTS.here ? sim.stats.birthsBySpecies : q.stats.birthsBySpecies, born = {};
    for (const k in b) if (b[k] - ((Y.qBorn0[q.i] || {})[k] || 0)) born[k] = b[k] - ((Y.qBorn0[q.i] || {})[k] || 0);
    const moa = s2.moas.filter(m => m.alive), hungry = moa.length ? Math.round(moa.reduce((a, m) => a + m.hunger, 0) / moa.length) : 0;
    const food = s2.plants.filter(p => p.alive && !p.matured && !p.dormant && p.growth > 0.5 && !p.winterInedible).length;
    const fav = {}; for (const p of s2.plants) if (p.alive && p.favouredSpecies && !p.matured) bump(fav, p.favouredSpecies);
    const nests = {}; for (const n of s2.nestingSites) if (n.alive) bump(nests, (n.playerMade ? 'made ' : '') + n.forSpecies);
    // (Under Refugia: how many of each kind there have food enough within reach, and how many are there.)
    const room = {};
    if (NICHES.on()) for (const a of moa.concat(...['kea', 'kaka', 'kokako', 'kakapo'].map(k => (s2.otherEntities[k] || []).filter(b => b.alive && !b._away)))) { const o = room[a.speciesKey] || (room[a.speciesKey] = [0, 0]); o[1]++; if (NICHES.room(s2, a).ok) o[0]++; }
    // (And how many are hidden among their own plants: NICHES.spot, a Pouākai seeing half as far or less.)
    const hid = {}; for (const m of moa) if (NICHES.PLANT[m.speciesKey]) { const o = hid[m.speciesKey] || (hid[m.speciesKey] = [0, 0]); o[1]++; if (NICHES.hidden(m)) o[0]++; }
    return { i: q.i, room, hid, settled: q.settled || 0, passed: q.passed || 0, n: QUADRANTS._counts(s2), born, died: QD[q.i] || {}, hungry, food, plants: s2.plants.length, fav, nests,
      sown: s2.plants.filter(p => p.alive && p.sown).length, stands: s2.placeables.filter(p => p.alive && p.def && p.def.matureAfterYears).length,
      young: moa.filter(m => !m.canMateByAge()).length, eagles: s2.countAliveEagles() };
  }));
  const world = () => { const c = {}; for (const q of QUADRANTS.list) QUADRANTS.inside(q, s2 => { const n = QUADRANTS._counts(s2); for (const k in n) bump(c, k, n[k]); }); return c; };
  const open = () => {
    const moa = P.focusMoa(), bird = P.focusBird();
    Y = { year: game.cycle + 1, quad: QUADRANTS.here, moa, bird: bird || null, mast: !!game._isMastYear(), mastGoalYear: !!game._mastGoalActive,
      open: counts(), came: QUADRANTS.last ? QUADRANTS.last.came : 0, joined: QUADRANTS.last ? QUADRANTS.last.joined : 0,
      hunts: {}, hunted: {}, spared: {}, starved: {}, rescued: {}, away: {}, hatched: {}, laid: {}, atFounded: 0, bornAll: bornAll(),
      eggs: sim.eggs.filter(e => e.alive && !e.hatched && e.parentSpecies === moa).length, trees0: sim.countForestTrees ? sim.countForestTrees() : 0, glade: null, winterHunger: 0,
      goals: game.goals.map(g => ({ n: g.name, at: null })), seasons: [], sample: { n: 0, bal: 0, avg: 0, minMoa: 99, minBird: 99, hid: 0, hunger: 0 },
      earned: game.mauri.totalEarned, earnedBy: Object.assign({}, game.mauri.earnedBy || {}), spentAt: game.mauri.totalSpent, born: births(), nests0: sim.stats.nestingSitesMade || 0, mauri0: game.mauri.mauri, tools0: Object.assign({}, P.spent) };
    Y.madeUp = made0; made0 = {}; Y.hard = QUADRANTS.hardStep ? QUADRANTS.hardStep() : 0;
    Y.returned = QUADRANTS.list.reduce((a, q) => a + (q.returned || 0), 0);
    QD = {}; Y.qBorn0 = QUADRANTS.list.map(q => Object.assign({}, q.i === QUADRANTS.here ? sim.stats.birthsBySpecies : q.stats.birthsBySpecies));
    // How the herd and flock stood here when the view last left.
    const q = QUADRANTS.list[QUADRANTS.here];
    Y.left = q && q.left ? { moa: q.left[moa] || 0, bird: bird ? q.left[bird] || 0 : 0 } : null;
  };
  const close = () => {
    const b = births(), born = {};
    for (const k in b) if (b[k] - (Y.born[k] || 0)) born[k] = b[k] - (Y.born[k] || 0);
    Y.born = born; Y.close = counts();
    const all = bornAll(); for (const k in all) all[k] -= Y.bornAll[k] || 0; Y.bornAll = all;
    const herd = sim.moas.filter(m => m.alive && m.speciesKey === Y.moa);
    Y.hens = herd.filter(m => m.isFemale && m.canMateByAge()).length; Y.young = herd.filter(m => !m.canMateByAge()).length;
    Y.homes = sim.nestingSites.filter(n => n.alive && n.forSpecies === Y.moa).length;
    Y.followers = sim.moas.filter(m => m.alive && m._follow && !QUADRANTS._small(m)).length;
    const by = {}; for (const k in game.mauri.earnedBy || {}) { const d = Math.round(game.mauri.earnedBy[k] - (Y.earnedBy[k] || 0)); if (d) by[k] = d; }
    Y.earnedBy = by;
    Y.earned = Math.round(game.mauri.totalEarned - Y.earned); Y.spent = Math.round(game.mauri.totalSpent - Y.spentAt); delete Y.spentAt;
    Y.mauri = Math.round(game.mauri.mauri); Y.mauri0 = Math.round(Y.mauri0);
    Y.nests = (sim.stats.nestingSitesMade || 0) - Y.nests0; delete Y.nests0;
    const t = {}; for (const k in P.spent) if (P.spent[k] - (Y.tools0[k] || 0)) t[k] = P.spent[k] - (Y.tools0[k] || 0);
    Y.tools = t; delete Y.tools0;
    if (Y.mastGoalYear) Y.mastGoal = !!game._mastGoalReached;
    const S = Y.sample; for (const k of ['bal', 'avg', 'hid', 'hunger']) S[k] = +(S[k] / Math.max(1, S.n)).toFixed(2);
    Y.trees = sim.countForestTrees ? sim.countForestTrees() : 0;
    Y.eagles = sim.countAliveEagles();
    Y.world = world();
    Y.quads = quads();
    delete Y.qBorn0;
    out.years.push(Y); Y = null;
  };

  let frame = 0, cycle = -1, turn = -1;
  const limit = years * YEAR + 20000;
  while (game.state === GAME_STATE.PLAYING && frame < limit) {
    // (The year is over once its pan begins; the next is open once it has settled.)
    G.step(); frame++;
    // (The kōkako stretch goal wins the run, on a card that waits for Keep playing: count it, and play on.)
    if (game._thrivingCard) { out.won = game._thrivingYear; game._keepPlayingThriving(); }
    if (Y && game.cycle !== Y.year - 1) {   // (missed the boundary: shouldn't happen)
      Y = null;
    }
    if (!Y && !game._yearTransition && game.cycle !== cycle && QUADRANTS.here >= 0) { cycle = game.cycle; turn = sim.seasonTurns; if (cycle >= years) break; open(); }
    if (!Y) continue;
    if (sim.seasonTurns !== turn) { turn = sim.seasonTurns; Y.seasons.push(counts()); }
    if (frame % 30 === 0) P.step();
    if (frame % 60 === 0) {
      const S = Y.sample, es = game.ecosystemStats(); S.n++; S.bal += es.balance; S.avg += es.avgPop;
      const herd = sim.moas.filter(m => m.alive && m.speciesKey === Y.moa);
      S.minMoa = Math.min(S.minMoa, herd.length); if (Y.bird) S.minBird = Math.min(S.minBird, sim.getSpeciesCount(Y.bird));
      S.hunger += herd.length ? herd.reduce((a, m) => a + m.hunger, 0) / herd.length : 0;
      if (game.seasonManager.currentKey === 'winter') {
        Y.winterHunger = Math.max(Y.winterHunger, herd.length ? Math.round(herd.reduce((a, m) => a + m.hunger, 0) / herd.length) : 0);
        if (Y.glade == null && game.seasonManager.progress > 0.2) { const g = sim.placeables.filter(p => p.alive && p.scenery); Y.glade = herd.filter(m => g.some(x => x.isInRange(m.pos))).length; Y.gladeOf = herd.length; }
      }
      S.hid += herd.length ? herd.filter(m => m.inShelter).length / herd.length : 0;
    }
    game.goals.forEach((g, i) => { if (g.achieved && Y.goals[i] && Y.goals[i].at == null) Y.goals[i].at = +(((sim.seasonTurns || 0) % 4 + game.seasonManager.progress) / 4).toFixed(2); });
    // The last frame of the year: spring all but over.
    if (game.seasonManager.currentKey === 'spring' && game.seasonManager.progress > 0.9985) close();
  }
  if (game.state === GAME_STATE.LOST) { out.lost = game.gameOverReason; if (Y) { Y.lost = true; close(); } }
  // (Stopped neither lost nor played out: shouldn't happen. Say where it stood.)
  if (game.state !== GAME_STATE.LOST && cycle < years) out.stuck = { state: game.state, cycle: game.cycle, last: cycle, frame };
  out.kept = game._yearsKept ? game._yearsKept() : game._yearsSurvived;
  out.survived = out.years.filter(y => !y.lost).length;
  out.did = P.did; out.frames = frame; out.score = game.currentLevel.scoreFormula ? Math.round(game.currentLevel.scoreFormula(game._scoreContext())) : 0;
  return out;
}

// ---- Many at once --------------------------------------------------------------------------------
const id = (j) => `${j.variant}|${j.player}|${j.seed}`;
function read(name) {
  const f = path.join(OUT, name + '.jsonl');
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
}
async function runAll(name, jobs, { procs = Math.max(1, os.cpus().length - 2) } = {}) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name + '.jsonl');
  const have = new Set(read(name).map(id)), todo = jobs.filter(j => !have.has(id(j)));
  console.log(`${name}: ${todo.length} runs to play (${jobs.length - todo.length} already there), ${procs} at once`);
  if (todo.length && !fs.existsSync(SHAPES)) await new Promise(r => fork(__filename, ['--learn'], { stdio: 'inherit' }).on('exit', r));
  const t0 = Date.now(); let done = 0, bad = 0;
  const next = () => new Promise((resolve) => {
    const job = todo.shift();
    if (!job) return resolve(false);
    const p = fork(__filename, ['--one'], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], execArgv: ['--max-old-space-size=900'] });
    let err = '', got = false;
    p.stderr.on('data', d => { err += d; });
    p.on('message', (r) => { got = true; fs.appendFileSync(file, JSON.stringify(Object.assign({ variant: job.variant }, r)) + '\n'); });
    p.on('exit', () => {
      done++;
      if (!got) { bad++; if (bad <= 3) console.log(`FAILED ${id(job)}\n${err.slice(0, 900)}`); }
      if (done % 50 === 0) console.log(`${done} played, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
      resolve(true);
    });
    p.send(job);
  });
  await Promise.all(Array.from({ length: procs }, async () => { while (await next()); }));
  console.log(`${name}: done, ${done} played, ${bad} failed, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  if (bad) process.exitCode = 1;   // (a bench with holes in it must not pass for a whole one)
}

const range = (s) => String(s).split(',').flatMap(p => { const [a, b] = p.split('-').map(Number); return b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a]; });
const jobsOf = (plan) => {
  const jobs = [];
  for (const seed of range(plan.seeds)) for (const [variant, v] of Object.entries(plan.variants || { now: {} })) for (const player of (v.players || plan.players)) {
    const { players, hook, rules, zoom, ...rest } = v;
    jobs.push({ variant, player, seed, years: plan.years || 12, set: 'set' in rest ? rest.set : rest, hook: hook || null, rules: rules || null, zoom: zoom ?? null });
  }
  return jobs;
};

// Where the skill tells: each kind of goal, the herds a year opens with, the land after 4, 8 and 12 years.
function detail(name) {
  const runs = read(name), avg = a => a.length ? mean(a) : NaN;
  const f = (x, d = 1, w = 6) => (Number.isFinite(x) ? x.toFixed(d) : '-').padStart(w);
  const type = n => /nest/.test(n) ? 'found' : /caught/.test(n) ? 'guard' : /Moa/.test(n) ? 'grow' : 'bird';
  console.log('variant / player'.padEnd(24) + ' years  goals/yr | % met: grow guard found bird  mast | opens: yr 1-4  5-8  9-12  closes | focus moa in the land after 4, 8, 12 | caught a yr  score');
  for (const v of [...new Set(runs.map(r => r.variant))]) for (const p of [...new Set(runs.map(r => r.player))]) {
    const R = runs.filter(r => r.variant === v && r.player === p); if (!R.length) continue;
    const ys = R.flatMap(r => r.years), whole = ys.filter(y => !y.lost), goals = ys.flatMap(y => y.goals);
    const met = t => { const a = goals.filter(g => type(g.n) === t); return f(a.length ? a.filter(g => g.at != null).length / a.length * 100 : NaN, 0); };
    const third = ys.filter(y => y.year % 4 === 3), mast = third.length ? third.filter(y => y.bird === 'kakapo').length / third.length * 100 : NaN;
    const opens = (a, b) => f(avg(ys.filter(y => y.year >= a && y.year <= b).map(y => y.open[y.moa] || 0)));
    const land = n => f(avg(R.map(r => { const y = r.years[n - 1]; return y && !y.lost ? (y.world.upland_moa || 0) + (y.world.little_bush_moa || 0) : 0; })), 0);
    console.log((v + ' / ' + p).padEnd(24) + f(avg(R.map(r => r.survived))) + f(avg(R.map(r => r.years.flatMap(y => y.goals).filter(g => g.at != null).length / r.years.length)), 2, 10)
      + ' |       ' + met('grow') + met('guard') + met('found') + met('bird') + f(mast, 0) + ' |       ' + opens(1, 4) + opens(5, 8) + opens(9, 12) + f(avg(whole.map(y => y.close[y.moa] || 0)), 1, 7)
      + ' | ' + land(4) + land(8) + land(12) + '                  |' + f(avg(whole.map(y => y.hunted[y.moa] || 0)), 2, 9) + f(avg(R.map(r => r.score)), 0, 9));
  }
}

// What became of a quadrant while the view was away: its own moa (upland in the east, little bush
// in the west) from the year you left it to the year you came back, and what was born and died
// there meanwhile, by variant and player. Needs runs of 5 years or more.
function away(name) {
  const runs = read(name), zone = ['upland_moa', 'little_bush_moa', 'little_bush_moa', 'upland_moa'];
  const f = (x, d = 1, w = 7) => (Number.isFinite(x) ? x.toFixed(d) : '-').padStart(w);
  const cols = [['left', 'left'], ['n1', '1 yr'], ['n2', '2 yr'], ['n3', '3 yr'], ['back', 'back'], ['born', 'born/yr'], ['starved', 'starved'], ['hunted', 'hunted'],
    ['fav', 'fav.plants'], ['made', 'nests'], ['stands', 'stands'], ['opens', 'opens']];
  console.log('variant / player'.padEnd(30) + ' visits' + cols.map(c => c[1].padStart(c[1].length > 6 ? c[1].length + 1 : 7)).join(''));
  for (const v of [...new Set(runs.map(r => r.variant))]) for (const p of [...new Set(runs.map(r => r.player))]) {
    const R = runs.filter(r => r.variant === v && r.player === p); if (!R.length) continue;
    const a = {}; const add = (k, x) => (a[k] || (a[k] = [])).push(x);
    for (const r of R) for (let vy = 0; vy + 4 < r.years.length; vy++) {
      const vis = r.years[vy], ret = r.years[vy + 4], q = vis.quad, z = zone[q];
      if (vis.lost || ret.lost || ret.quad !== q || !ret.left) continue;
      add('left', ret.left.moa); add('back', (ret.open[z] || 0) - (ret.came || 0) - (ret.joined || 0)); add('opens', ret.open[z] || 0);
      for (let k = 1; k <= 3; k++) {
        const Q = r.years[vy + k].quads && r.years[vy + k].quads[q]; if (!Q) continue;
        add('n' + k, Q.n[z] || 0); add('born', Q.born[z] || 0); add('starved', (Q.died.starved || {})[z] || 0); add('hunted', (Q.died.hunted || {})[z] || 0);
        add('fav', Q.fav[z] || 0); add('made', Q.nests['made ' + z] || 0); add('stands', Q.stands);
      }
    }
    console.log((v + ' / ' + p).padEnd(30) + String((a.left || []).length).padStart(7) + cols.map(c => f(a[c[0]] && a[c[0]].length ? mean(a[c[0]]) : NaN, 1, c[1].length > 6 ? c[1].length + 1 : 7)).join(''));
  }
  console.log('(left: the quadrant\'s own moa as the view went on; 1-3 yr: at the close of each year away; back: there before the followers came; born, starved, hunted: a year away)');
}

// ---- The report ----------------------------------------------------------------------------------
const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? (b.length % 2 ? b[b.length >> 1] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2) : 0; };
// What one run came to. `full`: how many years the bench let it go on for.
function summary(r) {
  const ys = r.years, whole = ys.filter(y => !y.lost), g = ys.flatMap(y => y.goals);
  const grow = (k) => mean(whole.filter(y => y[k] && y.close).map(y => (y.close[y[k]] || 0) - (y.open[y[k]] || 0)));
  return { survived: r.survived, score: r.score, goals: g.filter(x => x.at != null).length, perYear: g.length ? g.filter(x => x.at != null).length / ys.length : 0,
    share: g.length ? g.filter(x => x.at != null).length / g.length : 0, moaUp: grow('moa'), birdUp: grow('bird'),
    herd: mean(whole.map(y => y.close[y.moa] || 0)), earned: mean(whole.map(y => y.earned)), bank: mean(whole.map(y => y.mauri)), bal: mean(ys.map(y => y.sample.bal)) };
}
function report(name, by = ['variant', 'player']) {
  const runs = read(name), groups = new Map();
  for (const r of runs) { const k = by.map(b => r[b]).join(' / '); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  const pad = (s, n) => String(s).padEnd(n), num = (x, d = 1) => x.toFixed(d).padStart(7);
  console.log(pad(by.join(' / '), 30) + ['runs', 'years', 'median', 'goals', 'met %', 'herd', 'moa +', 'bird +', 'earned', 'bank', 'balance', 'score'].map(h => h.padStart(7)).join(' '));
  for (const [k, rs] of groups) {
    const s = rs.map(summary), m = (f) => mean(s.map(x => x[f]));
    console.log(pad(k, 30) + [String(rs.length).padStart(7), num(m('survived')), num(med(s.map(x => x.survived))), num(m('goals')), num(m('share') * 100, 0), num(m('herd')), num(m('moaUp'), 2), num(m('birdUp'), 2), num(m('earned'), 0), num(m('bank'), 0), num(m('bal'), 2), num(m('score'), 0)].join(' '));
  }
}

// Two ways of playing on the same seeds, one against the other: what the second gains over the first,
// seed by seed, and how sure that is (the middle 90% of 4000 redrawings of the seeds: a gain whose
// range has nought in it is no more than luck might give).
//   node tools/ecobench.js compare --name niche1 --pairs "react>react+niche,react+scatter>react+niche"
//   (a side is a player, or variant/player)
const MEASURES = [
  ['years lived', r => r.survived],
  ['goals met', r => r.years.flatMap(y => y.goals).filter(g => g.at != null).length],
  ['% goals met', r => { const g = r.years.flatMap(y => y.goals); return g.length ? g.filter(x => x.at != null).length / g.length * 100 : 0; }],
  // (Of the land as each year closes, over the years both lived.)
  ['the year\'s moa', (r, n) => mean(r.years.slice(0, n).map(y => (y.close || {})[y.moa] || 0))],
  ['its bird', (r, n) => mean(r.years.slice(0, n).filter(y => y.bird).map(y => (y.close || {})[y.bird] || 0))],
  ['zone moa, land', (r, n) => mean(r.years.slice(0, n).map(y => (y.world.upland_moa || 0) + (y.world.little_bush_moa || 0)))],
  ['all moa, land', (r, n) => mean(r.years.slice(0, n).map(y => Object.keys(y.world).filter(k => /moa/.test(k)).reduce((a, k) => a + y.world[k], 0)))],
  ['forest birds, land', (r, n) => mean(r.years.slice(0, n).map(y => (y.world.kaka || 0) + (y.world.kokako || 0)))],
  ['mauri earned/yr', (r, n) => mean(r.years.slice(0, n).map(y => y.earned))],
  ['mauri spent/yr', (r, n) => mean(r.years.slice(0, n).map(y => y.spent))],
  ['score', r => r.score]
];
function compare(name, pairs) {
  const runs = read(name), first = runs[0] && runs[0].variant;
  const side = (k) => { const i = k.indexOf('/'), v = i < 0 ? first : k.slice(0, i), p = i < 0 ? k : k.slice(i + 1); return new Map(runs.filter(r => r.variant === v && r.player === p).map(r => [r.seed, r])); };
  let q = 12345; const rnd = () => (q = (Math.imul(q, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  for (const pair of pairs) {
    const [a, b] = pair.split('>'), A = side(a), B = side(b), seeds = [...A.keys()].filter(k => B.has(k));
    console.log(`\n${b}  against  ${a}   (${seeds.length} seeds)`);
    if (!seeds.length) continue;
    for (const [what, of] of MEASURES) {
      const va = [], vb = [], d = [];
      for (const k of seeds) { const x = A.get(k), y = B.get(k), n = Math.max(1, Math.min(x.years.length, y.years.length)); va.push(of(x, n)); vb.push(of(y, n)); d.push(vb[vb.length - 1] - va[va.length - 1]); }
      const m = []; for (let i = 0; i < 4000; i++) { let t = 0; for (let j = 0; j < d.length; j++) t += d[(rnd() * d.length) | 0]; m.push(t / d.length); }
      m.sort((x, y) => x - y);
      const lo = m[200], hi = m[3799];
      console.log('  ' + what.padEnd(20) + mean(va).toFixed(1).padStart(8) + ' -> ' + mean(vb).toFixed(1).padStart(7) + '   gain ' + (mean(d) >= 0 ? '+' : '') + mean(d).toFixed(2).padEnd(7) + ` (${lo.toFixed(1)} to ${hi.toFixed(1)})` + (lo > 0 || hi < 0 ? '  *' : ''));
    }
  }
}
// What the niches come to, player by player: who has food enough, what killed the moa, whether hens laid,
// and what became of those passing through.
function niches(name) {
  const runs = read(name), f = (x, d = 0, w = 8) => (Number.isFinite(x) ? x.toFixed(d) : '-').padStart(w);
  console.log('variant / player'.padEnd(28) + 'fed: moa    year\'s     kea    kaka  kokako | starved  hunted | hens  nested    laid hatched | settled   of all | trees  sown');
  for (const v of [...new Set(runs.map(r => r.variant))]) for (const p of [...new Set(runs.map(r => r.player))]) {
    const R = runs.filter(r => r.variant === v && r.player === p); if (!R.length) continue;
    const ys = R.flatMap(r => r.years.filter(y => !y.lost && y.quads)), sum = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);
    const fed = (keys) => { let ok = 0, n = 0; for (const y of ys) for (const q of y.quads) for (const k of Object.keys(q.room || {})) if (keys(k, y, q)) { ok += q.room[k][0]; n += q.room[k][1]; } return n ? ok / n * 100 : NaN; };
    const per = (g) => mean(ys.map(g)), last = R.map(r => r.years.filter(y => y.quads).slice(-1)[0]).filter(Boolean);
    const settled = last.map(y => y.quads.reduce((a, q) => a + (q.settled || 0), 0)), passed = last.map(y => y.quads.reduce((a, q) => a + (q.passed || 0), 0));
    console.log((v + ' / ' + p).padEnd(28) + f(fed(k => /moa/.test(k))) + f(fed((k, y, q) => k === y.moa && q.i === y.quad), 0, 10) + f(fed(k => k === 'kea')) + f(fed(k => k === 'kaka')) + f(fed(k => k === 'kokako'))
      + ' |' + f(per(y => y.starved[y.moa] || 0), 2) + f(per(y => y.hunted[y.moa] || 0), 2) + ' |' + f(per(y => y.hens), 1, 5) + f(per(y => Math.min(y.hens, y.homes * 2)), 1) + f(per(y => y.laid[y.moa] || 0), 1) + f(per(y => y.hatched[y.moa] || 0), 1)
      + ' |' + f(mean(settled), 1) + f(sum(settled) / Math.max(1, sum(settled) + sum(passed)) * 100, 0) + '% |' + f(per(y => mean(y.quads.map(q => (y.trees || 0)))), 0, 6) + f(per(y => y.quads.reduce((a, q) => a + q.sown, 0)), 0, 6));
  }
  console.log('(fed: % with food enough in reach as each year closes, the whole land; year\'s: the year\'s moa in view. The middle columns: the year\'s moa in view, a year. settled: visitors a run.)');
}

module.exports = { play, read, summary, mean, med, range, compare, niches, OUT };

if (process.argv[2] === '--one') {
  process.on('message', (job) => { const r = play(job); process.send(r, () => process.exit(0)); });
} else if (process.argv[2] === '--learn') {
  require('./node_game.js').boot().learnShapes(SHAPES, LEVEL);
} else if (require.main === module) {
  const a = {}; const argv = process.argv.slice(3);
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) { const k = argv[i].slice(2), v = argv[i + 1]; if (k === 'set') { const [p, x] = v.split('='); (a.set || (a.set = {}))[p] = JSON.parse(x); } else a[k] = v; i++; }
  if (process.argv[2] === 'run') {
    const plan = a.name && !a.players ? require('./ecobench_plans.js').PLANS[a.name] : { players: (a.players || 'none,good').split(','), seeds: a.seeds || '1-10', years: +(a.years || 12), variants: { [a.variant || 'now']: { set: a.set || {}, rules: a.rules || null } } };
    if (!plan) { console.error('No such plan: ' + a.name); process.exit(1); }
    if (a.seeds) plan.seeds = a.seeds;
    runAll(a.name || 'try', jobsOf(plan), a.procs ? { procs: +a.procs } : {}).then(() => report(a.name || 'try'));
  } else if (process.argv[2] === 'report') report(a.name || 'try', a.by ? a.by.split(',') : undefined);
  else if (process.argv[2] === 'detail') detail(a.name || 'try');
  else if (process.argv[2] === 'away') away(a.name || 'try');
  else if (process.argv[2] === 'compare') compare(a.name || 'try', (a.pairs || '').split(',').filter(Boolean));
  else if (process.argv[2] === 'niches') niches(a.name || 'try');
  else console.log('node tools/ecobench.js run|report --name <plan>');
}
