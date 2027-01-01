// ============================================================================
// ALPINE FLORA: cushions, mats and edelweiss on the scree, and mat daisies on the open flats
// ============================================================================
// What this is. The Alpine Scree grows no food and nothing walks on it, so it stood bare. These are
// the plants that live there in Kahurangi: vegetable sheep, mat daisies and edelweiss, set out by
// height as ALPINE_FLORA.md works out (which plants, how high, how thick, and the sources).
//
// They are scenery, never plants of the Simulation: nothing eats them, counts them or walks round
// them, and they are placed by a random stream of their own (_stream), never p5's random(). So a
// seeded run plays out the same with or without them. The same area of the same land always comes
// out the same. They are drawn first, under everything else that stands on the ground.
//
// Where the four quadrants live on (mauri_quadrants.js), a quadrant whose year ended with every goal
// met grows twice as many: the second half (`more`) comes up as the view leaves, and stands until a
// year there ends without them (yearDone).
//
// (The western two have little or no scree: the mat daisies of the flats are what grows there.)
//
// The art is a placeholder: sprites/Alpine/<art>_<1|2>.png, and the same with _flower for the seasons
// it flowers in (32 × 32; EntitySprites.alpine). New art under the same names is all it takes.
//
//   KINDS   art; size: how wide it is drawn, world px; clump: how many grow together; rock: whether it
//           keeps to steep, bulging ground (else to the gravel between); flowers: the seasons
//   BANDS   by height on the land (0..1): how many there are to 1,000 square world px, and the mix
//   BLUR    how far (in height) a clump strays past its band's edges, so no line of them shows
//   TOP     none higher: a little short of the ice
//
// Called from: Game.render (update), Simulation.render / _render3D (render), YEAR_VIEW.beforeLand
// (standing), Game._beginFreeplayYear (yearDone), Game._initTerrainAndSeason (reset).
// Off on a level with mechanics.alpineFlora: false, or with no bare scree. Half as many are drawn in
// performance mode.
// ============================================================================

const ALPINE_FLORA = {
  KINDS: {
    vegetableSheep: { art: 'vegetable_sheep', size: [13, 19], clump: [2, 4], rock: true,  flowers: ['summer'] },
    matDaisy:       { art: 'mat_daisy',       size: [11, 17], clump: [2, 5], rock: false, flowers: ['spring', 'summer'] },
    edelweiss:      { art: 'edelweiss',       size: [8, 11],  clump: [2, 5], rock: true,  flowers: ['summer'] }
  },
  BANDS: [
    { from: 0.15, to: 0.28, per: 0.18, mix: { matDaisy: 60 } },    // the glacial flats
    { from: 0.28, to: 0.33, per: 0.17, mix: { matDaisy: 35 } },    // the frost shrubland
    { from: 0.48, to: 0.58, per: 0.06, mix: { matDaisy: 10 } },    // the lower tussock
    { from: 0.58, to: 0.66, per: 0.40, mix: { matDaisy: 20, vegetableSheep: 5, edelweiss: 10 } },    // the upper tussock
    { from: 0.66, to: 0.72, per: 1.40, mix: { matDaisy: 25, vegetableSheep: 35, edelweiss: 20 } },   // the lower scree
    { from: 0.72, to: 0.78, per: 1.00, mix: { matDaisy: 35, vegetableSheep: 45, edelweiss: 15 } }    // the upper scree
  ],
  SCREE: 0.66,        // where the bare scree begins on the lands these heights are for (Level 1's is higher, and has none of this)
  BLUR: 0.03,
  TOP: 0.78,
  GROW: 150,          // frames for a quadrant's second half to come up, or go

  land: null,         // the height map these stand on
  tiles: null,        // by area, 'col,row' (areas off the land's edge included): { c, r, plants, extra, age, more }
  snow: 1,            // the height the snow lies down to just now
  met: {},            // the quadrants ('col,row') whose last year ended with every goal met
  _list: [],

  reset() { this.land = this.tiles = null; this.met = {}; this._list.length = 0; },

  on(t) {
    if (!t || !t.heightMap || (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS && LEVEL_MECHANICS.alpineFlora === false)) return false;
    return t.biomeList.some(b => b.key === 'alpine' && b.minElevation === this.SCREE && !b.canHavePlants && !b.walkable);
  },

  // A year is over, and its goals about to be replaced by the next one's: did it end with all of them
  // met? (Every goal in the GOALS panel, a stretch goal too. The mast bar is not one of them.)
  yearDone(game) {
    if (typeof QUADRANTS === 'undefined' || !QUADRANTS.on() || !(game.cycle > 0)) return;
    const goals = game.goals || [], [c, r] = game.terrain.quadrantForCycle(game.cycle - 1);
    this.met[c + ',' + r] = goals.length > 0 && goals.every(g => g.achieved);
  },

  // ---- Each frame (Game.render, after SCENERY.update has worked out the view) ----------------------------
  update(game) {
    const t = game.terrain, V = SCENERY.V;
    // The snow that shows: over the relief it lies by the season's own line, which the cold brings down
    // (GLTerrain's uSnowLine); on the flat map, only where the land has a snow biome.
    this.snow = Projection.relief && game.seasonManager ? game.seasonManager.getSnowLineElevation() : t ? t.getSnowLineElevation() : 1;
    if (!V || !this.on(t)) { this.tiles = null; this.land = null; return; }
    if (this.land !== t.heightMap) { this.land = t.heightMap; this.tiles = new Map(); }
    const t0 = performance.now(), opening = frameCount - (game._castFadeStartFrame ?? -999) < 90;
    // (The rows past the land's far and near edges show only where the view leans over.)
    const r0 = Math.floor(V.y0 / t._pitchY), r1 = Math.floor(V.y1 / t._pitchY), flat = !Projection.relief;
    for (let r = flat ? Math.max(0, r0) : r0; r <= (flat ? Math.min(t.worldGridRows - 1, r1) : r1); r++) {
      for (let c = Math.max(0, Math.floor(V.x0 / t._pitchX)); c <= Math.min(t.worldGridCols - 1, Math.floor(V.x1 / t._pitchX)); c++) {
        const key = c + ',' + r, more = this.met[key] ? 1 : 0;
        let tile = this.tiles.get(key);
        if (!tile) {
          if (performance.now() - t0 > SCENERY.MINE_MS) continue;
          this.tiles.set(key, tile = Object.assign(this._plant(t, c, r), { c, r, age: opening ? 1 : 0, more }));
        }
        tile.age = Math.min(1, tile.age + 1 / 45);
        tile.more += Math.max(-1 / this.GROW, Math.min(1 / this.GROW, more - tile.more));
      }
    }
  },

  // ---- Planting ------------------------------------------------------------------------------------------
  // Numbers from 0 to 1, the same ones for the same seed (mulberry32).
  _stream(seed) {
    let a = seed | 0;
    return () => {
      a = a + 0x6D2B79F5 | 0;
      let v = Math.imul(a ^ a >>> 15, 1 | a);
      v = v + Math.imul(v ^ v >>> 7, 61 | v) ^ v;
      return ((v ^ v >>> 14) >>> 0) / 4294967296;
    };
  },

  // Area (c, r)'s plants: { plants, extra }, `extra` as many again.
  _plant(t, c, r) {
    const W = t._pitchX, H = t._pitchY, ox = c * W, oy = r * H, G = t.worldGridRows, inside = r >= 0 && r < G;
    const reach = Projection.OVERSCAN * t.viewH;   // (off the land: only as deep as the view can ever see, as SCENERY._plant)
    const y0 = r < 0 ? Math.max(0, H * -r - reach) : 0, y1 = r >= G ? Math.min(H, reach - H * (r - G)) : H;
    const R = this._stream(t.seed * 7919 + c * 104729 + (r + 8) * 1299709 + 40503), plants = [], extra = [];
    if (y1 <= y0) return { plants, extra };
    const height = (x, y) => inside
      ? t.heightMap[Math.min(t.gridRows - 1, Math.max(0, (oy + y) * t.invScale | 0)) * t.gridCols + Math.min(t.gridCols - 1, Math.max(0, (ox + x) * t.invScale | 0))]
      : t.drawnElevation(ox + x, oy + y);
    // (No higher than TOP, nor in the water, nor under trees, the lowland's stands of them included.)
    const grows = (h, x, y) => {
      if (h < this.BANDS[0].from || h > this.TOP || (t.features.length && t._inFeatureWater(ox + x, oy + y))) return false;
      const b = t.biomeAt(h, ox + x, oy + y);
      return !(b.canHavePlants && b.plantTypes.some(k => FOREST_TREES.has(k)));
    };
    const most = Math.max(...this.BANDS.map(b => b.per)), clump = 3, all = [];
    const clear = (x, y, size) => all.every(p => Math.hypot(p.pos.x - x, (p.pos.y - y) * 1.4) > (p.size + size) * 0.42);
    // Clumps are tried one to a cell of a loose grid, so they leave no great holes, taking the cells
    // in a scattered order (a prime's stride). Each is kept as often as its height is thick with them.
    const tries = Math.max(1, Math.round(most / 1000 / clump * W * (y1 - y0)));
    const cols = Math.max(1, Math.round(Math.sqrt(tries * W / (y1 - y0)))), rows = Math.ceil(tries / cols), cells = cols * rows;
    let k = 0;
    const tryOne = (into) => {
      const cell = k++ * 7919 % cells;
      const x = (cell % cols + R()) / cols * W, y = y0 + (Math.floor(cell / cols) + R()) / rows * (y1 - y0), e = height(x, y), at = e + (R() * 2 - 1) * this.BLUR, keep = R(), which = R();
      const band = this.BANDS.find(b => at >= b.from && at < b.to);
      if (!band || keep > band.per / most) return;
      const bulge = e > (height(x - 12, y) + height(x + 12, y) + height(x, y - 12) + height(x, y + 12)) / 4;
      const kind = this._pick(band.mix, bulge, which), K = this.KINDS[kind], n = K.clump[0] + Math.floor(R() * (K.clump[1] - K.clump[0] + 1));
      for (let i = 0; i < n; i++) {
        const size = K.size[0] + R() * (K.size[1] - K.size[0]), a = R() * 6.2832, d = i ? size * (0.8 + R() * 0.9 * Math.sqrt(i)) : 0, v = R() < 0.5 ? 0 : 1, when = R();
        const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * 0.7;
        if (px < 0 || px >= W || py < y0 || py >= y1) continue;
        const h = height(px, py);
        if (!grows(h, px, py) || !clear(px, py, size)) continue;
        const p = new AlpinePlant(px, py, K, v, size, h, when, all.length);
        all.push(p); into.push(p);
      }
    };
    for (let i = 0; i < cells; i++) tryOne(plants);
    for (let i = 0; i < cells * 40 && extra.length < plants.length; i++) tryOne(extra);
    extra.length = Math.min(extra.length, plants.length);
    return { plants, extra };
  },

  _pick(mix, bulge, r) {
    const w = (k) => mix[k] * (this.KINDS[k].rock === bulge ? 1.5 : 0.5);
    let sum = 0;
    for (const k in mix) sum += w(k);
    r *= sum;
    let last = null;
    for (const k in mix) { last = k; r -= w(k); if (r < 0) break; }
    return last;
  },

  // ---- Drawing --------------------------------------------------------------------------------------------
  // Everything that shows, by SCENERY's own way of placing a thing on the land (and, as the land is made
  // again at a loop's end, of easing the new ones in: YEAR_VIEW.newPlants).
  render(game) {
    if (!this.tiles || !SCENERY.V) return;
    const t = game.terrain, V = SCENERY.V, list = this._list, half = CONFIG.perfMode ? AlpinePlant.half : null, land = YEAR_VIEW.newPlants();
    list.length = 0;
    SCENERY.alpha = drawingContext.globalAlpha;
    for (const T of this.tiles.values()) {
      const g = { ox: T.c * t._pitchX, oy: T.r * t._pitchY }, shown = Math.min(land, T.age);
      if (g.ox + t._pitchX < V.x0 || g.ox > V.x1 || g.oy + t._pitchY < V.y0 || g.oy > V.y1) continue;
      SCENERY.collect(game, g, T.plants, list, shown, true, half);
      SCENERY.collect(game, g, T.extra, list, Math.min(shown, T.more), true, half);
    }
    for (let i = 0; i < list.length; i++) SCENERY.draw(list[i]);
  },

  // What stands just now, by area, for the old land to keep as the new one comes: [{ c, r, low }].
  standing() {
    return this.tiles ? [...this.tiles.values()].map(T => ({ c: T.c, r: T.r, low: T.more > 0.5 ? T.plants.concat(T.extra) : T.plants })) : [];
  }
};

// One of them. (`alive`, `pos`, `swayPhase` and `_when` are what SCENERY reads of anything it draws.)
class AlpinePlant {
  constructor(x, y, kind, variant, size, elevation, when, i) {
    this.pos = { x, y };
    this.kind = kind; this.variant = variant; this.size = size; this.elevation = elevation;
    this.alive = true;
    this._when = when;          // which of them come, go and flower first
    this.swayPhase = when;      // (they don't sway: this marks a thing that stays put, SCENERY._height)
    this.i = i;
    this._bloom = null;         // how far into flower, 0..1
  }

  static half(p) { return (p.i & 1) === 0; }

  // Whether it should be in flower now: each a little after the last, over the season's first quarter.
  _inFlower(sm) {
    const F = this.kind.flowers, now = F.includes(sm.currentKey), order = AlpinePlant.YEAR;
    const was = F.includes(order[(order.indexOf(sm.currentKey) + 3) % 4]);
    return now !== was && (sm.progress || 0) < this._when * 0.25 ? was : now;
  }

  render() {
    const set = EntitySprites.alpine[this.kind.art], plain = set && set.plain[this.variant], flower = set && set.flower[this.variant];
    if (!EntitySprites.isValid(plain)) return;
    const g = game, sm = g.seasonManager, want = sm && this._inFlower(sm) ? 1 : 0;
    this._bloom = this._bloom == null ? want : this._bloom + Math.max(-1 / 40, Math.min(1 / 40, want - this._bloom));
    const dc = drawingContext, was = dc.globalAlpha, s = this.size, x = this.pos.x, y = this.pos.y;
    // (The snow thickens above its line, and is over them all a little way up.)
    const bare = 1 - Math.max(0, Math.min(1, (this.elevation - ALPINE_FLORA.snow - 0.01) / 0.06));
    if (bare <= 0.01) return;
    dc.globalAlpha = was * bare;
    if (this.kind.rock && PlantStatics.shadows()) EntitySprites.drawSpriteShadow(plain, x + 1, y + 1, s, s, 0.12, 0.6, 0.95, null, s, s * 0.5);
    const f = EntitySprites.isValid(flower) ? this._bloom : 0;
    if (f < 1) image(plain, x - s / 2, y - s / 2, s, s);
    if (f > 0) { dc.globalAlpha = was * bare * f; image(flower, x - s / 2, y - s / 2, s, s); }
    dc.globalAlpha = was;
  }
}
AlpinePlant.YEAR = ['summer', 'autumn', 'winter', 'spring'];
