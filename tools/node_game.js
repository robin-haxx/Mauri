// ============================================================================
// THE GAME WITHOUT A BROWSER: the real scripts, in plain Node, with nothing drawn
// ============================================================================
// What this is. Loads every script index.html loads, in its order, into this Node process: the
// game's own code and p5's own maths (random, noise, vectors), on a page that isn't there. The
// page, the canvas, the sounds and the pictures are stand-ins that do nothing. So a run here is
// the same simulation as in the browser, at 15 to 20 times the speed, one run per process, with
// no Playwright to install. (tools/ecobench.js runs many at once.)
//
//   const G = require('./node_game.js').boot();
//   G.start('endless_simulation', 7);        // the level, on seed 7, ready to play
//   for (let i = 0; i < 3600; i++) G.step();   // one frame each
//   G.run('game.simulation.moas.length')      // anything, in the game's own scope
//
// Only one game per process: the scripts share Node's global scope, as they share the page's.
//
// Four times faster: `shapes`. A creature gains fields as it lives (_homeNest, _boundFor, ...), each
// in its own order, so no two moa look alike to V8 and every read of a field is a slow one. Given a
// file of each class's fields (learnShapes() writes it, from two years of play), a creature is made
// with all of them there, empty, from the start. The run it plays is the same to the last number.
// ============================================================================
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

// Something that answers to anything and does nothing: an element, a context, a sound.
function nothing(own = {}) {
  const f = function () { return p; };
  const p = new Proxy(f, {
    get(_, k) {
      if (k in own) return own[k];
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === Symbol.iterator) return function* () {};
      if (k === 'then' || k === 'toJSON') return undefined;
      if (k === 'length') return 0;
      return p;
    },
    set(_, k, v) { own[k] = v; return true; },
    has(_, k) { return k in own; },
    construct() { return p; },
    apply() { return p; }
  });
  return p;
}

// before(): called first of all. patch(file, source): may change a script's text before it runs.
function boot({ root = ROOT, before = null, patch = null, shapes = null } = {}) {
  const g = globalThis;
  if (before) before();
  const fields = shapes && fs.existsSync(shapes) ? JSON.parse(fs.readFileSync(shapes, 'utf8')) : null, lists = new Map();
  g.__shape = (o) => {
    const C = o.constructor;
    let l = lists.get(C);
    if (!l) lists.set(C, l = (fields[C.name] || []).filter(k => !(k in C.prototype)));
    for (let i = 0; i < l.length; i++) o[l[i]] = undefined;
  };
  const source = (file) => {
    const src = fs.readFileSync(path.join(root, file), 'utf8'), own = patch ? patch(file, src) : src;
    return fields && file === 'mauri_boid.js' ? own.replace('constructor(x, y, terrain) {', 'constructor(x, y, terrain) { __shape(this);') : own;
  };
  const store = {};
  const listen = () => {};
  Object.assign(g, {
    window: g, self: g,
    addEventListener: listen, removeEventListener: listen, dispatchEvent: listen,
    innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    location: { href: 'http://node/', search: '', hash: '', host: 'node', pathname: '/' },
    screen: { width: 1280, height: 720 },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    matchMedia: () => ({ matches: false, addEventListener: listen, addListener: listen }),
    requestAnimationFrame: () => 0, cancelAnimationFrame: listen,
    Image: function () { return nothing({ width: 64, height: 64 }); },
    AudioContext: undefined, webkitAudioContext: undefined, BroadcastChannel: undefined
  });
  Object.defineProperty(g, 'navigator', { configurable: true, value: { userAgent: 'node', maxTouchPoints: 0, language: 'en', getGamepads: () => [] } });
  const el = () => nothing({ style: {}, width: 64, height: 64, children: [], childNodes: [] });
  g.document = nothing({
    readyState: 'loading', hidden: false, title: '', body: el(), head: el(), documentElement: el(),
    addEventListener: listen, removeEventListener: listen, createElement: el, createElementNS: el, createTextNode: el,
    getElementById: () => null, getElementsByTagName: () => [], querySelector: () => null, querySelectorAll: () => [], fonts: null,
    hasFocus: () => true
  });

  const load = (file) => vm.runInThisContext(source(file), { filename: path.join(root, file) });
  const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const scripts = [...page.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(m => m[1]);

  // p5 itself, for its maths. No sketch is started: its functions are put in the global scope by
  // hand, as global mode would, with the ones that draw, load or listen doing nothing.
  load('p5.js');
  const proto = g.p5.prototype, inst = Object.create(proto);
  inst._lcg_random_state = null;
  inst._angleMode = proto.RADIANS;
  g.p5.instance = inst;
  const MATHS = new Set(['abs', 'ceil', 'constrain', 'dist', 'exp', 'floor', 'lerp', 'log', 'mag', 'map', 'max', 'min', 'norm', 'pow',
    'round', 'sq', 'sqrt', 'fract', 'createVector', 'noise', 'noiseDetail', 'noiseSeed', 'randomSeed', 'random', 'randomGaussian',
    'acos', 'asin', 'atan', 'atan2', 'cos', 'sin', 'tan', 'degrees', 'radians', 'shuffle', 'nf', 'nfc', 'nfp', 'nfs', 'splice', 'split', 'trim',
    'int', 'float', 'str', 'boolean', 'char', 'unchar', 'hex', 'unhex', 'day', 'hour', 'minute', 'month', 'second', 'year',
    '_toRadians', '_fromRadians', '_toDegrees']);
  const blank = nothing({ width: 64, height: 64, pixels: [] });
  for (let o = proto; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) for (const k of Object.getOwnPropertyNames(o)) {
    if (k === 'constructor' || k in g && typeof g[k] === 'function' && !MATHS.has(k)) continue;
    let v; try { v = o[k]; } catch (e) { continue; }
    if (typeof v !== 'function') g[k] = v;
    else if (MATHS.has(k)) g[k] = v.bind(inst);
    else g[k] = () => blank;
  }
  // (p5's own checked versions of these are slow; the plain ones give the same numbers.)
  Object.assign(g, { abs: Math.abs, ceil: Math.ceil, floor: Math.floor, sqrt: Math.sqrt, exp: Math.exp, pow: Math.pow,
    cos: Math.cos, sin: Math.sin, tan: Math.tan, atan2: Math.atan2, acos: Math.acos, asin: Math.asin, atan: Math.atan,
    constrain: (n, lo, hi) => Math.max(Math.min(n, hi), lo), lerp: (a, b, t) => t * (b - a) + a, sq: n => n * n,
    round: (n, d) => d ? Number(Math.round(n + 'e' + d) + 'e-' + d) : Math.round(n) });
  const min0 = g.min, max0 = g.max;
  g.min = (a, ...r) => Array.isArray(a) ? min0(a) : Math.min(a, ...r);
  g.max = (a, ...r) => Array.isArray(a) ? max0(a) : Math.max(a, ...r);
  let clock = 1e6;
  Object.assign(g, { millis: () => clock, width: 1280, height: 720, windowWidth: 1280, windowHeight: 720, displayWidth: 1280, displayHeight: 720,
    mouseX: 0, mouseY: 0, pmouseX: 0, pmouseY: 0, mouseIsPressed: false, keyIsPressed: false, keyIsDown: () => false, key: '', keyCode: 0,
    frameCount: 0, deltaTime: 1000 / 60, focused: true, touches: [], pixels: [], drawingContext: nothing({ canvas: blank, globalAlpha: 1 }),
    loadImage: () => ({ width: 64, height: 64, get: () => blank, loadPixels: listen, updatePixels: listen, resize: listen, mask: listen, pixels: [], canvas: blank }),
    loadFont: () => blank, loadSound: () => null, createGraphics: () => blank, createCanvas: () => blank, color: () => blank });

  const quiet = { log: console.log, info: console.info, warn: console.warn };
  console.log = console.info = listen;
  for (const s of scripts) {
    if (/(^|\/)p5/.test(s) || /mauri_audio_context/.test(s)) continue;
    load(s);
  }
  const run = (code) => vm.runInThisContext(code);
  run(`
    preloadAudio = () => {};
    preload();
    audioManager = null;
    CONFIG.recalculateLayout(1280, 720);
    initCachedColors(); initPlaceableColors();
    initPlantSprites(plantSprites); initPortraitPlantSprites(portraitPlantSprites);
    initializeRegistry();
    CONFIG.useGL = false;
    SAVEGAME.record = () => ({ rank: 0, best: false });
    game = new Game();
  `);
  console.log = quiet.log; console.info = quiet.info;

  const api = {
    run,
    // Load a level on a seed and stand it up, ready for its first frame. `before()` is called with
    // the level loaded and nothing made yet: the place to change its settings for this run.
    start(level, seed, before = null) {
      console.log = console.info = listen;
      g.frameCount = 0; clock = 1e6;
      g.__level = level; g.__seed = seed;
      run(`game.loadLevel(__level); game._replaySeed = __seed;`);
      if (before) before();
      run(`
        TerrainGenerator.prototype._ensureSeasonBuffers = function () {};
        game._initTerrainAndSeason();
        for (const step of game.terrain.generateSteps()) if (!/^Painting/.test(step.label)) step.fn();
        game._initCreateSim();
        game.simulation.init();
        game._initFinalize();
        if (game.tutorial) { game.tutorial.enabled = false; game.tutorial.active = false; game.tutorial.currentTip = null; }
        game.state = GAME_STATE.PLAYING;
      `);
      console.log = quiet.log; console.info = quiet.info;
      api._update = run('(dt) => game.update(dt)');
    },
    // Write down every field each kind of creature comes to have (see `shapes`, at the top).
    learnShapes(file, level, frames = 30000) {
      const K = {}, look = (o) => { const c = K[o.constructor.name] || (K[o.constructor.name] = {}); for (const k of Object.keys(o)) c[k] = 1; };
      const at = (s) => { s.moas.forEach(look); s.eagles.forEach(look); for (const k in s.otherEntities) s.otherEntities[k].forEach(look); };
      api.start(level, 5);
      const Q = run('QUADRANTS'), sim = run('game.simulation');
      for (let i = 0; i < frames; i++) { api.step(); if (i % 200 === 0) { if (Q.list && Q.on()) for (const q of Q.list) Q.inside(q, at); else at(sim); } }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(K).map(([c, o]) => [c, Object.keys(o)]))));
    },
    step(dt = 1) { g.frameCount++; clock += 1000 / 60; api._update(dt); }
  };
  return api;
}

module.exports = { boot, nothing };
