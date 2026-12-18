// ============================================
// GL STYLES; other looks for the 3D land and the air over it        (G / Shift+G in play)
// ============================================
// The GPU terrain (mauri_glterrain.js) draws the land one way: the Classic look, topo bands baked
// into the vertex colours. This file adds other looks over the SAME mesh, projection and
// gameplay colours (biomes, seasons, the snow line, the glacial grade). The player chooses
// between three: Classic, Seasons and Tuhi.
//
//   Seasons  the light turns with the year. Each season is a phase, and the last stretch of a
//            season eases its phase into the next one's (the light, the air, the shadows, the
//            weather), so the change rides the game's own season change:
//              summer  Mārama: clear light, cast shadows from the ranges, sky occlusion in the
//                      gullies, cloud shadows drifting over the land, blue distance, sea glint.
//              autumn  Ahiahi: golden hour, the light from a low western sun, warm on the alps,
//                      violet in the shadows, a glow off the coast, motes in the air.
//              winter  Atarau: dusk under a rising moon; pale blue light from the east, snow
//                      that holds the light and glints, fog in the foothills, ice crystals
//                      adrift, now and then a flurry.
//              spring  Kōanga: Mārama's light with showers passing over; wet ground after.
//   Tuhi     ink on paper: a printed map: washed pigment in three tones, inked contours,
//            contour-hatching in the shade, inked ridgelines, water-lining off the coast.
//
// Parked (not offered; ?style=kohu or ?style=pounamu still shows them): Kohu, mist and rain on
// the bush; Pounamu, the land as low-poly greenstone (a coarser, flat-shaded mesh).
//
// Classic is untouched: it keeps mauri_glterrain.js's own program and vertex colours.
//
// What the GPU does for the looks (WebGL2 only; on WebGL1 the game stays Classic):
//   • LIGHT BAKE: once per land and per sun, a render-to-texture pass marches the heightmap
//     toward the sun for soft cast shadows, and rings it for occlusion, valleys and ridges
//     (_runBake). The terrain shader reads one texel per pixel; during a change of season it
//     reads two (this season's sun and the next one's) and cross-fades the shadows.
//   • NOISE: one 256² tiling texture (four fbm channels) for clouds, mist and paper grain.
//   • OVERLAY: one full-screen pass after the cast and before the Pouākai in flight: mist
//     wisps, rain or snow, paper grain, glows, motes, a vignette. Skipped when there's nothing.
//   • SPRITES: a variant of the sprite batch's shader fogs, tints and cloud-shades the cast so
//     the birds and plants stand in the same air as the land (outlines stay untouched).
//
// Graphics: High in Settings (or the pause card) shows Seasons, or Tuhi in its place (Settings'
// Style row; G while playing); Low and Medium are Classic (setGraphics, mauri_sketch.js).
// ?style=<id> on the URL shows any look, phases included. High's look is remembered in
// localStorage (mauri_terrainStyle). Design notes, costs and status: TERRAIN_STYLES.md.

const TERRAIN_STYLES = [
  { id: 'classic', name: 'Classic', blurb: 'the topo-band look', classic: true },

  // One look whose light turns with the year: each season is one of the phases below, and the last
  // stretch of a season (SeasonManager.transitionProgress) eases its phase into the next one's.
  { id: 'seasons', name: 'Seasons', program: 'LIGHT', colour: 'clean',
    blurb: 'Mārama in summer, Ahiahi in autumn, Atarau (moonlight) in winter, showers in spring',
    seasonal: { summer: 'marama', autumn: 'ahiahi', winter: 'atarau', spring: 'koanga' } },

  { id: 'topo', name: 'Topo', blurb: 'ink on paper: a printed map', program: 'PRINT',
    colour: 'clean',
    sky: [240, 232, 214],
    light: { sun: [-0.48, -0.62, 0.54], sunCol: [1, 1, 1], skyCol: [1, 1, 1], ambient: 0.5 },
    relief: 2.2,
    bake: { heightScale: 2.0, reach: 220 },
    cloud: { amount: 0, scale: 1 / 400, wind: [0, 0] },
    fog: { top: 0.40, power: 2.2, col: [0.94, 0.91, 0.83], worldHaze: 0 },
    look: [0.62, 0.82, 0, 0],           // pigment strength, shade tone
    look2: [2.6, 0, 0, 0],              // cross-hatch spacing (world px)
    tint: [0.95, 0.92, 0.84],           // paper
    ink: [0.16, 0.19, 0.18],
    water: [150, 190, 200],
    sprite: { fog: 0.8, cloud: 0, tint: [1.0, 0.96, 0.88], tintAmt: 1 },
    overlay: { grain: 0.16, vignette: 0.16, vignetteCol: [0.36, 0.28, 0.18] } },

  // ---- Below: the seasons' phases, and two parked looks. Not in the G cycle; ?style=<id> shows
  // any one of them alone (the phases then hold their season's light all year).

  { id: 'marama', name: 'Mārama', blurb: 'clear light, cast and cloud shadows', program: 'LIGHT', hidden: true,
    colour: 'clean',
    sky: [188, 208, 228],
    light: { sun: [-0.55, -0.62, 0.50], sunCol: [1.48, 1.33, 1.10], skyCol: [0.68, 0.80, 1.0], ambient: 0.40 },
    relief: 2.4,
    bake: { heightScale: 2.0, reach: 300 },
    cloud: { amount: 0.26, scale: 1 / 1100, wind: [9, 4] },
    fog: { top: 0.34, power: 2.4, col: [0.73, 0.83, 0.95], worldHaze: 0.20 },
    look: [0.70, 0.22, 0.10, 0.65],     // AO strength, shadow fill, contour, glint
    look2: [0.14, 0.16, 0, 0],          // index contour, saturation lift
    tint: [0.62, 0.74, 1.0],            // the sky's fill colour in the shade
    water: [20, 66, 96],
    sprite: { fog: 1, cloud: 0.8, tint: [1, 1, 1], tintAmt: 0 },
    overlay: null },

  { id: 'ahiahi', name: 'Ahiahi', blurb: 'golden hour over the alps', program: 'LIGHT', hidden: true,
    colour: 'clean',
    sky: [236, 196, 168],
    light: { sun: [-0.90, -0.16, 0.34], sunCol: [1.42, 1.04, 0.72], skyCol: [0.56, 0.58, 0.84], ambient: 0.38 },
    relief: 2.6,
    bake: { heightScale: 2.0, reach: 380 },
    cloud: { amount: 0.16, scale: 1 / 1100, wind: [6, 2] },   // (the seasons share one cloud scale)
    fog: { top: 0.30, power: 2.0, col: [0.95, 0.82, 0.74], worldHaze: 0.12 },
    look: [0.70, 0.40, 0.07, 1.0],
    look2: [0.10, 0.04, 0, 0],
    tint: [0.62, 0.52, 0.95],           // violet shade
    water: [44, 58, 92],
    sprite: { fog: 1, cloud: 0.6, tint: [1.10, 0.97, 0.84], tintAmt: 1 },
    overlay: { glows: [{ at: [0.02, 0.30], radius: 0.95, amount: 0.30, col: [1.0, 0.72, 0.44] }],
               motes: 0.55, vignette: 0.28, vignetteCol: [0.22, 0.10, 0.18] } },

  // Winter: dusk under a rising moon. Pale blue light from the east, the snow holding it and
  // glinting, fog lying in the valleys, ice crystals adrift, now and then a flurry.
  { id: 'atarau', name: 'Atarau', blurb: 'winter dusk under the moon', program: 'LIGHT', hidden: true,
    colour: 'clean',
    sky: [112, 128, 170],
    light: { sun: [0.58, -0.52, 0.46], sunCol: [0.92, 1.04, 1.30], skyCol: [0.46, 0.55, 0.86], ambient: 0.44 },
    relief: 2.4,
    bake: { heightScale: 2.0, reach: 340 },
    cloud: { amount: 0.12, scale: 1 / 1100, wind: [5, 2] },
    // The snow fog lies in the foothills' valleys, below the snow and above the bush.
    fog: { top: 0.44, power: 1.8, col: [0.56, 0.64, 0.84], worldHaze: 0.24, mist: 0.55, mistTop: 0.64, mistFloor: 0.36 },
    look: [0.70, 0.36, 0.08, 0.85],
    look2: [0.12, 0.04, 1 / 560, 0],    // index contour, saturation lift, mist scale
    tint: [0.40, 0.52, 1.0],            // deep blue in the moon-shade
    water: [16, 30, 64],
    snow: { glow: 0.42, sparkle: 0.9 },  // the snow holds the moonlight (and pales the valley fog)
    weather: { rain: 0, flurries: 0.32 },
    sprite: { fog: 1, cloud: 0.4, tint: [0.84, 0.90, 1.06], tintAmt: 1, desat: 0.10 },
    overlay: { glows: [{ at: [0.97, 0.04], radius: 0.80, amount: 0.18, col: [0.78, 0.88, 1.0] },   // the moon
                       { at: [0.00, 0.00], radius: 0.75, amount: 0.14, col: [1.0, 0.66, 0.56] }],  // the last of the day
               motes: 0.75, moteCol: [0.86, 0.94, 1.0], moteDrift: [-2, -9],
               mist: 0.12, vignette: 0.36, vignetteCol: [0.03, 0.05, 0.16] } },

  // Spring: Mārama's light with showers passing over (Kōanga).
  { id: 'koanga', name: 'Kōanga', blurb: 'spring light and passing showers', program: 'LIGHT', hidden: true,
    colour: 'clean',
    sky: [184, 206, 222],
    light: { sun: [-0.55, -0.62, 0.50], sunCol: [1.42, 1.30, 1.08], skyCol: [0.70, 0.82, 1.0], ambient: 0.42 },
    relief: 2.4,
    bake: { heightScale: 2.0, reach: 300 },
    cloud: { amount: 0.30, scale: 1 / 1100, wind: [11, 5] },
    fog: { top: 0.36, power: 2.3, col: [0.76, 0.85, 0.94], worldHaze: 0.20 },
    look: [0.70, 0.24, 0.10, 0.65],
    look2: [0.14, 0.20, 0, 0],
    tint: [0.62, 0.74, 1.0],
    water: [22, 70, 96],
    weather: { rain: 0.85, flurries: 0 },
    sprite: { fog: 1, cloud: 0.8, tint: [1, 1, 1], tintAmt: 0 },
    overlay: null },

  { id: 'kohu', name: 'Kohu', blurb: 'mist and rain on the bush', program: 'MIST', hidden: true,
    colour: 'clean',
    sky: [200, 210, 212],
    light: { sun: [-0.30, -0.50, 0.81], sunCol: [0.82, 0.84, 0.84], skyCol: [0.80, 0.86, 0.90], ambient: 0.66 },
    relief: 1.6,
    bake: { heightScale: 2.0, reach: 200 },
    cloud: { amount: 0.14, scale: 1 / 900, wind: [14, 5] },
    fog: { top: 0.50, power: 1.7, col: [0.79, 0.84, 0.85], worldHaze: 0.22, mist: 0.58, mistTop: 0.40 },
    look: [0.95, 0, 0.05, 0],
    look2: [0, 0, 1 / 520, 0],          // mist offset x, y (set per frame), mist scale
    tint: [1, 1, 1],
    water: [30, 52, 56],
    sprite: { fog: 1, cloud: 0.5, tint: [0.92, 0.95, 0.95], tintAmt: 1, desat: 0.18 },
    overlay: { mist: 0.26, vignette: 0.22, vignetteCol: [0.10, 0.13, 0.14] } },

  { id: 'pounamu', name: 'Pounamu', blurb: 'greenstone facets', program: 'FACET', hidden: true,
    colour: 'clean',
    facet: { worldPx: 12 },
    sky: [214, 236, 228],
    light: { sun: [-0.45, -0.60, 0.66], sunCol: [1.12, 1.07, 0.96], skyCol: [0.68, 0.86, 0.84], ambient: 0.44 },
    cloud: { amount: 0, scale: 1 / 400, wind: [0, 0] },
    fog: { top: 0.38, power: 2.0, col: [0.84, 0.93, 0.90], worldHaze: 0.10 },
    look: [70, 0.22, 0.035, 18],        // facet height (world px / elev), jade pull, facet jitter, tone steps
    look2: [0, 0, 0, 0],
    tint: [0.80, 1.06, 0.96],           // jade
    ink: [0.30, 0.74, 0.64],            // shallow-water jade
    water: [14, 66, 64],
    sprite: { fog: 1, cloud: 0, tint: [1, 1, 1], tintAmt: 0 },
    overlay: null }
];

const GLStyle = {
  current: TERRAIN_STYLES[0],
  _failed: false,        // a style program failed to build: stay Classic this session
  _noise: null,          // the 256² tiling noise texture
  _bakeProg: null, _ovProg: null, _sprProg: null, _tri: null,
  _sprOrig: null,        // GLBatch's own program + uniform locations, while a style's variant stands in
  _wx: { precip: 0, snow: 0, wet: 0, mist: 0.6, t: 0 },   // the eased weather (Kohu's, and the seasons' showers)
  _lastMs: 0,
  _fulls: {},            // each look with every field filled in (_full)
  _eff: null,            // the look drawn this frame: a phase, or two phases mixed (_computeLook)
  _phase: null,          // { a, b, t }: this season's phase, the next one's, and how far the change has got
  _mod: { dim: 1, cloud: 0, grey: 0 },   // what a passing shower does to the light this frame
  _bakeA: null, _bakeB: null, _bakeMix: 0, _bakeMesh: null, _bakeTick: 0,
  _cloudUV: [0, 0], _mistUV: [0, 0],    // where the clouds and the mist have drifted to (noise uv)

  // ---- choosing ------------------------------------------------------------------------
  available() {
    return !this._failed && typeof GLBatch !== 'undefined' && GLBatch.enabled && !!GLBatch._gl2;
  },
  get active() { return !this.current.classic && this.available(); },
  // The look as drawn this frame (every field filled in). Only meaningful while `active`.
  get look() { return this._eff; },
  byId(id) { return TERRAIN_STYLES.find(s => s.id === id) || null; },
  // The looks the player chooses between (G, Settings, the pause card).
  choices() { return TERRAIN_STYLES.filter(s => !s.hidden); },

  // From ?style= on the URL (any look, phases and parked ones too), else the saved choice.
  // (Called in setup, after the GL renderer.)
  load() {
    let id = null;
    try {
      const q = (typeof window !== 'undefined' && window.location) ? new URLSearchParams(window.location.search).get('style') : null;
      if (q && this.byId(q)) id = q;
      else if (typeof localStorage !== 'undefined') {
        const saved = this.byId(localStorage.getItem('mauri_terrainStyle'));
        // A look that has since left the choices: a season's phase becomes Seasons, others Classic.
        if (saved) id = !saved.hidden ? saved.id
          : (Object.values(this.byId('seasons').seasonal).includes(saved.id) ? 'seasons' : 'classic');
      }
    } catch (_) {}
    this.set(id || 'classic', false);
  },

  set(id, save = true) {
    const s = this.byId(id) || TERRAIN_STYLES[0];
    this.current = s;
    if (save) { try { localStorage.setItem('mauri_terrainStyle', s.id); } catch (_) {} }
    // Weather starts fresh with each look (Kohu opens damp and misty; the others dry).
    this._wx = { precip: 0, snow: 0, wet: s.id === 'kohu' ? 0.35 : 0, mist: 0.6, t: 0 };
    this._mod = { dim: 1, cloud: 0, grey: 0 };
    this._lastMs = 0;
    this._computeLook(this._game());
    this._applySprite(this.active);
    return s;
  },

  cycle(dir = 1) {
    if (!this.available()) return null;
    const list = this.choices(), n = list.length, i = list.indexOf(this.current);
    const j = i < 0 ? (dir > 0 ? 0 : n - 1) : (i + dir + n) % n;
    return this.set(list[j].id);
  },

  // A style shader wouldn't build here: say so once and stay Classic.
  fail(why) {
    this._failed = true;
    console.warn('[glstyles] styles off; Classic only:', why || '');
    this.current = TERRAIN_STYLES[0];
    this._eff = null;
    this._applySprite(false);
  },

  _game() {
    try { return (typeof game !== 'undefined' && game) ? game : null; } catch (_) { return null; }
  },

  // What GLTerrain asks of the current style.
  programKey() { return this.active ? this.current.program : 'classic'; },
  colourMode() { return this.active && this.current.colour === 'clean' ? 'clean' : 'baked'; },
  meshStride(terrain) {
    if (!this.active || !this.current.facet || !terrain) return 0;
    const cell = terrain.worldW / Math.max(1, terrain.renderCols - 1);   // world px per render cell
    return Math.max(2, Math.round(this.current.facet.worldPx / cell));
  },
  // The colour the sky (the cleared game area) takes, greyed under a shower and cooled with the
  // glacial grade like Classic's.
  skyRGB(cold) {
    const L = this._eff, g = this._mod.grey;
    const b = L ? L.sky : [200, 210, 220];
    const c = [0, 1, 2].map(i => b[i] + ([176, 184, 190][i] - b[i]) * g);
    return [c[0] * (1 - 0.16 * cold), c[1] * (1 - 0.06 * cold), Math.min(255, c[2] * (1 + 0.05 * cold))];
  },

  // ---- the look this frame ---------------------------------------------------------------------
  // Every field a look can have, filled in, so phases mix field by field (and the draw code never
  // has to ask whether something is there). Cached per look.
  _full(s) {
    if (this._fulls[s.id]) return this._fulls[s.id];
    const d = (v, def) => (v != null ? v : def);
    const ov = s.overlay || {}, sp = s.sprite || {}, fg = s.fog, cl = s.cloud || {}, sn = s.snow || {}, w = s.weather || {};
    const f = {
      id: s.id, program: s.program, kohu: s.id === 'kohu',
      sky: s.sky,
      light: { sun: s.light.sun, sunCol: s.light.sunCol, skyCol: s.light.skyCol, ambient: s.light.ambient },
      relief: d(s.relief, 1),
      bake: s.bake || null,
      cloud: { amount: d(cl.amount, 0), scale: d(cl.scale, 0), wind: cl.wind || [0, 0] },
      fog: { top: fg.top, power: fg.power, col: fg.col, worldHaze: d(fg.worldHaze, 0), mist: d(fg.mist, 0), mistTop: d(fg.mistTop, 0), mistFloor: d(fg.mistFloor, 0) },
      // look2[2] is the mist's noise scale (LIGHT, MIST): one shared default, so a phase without
      // mist mixes into one with it without the pattern zooming.
      look: s.look, look2: (s.look2 || [0, 0, 0, 0]).map((v, i) => (i === 2 && !v ? 1 / 560 : v)),
      tint: s.tint || [1, 1, 1], ink: s.ink || [0, 0, 0], water: s.water,
      snow: { glow: d(sn.glow, 0), sparkle: d(sn.sparkle, 0) },
      weather: { rain: d(w.rain, 0), flurries: d(w.flurries, 0) },
      sprite: { fog: d(sp.fog, 0), cloud: d(sp.cloud, 0), tint: sp.tint || [1, 1, 1], tintAmt: d(sp.tintAmt, 0), desat: d(sp.desat, 0) },
      overlay: {
        glows: (ov.glows || []).map(g => ({ at: g.at, radius: g.radius, amount: g.amount, col: g.col })),
        motes: d(ov.motes, 0), moteCol: ov.moteCol || [1.0, 0.92, 0.72], moteDrift: ov.moteDrift || [6, -3],
        mist: d(ov.mist, 0), grain: d(ov.grain, 0), vignette: d(ov.vignette, 0), vignetteCol: ov.vignetteCol || [0, 0, 0]
      }
    };
    return (this._fulls[s.id] = f);
  },

  // Two filled-in looks mixed at t: numbers and number lists ease; anything else (names, the bake's
  // settings) is taken from the nearer one. A glow can't slide across the screen, so the glows
  // cross-fade: a's dim as b's come up.
  _mix(a, b, t) {
    const mix = (x, y) => {
      if (typeof x === 'number' && typeof y === 'number') return x + (y - x) * t;
      if (Array.isArray(x) && Array.isArray(y)) {
        if (x.length === y.length && typeof x[0] === 'number') return x.map((v, i) => v + (y[i] - v) * t);
        return t < 0.5 ? x : y;
      }
      if (x && y && typeof x === 'object' && typeof y === 'object') {
        const o = {};
        for (const k in x) o[k] = mix(x[k], y[k]);
        return o;
      }
      return t < 0.5 ? x : y;
    };
    const o = mix(a, b);
    o.overlay.glows = a.overlay.glows.map(g => Object.assign({}, g, { amount: g.amount * (1 - t) }))
      .concat(b.overlay.glows.map(g => Object.assign({}, g, { amount: g.amount * t })));
    return o;
  },

  // Which phases are in play: for Seasons, this season's and the next one's, and how far into the
  // change between them (eased); for any other look, itself alone.
  _computeLook(game) {
    const cur = this.current;
    if (cur.classic || !cur.seasonal) {
      // (and forget the seasonal mix: coming back to Seasons must recompute it, not reuse this look)
      this._effKey = null;
      if (cur.classic) { this._eff = null; this._phase = null; return; }
      const L = this._full(cur);
      this._eff = L; this._phase = { a: L, b: L, t: 0 };
      return;
    }
    const sm = game && game.seasonManager, map = cur.seasonal;
    const ka = sm ? sm.currentKey : 'summer', kb = sm ? sm.nextKey : ka;
    const A = this._full(this.byId(map[ka] || map.summer)), B = this._full(this.byId(map[kb] || map[ka] || map.summer));
    let t = sm ? Math.max(0, Math.min(1, sm.transitionProgress || 0)) : 0;
    t = t * t * (3 - 2 * t);
    const key = cur.id + ':' + A.id + '>' + B.id + ':' + t.toFixed(3);
    if (key !== this._effKey || !this._eff) {
      this._eff = t <= 0 ? A : t >= 1 ? B : this._mix(A, B, t);
      this._effKey = key;
    }
    this._phase = { a: A, b: B, t };
  },

  // ---- per frame (GLTerrain.draw, before anything is bound) ----------------------------------
  frame(game) {
    if (!this.active) return;
    const gl = GLBatch.gl;
    const now = (typeof millis === 'function') ? millis() : Date.now();
    const dt = this._lastMs ? Math.min(0.25, (now - this._lastMs) / 1000) : 0;
    this._lastMs = now;
    if (!this._noise) this._noise = this._makeNoise(gl);
    this._computeLook(game);
    // Drift by the frame, not by the clock, so a change of wind (a change of season) never jumps.
    const Lk = this._eff;
    if (Lk) {
      const c = Lk.cloud, cu = this._cloudUV, mu = this._mistUV;
      cu[0] = (cu[0] + c.wind[0] * dt * c.scale) % 1; cu[1] = (cu[1] + c.wind[1] * dt * c.scale) % 1;
      mu[0] = (mu[0] + 0.0105 * dt) % 1; mu[1] = (mu[1] + 0.0041 * dt) % 1;
    }
    // The light bakes: this phase's, and the next one's ready before its turn (so a change of season
    // never waits on a bake). Each is kept on the mesh, keyed by its sun.
    const M = GLTerrain._mesh, ph = this._phase;
    this._bakeA = this._bakeB = null; this._bakeMix = 0; this._bakeMesh = M;
    if (M && ph) {
      const A = this._ensureBake(gl, M, ph.a);
      const B = ph.b !== ph.a ? (this._ensureBake(gl, M, ph.b) || A) : A;
      this._bakeA = A; this._bakeB = B;
      this._bakeMix = (A && B && A !== B) ? ph.t : 0;
    }
    this._weather(game, dt, now / 1000);
  },

  // The weather, eased. Kohu: showers that come and go (more in spring and autumn), snow in a cold
  // winter, mist thickest in autumn and winter. Any other look with `weather`: showers (rain) or
  // flurries (snow) at its strength, passing about twice a season on the game's own clock (so a
  // pause holds them). Wet ground follows the rain and dries slowly.
  _weather(game, dt, t) {
    const L = this._eff, w = this._wx;
    if (!L) return;
    const sm = game && game.seasonManager;
    const ease = (v, to, secs) => v + (to - v) * Math.min(1, dt / secs);
    let precipT, snowT = w.snow, mistT = w.mist, wetBase = 0;
    if (L.kohu) {
      const pick = (tbl) => {
        if (!sm) return tbl.summer;
        const a = tbl[sm.currentKey], b = tbl[sm.nextKey || sm.currentKey];
        return a + (b - a) * (sm.transitionProgress || 0);
      };
      const base = pick({ spring: 0.70, summer: 0.32, autumn: 0.62, winter: 0.62 });
      // Slow, never-repeating swell: a shower passes every minute or so.
      const swell = 0.5 + 0.30 * Math.sin(t * 0.071) + 0.20 * Math.sin(t * 0.163 + 1.7);
      precipT = Math.max(0, Math.min(1, base * (swell - 0.30) * 2.2));
      const winter = sm && sm.getWinterness ? sm.getWinterness() : 0;
      const cold = (game && typeof game.coldIndex === 'number') ? game.coldIndex : 0;
      snowT = Math.max(0, Math.min(1, (winter - 0.35) * 1.8 + cold * 0.5));
      mistT = pick({ spring: 0.65, summer: 0.38, autumn: 0.92, winter: 0.80 });
      wetBase = 0.30;
    } else {
      const secs = ((game && typeof game.playTime === 'number') ? game.playTime : (typeof frameCount === 'number' ? frameCount : 0)) / 60;
      const season = ((typeof CONFIG !== 'undefined' && CONFIG.seasonDuration) || 2400) / 60;
      const rain = L.weather.rain * this._showers(secs, season, 0);
      const flur = L.weather.flurries * this._showers(secs, season, 2.3);
      precipT = Math.min(1, rain + flur);
      if (rain + flur > 0.01) snowT = flur / (rain + flur);
      else if (L.weather.rain + L.weather.flurries > 0) snowT = L.weather.flurries / (L.weather.rain + L.weather.flurries);
    }
    w.precip = ease(w.precip, precipT, 3);
    w.snow = ease(w.snow, snowT, 4);
    w.wet = ease(w.wet, wetBase + (1 - wetBase) * w.precip * (1 - w.snow), w.precip > w.wet ? 6 : 25);
    w.mist = ease(w.mist, mistT, 6);
    w.t = t;
    // A shower dims the sun, thickens the cloud and greys the air (Kohu's light is grey already).
    const fall = L.kohu ? 0 : w.precip, rainNow = fall * (1 - w.snow);
    this._mod = { dim: 1 - 0.38 * rainNow - 0.12 * (fall - rainNow), cloud: 0.30 * rainNow, grey: 0.30 * rainNow };
  },

  // 0..1: is a shower passing? Two of them a season or so, of uneven length, on a clock in seconds.
  _showers(secs, season, phase) {
    const P = Math.max(8, season / 2.2), k = 6.2831853 / P;
    const s = 0.5 + 0.32 * Math.sin(secs * k + phase) + 0.18 * Math.sin(secs * k * 2.33 + 1.7 + phase * 2.0);
    return Math.max(0, Math.min(1, (s - 0.55) * 3.5));
  },

  // The fog's colour, greyed under a shower.
  _fogCol(L) {
    const g = this._mod.grey, c = L.fog.col, grey = [0.70, 0.74, 0.78];
    return [c[0] + (grey[0] - c[0]) * g, c[1] + (grey[1] - c[1]) * g, c[2] + (grey[2] - c[2]) * g];
  },

  // ---- terrain program -------------------------------------------------------------------
  // The ES 3.00 terrain program for one look (`program`: LIGHT, MIST, PRINT or FACET). Attribute
  // names and meanings, and the projection, are Classic's verbatim (the cast must line up).
  buildTerrainProgram(gl, program, waterSteps) {
    const D = '#version 300 es\nprecision highp float;\n#define STYLE_' + program + '\n#define WATER_STEPS ' + waterSteps + '\n';
    const vs = D + `
in vec4 aWorld; in vec3 aNormal; in vec3 aColCur; in vec3 aColNext;
in vec3 aOld; in vec3 aOldN; in vec3 aOldCol;
uniform float uMorph,uBASE,uK,uLIFT,uScrollX,uScrollY,uViewX,uViewY,uViewZoom,uSS,uW,uH,uSeasonBlend,uWorldH;
uniform vec3 uHmap;   // the light bake's extent: world width, world px above y=0, world height covered
out vec3 vN; out vec3 vCol; out float vHaze; out float vWater; out vec2 vWorld; out vec2 vPaint;
out float vElev; out float vDown; out vec2 vUV;
#ifdef STYLE_FACET
flat out vec3 vFlatCol; flat out vec2 vFlatId; flat out float vFlatWater; flat out float vFlatElev;
#endif
void main(){
  float lx=aWorld.x-uScrollX; float ly=aWorld.y-uScrollY;
  float elev=mix(aOld.x,aWorld.z,uMorph);
  float paintX=lx; float paintY=ly*uK - elev*uLIFT + uBASE;
  float sx=uSS*(uViewX+paintX*uViewZoom);
  float sy=uSS*(uViewY+paintY*uViewZoom);
  gl_Position=vec4(sx/uW*2.0-1.0, 1.0 - sy/uH*2.0, 0.0, 1.0);
  vN=mix(aOldN,aNormal,uMorph); vCol=mix(aOldCol,mix(aColCur,aColNext,uSeasonBlend),uMorph);
  vHaze=clamp(1.0 - aWorld.y/uWorldH, 0.0, 1.0);
  vDown=clamp(0.5 - 0.5*gl_Position.y, 0.0, 1.0);
  vWater=uMorph<aOld.z ? aOld.y : aWorld.w; vWorld=aWorld.xy; vPaint=vec2(paintX,paintY); vElev=elev;
  vUV=vec2(aWorld.x/uHmap.x, (aWorld.y+uHmap.y)/uHmap.z);
#ifdef STYLE_FACET
  vFlatCol=vCol; vFlatId=aWorld.xy; vFlatWater=vWater; vFlatElev=elev;
#endif
}`;
    const fs = D + `
in vec3 vN; in vec3 vCol; in float vHaze; in float vWater; in vec2 vWorld; in vec2 vPaint;
in float vElev; in float vDown; in vec2 vUV;
#ifdef STYLE_FACET
flat in vec3 vFlatCol; flat in vec2 vFlatId; flat in float vFlatWater; flat in float vFlatElev;
#endif
out vec4 oCol;
uniform vec3 uSun; uniform float uAmbient; uniform float uFrost; uniform vec3 uFrostCol;
uniform vec3 uHazeCol; uniform float uHazeAmt; uniform float uTime; uniform vec3 uWaterCol;
uniform vec3 uSunCol; uniform vec3 uSkyCol; uniform float uCold; uniform vec3 uColdTint;
uniform float uSnowLine; uniform vec3 uSnowCol; uniform float uAlpha; uniform float uWaterOnly;
uniform float uMorph;
uniform sampler2D uBake; uniform sampler2D uNoise; uniform float uHasBake;
uniform sampler2D uBake2; uniform float uBakeMix;   // the next season's light, and how far toward it
uniform vec4 uMistP;   // LIGHT's valley fog: noise uv per world px, drift (uv), floor (elevation)
uniform vec4 uSnowP;   // LIGHT's snow: how much light it holds, how often a crystal glints
uniform vec4 uCloud;   // amount, noise uv per world px, drift offset (uv)
uniform vec4 uFog;     // top-of-screen fog, its falloff power, valley mist, mist top (elevation)
uniform vec3 uFogCol;
uniform vec4 uLook; uniform vec4 uLook2;   // each style's knobs (see TERRAIN_STYLES)
uniform vec3 uTint; uniform vec3 uInk;
uniform vec4 uGeo;     // LIFT/K, target px per world px, K, sea level (elevation)
uniform vec4 uWx;      // rain, snow, wetness, contour interval
uniform float uRelief; // how strongly slopes shade (1 = Classic's normals)

float luma(vec3 c){return dot(c,vec3(0.299,0.587,0.114));}
float hash12(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
// An anti-aliased line at each multiple of 'interval' of v, 'px' pixels wide. 'fw' is fwidth(v),
// taken outside any branch. Fades out where lines crowd closer than a few pixels.
float iso(float v, float interval, float px, float fw){
  float f=v/interval; float w=max(fw/interval,1e-5);
  float d=abs(fract(f+0.5)-0.5);
  return (1.0-smoothstep(0.5*px*w, 0.5*px*w+w, d))*(1.0-smoothstep(0.14,0.40,w));
}
float snowCover(float e, float flatness){ return smoothstep(uSnowLine,uSnowLine+0.14,e)*(0.35+0.65*flatness); }

#if defined(STYLE_LIGHT) || defined(STYLE_FACET)
// Classic's caustic water, shared.
float caustic(){
  float time=uTime*0.1+23.0;
  vec2 uvw=vPaint*vec2(0.0090,0.0026); uvw.x+=uTime*0.030;
  vec2 p=mod(uvw*6.28318530718,6.28318530718)-250.0;
  vec2 iq=p; float c=1.0; float inten=0.005;
  for(int n=0;n<WATER_STEPS;n++){
    float t=time*(1.0-(3.5/float(n+1)));
    iq=p+vec2(cos(t-iq.x)+sin(t+iq.y), sin(t-iq.y)+cos(t+iq.x));
    c+=1.0/length(vec2(p.x/(sin(iq.x+t)/inten), p.y/(cos(iq.y+t)/inten)));
  }
  c/=float(WATER_STEPS); c=1.17-pow(c,1.4);
  float c2=c*c; float h=c2*c2*c2*c2;
  return floor(h*16.0+0.5)/16.0;
}
#endif

void main(){
  if(uWaterOnly>0.5 && vWater<0.5) discard;
  vec3 sun=normalize(uSun);
  vec3 N=normalize(vec3(vN.xy*uRelief, vN.z));
  // Everything that needs derivatives or a mipmapped fetch is taken here, outside the branches.
  vec4 B=vec4(1.0,1.0,0.5,0.5);
  if(uHasBake>0.5){
    vec4 b1=texture(uBake,vUV);
    if(uBakeMix>0.0) b1.r=mix(b1.r, texture(uBake2,vUV).r, uBakeMix);   // shadows only: the rings don't follow the sun
    B=mix(B,b1,uMorph);
  }
  vec2 cxy=vec2(vWorld.x, vWorld.y - vElev*uGeo.x);   // 'cloud space': where a cloud's shadow lands
  float cl=1.0;
  if(uCloud.x>0.0){
    vec2 c=cxy*uCloud.y+uCloud.zw;
    float n=texture(uNoise,c).r*0.8+texture(uNoise,c*2.3+vec2(0.31,0.17)).g*0.2;
    cl=1.0-uCloud.x*smoothstep(0.50,0.70,n);
  }
  float fwE=fwidth(vElev);
  float coast=1.0-smoothstep(0.0, 1.5*fwidth(vWater)+1e-4, abs(vWater-0.5));
  float far=pow(1.0-vDown, uFog.y);
  float flatness=clamp(N.z,0.0,1.0);
  vec3 col;

#ifdef STYLE_LIGHT
  // ---- Mārama / Ahiahi: sun, sky and the shadows the ranges cast -----------------------------
  float sh=B.r*cl;
  float ao=mix(1.0,B.g,uLook.x);
  // The surf: two layers of the noise drifting slowly different ways across each other (about 2
  // and 1.3 world px a second), so it moves and changes shape. One layer, near still, read as a
  // fixed pattern (2026-12-14). A glade sits far above the sea, so its whole pool is 'shore' and
  // wears this.
  float foamN=texture(uNoise, vWorld*0.021+vec2(uTime*0.040, uTime*0.017)).b*0.55
             +texture(uNoise, vWorld*0.034+vec2(0.37-uTime*0.030, 0.61+uTime*0.034)).b*0.45;
  if(vWater>0.5){
    float h=caustic();
    vec3 cc=clamp(vec3(h)+vec3(0.0,0.42,0.5),0.0,1.0);
    float depth=clamp(vElev*6.0,0.0,1.0);
    cc=mix(mix(uWaterCol,cc,0.55),cc,depth);
    vec3 sceneLit=uSkyCol*uAmbient+uSunCol*(1.0-uAmbient)*mix(1.0,sh,0.7);
    col=cc*mix(vec3(1.0),sceneLit,0.6);
    col+=uSunCol*h*0.30*sh*uLook.w;                                  // the sun glinting on the crests
    float shore=smoothstep(uGeo.w-0.030,uGeo.w-0.004,vElev);
    col=mix(col,vec3(0.95,0.97,0.98),shore*(0.30+0.45*smoothstep(0.47,0.64,foamN)));   // surf on the shelf (narrower: two layers average out)
    if(uWx.x*(1.0-uWx.y)>0.01){                                          // a shower: rings on the water
      vec2 p=vWorld*0.13; vec2 cell=floor(p); vec2 f=fract(p)-0.5;
      float hh=hash12(cell); float ph=fract(uTime*0.85+hh);
      vec2 o=vec2(hash12(cell+7.1),hash12(cell+3.3))-0.5;
      float r=length(f-o*0.5);
      float ring=(1.0-smoothstep(0.0,0.06,abs(r-ph*0.42)))*(1.0-ph)*step(hh,0.75);
      col+=vec3(0.80,0.86,0.90)*ring*0.30*uWx.x*(1.0-uWx.y);
    }
  } else {
    float d=max(0.0,dot(N,sun));
    float sky=(0.62+0.38*N.z)*ao;
    vec3 lit=uSkyCol*uAmbient*sky + uSunCol*(1.0-uAmbient)*d*sh;
    lit+=uTint*uLook.y*(1.0-sh)*sky*(1.0-uAmbient);                  // the sky's colour fills the shade
    col=vCol*lit;
    if(uWx.z>0.01){                                                    // wet after a shower: deeper, richer, a sheen
      float l=luma(col); col=mix(vec3(l),col,1.0+0.25*uWx.z); col*=1.0-0.12*uWx.z;
      col+=uSkyCol*0.05*uWx.z*flatness*flatness;
    }
    float snow=snowCover(vElev,flatness);
    vec3 snowLit=uSnowCol*(uSkyCol*uAmbient*sky*vec3(0.90,0.97,1.10) + uSunCol*(1.0-uAmbient)*d*sh
                 + uTint*uLook.y*(1.0-sh)*sky*0.8);
    if(uSnowP.x>0.0) snowLit+=uSnowCol*uSkyCol*uSnowP.x*sky;           // moonlit snow holds the light
    col=mix(col,snowLit,snow);
    if(uSnowP.y>0.0 && snow>0.05){                                     // ...and a crystal glints now and then
      vec2 p=vWorld*0.42; vec2 cell=floor(p); vec2 f=fract(p)-0.5;
      float hs=hash12(cell);
      float on=step(0.955, hash12(cell+floor(uTime*1.3+hs*7.0)));
      vec2 o=vec2(hash12(cell+3.7),hash12(cell+9.2))-0.5;
      float pt=1.0-smoothstep(0.06,0.22,length(f-o*0.5));
      col+=uSunCol*on*pt*snow*(0.35+0.65*sh)*uSnowP.y;
    }
    float L=iso(vElev,uWx.w,1.0,fwE)*uLook.z + iso(vElev,uWx.w*5.0,1.6,fwE)*uLook2.x;
    col*=1.0-L;                                                        // the game's contours, as faint survey lines
  }
  col=mix(vec3(luma(col)),col,1.0+uLook2.y);                          // clear air: colour holds its strength
  col*=mix(0.94,1.06,vDown);
  if(uFog.z>0.0){                                                      // fog lying in the valleys, drifting
    vec2 mxy=cxy*uMistP.x+uMistP.yz;
    float mn=texture(uNoise,mxy).g*0.65+texture(uNoise,mxy*0.47+vec2(0.5,0.21)).r*0.35;
    float low=smoothstep(uFog.w, uFog.w-0.16, vElev)*smoothstep(uMistP.w-0.10, uMistP.w, vElev);   // between floor and top
    float mist=clamp(low*(0.25+1.30*B.b)*smoothstep(0.30,0.85,mn)*1.4,0.0,1.0)*uFog.z;
    col=mix(col,mix(uFogCol,vec3(0.86,0.91,1.0),clamp(uSnowP.x*1.6,0.0,0.75)),mist);   // under the moon: pale, snow-lit
  }
  col=mix(col,uFogCol,uFog.x*far);
#endif

#ifdef STYLE_MIST
  // ---- Kohu: overcast, wet, the mist in the valleys -----------------------------------------
  float ao=mix(1.0,B.g,uLook.x);
  float wet=uWx.z;
  vec2 mxy=cxy*uLook2.z+uLook2.xy;
  float mn=texture(uNoise,mxy).g*0.65+texture(uNoise,mxy*0.47+vec2(0.5,0.21)).r*0.35;   // broad, soft banks
  if(vWater>0.5){
    float depth=clamp(vElev*6.0,0.0,1.0);
    vec3 deep=mix(uWaterCol*0.85, uWaterCol*1.3+0.04, depth);
    col=mix(deep, uSkyCol*0.80, 0.22+0.50*far);                        // grey sky in the water, more of it far off
    // rain rings
    vec2 p=vWorld*0.13; vec2 cell=floor(p); vec2 f=fract(p)-0.5;
    float hh=hash12(cell); float ph=fract(uTime*0.85+hh);
    vec2 o=vec2(hash12(cell+7.1),hash12(cell+3.3))-0.5;
    float r=length(f-o*0.5);
    float ring=(1.0-smoothstep(0.0,0.06,abs(r-ph*0.42)))*(1.0-ph)*step(hh,0.75);
    col+=vec3(0.75,0.80,0.82)*ring*0.28*uWx.x*(1.0-uWx.y);
  } else {
    float wrap=clamp(dot(N,sun)*0.5+0.5,0.0,1.0);
    float sky=(0.55+0.45*N.z)*ao;
    vec3 lit=uSkyCol*uAmbient*sky + uSunCol*(1.0-uAmbient)*wrap*mix(1.0,B.r,0.4)*cl;
    col=vCol*lit;
    float l=luma(col); col=mix(vec3(l),col,1.0+0.32*wet); col*=1.0-0.17*wet;   // wet bush: deeper, richer
    col+=uSkyCol*0.06*wet*flatness*flatness;                                // sky sheen on wet flats
    float snow=snowCover(vElev,flatness);
    vec3 snowLit=uSnowCol*(uSkyCol*uAmbient*sky + uSunCol*(1.0-uAmbient)*wrap*0.8);
    col=mix(col,snowLit,snow);
    col*=1.0-iso(vElev,uWx.w,1.0,fwE)*uLook.z;
  }
  // Valley mist: below the mist top, thickest in the hollows, drifting.
  float low=smoothstep(uFog.w, uFog.w-0.16, vElev);
  float mist=clamp(low*(0.25+1.30*B.b)*smoothstep(0.30,0.85,mn)*1.4,0.0,1.0)*uFog.z;
  col=mix(col,uFogCol,mist);
  col=mix(col,uFogCol,uFog.x*far);
#endif

#ifdef STYLE_PRINT
  // ---- Tuhi: washed pigment, three tones, inked lines ----------------------------------------
  vec3 paper=uTint; vec3 ink=uInk;
  float d=dot(N,sun);
  float l=clamp(0.50+0.80*d,0.0,1.0)*mix(1.0,B.r,0.75)*mix(1.0,B.g,0.35);
  float ridge=smoothstep(0.62,0.85,B.a);
  // World y racing past per pixel (1 on flat ground): a slope seen edge-on, i.e. a skyline.
  float graze=smoothstep(3.0,6.0,abs(dFdy(vWorld.y))*uGeo.z*uGeo.y);
  float fD=sqrt(max(uGeo.w-vElev,0.0)/max(uGeo.w,1e-3));
  float fwD=fwidth(fD);
  float hx=(vPaint.x+vPaint.y)/uLook2.x; float fwH=fwidth(hx);
  if(vWater>0.5){
    col=mix(paper, uWaterCol, 0.60);
    float lines=iso(fD, 0.12, 1.0, fwD)*(1.0-0.55*fD);                // water-lining, closest at the shore
    col=mix(col, ink*vec3(0.9,1.3,1.9), lines*0.50);
  } else {
    vec3 pig=mix(paper, vCol*1.06, uLook.x);
    float tone=smoothstep(0.36,0.40,l)*0.5+smoothstep(0.68,0.72,l)*0.5;
    col=pig*mix(uLook.y,1.03,tone);
    float snow=snowCover(vElev,flatness);
    col=mix(col, paper*1.03, snow);                                       // snow is the paper left bare
    float h1=iso(vElev,uWx.w/5.0,0.9,fwE)*(1.0-smoothstep(0.42,0.62,l)); // contour-hatching in the shade
    float dh=abs(fract(hx+0.5)-0.5); float wH=max(fwH,1e-5);
    float h2=(1.0-smoothstep(0.45*wH,1.45*wH,dh))*(1.0-smoothstep(0.20,0.38,l))*(1.0-smoothstep(0.2,0.45,wH));
    float cont=iso(vElev,uWx.w,1.1,fwE)*0.55+iso(vElev,uWx.w*5.0,2.0,fwE)*0.30;
    vec3 inkHere=mix(ink, ink*vec3(0.9,1.2,1.7), snow);                   // blue ink on the snow
    col=mix(col, paper*1.04, ridge*0.35*(1.0-snow));                     // crests left pale, as a printer wipes them
    float amt=clamp(max(max(h1,h2)*0.42,cont)+graze*0.65,0.0,1.0);
    col=mix(col, inkHere, amt);
  }
  col=mix(col, ink*vec3(0.85,1.15,1.5), coast*0.85);                    // the coastline, inked
  col=mix(col, paper, uFog.x*far);
#endif

#ifdef STYLE_FACET
  // ---- Pounamu: flat facets, jade, glints -------------------------------------------------
  vec3 P=vec3(vWorld.x, vWorld.y, vElev*uLook.x);
  vec3 Nf=normalize(cross(dFdx(P),dFdy(P)));
  if(Nf.z<0.0) Nf=-Nf;
  float jit=(hash12(vFlatId*0.37+11.0)-0.5)*uLook.z;
  if(vFlatWater>0.5){
    float depth=clamp(vFlatElev/max(uGeo.w,1e-3),0.0,1.0);
    float band=floor(depth*4.0+0.5)/4.0;
    col=mix(uWaterCol, uInk, band);
    col*=0.86+0.24*max(0.0,dot(Nf,sun))+jit;
    float tw=hash12(vFlatId+floor(uTime*1.6+hash12(vFlatId)*9.0));
    col+=vec3(0.85,1.0,0.95)*step(0.955,tw)*0.30;                     // a facet catching the sun
  } else {
    vec3 base=mix(vFlatCol, vFlatCol*uTint, uLook.y);
    float d=max(0.0,dot(Nf,sun));
    vec3 lit=uSkyCol*uAmbient*(0.62+0.38*Nf.z) + uSunCol*(1.0-uAmbient)*d;
    col=base*lit*(1.0+jit);
    float snow=step(uSnowLine+0.05, vFlatElev);
    col=mix(col, uSnowCol*lit*vec3(0.95,0.99,1.06), snow);
    col=floor(col*uLook.w+0.5)/uLook.w;                                // a few tones per hue: carved, not painted
  }
  col=mix(col,uFogCol,uFog.x*far);
#endif

  // Shared tail: Classic's world haze, frost and glacial grade (a gameplay cue; kept as Classic has it).
  col=mix(col,uHazeCol,uHazeAmt*vHaze*vHaze);
  col=mix(col,uFrostCol,uFrost*0.30);
  float g=luma(col);
  col=mix(col,vec3(g),uCold*0.50*(1.0-0.5*vDown));
  col*=mix(vec3(1.0),uColdTint,uCold);
  col*=(1.0-uCold*0.10);
  oCol=vec4(col,uAlpha);
}`;
    const prog = this._link(gl, vs, fs);
    return GLTerrain._entryFor(gl, prog, ['uHmap', 'uBake', 'uNoise', 'uHasBake', 'uCloud', 'uFog', 'uFogCol',
      'uLook', 'uLook2', 'uTint', 'uInk', 'uGeo', 'uWx', 'uRelief', 'uBake2', 'uBakeMix', 'uMistP', 'uSnowP']);
  },

  _link(gl, vs, fs, attribs) {
    const co = (ty, src) => {
      const s = gl.createShader(ty); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error(log);
      }
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, co(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, co(gl.FRAGMENT_SHADER, fs));
    if (attribs) attribs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  },

  // The style's uniforms for the terrain program in use, after GLTerrain._bindScene's own (some of
  // which are set again here). Leaves texture unit 0 active.
  bindTerrain(gl, L, game, tss) {
    const s = this._eff, t = game.terrain, P = Projection, M = GLTerrain._mesh, md = this._mod;
    if (!s) return;
    const lt = s.light, fog = s.fog, sea = t._waterBiome ? t._waterBiome.maxElevation : 0.1;
    gl.uniform3f(L.uSun, lt.sun[0], lt.sun[1], lt.sun[2]);
    gl.uniform3f(L.uSunCol, lt.sunCol[0] * md.dim, lt.sunCol[1] * md.dim, lt.sunCol[2] * md.dim);
    gl.uniform3f(L.uSkyCol, lt.skyCol[0], lt.skyCol[1], lt.skyCol[2]);
    gl.uniform1f(L.uAmbient, lt.ambient);
    gl.uniform1f(L.uHazeAmt, fog.worldHaze);
    gl.uniform1f(L.uRelief, s.relief);
    gl.uniform3f(L.uWaterCol, s.water[0] / 255, s.water[1] / 255, s.water[2] / 255);
    const c = s.cloud, cuv = this._cloudUV;
    gl.uniform4f(L.uCloud, Math.min(0.7, c.amount + md.cloud), c.scale, cuv[0], cuv[1]);
    const wx = this._wx, drift = this._mistUV;
    gl.uniform4f(L.uFog, fog.top, fog.power, s.kohu ? fog.mist * wx.mist : fog.mist, fog.mistTop);
    const fc = this._fogCol(s);
    gl.uniform3f(L.uFogCol, fc[0], fc[1], fc[2]);
    const lk = s.look, lk2 = s.look2;
    gl.uniform4f(L.uLook, lk[0], lk[1], lk[2], lk[3]);
    if (s.kohu) gl.uniform4f(L.uLook2, drift[0], drift[1], lk2[2], 0);
    else gl.uniform4f(L.uLook2, lk2[0], lk2[1], lk2[2], lk2[3]);
    gl.uniform4f(L.uMistP, lk2[2] || 1 / 520, drift[0], drift[1], fog.mistFloor);
    gl.uniform4f(L.uSnowP, s.snow.glow, s.snow.sparkle, 0, 0);
    gl.uniform3f(L.uTint, s.tint[0], s.tint[1], s.tint[2]);
    gl.uniform3f(L.uInk, s.ink[0], s.ink[1], s.ink[2]);
    const zoomPx = CONFIG.viewZoom * (tss || 1);
    gl.uniform4f(L.uGeo, P.LIFT / Math.max(0.05, P.K), zoomPx, P.K, sea);
    const ci = (t.config && t.config.contourInterval) || CONFIG.contourInterval || 0.045;
    gl.uniform4f(L.uWx, wx.precip, wx.snow, wx.wet, ci);
    // The light bakes (this season's on unit 1, the next one's on unit 3) and the noise (unit 2).
    const own = this._bakeMesh === M;
    const bake = own ? this._bakeA : null, bake2 = (own && this._bakeB) || bake;
    gl.uniform1f(L.uHasBake, bake ? 1 : 0);
    gl.uniform1f(L.uBakeMix, bake ? this._bakeMix : 0);
    if (bake) gl.uniform3f(L.uHmap, bake.worldW, bake.top, bake.spanH);
    else gl.uniform3f(L.uHmap, t.worldW || 1, 0, t.worldH || 1);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bake ? bake.tex : null);
    gl.uniform1i(L.uBake, 1);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, bake2 ? bake2.tex : null);
    gl.uniform1i(L.uBake2, 3);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this._noise);
    gl.uniform1i(L.uNoise, 2);
    gl.activeTexture(gl.TEXTURE0);
  },

  // ---- the light bake ----------------------------------------------------------------------
  // What a look's bake depends on: its sun and height scale (and the land, kept on the mesh).
  _bakeKey(L) {
    if (!L || !L.bake) return null;
    return L.light.sun.join(',') + '|' + L.bake.heightScale + '|' + L.bake.reach + '|' +
      (this._trueHeight()).toFixed(1);
  },
  // World px per unit of elevation, as the 3D view shows the hills: elevation 1.0 lifts LIFT on
  // screen through a camera K = cos(pitch) over, so its true height is LIFT / sin(pitch).
  _trueHeight() {
    const P = Projection, K = Math.min(0.98, Math.max(0.2, P.K));
    return P.LIFT / Math.sqrt(1 - K * K);
  },

  // The bake for look L on this mesh, made if it isn't there yet. A mesh keeps up to four (the
  // seasons use three suns); past that, the one used longest ago goes.
  _ensureBake(gl, mesh, L) {
    const key = this._bakeKey(L);
    if (!key || !mesh.src || !mesh.geom) return null;
    const bakes = mesh.styleBakes || (mesh.styleBakes = {});
    let b = bakes[key];
    if (!b) {
      try { b = this._runBake(gl, mesh, key, L); }
      catch (e) { console.warn('[glstyles] light bake failed:', e && e.message); b = { key, tex: null, failed: true }; }
      bakes[key] = b;
      const keys = Object.keys(bakes);
      if (keys.length > 4) {
        const old = keys.filter(k => k !== key).sort((x, y) => bakes[x].used - bakes[y].used)[0];
        if (bakes[old].tex) gl.deleteTexture(bakes[old].tex);
        delete bakes[old];
      }
    }
    b.used = ++this._bakeTick;
    return b.tex ? b : null;
  },

  // The land's heights at a uniform world pitch (the mesh's skirt rows are coarser than its own),
  // 16-bit: kept on the mesh, so a change of sun only re-runs the GPU pass.
  _heightField(mesh) {
    if (mesh.styleHeights) return mesh.styleHeights;
    const { cols, rows, extRows, worldYs, worldW, worldH } = mesh.geom;
    const H = mesh.src.heightMap;
    const dy = worldH / Math.max(1, rows - 1);
    const top = Math.ceil((-worldYs[0]) / dy - 1e-6);              // rows above y = 0
    const bot = Math.ceil((worldYs[extRows - 1] - worldH) / dy - 1e-6);
    const h = top + rows + bot, w = cols;
    const data = new Uint16Array(w * h);
    let er = 0;
    for (let j = 0; j < h; j++) {
      const y = (j - top) * dy;
      while (er < extRows - 2 && worldYs[er + 1] < y) er++;
      const y0 = worldYs[er], y1 = worldYs[er + 1];
      const f = y1 > y0 ? Math.max(0, Math.min(1, (y - y0) / (y1 - y0))) : 0;
      const a = er * cols, b = (er + 1) * cols, o = j * w;
      for (let x = 0; x < w; x++) {
        const v = H[a + x] + (H[b + x] - H[a + x]) * f;
        data[o + x] = Math.max(0, Math.min(65535, Math.round(v * 65535)));
      }
    }
    mesh.styleHeights = { data, w, h, worldW, top: top * dy, spanH: h * dy, dx: worldW / Math.max(1, cols - 1), dy };
    return mesh.styleHeights;
  },

  _runBake(gl, mesh, key, s) {
    const hf = this._heightField(mesh);
    if (!this._bakeProg) {
      const vs = '#version 300 es\nin vec2 aPos;out vec2 vUV;void main(){vUV=aPos*0.5+0.5;gl_Position=vec4(aPos,0.0,1.0);}';
      const fs = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uH;
uniform vec2 uSpan;    // the texture's extent in world px
uniform vec3 uSunW;    // xy: unit step toward the sun (world), z: the ray's rise per world px (elevation)
uniform float uHS;     // world px per unit of elevation, for the shadows (the style's scale)
uniform float uHR;     // ...and for the rings (the true scale)
uniform float uReach;  // how far a shadow can fall (world px)
float H(vec2 uv){ vec4 t=texture(uH,uv); return (t.r*65280.0+t.g*255.0)/65535.0; }
void main(){
  vec2 per=1.0/uSpan;
  float h0=H(vUV);
  // Cast shadow: march toward the sun; the closest the ray comes to the ground sets the penumbra.
  float sh=1.0; float t=1.0;
  for(int i=0;i<40;i++){
    float above=(h0+t*uSunW.z-H(vUV+uSunW.xy*per*t))*uHS+0.6;
    sh=min(sh, clamp(0.5+4.0*above/t, 0.0, 1.0));
    t+=max(1.0,t*0.14);
    if(t>uReach) break;
  }
  // Rings at 4, 12 and 40 px: sky occlusion, ridges (above the mid ring) and valleys (below the far one).
  float occ=0.0, m2=0.0, m3=0.0;
  for(int i=0;i<8;i++){
    float a=float(i)*0.7853982+0.3927;
    vec2 dir=vec2(cos(a),sin(a))*per;
    float h1=H(vUV+dir*4.0), h2=H(vUV+dir*12.0), h3=H(vUV+dir*40.0);
    occ+=clamp((h1-h0)*uHR/4.0,0.0,1.0)*0.5+clamp((h2-h0)*uHR/12.0,0.0,1.0)*0.5;
    m2+=h2; m3+=h3;
  }
  occ/=8.0; m2/=8.0; m3/=8.0;
  float ao=1.0-clamp(occ*1.2,0.0,1.0);
  float valley=clamp(0.5+(m3-h0)*uHR/22.0,0.0,1.0);
  float ridge=clamp(0.5+(h0-m2)*uHR/14.0,0.0,1.0);
  o=vec4(sh,ao,valley,ridge);
}`;
      this._bakeProg = this._link(gl, vs, fs, ['aPos']);
      this._bakeLoc = {};
      for (const u of ['uH', 'uSpan', 'uSunW', 'uHS', 'uHR', 'uReach']) this._bakeLoc[u] = gl.getUniformLocation(this._bakeProg, u);
    }
    // Heights in: 16 bits packed into R (high) and G (low) of an RGBA8 texture, sampled NEAREST.
    const packed = new Uint8Array(hf.w * hf.h * 4);
    for (let i = 0, j = 0; i < hf.data.length; i++, j += 4) { const v = hf.data[i]; packed[j] = v >> 8; packed[j + 1] = v & 255; }
    const hTex = this._texture(gl, hf.w, hf.h, packed, gl.NEAREST);
    // Light out: RGBA8 at half the heights' resolution, filtered.
    const W = Math.max(1, Math.ceil(hf.w / 2)), Hh = Math.max(1, Math.ceil(hf.h / 2));
    const out = this._texture(gl, W, Hh, null, gl.LINEAR);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fbo); gl.deleteTexture(hTex); gl.deleteTexture(out);
      throw new Error('bake framebuffer incomplete');
    }
    gl.viewport(0, 0, W, Hh);
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(this._bakeProg);
    const sun = s.light.sun, hl = Math.hypot(sun[0], sun[1]) || 1;
    const HS = this._trueHeight() * s.bake.heightScale;
    gl.uniform2f(this._bakeLoc.uSpan, hf.w * hf.dx, hf.h * hf.dy);
    gl.uniform3f(this._bakeLoc.uSunW, sun[0] / hl, sun[1] / hl, (sun[2] / hl) / HS);
    gl.uniform1f(this._bakeLoc.uHS, HS);
    gl.uniform1f(this._bakeLoc.uHR, this._trueHeight());
    gl.uniform1f(this._bakeLoc.uReach, s.bake.reach);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, hTex);
    gl.uniform1i(this._bakeLoc.uH, 0);
    this._drawTri(gl);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(hTex);
    gl.viewport(0, 0, GLBatch.W, GLBatch.H);
    gl.enable(gl.BLEND);
    gl.useProgram(GLBatch._prog);
    return { key, tex: out, worldW: hf.w * hf.dx, top: hf.top, spanH: hf.spanH, used: 0 };
  },

  _texture(gl, w, h, data, filter) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return tex;
  },

  // One triangle over the whole target (positions in clip space at attribute 0).
  _drawTri(gl) {
    if (!this._tri) {
      this._tri = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this._tri);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this._tri);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(0);
  },

  // A mesh let go (GLTerrain._free): its bake goes with it.
  freeMesh(mesh) {
    if (!mesh) return;
    if (mesh.styleBakes && GLBatch.gl) {
      for (const k in mesh.styleBakes) if (mesh.styleBakes[k].tex) GLBatch.gl.deleteTexture(mesh.styleBakes[k].tex);
    }
    mesh.styleBakes = null; mesh.styleHeights = null;
    if (this._bakeMesh === mesh) { this._bakeA = this._bakeB = this._bakeMesh = null; }
  },

  // ---- noise ---------------------------------------------------------------------------------
  // 256² RGBA, every channel tiling: R broad cloud shapes, G mist, B finer detail, A paper grain.
  _makeNoise(gl) {
    const N = 256, data = new Uint8Array(N * N * 4);
    let seed = 1234567;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const lattices = {};
    const lattice = (p, k) => lattices[p + ':' + k] || (lattices[p + ':' + k] = Float32Array.from({ length: p * p }, rnd));
    const value = (g, p, x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const x0 = ((xi % p) + p) % p, x1 = (x0 + 1) % p, y0 = ((yi % p) + p) % p, y1 = (y0 + 1) % p;
      const a = g[y0 * p + x0], b = g[y0 * p + x1], c = g[y1 * p + x0], d = g[y1 * p + x1];
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
    const fbm = (u, v, base, oct, k) => {
      let sum = 0, amp = 0.5, tot = 0;
      for (let o = 0; o < oct; o++) {
        const p = base << o;
        sum += amp * value(lattice(p, k), p, u * p, v * p); tot += amp; amp *= 0.5;
      }
      return sum / tot;
    };
    const ch = [new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N * N)];
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const u = x / N, v = y / N, i = y * N + x;
        ch[0][i] = fbm(u, v, 4, 5, 0);
        ch[1][i] = fbm(u, v, 6, 4, 1);
        ch[2][i] = fbm(u, v, 16, 3, 2);
        ch[3][i] = 0.55 * value(lattice(128, 3), 128, u * 128, v * 128) + 0.45 * rnd();
      }
    }
    for (let k = 0; k < 4; k++) {   // stretch each channel to the full 0..1
      let lo = Infinity, hi = -Infinity;
      for (const v of ch[k]) { if (v < lo) lo = v; if (v > hi) hi = v; }
      const s = 255 / Math.max(1e-6, hi - lo);
      for (let i = 0; i < N * N; i++) data[i * 4 + k] = (ch[k][i] - lo) * s;
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  },

  // ---- the overlay (mist, rain/snow, grain, glow, vignette) ---------------------------------
  // Called from Simulation.render after the cast and before the Pouākai in flight, so the
  // weather lies over the land and the birds on it, and the eagles soar above it.
  drawOverlay(game) {
    const s = this._eff;
    if (!this.active || !s || this._ovFailed || typeof GLTerrain === 'undefined' || GLTerrain._drawnFrame !== frameCount) return;
    const ov = s.overlay, wx = this._wx;
    const glows = ov.glows.filter(g => g.amount > 0.001).slice(0, 4);
    // Nothing to draw (Mārama on a dry day, Pounamu): skip the pass.
    if (!(ov.vignette > 0 || ov.motes > 0 || ov.mist > 0 || ov.grain > 0 || wx.precip > 0.01 || glows.length)) return;
    const gl = GLBatch.gl;
    if (!this._ovProg) {
      try { this._buildOverlay(gl); } catch (e) { console.warn('[glstyles] overlay failed:', e && e.message); this._ovFailed = true; return; }
    }
    GLBatch._flush();
    if (GLBatch._olFlush) GLBatch._olFlush();
    const ss = (typeof spriteSS === 'function') ? spriteSS() : 1;
    const clip = game._worldClip();
    const t = game.terrain, P = Projection, U = this._ovLoc;
    const now = ((typeof millis === 'function') ? millis() : Date.now()) / 1000;
    gl.useProgram(this._ovProg);
    gl.viewport(0, 0, GLBatch.W, GLBatch.H);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.max(0, Math.round(clip.x * ss)), GLBatch.H - Math.round((clip.y + clip.h) * ss),
               Math.round(clip.w * ss), Math.round(clip.h * ss));
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);   // keep the canvas's alpha
    gl.uniform2f(U.uRes, GLBatch.W, GLBatch.H);
    gl.uniform4f(U.uView, CONFIG.viewX, CONFIG.viewY, CONFIG.viewZoom, ss);
    gl.uniform4f(U.uScroll, t.scrollX || 0, t.scrollY || 0, P.K, P.BASE);
    gl.uniform1f(U.uTime, now);
    const mist = ov.mist * (s.kohu ? wx.mist : 1), drift = this._mistUV, fc = this._fogCol(s);
    const pale = Math.min(0.75, s.snow.glow * 1.6), pc = [0.86, 0.91, 1.0];   // snow-lit, as the valley fog
    gl.uniform4f(U.uMist, mist, s.look2[2] || 1 / 560, drift[0], drift[1]);
    gl.uniform3f(U.uMistCol, fc[0] + (pc[0] - fc[0]) * pale, fc[1] + (pc[1] - fc[1]) * pale, fc[2] + (pc[2] - fc[2]) * pale);
    gl.uniform4f(U.uPrecip, wx.precip, wx.snow, 0, 0);
    gl.uniform1f(U.uGrain, ov.grain);
    const vc = ov.vignetteCol;
    gl.uniform4f(U.uVig, ov.vignette, vc[0], vc[1], vc[2]);
    const gv = new Float32Array(16), gc = new Float32Array(12);
    glows.forEach((g, i) => {
      gv.set([g.at[0], g.at[1], g.radius, g.amount], i * 4);
      gc.set(g.col, i * 3);
    });
    gl.uniform4fv(U.uGlow, gv);
    gl.uniform3fv(U.uGlowCol, gc);
    gl.uniform1f(U.uMotes, ov.motes);
    gl.uniform3f(U.uMoteCol, ov.moteCol[0], ov.moteCol[1], ov.moteCol[2]);
    gl.uniform2f(U.uMoteDrift, ov.moteDrift[0], ov.moteDrift[1]);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this._noise);
    gl.uniform1i(U.uNoise, 2);
    gl.activeTexture(gl.TEXTURE0);
    this._drawTri(gl);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(GLBatch._prog);
  },

  _buildOverlay(gl) {
    const vs = '#version 300 es\nin vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}';
    const fs = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;      // the GL canvas (backing px)
uniform vec4 uView;     // viewX, viewY, zoom, supersample
uniform vec4 uScroll;   // scrollX, scrollY, K, BASE
uniform float uTime;
uniform sampler2D uNoise;
uniform vec4 uMist;     // amount, noise uv per world px, drift offset (uv)
uniform vec3 uMistCol;
uniform vec4 uPrecip;   // amount, snow share
uniform float uGrain;
uniform vec4 uVig;      // amount, colour
uniform vec4 uGlow[4];  // each: centre (0..1 of the screen), radius, amount (0: off)
uniform vec3 uGlowCol[4];
uniform float uMotes;
uniform vec3 uMoteCol;
uniform vec2 uMoteDrift; // logical px a second (the motes move the other way)
float hash12(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
// Layer b over the running layer a (both straight alpha).
vec4 over(vec4 a, vec3 c, float al){ float A=al+a.a*(1.0-al); vec3 C=(c*al+a.rgb*a.a*(1.0-al))/max(A,1e-4); return vec4(C,A); }
float rain(vec2 p, float t, float cw, float ch, float speed, float seed, float dens){
  p.x+=p.y*0.16; p.y-=t*speed;
  vec2 q=vec2(p.x/cw, p.y/ch); vec2 cell=floor(q); vec2 f=fract(q);
  float on=step(hash12(cell+seed), dens);
  float x0=0.15+0.7*hash12(cell+seed+11.0);
  float len=0.30+0.35*hash12(cell+seed+5.0);
  float y0=hash12(cell+seed+3.0)*(1.0-len);
  float inY=smoothstep(y0,y0+0.06,f.y)*(1.0-smoothstep(y0+len-0.10,y0+len,f.y));
  return on*inY*(1.0-smoothstep(0.25,1.0,abs(f.x-x0)*cw));
}
float flakes(vec2 p, float t, float cs, float speed, float seed, float dens){
  p.y-=t*speed; p.x+=sin(p.y*0.021+t*0.8+seed)*7.0;
  vec2 cell=floor(p/cs); vec2 f=fract(p/cs)-0.5;
  float on=step(hash12(cell+seed), dens);
  vec2 off=vec2(hash12(cell+seed+1.3),hash12(cell+seed+7.7))-0.5;
  float r=length((f-off*0.6)*cs); float size=1.1+1.7*hash12(cell+seed+2.1);
  return on*(1.0-smoothstep(size*0.45,size,r));
}
void main(){
  vec2 fc=vec2(gl_FragCoord.x, uRes.y-gl_FragCoord.y)/uView.w;   // logical px, from the top left
  vec2 uv=vec2(gl_FragCoord.x/uRes.x, 1.0-gl_FragCoord.y/uRes.y);
  float far=1.0-uv.y;
  vec2 paint=(fc-uView.xy)/uView.z;
  vec2 cxy=vec2(paint.x+uScroll.x, (paint.y-uScroll.w)/uScroll.z+uScroll.y);   // cloud space, as the terrain's
  vec4 a=vec4(0.0);
  if(uVig.x>0.0){
    vec2 d=(uv-0.5)*vec2(uRes.x/uRes.y,1.0);
    float v=smoothstep(0.42,1.05,length(d));
    a=over(a, uVig.yzw, v*uVig.x);
  }
  for(int i=0;i<4;i++){
    if(uGlow[i].w>0.0){
      float r=length((uv-uGlow[i].xy)*vec2(uRes.x/uRes.y,1.0))/uGlow[i].z;
      a=over(a, uGlowCol[i], uGlow[i].w*pow(max(0.0,1.0-r),2.0));
    }
  }
  if(uMist.x>0.0){
    vec2 m=cxy*uMist.y+uMist.zw;
    float n=texture(uNoise,m*0.8).g*0.6+texture(uNoise,m*0.37+vec2(0.37,0.11)).r*0.4;
    float wisp=smoothstep(0.42,0.80,n);
    a=over(a, uMistCol, uMist.x*wisp*(0.30+0.70*far));
  }
  if(uMotes>0.0){
    // Pollen and dust adrift in the low sun (ice crystals under the moon), catching the light now and then.
    vec2 p=fc+uTime*uMoteDrift;
    vec2 cell=floor(p/38.0); vec2 f=fract(p/38.0)-0.5;
    float h=hash12(cell);
    vec2 off=vec2(hash12(cell+4.2),hash12(cell+9.1))-0.5;
    float r=length((f-off*0.7)*38.0);
    float tw=0.5+0.5*sin(uTime*(1.2+h*2.0)+h*40.0);
    float mote=step(h,0.35)*(1.0-smoothstep(0.4,1.4,r))*tw;
    a=over(a, uMoteCol, mote*uMotes*0.55);
  }
  if(uPrecip.x>0.01){
    float dens=0.10+0.40*uPrecip.x;
    float rn=0.0, sn=0.0;
    if(uPrecip.y<0.99){
      rn=max(rain(fc,uTime,10.0,90.0,520.0,0.0,dens), rain(fc,uTime,7.0,60.0,380.0,17.0,dens)*0.6);
    }
    if(uPrecip.y>0.01){
      sn=max(flakes(fc,uTime,30.0,42.0,3.0,dens*1.3), flakes(fc,uTime,19.0,27.0,29.0,dens)*0.6);
    }
    float fade=smoothstep(0.01,0.25,uPrecip.x);   // a shower begins and ends gently
    a=over(a, vec3(0.86,0.90,0.94), rn*(1.0-uPrecip.y)*0.40*fade);
    a=over(a, vec3(0.97,0.98,1.0), sn*uPrecip.y*0.85*fade);
    a=over(a, vec3(0.70,0.75,0.78), uPrecip.x*0.10*(1.0-uPrecip.y));   // the grey of the shower itself
  }
  if(uGrain>0.0){
    float g=texture(uNoise, fc/180.0).a;
    float fib=texture(uNoise, fc*vec2(0.0035,0.012)).b;   // long fibres in the paper
    float v=g*0.75+fib*0.25-0.5;
    a=over(a, v>0.0 ? vec3(1.0,0.99,0.95) : vec3(0.45,0.38,0.28), abs(v)*2.0*uGrain);
  }
  if(a.a<0.002) discard;
  o=a;
}`;
    this._ovProg = this._link(gl, vs, fs, ['aPos']);
    this._ovLoc = {};
    for (const u of ['uRes', 'uView', 'uScroll', 'uTime', 'uNoise', 'uMist', 'uMistCol', 'uPrecip', 'uGrain',
      'uVig', 'uGlow', 'uGlowCol', 'uMotes', 'uMoteCol', 'uMoteDrift']) this._ovLoc[u] = gl.getUniformLocation(this._ovProg, u);
  },

  // ---- the cast in the same air (sprite batch variant) -----------------------------------------
  // GLBatch's own shader plus: fog by screen depth as the terrain's, the cloud shadow, a style
  // tint and a little desaturation. Outlines (silhouette quads) are left exactly as they were.
  _applySprite(on) {
    if (typeof GLBatch === 'undefined' || !GLBatch.gl || !GLBatch._gl2) return;
    const B = GLBatch, gl = B.gl;
    if (on) {
      if (!this._sprProg) {
        try { this._buildSprite(gl); }
        catch (e) { console.warn('[glstyles] sprite variant failed:', e && e.message); return; }
      }
      if (!this._sprOrig) this._sprOrig = { prog: B._prog, uSampler: B._uSampler, uCold: B._uCold, uColdTint: B._uColdTint };
      B._prog = this._sprProg; B._uSampler = this._sprLoc.uTex; B._uCold = this._sprLoc.uCold; B._uColdTint = this._sprLoc.uColdTint;
      B._preDraw = (g) => this._spriteUniforms(g);
    } else if (this._sprOrig) {
      const o = this._sprOrig;
      B._prog = o.prog; B._uSampler = o.uSampler; B._uCold = o.uCold; B._uColdTint = o.uColdTint;
      B._preDraw = null;
      this._sprOrig = null;
    }
  },

  _buildSprite(gl) {
    const vs = `#version 300 es
in vec2 aPos; in vec2 aUV; in vec4 aCol; in float aSil;
out vec2 vUV; out vec4 vCol; out float vSil;
void main(){vUV=aUV;vCol=aCol;vSil=aSil;gl_Position=vec4(aPos,0.0,1.0);}`;
    const fs = `#version 300 es
precision highp float;
in vec2 vUV; in vec4 vCol; in float vSil; out vec4 o;
uniform sampler2D uTex; uniform float uCold; uniform vec3 uColdTint;
uniform sampler2D uNoise;
uniform vec4 uSA;       // fog amount, fog power, cloud amount, tint amount
uniform vec3 uSFogCol; uniform vec3 uSTint;
uniform vec4 uSView;    // viewX, viewY, zoom, supersample
uniform vec4 uSScroll;  // scrollX, scrollY, K, BASE
uniform vec4 uSCloud;   // noise uv per world px, drift offset (uv), desaturation
uniform vec2 uSRes;
void main(){
  vec4 t=texture(uTex,vUV);
  float a=mix(t.a, smoothstep(0.06,0.30,t.a), vSil)*vCol.a;
  vec3 rgb=mix(t.rgb*vCol.rgb,vCol.rgb,vSil);
  float grd=uCold*(1.0-vSil);
  float g=dot(rgb, vec3(0.299,0.587,0.114));
  rgb=mix(rgb, vec3(g), grd*0.5);
  rgb*=mix(vec3(1.0), uColdTint, grd);
  rgb*=(1.0 - grd*0.10);
  float k=1.0-vSil;
  if(k>0.0 && (uSA.x>0.0 || uSA.z>0.0 || uSA.w>0.0 || uSCloud.w>0.0)){
    float lum=dot(rgb, vec3(0.299,0.587,0.114));
    rgb=mix(rgb, vec3(lum), uSCloud.w*k);
    rgb*=mix(vec3(1.0), uSTint, uSA.w*k);
    if(uSA.z>0.0){
      vec2 fc=vec2(gl_FragCoord.x, uSRes.y-gl_FragCoord.y)/uSView.w;
      vec2 paint=(fc-uSView.xy)/uSView.z;
      vec2 cxy=vec2(paint.x+uSScroll.x, (paint.y-uSScroll.w)/uSScroll.z+uSScroll.y);
      vec2 c=cxy*uSCloud.x+uSCloud.yz;
      float n=texture(uNoise,c).r*0.8+texture(uNoise,c*2.3+vec2(0.31,0.17)).g*0.2;
      rgb*=1.0-uSA.z*smoothstep(0.50,0.70,n)*k;
    }
    float far=pow(gl_FragCoord.y/uSRes.y, uSA.y);
    rgb=mix(rgb, uSFogCol, uSA.x*far*k);
  }
  o=vec4(rgb,a);
}`;
    this._sprProg = this._link(gl, vs, fs, ['aPos', 'aUV', 'aCol', 'aSil']);
    this._sprLoc = {};
    for (const u of ['uTex', 'uCold', 'uColdTint', 'uNoise', 'uSA', 'uSFogCol', 'uSTint', 'uSView', 'uSScroll', 'uSCloud', 'uSRes'])
      this._sprLoc[u] = gl.getUniformLocation(this._sprProg, u);
  },

  // Per batch draw (GLBatch._flush, with the variant in use). Neutral on a frame the GPU terrain
  // didn't draw (top-down, menus), so the cast is only ever graded with the land under it.
  _spriteUniforms(gl) {
    const L = this._sprLoc, s = this._eff, sp = s ? s.sprite : null;
    const live = this.active && s && typeof GLTerrain !== 'undefined' && GLTerrain._drawnFrame === frameCount && game && game.terrain;
    if (!live) {
      gl.uniform4f(L.uSA, 0, 1, 0, 0);
      gl.uniform4f(L.uSCloud, 0, 0, 0, 0);
      return;
    }
    if (this._sprFrame === frameCount) return;   // uniforms hold until the next frame
    this._sprFrame = frameCount;
    const ss = (typeof spriteSS === 'function') ? spriteSS() : 1;
    const t = game.terrain, P = Projection, c = s.cloud, md = this._mod, cuv = this._cloudUV;
    // The look's tint, and a little of a shower's gloom (the cast isn't lit by the sun term).
    const k = 1 - (1 - md.dim) * 0.6;
    const tint = sp.tint.map(v => (1 + (v - 1) * sp.tintAmt) * k);
    const fc = this._fogCol(s);
    gl.uniform4f(L.uSA, sp.fog * s.fog.top, s.fog.power, sp.cloud * Math.min(0.7, c.amount + md.cloud), 1);
    gl.uniform3f(L.uSFogCol, fc[0], fc[1], fc[2]);
    gl.uniform3f(L.uSTint, tint[0], tint[1], tint[2]);
    gl.uniform4f(L.uSView, CONFIG.viewX, CONFIG.viewY, CONFIG.viewZoom, ss);
    gl.uniform4f(L.uSScroll, t.scrollX || 0, t.scrollY || 0, P.K, P.BASE);
    gl.uniform4f(L.uSCloud, c.scale, cuv[0], cuv[1], sp.desat);
    gl.uniform2f(L.uSRes, GLBatch.W, GLBatch.H);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this._noise);
    gl.uniform1i(L.uNoise, 2);
    gl.activeTexture(gl.TEXTURE0);
  }
};
