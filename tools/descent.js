// ============================================================================
// THE WINTER DESCENT, TAKEN APART: which rule brings the moa downhill?
// ============================================================================
// What this is for. Three separate rules in Endless Simulation can bring a moa down to the forest
// in winter. This plays the same land with each of them on or off, with nobody playing, and measures
// how far the moa came down. Written for the exegesis; how it works and what it found: descent.md.
//
//   food    winter takes the food off the high ground (SEASONS' plant numbers, winterInedibility,
//           forestContraction, the glades' green margin), and a hungry moa with little to eat near
//           it moves on. A cause: nothing in it says which way to go.
//   band    each season has a height the moa like, averaged with their kind's own (SEASONS'
//           preferredElevation; Moa.shouldMigrate, findMigrationTarget). A nudge toward a height.
//   glade   on a set day in autumn the herds are sent to a glade, and in spring home again
//           (QUADRANTS._toGlades, _toHomes). An order. Free Play has none.
//
//   node tools/descent.js run                                  (every arm, seeds 21-44, 2 years)
//   node tools/descent.js run --level freeplay_kahurangi
//   node tools/descent.js run --seeds 1-8 --arms food,none --years 1
//   node tools/descent.js report [--level ...]                 (the tables again, from the saved runs)
//   node tools/descent.js refuge [--level ...] [--seeds 21-26] (the share of forest trees that bear)
//   node tools/descent.js ice [--seeds 21-28] [--years 13]     (the forest as the ice comes, year by year)
//
// An arm is the rules left ON, joined with +: `food+band+glade` is the game as built, `none` has
// none of them. Each run is its own process with the real game in it (tools/node_game.js). Runs are
// kept in tests/descent/<level>.jsonl, one line each; one already there is not played again.
// No game file is changed: a rule is switched off in the running copy only.
// ============================================================================
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork, execSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'tests', 'descent');
const SHAPES = path.join(ROOT, '_bench', 'shapes.json');   // (only speed: see tools/node_game.js)
const YEAR = 14400, LAYERS = ['food', 'band', 'glade'];
const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;

// ---- Switching a rule off -----------------------------------------------------------------------
// Before the land is made: the numbers a rule reads.
function offBefore(G, off) {
  G.run('globalThis.__S = SEASONS;');
  if (off('food')) {
    // Every season's plants are spring's, and none lies dormant. (Hunger still rises in winter.)
    const S = globalThis.__S;
    for (const k of ['summer', 'autumn', 'winter']) {
      S[k].plantModifiers = { ...S.spring.plantModifiers }; S[k].plantTypeModifiers = { ...S.spring.plantTypeModifiers };
    }
    for (const k of Object.keys(S)) { S[k].dormancyElevation = null; S[k].dormancyChance = 0; }
    G.run('QUADRANTS.DEFAULTS.glades.feed = 0;');
  }
}
// With the land standing: the settings and the moa's own choices.
function offAfter(G, off) {
  if (off('food')) G.run(`
    LEVEL_MECHANICS.winterInedibility = false; LEVEL_MECHANICS.forestContraction = false;
    Plant.bloomShare = () => 1;
    __each((s) => { for (const p of s.placeables) if (p.scenery) { p.def.seasonalBonus = { summer: 1, autumn: 1, winter: 1, spring: 1 }; p.updateSeasonalBonus(); } });`);
  if (off('band')) G.run(`
    // A moa that knows nothing of height: every height suits it, so only hunger (or a raided nest)
    // moves it on, and it goes to the first ground it could walk to, whatever is there.
    LEVEL_MECHANICS.habitatStress = false;
    SeasonManager.prototype.getMigrationStrength = function () { return 0.7; };
    { const f = Moa.prototype._updateSeasonCache;
      Moa.prototype._updateSeasonCache = function (sm) { f.call(this, sm); this._seasonCache.preferredElevation.min = 0; this._seasonCache.preferredElevation.max = 1; }; }
    Moa.prototype.findMigrationTarget = function () {
      for (let i = 0; i < 20; i++) {
        const a = random(TWO_PI), d = random(50, 150);
        const x = constrain(this.pos.x + cos(a) * d, 20, this.terrain.mapWidth - 20), y = constrain(this.pos.y + sin(a) * d, 20, this.terrain.mapHeight - 20);
        if (this.terrain.isWalkable(x, y)) return createVector(x, y);
      }
      return null;
    };`);
  if (off('glade')) G.run('QUADRANTS._toGlades = function () {}; QUADRANTS._toHomes = function () {};');
}

// The game, on a land and a seed, with `on` the rules left in force.
function ready(level, seed, on) {
  const G = require('./node_game.js').boot({ shapes: SHAPES }), off = (l) => !on.includes(l);
  let s = seed * 7919 + 13; Math.random = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  offBefore(G, off);
  G.start(level, seed);
  G.run(`globalThis.__g = game; globalThis.__living = QUADRANTS.on();
    globalThis.__each = (f) => { if (QUADRANTS.on()) { for (const q of QUADRANTS.list) QUADRANTS.inside(q, f); } else f(game.simulation); };`);
  for (let i = 0; i < 60 && globalThis.__living && !G.run('!!QUADRANTS.list'); i++) G.step();   // (the quadrants are made in the first frame)
  offAfter(G, off);
  return G;
}

// ---- One run --------------------------------------------------------------------------------------
// Every moa alive in the middle of summer: its mean height then, against where it stood in winter
// (the last it was seen, before the thaw; or where it died). Heights are the land's own, 0 to 1.
// `rs`, `rw`: how much of midsummer, and whether at the last in winter, it stood at the height of the
// winter forest (forestBandBySeason.winter). `g`: how much of the winter it was within a glade's reach.
function play({ level, seed, arm, years }) {
  const G = ready(level, seed, arm === 'none' ? [] : arm.split('+'));
  // (Free Play makes a new land's animals each year, which would hide where the old ones went: its
  // year never turns here. The living land's years turn as they do in play.)
  if (!globalThis.__living) G.run('game._checkFreeplayYear = () => {};');
  const g = globalThis.__g, PLAY = g.state, each = globalThis.__each, moa = [];
  const W = G.run('(LEVEL_MECHANICS.forestBandBySeason || {}).winter || LEVEL_MECHANICS.forestBand');
  const refuge = (e) => e >= W.min && e <= W.max;
  let summer = new Map(), winter = new Map(), year = 0, lost = null;
  const close = () => {
    for (const [o, a] of summer) {
      const w = winter.get(o); if (!w) continue;   // (dead before the winter came)
      moa.push({ k: o.speciesKey, s: +(a.e / a.n).toFixed(4), w: +w.e.toFixed(4), rs: +(a.r / a.n).toFixed(2), rw: refuge(w.e) ? 1 : 0, g: +(w.g / w.n).toFixed(2),
        end: w.p > 0.8 ? 'alive' : o.causeOfDeath === 'starved' ? 'starved' : 'other' });
    }
    summer = new Map(); winter = new Map();
  };
  for (let i = 0; i < years * YEAR - 3700; i++) {
    G.step();
    // (A run that is over goes on: it is the animals that are watched here, not the player's loss.)
    if (g.state !== PLAY) { if (lost == null) lost = +(i / YEAR).toFixed(2); g.state = PLAY; }
    const sm = g.seasonManager, k = sm.currentKey, p = sm.progress, y = Math.floor(i / YEAR);
    if (y !== year) { close(); year = y; }
    if (i % 40) continue;
    const S = k === 'summer' && p >= 0.5 && p <= 0.85, N = k === 'winter' && p <= 0.85;
    if (S || N) each((s) => {
      const glades = N ? s.placeables.filter(q => q.alive && q.scenery) : [];
      for (const o of s.moas) {
        if (!o.alive) continue;
        const e = o.terrain.getElevationAt(o.pos.x, o.pos.y);
        if (S) { const a = summer.get(o) || { e: 0, r: 0, n: 0 }; a.e += e; a.r += refuge(e) ? 1 : 0; a.n++; summer.set(o, a); }
        else if (summer.has(o)) { const w = winter.get(o) || { g: 0, n: 0 }; w.e = e; w.p = p; w.n++; if (glades.some(q => q.isInRange(o.pos))) w.g++; winter.set(o, w); }
      }
    });
  }
  close();
  return { level, arm, seed, years, lost, moa };
}

// ---- The refuge: how much of the forest bears, by season and cold ---------------------------------
// The year-one land, held still, with only the season and the cold changed: each tree is asked
// whether it stands inside the band that bears (Plant.update sets `suppressed`).
function refuge({ level, seed }) {
  const G = ready(level, seed, LAYERS), out = {};
  const ask = G.run(`(key, cold) => { const sm = game.seasonManager; sm.currentSeasonIndex = sm.seasonOrder.indexOf(key); sm.timer = 0; sm.transitionProgress = 0;
    sm.coldIndex = cold; sm._fbFrame = -1; let n = 0, bear = 0;
    __each((s) => { for (const p of s.plants) if (p.alive && FOREST_TREES.has(p.type) && !p.parentPlaceable) { n++; p.update(sm); if (!p.suppressed) bear++; } });
    return { n, bear }; }`);
  for (const c of [0, 0.5, 1]) for (const k of ['summer', 'autumn', 'winter']) out[k + ' ' + c] = ask(k, c);
  return { level, seed, out };
}

// ---- The ice: what is left of the forest as the years go on (Endless Simulation) --------------------
// The land lived through, nobody playing: every quadrant's forest trees in the middle of each summer
// and winter, and how many of them bear. The window widens as the ice deepens, so trees are given
// for each 100,000 square units of it.
function ice({ level, seed, years }) {
  const G = ready(level, seed, LAYERS), g = globalThis.__g, PLAY = g.state, F = G.run('FOREST_TREES'), rows = [];
  let last = '';
  for (let i = 0; i < years * YEAR; i++) {
    G.step(); if (g.state !== PLAY) g.state = PLAY;
    const sm = g.seasonManager, k = sm.currentKey, tag = Math.floor(i / YEAR) + k;
    if ((k !== 'summer' && k !== 'winter') || sm.progress < 0.6 || tag === last) continue;
    last = tag; let n = 0, bear = 0;
    globalThis.__each((s) => { for (const p of s.plants) if (p.alive && F.has(p.type) && !p.parentPlaceable) { n++; if (!p.suppressed) bear++; } });
    const t = g.terrain;
    rows.push({ y: Math.floor(i / YEAR) + 1, k, n, bear, area: 4 * t.mapWidth * t.mapHeight, cold: +(sm.coldIndex || 0).toFixed(2), ice: +(t.glacialAdvance || 0).toFixed(2) });
  }
  return { level, seed, rows };
}

// ---- Many at once --------------------------------------------------------------------------------
const file = (level) => path.join(OUT, level + '.jsonl');
const id = (j) => `${j.arm}|${j.seed}|${j.years}`;
const read = (level) => fs.existsSync(file(level)) ? fs.readFileSync(file(level), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const range = (s) => String(s).split(',').flatMap(p => { const [a, b] = p.split('-').map(Number); return b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a]; });
const arms = (level) => {
  const L = level === 'endless_simulation' ? LAYERS : LAYERS.slice(0, 2), all = [];
  for (let m = (1 << L.length) - 1; m >= 0; m--) all.push(L.filter((_, i) => m >> i & 1).join('+') || 'none');
  return all;
};
async function spread(jobs, each) {
  const procs = Math.max(1, os.cpus().length - 3), t0 = Date.now(); let bad = 0;
  const next = () => new Promise((resolve) => {
    const job = jobs.shift(); if (!job) return resolve(false);
    const p = fork(__filename, ['--one'], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], execArgv: ['--max-old-space-size=900'] });
    let err = '', got = false;
    p.stderr.on('data', d => { err += d; });
    p.on('message', (r) => { got = true; each(r); });
    p.on('exit', () => { if (!got && ++bad <= 3) console.log(`FAILED ${JSON.stringify(job)}\n${err.slice(0, 900)}`); resolve(true); });
    p.send(job);
  });
  await Promise.all(Array.from({ length: procs }, async () => { while (await next()); }));
  console.log(`${bad ? bad + ' FAILED, ' : ''}${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

// ---- The report ----------------------------------------------------------------------------------
// The seed is the unit: a run's moa share a land and a winter, so each run counts once.
function report(level, years) {
  const runs = read(level).filter(r => r.years === years), by = {};
  for (const r of runs) (by[r.arm] || (by[r.arm] = {}))[r.seed] = r;
  const f = (x, d = 3, w = 8) => (Number.isFinite(x) ? x.toFixed(d) : '-').padStart(w), se = (a) => Math.sqrt(a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1) / a.length);
  const down = (r, k) => { const m = r.moa.filter(x => !k || x.k === k); return m.length ? mean(m.map(x => x.w - x.s)) : NaN; };
  const share = (r, t) => mean(r.moa.map(t));
  const list = arms(level).filter(a => by[a]), pct = (R, t) => f(mean(R.map(r => share(r, t))) * 100, 0, 7) + '%';
  console.log(`${level}, ${years} years, nobody playing. Height: 0 the shore, 1 the peaks. Descent: winter less summer. (se: by seed)`);
  for (const [name, k] of [['every moa', null], ['upland moa', 'upland_moa'], ['little bush moa', 'little_bush_moa']]) {
    const only = (a) => Object.values(by[a]).map(r => Object.assign({}, r, { moa: r.moa.filter(x => !k || x.k === k) })).filter(r => r.moa.length);
    console.log(`\n${name.toUpperCase()}\n` + 'rules on'.padEnd(18) + '  seeds    moa  descent      se  down in | went down | winter forest\'s height | winter spent | starved\n'
      + ' '.repeat(61) + '|  > 0.02   |    summer   winter     | at a glade   |');
    for (const a of list) {
      const R = only(a), d = R.map(r => down(r));
      console.log(a.padEnd(18) + String(R.length).padStart(7) + String(R.reduce((n, r) => n + r.moa.length, 0)).padStart(7) + f(mean(d), 3, 9) + f(se(d)) + `${d.filter(x => x < 0).length}/${d.length}`.padStart(9)
        + ' |' + pct(R, x => x.w - x.s < -0.02 ? 1 : 0) + '   |  ' + pct(R, x => x.rs) + ' ' + pct(R, x => x.rw) + '     |' + pct(R, x => x.g || 0) + '      |' + pct(R, x => x.end === 'starved' ? 1 : 0));
    }
    // What each rule does by itself: the runs with it against the runs without it, the other rules
    // the same in both, over every mix of the others; one number a seed.
    const L = list[0].split('+'), at = {};
    for (const a of list) for (const r of only(a)) at[a + '|' + r.seed] = down(r);
    const say = (t, d) => console.log(`  ${t.padEnd(34)}${f(mean(d))}  se ${se(d).toFixed(3)}  lower in ${d.filter(x => x < 0).length} of ${d.length}`);
    const seeds = [...new Set(runs.map(r => r.seed))], name2 = (S) => L.filter(l => S.includes(l)).join('+') || 'none';
    for (const l of L) {
      const others = L.filter(x => x !== l), mixes = Array.from({ length: 1 << others.length }, (_, m) => others.filter((_, i) => m >> i & 1));
      say(l + ', its own effect', seeds.map(s => mean(mixes.map(m => at[name2([...m, l]) + '|' + s] - at[name2(m) + '|' + s]).filter(Number.isFinite))).filter(Number.isFinite));
    }
    say('all of them together', seeds.map(s => at[list[0] + '|' + s] - at['none|' + s]).filter(Number.isFinite));
  }
}

async function main() {
  const a = {}, argv = process.argv.slice(3);
  for (let i = 0; i < argv.length; i += 2) a[argv[i].replace(/^--/, '')] = argv[i + 1];
  const level = a.level || 'endless_simulation', years = +(a.years || 2), what = process.argv[2];
  if (what === 'run') {
    fs.mkdirSync(OUT, { recursive: true });
    let commit = ''; try { commit = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(); } catch (e) { /* no git */ }
    const have = new Set(read(level).map(id)), jobs = [];
    for (const seed of range(a.seeds || '21-44')) for (const arm of (a.arms ? a.arms.split(',') : arms(level))) if (!have.has(`${arm}|${seed}|${years}`)) jobs.push({ level, seed, arm, years });
    console.log(`${jobs.length} runs to play`);
    await spread(jobs, (r) => fs.appendFileSync(file(level), JSON.stringify(Object.assign({ commit, node: process.version }, r)) + '\n'));
    report(level, years);
  } else if (what === 'report') report(level, years);
  else if (what === 'refuge') {
    const rows = [];
    await spread(range(a.seeds || '21-26').map(seed => ({ refuge: true, level, seed })), (r) => rows.push(r));
    console.log(`${level}: forest trees that bear, of those standing (${rows.length} lands, held as they are in year one)`);
    for (const c of [0, 0.5, 1]) console.log(`  cold ${String(c).padEnd(4)}` + ['summer', 'autumn', 'winter'].map(k => {
      const n = rows.reduce((s, r) => s + r.out[k + ' ' + c].n, 0), b = rows.reduce((s, r) => s + r.out[k + ' ' + c].bear, 0); return `${k} ${(b / n * 100).toFixed(0)}% of ${n}`.padStart(22); }).join(''));
  } else if (what === 'ice') {
    const rows = [], N = +(a.years || 13);
    await spread(range(a.seeds || '21-28').map(seed => ({ ice: true, level, seed, years: N })), (r) => rows.push(r));
    console.log(`${level}: the forest as the ice comes, nobody playing (${rows.length} lands)\n year  ice  cold | trees per 100,000 | bearing in summer   in winter`);
    for (let y = 1; y <= N; y++) {
      const at = (k) => rows.map(r => r.rows.find(x => x.y === y && x.k === k)).filter(Boolean), S = at('summer'), W = at('winter'); if (!S.length || !W.length) continue;
      const den = (L, f) => mean(L.map(x => x[f] / x.area * 1e5)).toFixed(1).padStart(12);
      console.log(`${String(y).padStart(5)} ${S[0].ice.toFixed(2).padStart(5)} ${W[0].cold.toFixed(2).padStart(5)} |${den(S, 'n')}        |${den(S, 'bear')}  ${den(W, 'bear')}`);
    }
  } else console.log('node tools/descent.js run | report | refuge | ice   (see the top of the file)');
}

if (process.argv[2] === '--one') process.on('message', (j) => process.send(j.refuge ? refuge(j) : j.ice ? ice(j) : play(j), () => process.exit(0)));
else if (require.main === module) main();
