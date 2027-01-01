// ============================================================================
// THE LAND BEYOND THE WINDOW, AND THE VIEW'S MOVE FROM YEAR TO YEAR
// ============================================================================
// What this is. Everything here is for the eye. The game is played inside one window of the land;
// the 3D view leans over, so it also shows ground past the window's far and near edges, and at the
// turn of an endless year it travels over ground that is in no window at all. Four parts:
//
//   SCENERY     What stands beyond the window. Where a neighbouring quadrant is alive
//               (mauri_quadrants.js) that is its own forest and animals, drawn where they are.
//               Elsewhere it is plants that belong to the view alone: the same kinds, as thick on
//               the ground, in the same season. They are never in the Simulation.
//   YEAR_VIEW   The move itself: one long ease of the view from the old quadrant to the new, with
//               the old country still standing behind it and the new already ahead. Every fourth
//               year the land is made again, colder, and the window widens: then the ground rises
//               from the old shape to the new and the view draws back, all on the same ease.
//   LAND_PREP   That new land, made a little each frame over the half year before it is needed, so
//               the year turns without a pause.
//   VIEW_ANGLE  How far the 3D view leans and how tall the hills stand (the player's setting).
//
// What it may touch. Nothing the simulation reads, and none of its random numbers: a run plays out
// the same with all of this off (LAND_PREP makes exactly the land Game._maybeGlacialDeepen would).
// The Simulation's own timing of a year change (Game._updateWorldGridPan: fadeOut, pan, fadeIn) is
// unchanged; the view keeps its own clock over the top of it.
//
// Called from: Game.update (_updateWorldGridPan), Game.render, Simulation._render3D / render.
// ============================================================================

const smoother01 = (t) => { t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t * t * (t * (t * 6 - 15) + 10); };
const smooth01 = (t) => { t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t * (3 - 2 * t); };

// ============================================================================
// SCENERY
// ============================================================================
const SCENERY = {
  MARGIN: 30,          // how far off the frame (world units) something is still drawn
  MINE_MS: 2.5,        // the most time a frame spends planting
  REFRESH: 40,         // frames for every view-only plant to be brought up to the season once

  land: null,          // the height map all of this is planted on
  tiles: null,         // view-only plants by area, 'col,row' (areas off the land's edge included): { plants, trees, low, age }
  old: null,           // the country before the land was made again, going as the new comes: [{ ox, oy, low, trees }]

  // `_cast` entries for what isn't the Simulation's own, reused from frame to frame.
  _pool: [], _used: 0,

  reset() { this.land = this.tiles = this.old = this.V = null; this._gap = undefined; this.holes = []; this._used = 0; this._pool.length = 0; },

  // Planting and looks use the game's random numbers; put them back as they were.
  _aside(seed, fn) {
    const p = (typeof p5 !== 'undefined' && p5.instance) || window, was = p._lcg_random_state;
    randomSeed(seed >>> 0);
    try { return fn(); } finally { p._lcg_random_state = was; }
  },

  // Whether area (c, r) is alive in its own right, and so is drawn from its own lists.
  _living(c, r) {
    return typeof QUADRANTS !== 'undefined' && QUADRANTS.on() && QUADRANTS.list
      ? QUADRANTS.list.find(q => q.col === c && q.row === r) || null : null;
  },

  // ---- Each frame (Game.render, before the cast is drawn) ------------------------------------------
  // Plant what the view can see, and bring some of it up to the season.
  update(game) {
    const t = game.terrain;
    this._used = 0;
    if (!t || !t.heightMap) { this.V = null; return; }
    if (this.land !== t.heightMap) { this.land = t.heightMap; this.tiles = new Map(); }
    const V = this.V = this._view(t);
    this._holes(game);
    if (!Projection.relief) return;   // (looking straight down, nothing past the window shows)
    const t0 = performance.now(), opening = frameCount - (game._castFadeStartFrame ?? -999) < 90;
    for (let r = Math.floor(V.y0 / t._pitchY); r <= Math.floor(V.y1 / t._pitchY); r++) {
      for (let c = Math.max(0, Math.floor(V.x0 / t._pitchX)); c <= Math.min(t.worldGridCols - 1, Math.floor(V.x1 / t._pitchX)); c++) {
        if (this._living(c, r)) continue;
        const key = c + ',' + r;
        let tile = this.tiles.get(key);
        if (!tile) {
          if (performance.now() - t0 > this.MINE_MS) continue;
          this.tiles.set(key, tile = { c, r, plants: [], trees: [], low: [], age: opening ? 1 : 0 });
          this._plant(game, tile);
        }
        tile.age = Math.min(1, tile.age + 1 / 45);
        this._season(game, tile);
      }
    }
  },

  // The windows something else is (or was) standing in, where this is not to be drawn over it:
  // the Simulation's own, and the one just left. `shown` is how much of this shows there.
  _holes(game) {
    const t = game.terrain, tr = game._yearTransition, H = this.holes = [], w = t.mapWidth, h = t.mapHeight;
    const add = (x, y, shown) => H.push({ x0: x, y0: y, x1: x + w, y1: y + h, shown });
    const empty = tr ? tr.phase === 'pan' : t.isPanning();
    const want = empty ? 1 : 1 - game._ownCast().plants;
    // (A module's own pans clear the land and people it again at a stroke: ease over that.)
    this._gap = tr || YEAR_VIEW.on ? want : (this._gap ?? want) + Math.max(-1 / 45, Math.min(1 / 45, want - (this._gap ?? want)));
    add(t._activeOriginX, t._activeOriginY, this._gap);
    const L = YEAR_VIEW.left;
    if (L) add(L.ox, L.oy, 1 - L.shown);
  },
  holes: [],

  // The stretch of land on screen, world units, with room for tall trees.
  _view(t) {
    const z = CONFIG.viewZoom, P = Projection, M = this.MARGIN, K = P.relief ? P.K : 1, B = P.relief ? P.BASE : 0, L = P.relief ? P.LIFT : 0;
    const px0 = -CONFIG.viewX / z, px1 = (CONFIG.canvasWidth - CONFIG.viewX) / z;
    const py0 = -CONFIG.viewY / z, py1 = (CONFIG.canvasHeight - CONFIG.viewY) / z;
    return { x0: t.scrollX + px0 - M, x1: t.scrollX + px1 + M, py0: py0 - 6, py1: py1 + 70, K,
             y0: t.scrollY + (py0 - 6 - B) / K, y1: t.scrollY + (py1 + 70 + L - B) / K };
  },

  // ---- View-only plants ----------------------------------------------------------------------------
  // Plant area (c, r) as Simulation.spawnPlants plants a window: the same kinds on the same ground,
  // as thick. The same area of the same land always comes out the same.
  _plant(game, tile) {
    const t = game.terrain, W = t._pitchX, H = t._pitchY, ox = tile.c * W, oy = tile.r * H;
    const reach = Projection.OVERSCAN * t.viewH, few = !!CONFIG.perfMode, G = t.worldGridRows, inside = tile.r >= 0 && tile.r < G;
    // (An area off the land: only as deep as the view can ever see.)
    const y0 = tile.r < 0 ? Math.max(0, H * -tile.r - reach) : 0, y1 = tile.r >= G ? Math.min(H, reach - H * (tile.r - G)) : H;
    const n = Math.round((CONFIG.plantDensity || 0) * W * (y1 - y0) / 4);   // (spawnPlants tries every 2 × 2 patch)
    this._aside((t.seed * 7919 + tile.c * 104729 + (tile.r + 8) * 1299709) | 0, () => {
      for (let i = 0; i < n; i++) {
        const x = random(W), y = random(y0, y1), pick = random(), when = random();
        const wx = ox + x, wy = oy + y;
        const elev = inside ? t.heightMap[Math.min(t.gridRows - 1, wy * t.invScale | 0) * t.gridCols + Math.min(t.gridCols - 1, wx * t.invScale | 0)]
          : t.drawnElevation(wx, wy);
        const biome = t.biomeAt(elev, wx, wy);
        if (!biome.canHavePlants || (t.features.length && t._inFeatureWater(wx, wy))) continue;
        const kinds = biome.plantTypes;
        const type = biome.plantWeights ? this._weighted(kinds, biome.plantWeights, pick) : kinds[(pick * kinds.length) | 0];
        if (few && !FOREST_TREES.has(type)) continue;
        const p = new Plant(x, y, type, t, biome.key);
        p.elevation = elev;
        p._when = when;   // (when, along a change, this one comes or goes)
        this._look(game, p, true);
        tile.plants.push(p);
        (FOREST_TREES.has(type) ? tile.trees : tile.low).push(p);
      }
    });
  },

  _weighted(kinds, weights, r) {
    let sum = 0;
    for (const k of kinds) sum += weights[k] ?? 1;
    r *= sum;
    for (const k of kinds) { r -= weights[k] ?? 1; if (r < 0) return k; }
    return kinds[kinds.length - 1];
  },

  // Bring one plant to how it would look by now: Plant.update's own rules for the season, with the
  // die-back and the growing made to fit how seldom this runs.
  _look(game, p, now) {
    const sm = game.seasonManager;
    p.update(sm);
    const bare = sm.currentKey !== 'summer' && !p.evergreen && sm.shouldPlantBeDormant(p.elevation, p.biomeKey) && p._when < sm.getDormancyChance();
    if (bare && !p.dormant) p.goDormant();
    else if (!bare && p.dormant) { p.dormant = false; p.growth = 0.3; }
    if (!p.dormant) p.growth = now ? 1 : Math.min(1, p.growth + 0.08);
  },

  _season(game, tile) {
    const n = tile.plants.length, step = this.REFRESH;
    if (!n || game.state !== GAME_STATE.PLAYING) return;
    this._aside(frameCount, () => { for (let i = frameCount % step; i < n; i += step) this._look(game, tile.plants[i], false); });
  },

  // ---- Drawing ---------------------------------------------------------------------------------------
  // The groups of things to draw this frame that aren't in the Simulation:
  //   { ox, oy    where their (0, 0) lies on the land
  //     low, trees, cast, nests, high   ground plants; trees; animals and the like; nests; Pouākai
  //     shown, cast01            how much of the plants (one by one) and of the animals shows
  //     holes                    keep out of the windows something else stands in
  //     from }                   standing on the land before this one, while that is still on screen
  groups(game) {
    const t = game.terrain, out = this._groups, V = this.V;
    out.length = 0;
    if (!this.tiles || !V) return out;
    const sees = (c, r) => (c + 1) * t._pitchX >= V.x0 && c * t._pitchX <= V.x1 && (r + 1) * t._pitchY >= V.y0 && r * t._pitchY <= V.y1;
    const plants = YEAR_VIEW.newPlants(), cast = YEAR_VIEW.animals();
    for (const g of this.old || []) out.push(g);
    if (YEAR_VIEW.left) out.push(YEAR_VIEW.left);
    if (Projection.relief) for (const tile of this.tiles.values()) {
      if (sees(tile.c, tile.r)) out.push({ ox: tile.c * t._pitchX, oy: tile.r * t._pitchY, low: tile.low, trees: tile.trees, shown: Math.min(plants, tile.age), holes: true });
    }
    if (typeof QUADRANTS !== 'undefined' && QUADRANTS.on() && QUADRANTS.list) {
      for (const q of QUADRANTS.list) {
        if (q.i === QUADRANTS.here || q.stale || !q.state || !q.state.plants || !sees(q.col, q.row)) continue;
        const s = q.state;
        out.push({ ox: q.col * t._pitchX, oy: q.row * t._pitchY, low: s.groundPlants, trees: s.treePlants, shown: plants, cast01: cast,
                   nests: s.nestingSites, cast: [s.placeables, s.eggs, s.shells, s.moas, ...Object.values(s.otherEntities || {})], high: s.eagles });
      }
      const party = QUADRANTS._party;   // (those going on with the view, between the two)
      if (party && QUADRANTS.here < 0 && !YEAR_VIEW.land) {
        out.push({ ox: party.from.col * t._pitchX, oy: party.from.row * t._pitchY, cast: [party.moas.map(p => p.m)], cast01: cast });
      }
    }
    return out;
  },
  _groups: [],

  // How much of plant `p` shows when `shown` (0..1) of its stand does: they come and go one by one.
  _part(p, shown) {
    if (shown >= 1) return 1;
    if (shown <= 0) return 0;
    const when = p._when ?? (p._when = ((p.swayPhase || 0) * 7.13) % 1);
    return smooth01((shown * 1.35 - when) / 0.35);
  },

  // The height of the ground on screen under `e`, at (wx, wy) on the land. Off the land's edge, and
  // on a land that is going or coming, that means the noise; a plant stays put, so it asks once.
  _height(t, g, wx, wy, e) {
    const M = t._morph, off = wy < 0 || wy >= t.worldH || wx >= t.worldW, still = e.swayPhase !== undefined;
    let now;
    if (still && e._landIs === t.heightMap) now = e._landH;
    else {
      now = off || g.from ? t.drawnElevation(wx, wy)
        : t.heightMap[Math.min(t.gridRows - 1, wy * t.invScale | 0) * t.gridCols + Math.max(0, Math.min(t.gridCols - 1, wx * t.invScale | 0))];
      if (still) { e._landIs = t.heightMap; e._landH = now; }
    }
    if (!M) return now;
    let was;
    if (still && e._wasOn === M) was = e._wasH;
    else { was = M.from(wx, wy); if (still) { e._wasOn = M; e._wasH = was; } }
    return lerp(was, now, M.m);
  },

  // Put a list on `into`, as entries the Simulation's drawing can sort with its own.
  collect(game, g, list, into, shown, eachPlant, filter) {
    if (!list || !list.length || shown <= 0) return;
    const t = game.terrain, V = this.V, holes = g.holes ? this.holes : null;
    const dx = g.ox - t._activeOriginX, dy = g.oy - t._activeOriginY, oy = (t.scrollY - t._activeOriginY) * V.K;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if ((!e.alive && !e.dormant) || e.type === 'Storm' || (filter && !filter(e))) continue;
      const wx = e.pos.x + g.ox, wy = e.pos.y + g.oy;
      if (wx < V.x0 || wx > V.x1 || wy < V.y0 || wy > V.y1) continue;
      let part = shown;
      if (holes) for (const h of holes) if (wx >= h.x0 && wx < h.x1 && wy >= h.y0 && wy < h.y1) part = Math.min(part, h.shown);
      const a = eachPlant ? this._part(e, part) : part;
      if (a <= 0.01) continue;
      const py = Projection.groundY(e.pos.y + dy, this._height(t, g, wx, wy, e));
      if (py - oy < V.py0 || py - oy > V.py1) continue;
      const b = this._pool[this._used] || (this._pool[this._used] = { beyond: true });
      this._used++;
      b.e = e; b._py = py; b.x = dx; b.y = py - e.pos.y; b.a = a;
      into.push(b);
    }
  },

  // Draw one entry (Simulation._render3D).
  draw(b, method = 'render') {
    const R = _renderer;
    liftPush(R);
    R.drawingContext.translate(b.x, b.y);
    R.drawingContext.globalAlpha = this.alpha * b.a;
    b.e[method]();
    liftPop(R);
  },
  alpha: 1   // the whole cast's fade as a level opens (Game.render)
};

// ============================================================================
// YEAR_VIEW: the view's move to the next quadrant
// ============================================================================
const YEAR_VIEW = {
  FRAMES: 190,        // how long the view takes to cross to the next quadrant...
  FRAMES_LAND: 250,   // ...and when the land is being made again around it
  MAX_STEP: 2,        // the most of it one frame can cover (frames' worth), however long that frame took
  // Graphics Low (CONFIG.perfMode): the land made again in fewer frames, and a slow frame may cover
  // more of it, so a slow machine isn't held in the morph (it drew both lands' plants all through it).
  FRAMES_LAND_LOW: 130,
  MAX_STEP_LOW: 4,

  on: false,
  t: 0, frames: 1, e: 0,
  from: null, to: null,
  left: null,         // the plants of the place just left, where nothing lives on there (a SCENERY group)
  land: null,         // the land being left, while the ground eases from it: { m, from(wx, wy) }
  _fauna: 1,

  reset() { this.on = false; this._dropLand(); this.left = null; this._fauna = 1; if (typeof GLTerrain !== 'undefined') GLTerrain.setMorph(1); },

  // How far the view is (world units) from the window the game is being played in: nothing, but
  // while it moves there.
  _off: { x: 0, y: 0 },
  get off() {
    const t = game && game.terrain, o = this._off;
    o.x = t ? t.scrollX - t._activeOriginX : 0; o.y = t ? t.scrollY - t._activeOriginY : 0;
    return o;
  },

  // How much of the new land's plants shows, and of the animals, while the land is being made again.
  newPlants() { return this.on && this.land ? smooth01((this.e - 0.12) / 0.6) : 1; },
  animals() { return this._fauna; },

  // The window's cast is about to be put away as the view pans off: its plants go on standing
  // there, for show. (A story level's or the journey's pan to its next area calls this alone.)
  leavePlants(game) {
    const t = game.terrain, sim = game.simulation;
    this.left = { ox: t._activeOriginX, oy: t._activeOriginY, low: sim.groundPlants.slice(), trees: sim.treePlants.slice(), shown: 1 };
  },

  // The old quadrant's cast is about to be put away and the view to set off (Game._updateWorldGridPan).
  beforeUnload(game) {
    const t = game.terrain;
    this.left = null;
    if (!(typeof QUADRANTS !== 'undefined' && QUADRANTS.on())) this.leavePlants(game);
    this._was = { x: t.scrollX, y: t.scrollY, zoom: CONFIG.viewZoom, vx: CONFIG.viewX, vy: CONFIG.viewY,
                  w: t.mapWidth, h: t.mapHeight, worldH: t.worldH, LIFT: Projection.LIFT, BASE: Projection.BASE };
  },

  // ...and the land has been made again in between (Game._maybeGlacialDeepen): keep the old ground and
  // its forest, for the new to grow up through.
  beforeLand(game) {
    const t = game.terrain, H = t.heightMap, cols = t.gridCols, rows = t.gridRows, inv = t.invScale, ww = t.worldW, wh = t.worldH;
    const bare = Object.assign(Object.create(Object.getPrototypeOf(t)), t);   // (the land as it was, for the ground off its edge)
    this.land = { m: 0, from: (x, y) => {
      if (x < 0 || y < 0 || x >= ww || y >= wh) return bare.drawnElevation(x, y);
      return H[Math.min(rows - 1, y * inv | 0) * cols + Math.min(cols - 1, x * inv | 0)];
    } };
    // (Looking straight down: the picture of it, to fade from.)
    const flat = t.seasonBuffers, key = t.seasonManager ? t.seasonManager.currentKey : 'summer';
    if (!Projection.relief && flat[key]) { this.land.flat = { img: flat[key], w: ww, h: wh }; flat[key] = null; }
    const old = [];
    const keep = (ox, oy, low, trees) => old.push({ ox, oy, low: low.slice(), trees: trees.slice(), shown: 1, from: true });
    if (SCENERY.tiles) {
      // (Only what stands clear of the old window: the old forest itself stood in that.)
      const x0 = t._activeOriginX, y0 = t._activeOriginY, x1 = x0 + t.mapWidth, y1 = y0 + t.mapHeight;
      for (const tile of SCENERY.tiles.values()) {
        const ox = tile.c * t._pitchX, oy = tile.r * t._pitchY;
        const clear = (p) => { const x = p.pos.x + ox, y = p.pos.y + oy; return x < x0 || x >= x1 || y < y0 || y >= y1; };
        keep(ox, oy, tile.low.filter(clear), tile.trees.filter(clear));
      }
    }
    if (typeof QUADRANTS !== 'undefined' && QUADRANTS.on() && QUADRANTS.list) {
      for (const q of QUADRANTS.list) if (q.state && q.state.plants) keep(q.col * t._pitchX, q.row * t._pitchY, q.state.groundPlants, q.state.treePlants);
    }
    if (this.left) { this.left.from = true; old.push(this.left); this.left = null; }
    for (const T of ALPINE_FLORA.standing()) keep(T.c * t._pitchX, T.r * t._pitchY, T.low, []);
    SCENERY.old = old;
  },

  // Set off for the quadrant now active.
  start(game) {
    const t = game.terrain, w = this._was, relief = Projection.relief, K = relief ? Projection.K : 1;
    if (!w) return;
    const b = game._baseView(), v = game._viewport(), grew = !!this.land;
    // (The land can only ease in where its mesh was made for it. Otherwise it is simply there.)
    if (grew && !(relief ? GLTerrain.easesIn(t) : this.land.flat)) this._dropLand();
    this.on = true; this.t = 0; this.e = 0;
    this.frames = grew ? (CONFIG.perfMode ? this.FRAMES_LAND_LOW : this.FRAMES_LAND) : this.FRAMES;
    t._morph = this.land;
    // The point of the old window at the middle of the screen, and the same point of the new,
    // larger window laid over it, so that nothing on screen has moved when the new one takes over.
    const cx = (v.x + v.w / 2 - w.vx) / w.zoom, cy = (v.y + v.h / 2 - w.vy) / w.zoom;
    const gx = (t.mapWidth - w.w) / 2, gy = (t.mapHeight - w.h) / 2;
    this.from = { x: w.x - gx, y: w.y - gy / K, z: Math.log(w.zoom / b.z), cx: cx + gx, cy: cy + gy, LIFT: w.LIFT, BASE: w.BASE, worldH: w.worldH };
    this.to = { x: t._activeOriginX, y: t._activeOriginY, z: 0, cx: t.mapWidth / 2, cy: t.mapHeight / 2 };
    this._zooms = Math.abs(this.from.z) > 1e-3 || grew;
    this._was = null;
    this.apply(game);
  },

  // A step of it (Game._updateWorldGridPan, each update).
  step(game, dt) {
    const tr = game._yearTransition, f = Math.min(CONFIG.perfMode ? this.MAX_STEP_LOW : this.MAX_STEP, dt);
    // Where the next quadrant is peopled afresh, the animals go from view before the move. Where the
    // quadrants live on they stay in view, but for the year the land is made again: they are moved
    // to their new ground then, out of sight, and come back as it settles.
    const lives = typeof QUADRANTS !== 'undefined' && QUADRANTS.on();
    const hide = tr && (lives ? (tr.phase === 'fadeOut' && !!game._landChangeAt(game.cycle)) || (!!this.land && this.e < 0.3) || QUADRANTS.refitting() : tr.phase === 'fadeOut');
    this._fauna += Math.max(-f / 24, Math.min(f / 40, (hide ? 0 : 1) - this._fauna));
    if (this.on) {
      this.t += f;
      this.e = smoother01(this.t / this.frames);
      if (this.land) {
        this.land.m = smooth01((this.e - 0.02) / 0.9);
        for (const g of SCENERY.old || []) g.shown = 1 - smooth01((this.e - 0.08) / 0.7);
      }
      if (this.t >= this.frames) this._arrived(game);
    } else if (this.left) {
      // The last of the old quadrant, where it still shows past the edge, turns into plain scenery.
      this.left.shown -= f / 60;
      if (this.left.shown <= 0) this.left = null;
    }
    this.apply(game);
  },

  _dropLand() {
    if (this.land && this.land.flat) freeGraphics(this.land.flat.img);
    this.land = SCENERY.old = null;
  },

  _arrived(game) {
    const t = game.terrain;
    this.on = false;
    this._dropLand();
    t.scrollX = t._activeOriginX; t.scrollY = t._activeOriginY;
    t._drawnWorldH = 0;
    game._configureProjection();
    if (game.camera && this._zooms) Object.assign(game.camera, { zoom: 1, cx: this.to.cx, cy: this.to.cy, ax: 0.5, ay: 0.5, tween: null });
    game._updateViewTransform();
  },

  // Set the view to where the move has got to.
  apply(game) {
    const t = game.terrain;
    if (!t) return;
    t._morph = this.on ? this.land : null;
    if (typeof GLTerrain !== 'undefined') GLTerrain.setMorph(t._morph ? t._morph.m : 1);
    if (!this.on) return;
    const a = this.from, b = this.to, e = this.e;
    t.scrollX = lerp(a.x, b.x, e);
    t.scrollY = lerp(a.y, b.y, e);
    if (this._zooms) {
      t._drawnWorldH = lerp(a.worldH, t.worldH, e);
      game._configureProjection();
      Projection.LIFT = lerp(a.LIFT, Projection.LIFT, e);
      Projection.BASE = lerp(a.BASE, Projection.BASE, e);
      Object.assign(game.camera, { zoom: Math.exp(lerp(a.z, 0, e)), cx: lerp(a.cx, b.cx, e), cy: lerp(a.cy, b.cy, e), ax: 0.5, ay: 0.5, tween: null });
      game._updateViewTransform();
    }
  }
};

// ============================================================================
// LAND_PREP: the next land, made ahead of time
// ============================================================================
const LAND_PREP = {
  MS: 3,               // how much of a frame it may take...
  MS_LATE: 10,         // ...and once the last season is half gone with the land not ready
  job: null,           // { key, land, steps, done, glades }

  reset() { if (this.job) this._free(this.job); this.job = null; if (typeof GLTerrain !== 'undefined' && GLTerrain.dropReady) GLTerrain.dropReady(); },

  _free(J) { for (const k in J.flat || {}) freeGraphics(J.flat[k]); J.flat = null; },

  _key(t, want) { return [want.advance, want.zoom, t._glBuildId || 0, t.seed, t.glacialAdvance, t.mapWidth, CONFIG.gameAreaWidth, CONFIG.gameAreaHeight, t._forestSig()].join('|'); },

  // Each drawn frame: from the winter before the land is due to change, work on it.
  update(game) {
    const t = game.terrain, sm = game.seasonManager;
    if (game.state !== GAME_STATE.PLAYING || !t || !t.hasWorldGrid || !sm || game._yearTransition || YEAR_VIEW.on) return;
    const want = game._landChangeAt(game.cycle + 1);
    if (!want) return;
    const left = (Math.floor(game.playTime / (4 * CONFIG.seasonDuration)) + 1) * 4 * CONFIG.seasonDuration - game.playTime;   // frames of the year left
    if (left > 2 * CONFIG.seasonDuration) return;
    const key = this._key(t, want);
    if (!this.job || this.job.key !== key) { if (this.job) this._free(this.job); this.job = this._begin(game, want, key); }
    const J = this.job;
    if (J.done) return;
    const until = performance.now() + (left < CONFIG.seasonDuration / 2 ? this.MS_LATE : this.MS);
    while (performance.now() < until) if (J.steps.next().done) { J.done = true; break; }
  },

  _begin(game, want, key) {
    const t = game.terrain;
    const land = Object.assign(Object.create(Object.getPrototypeOf(t)), t);
    land._morph = null; land._pan = null;
    if (t.forestGain) land.forestGain = Object.assign({}, t.forestGain);   // (as it stands now: a change starts the job again, _key)
    land.glacialAdvance = want.advance;
    if (want.zoom != null) land._setWindowSize(want.zoom);
    const before = Object.assign({}, land);
    // (A planner keeps its plan to itself until the land is taken up: QUADRANTS.glades.)
    const plan = land.featurePlanner, J = { key, land, before, done: false, glades: null };
    if (plan) land.featurePlanner = (x) => {
      const has = typeof QUADRANTS !== 'undefined', was = has ? QUADRANTS.glades : null;
      try { return plan(x); } finally { if (has) { J.glades = QUADRANTS.glades; QUADRANTS.glades = was; } }
    };
    J.steps = (function* () {
      yield* land.landSteps();
      land.featurePlanner = plan;
      if (CONFIG.useGL && CONFIG.view3D && GLTerrain.available()) yield* GLTerrain.prepareSteps(land, t, (game.currentLevel && game.currentLevel.startSeason) || 'summer');
      if (land._flatBakesNeeded()) {
        J.flat = {};
        for (const s of ['summer', 'autumn', 'winter', 'spring']) J.flat[s] = yield* land._bakeSeasonBufferSteps(s);
      }
    })();
    return J;
  },

  // Take the prepared land up in place of making it now. False if it isn't the one wanted.
  take(game, want) {
    const t = game.terrain, J = this.job;
    this.job = null;
    if (!J) return false;
    if (J.key !== this._key(t, want)) { this._free(J); return false; }
    while (!J.done) if (J.steps.next().done) J.done = true;   // (caught short: finish it here)
    const skip = new Set(['scrollX', 'scrollY', '_pan', 'featurePlanner', '_regionCache', '_morph', 'activeCol', 'activeRow']);
    t._disposeReliefBuffers();
    if (want.zoom != null) t._setWindowSize(want.zoom);
    for (const k of Object.keys(J.land)) if (!skip.has(k) && J.land[k] !== J.before[k]) t[k] = J.land[k];
    t.glacialAdvance = want.advance;
    for (const s of Object.keys(t.seasonBuffers)) {   // (as generate() ends: the flat 2D ground, where that is what's drawn)
      freeGraphics(t.seasonBuffers[s]);
      t.seasonBuffers[s] = J.flat ? J.flat[s] || null : null;
    }
    if (J.glades) QUADRANTS.glades = J.glades;
    return true;
  }
};

// ============================================================================
// VIEW_ANGLE: how the 3D view leans (the player's setting)
// ============================================================================
// Two numbers, `tilt` (how far the view leans over) and `relief` (how tall the hills stand for
// that): see Projection.fromView. Set on two sliders: on the Graphics Settings panel over the game
// (from the pause card, or A; with the Graphics level and draw style under them), or on the second
// screen; [ and ] step the tilt in play, and the mouse's side buttons slide it while held;
// ?tilt=0.34&relief=1.2 sets them for one visit. Saved with the other settings. The view eases to a
// new angle.
const VIEW_ANGLE = {
  KEY: 'mauri_viewAngle',
  TILT: 0.28, RELIEF: 1,       // the game's own (CONFIG.view3DK / view3DLiftFrac: load)
  STEP: 0.02,
  tilt: 0.28, relief: 1,       // wanted
  _t: 0.28, _r: 1,             // shown

  load() {
    let t = this.TILT = 1 - CONFIG.view3DK, r = this.RELIEF = CONFIG.view3DLiftFrac / Math.max(0.01, t);
    try {
      const s = JSON.parse(localStorage.getItem(this.KEY) || 'null');
      if (s && Number.isFinite(s.tilt)) { t = s.tilt; r = Number.isFinite(s.relief) ? s.relief : 1; }
    } catch (e) { /* no storage */ }
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get('tilt') && Number.isFinite(+q.get('tilt'))) t = +q.get('tilt');
      if (q.get('relief') && Number.isFinite(+q.get('relief'))) r = +q.get('relief');
    } catch (e) { /* no address */ }
    this.set(t, r, { save: false, now: true });
  },

  set(tilt, relief = this.relief, opts = {}) {
    const P = Projection;
    this.tilt = P._clamp(Math.round(tilt * 100) / 100, P.TILT_MIN, P.TILT_MAX);
    this.relief = P._clamp(Math.round(relief * 100) / 100, P.RELIEF_MIN, P.RELIEF_MAX);
    if (opts.now) { this._t = this.tilt; this._r = this.relief; }
    if (opts.save !== false) { try { localStorage.setItem(this.KEY, JSON.stringify({ tilt: this.tilt, relief: this.relief })); } catch (e) { /* no storage */ } }
  },

  // What Projection.configure should have just now.
  shown() { return Projection.fromView(this._t, this._r); },

  // Each drawn frame: slide the angle while a side button is held (_hold), and ease to the angle wanted.
  update(game) {
    if (this._hold) this._slide();
    const dt = this.tilt - this._t, dr = this.relief - this._r;
    if (!dt && !dr) return;
    this._t = Math.abs(dt) < 0.0005 ? this.tilt : this._t + dt * 0.16;
    this._r = Math.abs(dr) < 0.001 ? this.relief : this._r + dr * 0.16;
    if (game.terrain) game._configureProjection();
  },

  // ---- The controls ----------------------------------------------------------------------------------
  open: false,          // Graphics Settings is up...
  _peek: 0,             // ...or the sliders show for a moment after [ or ] (frames left)
  _bars: {}, _btns: [], // what is on screen to press: the sliders, the panel's buttons and itself
  _drag: null,          // the slider being held
  _box: null,
  _at: { x: 0, y: 0, k: 1 },   // where and how large (canvas px) the controls are being drawn
  SIZE: 1.55,           // how much larger than its own units a panel is drawn over the game

  _rect(x, y, w, h, more) { const o = this._at; return Object.assign({ x: o.x + x * o.k, y: o.y + y * o.k, w: w * o.k, h: h * o.k }, more); },

  // Each frame a screen that can show them is drawn, before it is: nothing to press yet.
  clear() { this._bars = {}; this._btns = []; this._box = null; },

  toggle(game, on = !this.open) {
    this.open = on; this._peek = 0;
    touchSound(on ? 'press' : 'back');
  },

  key(game, k) {
    if (k === 'a' || k === 'A') { this.toggle(game); return true; }
    if (k === 'Escape' && this.open) { this.toggle(game, false); return true; }
    if (k !== '[' && k !== ']') return false;
    if (Projection.relief) {
      this.set(this.tilt + (k === ']' ? this.STEP : -this.STEP));
      this._peek = 150;
    } else game.addNotification('The view angle is for the 3D view (V)', 'info');
    touchSound('tick');
    return true;
  },

  // The mouse's side buttons slide it while held, SLIDE a second: forward (mouse 5) leans the view
  // lower, back (mouse 4) looks down from higher. Caught before anything else hears them (p5 would
  // take them for a click), and they no longer take the browser back or forward a page.
  // (Called once, from setup.)
  SLIDE: 0.18,
  _hold: null,          // a side button held: { dir, tilt, at, from, t0 }
  // The held slide, by the clock (each drawn frame, and on letting go).
  _slide() {
    const H = this._hold, now = performance.now(), sec = Math.min(0.25, (now - H.at) / 1000);
    H.at = now;
    H.tilt = Math.max(Projection.TILT_MIN, Math.min(Projection.TILT_MAX, H.tilt + H.dir * this.SLIDE * sec));
    this.set(H.tilt, this.relief, { save: false });
    this._peek = 150;
  },
  listenSideButtons() {
    if (typeof window === 'undefined' || !window.addEventListener) return;
    const side = (e) => e.button === 3 || e.button === 4;
    const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    // (Let go: a press too short to have slid a step is a step, as [ and ] are.)
    const let_go = () => {
      const H = this._hold;
      if (!H) return;
      this._slide();
      this._hold = null;
      if (Math.abs(H.tilt - H.from) < this.STEP) this.set(H.from + H.dir * this.STEP);
      else this.set(this.tilt);
    };
    // A press comes as a pointer press and then a mouse press (either may come alone, as when another
    // button is already down): the first of them begins the slide. The pointer press isn't cancelled,
    // since a browser then sends no mouse events for it at all; the mouse press and release are, so
    // the game never sees a click and the browser doesn't go back a page.
    let down = -1;
    const begin = (e) => {
      if (down === e.button) return;
      down = e.button;
      if (!(game && (game.state === GAME_STATE.PLAYING || game.state === GAME_STATE.PAUSED))) return;
      if (!Projection.relief) { game.addNotification('The view angle is for the 3D view (V)', 'info'); return; }
      this._hold = { dir: e.button === 4 ? 1 : -1, tilt: this.tilt, from: this.tilt, at: performance.now() };
      touchSound('tick');
    };
    const end = () => { down = -1; let_go(); };
    window.addEventListener('pointerdown', (e) => { if (side(e)) { e.stopImmediatePropagation(); begin(e); } }, true);
    window.addEventListener('mousedown', (e) => { if (side(e)) { stop(e); begin(e); } }, true);
    window.addEventListener('pointerup', (e) => { if (side(e)) { e.stopImmediatePropagation(); end(); } }, true);
    window.addEventListener('mouseup', (e) => { if (side(e)) { stop(e); end(); } }, true);
    for (const t of ['click', 'auxclick']) window.addEventListener(t, (e) => { if (side(e)) stop(e); }, true);
    window.addEventListener('blur', end);
  },

  // The two sliders, one under the other, from the top of the first's title. Returns the y below.
  drawSliders(cx, y, w) {
    const P = Projection;
    this._slider('tilt', '[3D VIEW ANGLE]', 'FROM ABOVE', 'LOW DOWN', this.tilt, P.TILT_MIN, P.TILT_MAX, this.TILT, cx, y, w);
    this._slider('relief', '[HILL HEIGHT]', 'FLAT', 'TALL', this.relief, P.RELIEF_MIN, P.RELIEF_MAX, this.RELIEF, cx, y + 58, w);
    return y + 110;
  },

  _slider(id, title, lo, hi, v, min, max, std, cx, y, w) {
    const x = cx - w / 2, pad = 16, x0 = x + pad, x1 = x + w - pad, ty = y + 22, at = (u) => x0 + (x1 - x0) * (u - min) / (max - min);
    this._bars[id] = this._rect(x, y + 8, w, 28);
    if (this._drag === id) {
      if (mouseIsPressed) {
        let u = min + (max - min) * Math.max(0, Math.min(1, ((mouseX / spriteSS() - this._at.x) / this._at.k - x0) / (x1 - x0)));
        if (Math.abs(at(u) - at(std)) < 6) u = std;   // (it catches a little on the game's own setting)
        this.set(id === 'tilt' ? u : this.tilt, id === 'relief' ? u : this.relief, { save: false });
        v = this[id];
      } else this.release();
    }
    push();
    textAlign(CENTER, CENTER); smallTextSize(12);
    noStroke(); fill(CACHED_COLORS.menuText);
    text(title, cx, y + 4);
    stroke(CACHED_COLORS.btnStroke); strokeWeight(3);
    line(x0, ty, x1, ty);
    strokeWeight(2); line(at(std), ty - 6, at(std), ty + 6);
    noStroke(); smallTextSize(10); fill(CACHED_COLORS.menuHint);
    textAlign(LEFT, CENTER); text(lo, x0 - 6, ty + 15);
    textAlign(RIGHT, CENTER); text(hi, x1 + 6, ty + 15);
    const d = this._drag === id ? 20 : 16;
    fill(CACHED_COLORS.btnNormal); stroke(200, 240, 210); strokeWeight(2);
    ellipse(at(v), ty, d, d);
    pop();
  },

  // The panels over the game (Game.render, last of all): Graphics Settings, in the middle of the
  // screen, while `open`; else the two sliders alone at the left for a moment, as [ or ] or a side
  // button leans the view.
  renderPanel(game) {
    const inPlay = game.state === GAME_STATE.PLAYING || game.state === GAME_STATE.PAUSED;
    if (!inPlay) { this.open = false; this._peek = 0; }
    if (this._peek > 0) this._peek--;
    if (!inPlay || !(this.open || this._peek > 0 || this._drag)) return;
    push();
    if (this.open) this._renderSettings(game);
    else {
      const k = this.SIZE, w = 252, h = 130;
      this._place(18, Math.round((CONFIG.canvasHeight - h * k) / 2), k, w, h);
      drawingContext.globalAlpha = Math.min(1, this._peek / 25 + (this._drag ? 1 : 0));
      fill(22, 32, 27, 232); stroke(CACHED_COLORS.btnStroke); strokeWeight(1.5);
      rect(0, 0, w, h, 12);
      this.drawSliders(w / 2, 16, w - 16);
    }
    pop();
    this._at = { x: 0, y: 0, k: 1 };
  },

  // Draw what follows from (x, y) at `k` times its size, on a panel w by h.
  _place(x, y, k, w, h) {
    this._at = { x, y, k };
    this._box = this._rect(0, 0, w, h);
    translate(x, y);
    scale(k);
  },

  // Graphics Settings: the view's angle and hill height (in the 3D view), then the Graphics level,
  // then High's draw style. The same choices as Settings on the level select (setGraphics, GLStyle).
  _renderSettings(game) {
    const k = this.SIZE, w = 380, pad = 22, sliders = !!Projection.relief;
    const level = CONFIG.graphics || 'medium', highOK = graphicsHighOK(), high = level === 'high' && highOK;
    const top = 60, gy = top + (sliders ? 122 : 30), sy = gy + 82, by = sy + 82, h = by + 48;
    this._place(Math.round((CONFIG.canvasWidth - w * k) / 2), Math.round((CONFIG.canvasHeight - h * k) / 2), k, w, h);
    fill(22, 32, 27, 244); stroke(CACHED_COLORS.btnStroke); strokeWeight(1.5);
    rect(0, 0, w, h, 14);
    push();
    textFont(FreckleFace); textSize(24); textAlign(CENTER, CENTER);
    noStroke(); fill(200, 240, 210);
    text('Graphics Settings', w / 2, 28);
    pop();
    if (sliders) this.drawSliders(w / 2, top, w - pad * 2);
    else this._note("The view's angle is for the 3D view (V)", w / 2, top + 8, w - pad * 2);

    const lv = GRAPHICS_LEVELS.find(l => l.id === level);
    this._choice('[GRAPHICS]', w / 2, gy, w - pad * 2,
      GRAPHICS_LEVELS.map(l => ({ name: l.name, sel: l.id === level, off: l.id === 'high' && !highOK,
        act: () => { setGraphics(l.id, true); touchSound('tick'); } })),
      highOK ? (lv ? lv.blurb : '') : 'High needs WebGL2, which this browser lacks');
    this._choice('[DRAW STYLE]', w / 2, sy, w - pad * 2,
      HIGH_STYLES.map(id => ({ name: GLStyle.byId(id).name, sel: high && GLStyle.current.id === id, off: !high,
        act: () => { GLStyle.set(id, true); touchSound('tick'); } })),
      !high ? 'Draw styles come with Graphics: High' : GLStyle.current.id === 'topo' ? 'Ink on paper' : 'Light that turns with the year');

    const btns = [['DONE', () => this.toggle(game, false)]];
    if (sliders) btns.unshift(['RESET VIEW', () => { this.set(this.TILT, this.RELIEF); touchSound('tick'); }]);
    const gap = 10, bw = (w - pad * 2 - gap) / 2, x0 = (w - bw * btns.length - gap * (btns.length - 1)) / 2;
    btns.forEach(([label, act], i) => this._pill(label, x0 + i * (bw + gap), by, bw, 32, { act }));
  },

  // A line of small print, centred on cx.
  _note(s, cx, y, w) {
    noStroke(); fill(CACHED_COLORS.menuHint); textAlign(CENTER, CENTER);
    smallTextSize(10);
    const tw = textWidth(s);
    if (tw > w) textSize((10 + SMALL_TEXT_BUMP) * w / tw);
    text(s, cx, y);
  },

  // A titled row of choices, one of them chosen, with a line of small print under it.
  // `items`: [{ name, sel, off, act }].
  _choice(title, cx, y, w, items, note) {
    const gap = 8, bw = (w - gap * (items.length - 1)) / items.length;
    noStroke(); fill(CACHED_COLORS.menuText); textAlign(CENTER, CENTER); smallTextSize(12);
    text(title, cx, y + 4);
    items.forEach((it, i) => this._pill(it.name.toUpperCase(), cx - w / 2 + i * (bw + gap), y + 16, bw, 30, it));
    if (note) this._note(note, cx, y + 58, w);
  },

  // One button of the panel. Pressed: `act`. `sel`: the choice in force; `off`: greyed, no press.
  _pill(label, x, y, w, h, { act, sel = false, off = false }) {
    const b = this._rect(x, y, w, h, { act }), mx = mouseX / spriteSS(), my = mouseY / spriteSS();
    const hover = !off && mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h;
    fill(sel ? [90, 170, 110] : hover ? [46, 80, 58] : [30, 44, 36]);
    stroke(sel || hover ? [200, 240, 210] : CACHED_COLORS.btnStroke); strokeWeight(sel || hover ? 2 : 1.5);
    if (off) { fill(28, 38, 33); stroke(56, 68, 61); }
    rect(x, y, w, h, h / 2);
    noStroke(); fill(off ? [96, 104, 100] : sel ? [240, 250, 242] : hover ? [200, 240, 210] : CACHED_COLORS.menuText);
    textAlign(CENTER, CENTER); smallTextSize(12);
    text(label, x + w / 2, y + h / 2);
    if (!off) this._btns.push(b);
  },

  // A press at canvas (mx, my). True if it was for these controls.
  press(mx, my) {
    const on = (b) => b && mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h;
    for (const b of this._btns) if (on(b)) { b.act(); return true; }
    for (const id in this._bars) if (on(this._bars[id])) { this._drag = id; if (this._peek) this._peek = 150; touchSound('tick'); return true; }
    return on(this._box);
  },

  // Let go of a slider. True if one was held.
  release() {
    if (!this._drag) return false;
    this._drag = null;
    this.set(this.tilt, this.relief);   // (saved now, not at every step of the drag)
    touchSound('tick');
    return true;
  }
};
