// ============================================================================
// LANDSPREAD: how much the land differs from seed to seed, and from loop to loop
// ============================================================================
// What this is for. Endless Simulation's land is made from noise, and remade colder every four years.
// This makes it for many seeds, as each loop of the tour will find it, and says how much of each
// quadrant is water, open lowland, forest, tussock and ice: the middle seed, and the seeds a tenth of
// the way in from either end. The closer those two are, the more a year asks the same of every run.
//
//   node tools/landspread.js                                  (Refugia, seeds 1-60, loops 1-5)
//   node tools/landspread.js --rules hard --seeds 1-100
//   node tools/landspread.js --set worldGrid.steady=null      (a change to the level's world grid)
//   node tools/landspread.js --each 1                         (a line for each seed: the whole land)
//
// No game is played: only the land is made (tools/node_game.js). About a tenth of a second a land.
// ============================================================================
'use strict';
const a = {}, argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) { const k = argv[i].slice(2), v = argv[i + 1]; if (k === 'set') { const [p, x] = v.split(/=(.*)/s); (a.set || (a.set = {}))[p] = JSON.parse(x); } else a[k] = v; }
const range = (s) => String(s).split(',').flatMap(p => { const [x, y] = p.split('-').map(Number); return y ? Array.from({ length: y - x + 1 }, (_, i) => x + i) : [x]; });
const seeds = range(a.seeds || '1-60'), LOOPS = +(a.loops || 5), rules = a.rules || 'refugia';

const G = require('./node_game.js').boot({
  patch: (file, src) => /level_endless_simulation\.js$/.test(file) ? src.replace('ENDLESS_SIM.use(ENDLESS_SIM.chosen());', `ENDLESS_SIM.use('${rules}');`) : src
});
const log = console.log;
console.log = console.info = () => {};
G.run(`game.loadLevel('endless_simulation')`);
G.run('globalThis.__CONFIG = CONFIG');
const wg = G.run('game.currentLevel.worldGrid');
for (const p in a.set || {}) {
  const ks = p.split('.'); if (ks[0] !== 'worldGrid') continue;
  let o = wg; for (const k of ks.slice(1, -1)) o = o[k] || (o[k] = {});
  o[ks[ks.length - 1]] = a.set[p]; if (globalThis.__CONFIG.worldGrid && globalThis.__CONFIG.worldGrid !== wg) { let c = globalThis.__CONFIG.worldGrid; for (const k of ks.slice(1, -1)) c = c[k] || (c[k] = {}); c[ks[ks.length - 1]] = a.set[p]; }
}

// What a quadrant comes to: shares of its ground, and of its walkable ground the biggest piece.
const KINDS = [['sea', 'water'], ['low', 'lowland'], ['forest', 'forest'], ['tussock', 'tussock'], ['ice', 'scree+ice'], ['whole', 'joined up']];
function survey(t, area) {
  const n = { sea: 0, low: 0, forest: 0, tussock: 0, ice: 0 }, S = 12, W = t.viewW, H = t.viewH, cols = Math.floor(W / S), rows = Math.floor(H / S);
  const ox = area[0] * t._pitchX, oy = area[1] * t._pitchY, walk = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = ox + (c + 0.5) * S, y = oy + (r + 0.5) * S, e = t.getElevation(x, y), b = t.biomeAt(e, x, y);
    n[b.key === 'sea' || b.key === 'coastal' ? 'sea' : b.key === 'forestRefuge' ? 'forest' : b.key === 'subalpine' ? 'tussock' : b.key === 'alpine' || b.key === 'glacier' ? 'ice' : 'low']++;
    walk[r * cols + c] = b.walkable ? 1 : 0;
  }
  const all = cols * rows, seen = new Uint8Array(all); let most = 0, on = 0;
  for (let i = 0; i < all; i++) if (walk[i]) { on++; if (seen[i]) continue; let k = 0; const q = [i]; seen[i] = 1;
    while (q.length) { const j = q.pop(); k++; const c = j % cols; for (const m of [c ? j - 1 : -1, c < cols - 1 ? j + 1 : -1, j - cols, j + cols]) if (m >= 0 && m < all && walk[m] && !seen[m]) { seen[m] = 1; q.push(m); } } most = Math.max(most, k); }
  for (const k in n) n[k] = n[k] / all * 100;
  n.whole = on ? most / on * 100 : 0; n.walk = on / all * 100;
  return n;
}

const lands = [];   // { seed, loop, q: [4 surveys] }
for (const seed of seeds) {
  globalThis.__seed = seed;
  const t = G.run(`game._replaySeed = __seed; game._initTerrainAndSeason(); game.terrain`);
  for (let loop = 0; loop < LOOPS; loop++) {
    globalThis.__loop = loop;
    t.glacialAdvance = Math.min(wg.glacialCap, loop * wg.glacialPerLoop);
    t._setWindowSize(G.run('game._zoomForLoop(__loop)'));
    t._beginForestMix();
    lands.push({ seed, loop, q: t._quadOrder.map(o => survey(t, o)) });
  }
}
console.log = log;
const pct = (v, p) => { const s = v.slice().sort((x, y) => x - y); return s[Math.round(p * (s.length - 1))]; };
const show = (v) => `${pct(v, 0.5).toFixed(0).padStart(3)} (${pct(v, 0.1).toFixed(0).padStart(2)}-${pct(v, 0.9).toFixed(0).padStart(2)})`.padStart(14);
console.log(`${rules}: ${seeds.length} seeds; % of the ground: middle seed (a tenth in from either end)`);
const table = (title, pick) => {
  console.log('\n' + title.padEnd(16) + KINDS.map(k => k[1].padStart(14)).join(''));
  for (let loop = 0; loop < LOOPS; loop++) {
    const L = lands.filter(l => l.loop === loop);
    console.log(`  years ${loop * 4 + 1}-${loop * 4 + 4}`.padEnd(16) + KINDS.map(([k]) => show(L.map(l => pick(l.q, k)))).join(''));
  }
};
table('The whole land', (q, k) => q.reduce((s, x) => s + x[k], 0) / q.length);
['north-east', 'north-west', 'south-west', 'south-east'].forEach((name, i) => table(name, (q, k) => q[i][k]));
// How much the ice takes at a time, and whether it ever takes back less than it did: the predictability asked for.
const step = []; for (const s of seeds) for (let l = 1; l < LOOPS; l++) { const v = (x) => lands.find(o => o.seed === s && o.loop === x).q.reduce((t, x) => t + x.ice, 0) / 4; step.push({ l, d: v(l) - v(l - 1) }); }
console.log('\nScree and ice gained at each remaking, whole land, points: ' + Array.from({ length: LOOPS - 1 }, (_, i) => `year ${(i + 1) * 4 + 1}: ${show(step.filter(s => s.l === i + 1).map(s => s.d)).trim()}`).join('   '));
if (a.each) for (const l of lands) console.log(l.seed, l.loop, l.q.map(q => KINDS.map(([k]) => q[k].toFixed(0)).join('/')).join('  '));
if (a.json) require('fs').writeFileSync(a.json, JSON.stringify(lands));
