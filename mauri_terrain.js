// ============================================
// TERRAIN GENERATOR - Pre-baked seasonal buffers
// Zero computation during season transitions
// ============================================

// Release a p5.Graphics buffer for good: remove() takes it out of the page and p5's element
// list, and zeroing the canvas makes Safari hand its memory back now rather than at some
// later garbage collection. (remove() clears g.canvas, so the canvas is read first.)
function freeGraphics(g) {
  if (!g) return;
  const cnv = g.canvas || g.elt;
  if (typeof g.remove === 'function') g.remove();
  if (cnv) { cnv.width = 0; cnv.height = 0; }
}

// p5 keeps loadPixels()'s ImageData on a buffer after updatePixels(): a second full copy of
// a baked terrain buffer (~18 MB each at the Free Play world size) that nothing reads again.
// Drop it once the canvas holds the image.
function releasePixels(g) {
  if (!g) return;
  g.pixels = [];
  g.imageData = undefined;
}

// Land regions (TerrainGenerator.landRegions) are sampled this often, in world units: coarse
// enough to label a whole window quickly, fine enough that a pass a moa could walk through
// shows as one.
const TERRAIN_REGION_STEP = 4;

// The last share of a land's depth, at its north and south edges, where the ground as drawn
// parts from the ground as played (TerrainGenerator.drawnElevation).
const LAND_EDGE = 0.02;
const COAST_LEAST = 0.004;   // (the nearest the land's west edge a steadied shore comes, a share of its width: TerrainGenerator._steady)

// Label the connected stretches of `walk` (a cols x rows grid of 1 = walkable): a 4-way flood
// fill, so ground that only touches diagonally doesn't count as a way through. Returns { ids
// (Int32Array: each cell's region, -1 where unwalkable), sizes (cells in each region), count,
// largest (the biggest region's id, -1 if none) }. Shared by the terrain and the module
// directors' planning grid.
function labelLandRegions(walk, cols, rows) {
  const N = cols * rows, ids = new Int32Array(N).fill(-1), sizes = [];
  const stack = new Int32Array(N);   // (each cell is pushed at most once: it's labelled on push)
  for (let s = 0; s < N; s++) {
    if (!walk[s] || ids[s] !== -1) continue;
    const id = sizes.length;
    let top = 0, n = 0;
    ids[s] = id;
    stack[top++] = s;
    while (top) {
      const i = stack[--top], c = i % cols;
      n++;
      if (c > 0 && walk[i - 1] && ids[i - 1] === -1) { ids[i - 1] = id; stack[top++] = i - 1; }
      if (c < cols - 1 && walk[i + 1] && ids[i + 1] === -1) { ids[i + 1] = id; stack[top++] = i + 1; }
      if (i >= cols && walk[i - cols] && ids[i - cols] === -1) { ids[i - cols] = id; stack[top++] = i - cols; }
      if (i + cols < N && walk[i + cols] && ids[i + cols] === -1) { ids[i + cols] = id; stack[top++] = i + cols; }
    }
    sizes.push(n);
  }
  let largest = -1;
  for (let k = 0; k < sizes.length; k++) if (largest < 0 || sizes[k] > sizes[largest]) largest = k;
  return { ids, sizes, count: sizes.length, largest };
}

class TerrainGenerator {
  constructor(config, biomes) {
    this.config = config;
    this.biomes = biomes;
    this.biomeList = Object.values(biomes).sort((a, b) => a.minElevation - b.minElevation);
    this.seed = random(10000);
    
    // Typed arrays
    this.heightMap = null;
    this.biomeIndexMap = null;
    this.biomeArray = null;
    
    // Pre-baked seasonal buffers (created once at generation)
    this.seasonBuffers = {
      summer: null,
      autumn: null,
      winter: null,
      spring: null
    };

    // Fixed-3D relief buffers: the four seasons re-projected so the ranges stand up. Baked
    // lazily on first 3D switch-on, then cached until the terrain regenerates.
    this.reliefBuffers = {
      summer: null,
      autumn: null,
      winter: null,
      spring: null
    };
    this._reliefWorldH = 0;   // world-unit height the relief buffers draw at
    
    // Snow line per season (pre-defined)
    this.seasonSnowLines = {
      summer: 0.92,
      autumn: 0.85,
      winter: 0.77,
      spring: 0.82
    };

    // Allow level-specific snow lines
    if (config.seasonSnowLines) {
      Object.assign(this.seasonSnowLines, config.seasonSnowLines);
    }
      
    // Season manager reference
    this.seasonManager = null;
    
    // ---- 2×2 (N×M) CONTINUOUS TERRAIN GRID (endless "years") ------------------
    // One continuous landmass spanning worldW×worldH = cols×rows play windows. The island
    // falloff runs the full width, so it's a single alps→shore descent; a window shows only
    // part of it. Each year the camera pans to the next area in a circular tour and that
    // area's plants/fauna are regenerated (Game._scrollWorldGrid). The window's size comes
    // from the view zoom (_setWindowSize); an endless run can widen it between loops
    // (resizeWindow).
    const wg = config.worldGrid || null;
    this.worldGridCols = wg ? Math.max(1, wg.cols || 1) : 1;
    this.worldGridRows = wg ? Math.max(1, wg.rows || 1) : 1;
    this.hasWorldGrid = (this.worldGridCols * this.worldGridRows) > 1;
    this._worldGridCfg = wg || {};
    // A world grid can be a window onto a LARGER land (worldGrid.land: { cols, rows, col, row }):
    // the grid's areas are land.cols × land.rows windows of one land, starting at window (col,
    // row) of it. The heights are the larger land's, so two levels whose grids overlap share
    // the same ground where they meet (the journey's tiles: CAMPAIGN.worldGridFor). Null on
    // every other level, where the grid is the whole land.
    this._landCfg = (wg && wg.land) || null;
    // Circular tour order [col,row]. Default (2×2) starts at the east/alps window and
    // loops west → across → east, so year 1 is the alps→podo upper slope.
    this._quadOrder = (wg && wg.order) || this._defaultQuadOrder(this.worldGridCols, this.worldGridRows);
    // At the opening, scale the whole land elevation toward the coast so the alps top out
    // low and the forest band spreads up the slope. openLandScale (lower = gentler) releases
    // to 1.0 as glacialAdvance grows. Seed-independent; sea/coast below seaLevel are untouched.
    this.gridOpenLandScale = (wg && wg.openLandScale != null) ? wg.openLandScale : 0.6;
    this.gridSeaLevel = (wg && wg.seaLevel != null) ? wg.seaLevel : 0.14;
    this.gridGlacialFull = (wg && wg.glacialCap != null) ? wg.glacialCap : 0.6;  // advance at which "fully deep"
    this.glacialAdvance = (wg && wg.glacialAdvance != null) ? wg.glacialAdvance : 0;

    // Active area (the window's quadrant); its world origin is set with the window size.
    this.activeCol = this._quadOrder[0][0];
    this.activeRow = this._quadOrder[0][1];

    // Gameplay grid resolution. A world grid scales the pixel size up so the full-world
    // heightmap keeps ~the same cell count (and bake cost) as a single window.
    const gridMult = this.hasWorldGrid
      ? ((wg && wg.pixelScaleMult) || Math.sqrt(this.worldGridCols * this.worldGridRows)) : 1;
    this.scale = config.pixelScale * gridMult;
    this.invScale = 1 / this.scale;

    this._setWindowSize(config.zoom || 1);

    // Render-only detail multiplier: bakes terrain buffers at N× the resolution without
    // touching the gameplay grid. Supports fractions (0.5 = half-res).
    this.detail = Math.max(0.25, config.terrainDetail || 1);

    // PERF: getElevation() runs its own octave loop, so p5's default 4-octave noiseDetail
    // compounded it. Halve it: near-identical terrain, ~2× faster noise.
    if (typeof noiseDetail === 'function') noiseDetail(2, 0.5);

    // Terrain features a level adds to the land, in world units:
    //   { type: 'tarn', x, y, r, level }  a small lake: water out to r, sitting at height
    //       `level`, with the ground easing back to its natural height by 2r.
    //   { type: 'trail', points, width, seasons, amount, endWidth }  a worn way along a line of
    //       points: the ground there is lightened in the listed seasons (see _stampTrails).
    // A level that wants them sets featurePlanner(terrain) => [features]; it runs inside
    // _genHeightMap, once the window's heights are known and before the height map is filled.
    this.features = [];
    this.featurePlanner = null;

    // A land made in the Engine editor: a level's terrain.engineLand ({ map, params, seed }).
    // The heights then come from the editor's own generator (mauri_engine_land.js) in place of
    // the noise below, so the land in play is the land the editor drew. Built in _genHeightMap;
    // null on every other level, which this then leaves untouched.
    this._engineLand = null;

    this._initBiomeIndex();
    this._colorCache = new Map();
    this._snowColorsRGB = null;
    
    // Base cell colors (computed once, reused for all seasons)
    this._baseCellColors = null;
  }

  // ============================================
  // WORLD-GRID (continuous 2×2 land / yearly camera pan) HELPERS
  // ============================================

  // Circular tour of the grid areas. For a 2×2 E–W slope, start at the east/alps window
  // and loop west → down → east → up. Falls back to a row-major snake for other shapes.
  _defaultQuadOrder(cols, rows) {
    if (cols === 2 && rows === 2) return [[1, 0], [0, 0], [0, 1], [1, 1]];
    const order = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) order.push([c, r]);
    return order;
  }

  // Window + world extent for a view zoom: the play window is the game area at that zoom,
  // and a world grid tiles cols×rows of it. Re-homes the camera scroll on the active area.
  _setWindowSize(zoom) {
    const config = this.config;
    const gameWidth = config.gameAreaWidth || config.width;
    const gameHeight = config.gameAreaHeight || config.height;

    this.mapWidth = Math.ceil(gameWidth / zoom);
    this.mapHeight = Math.ceil(gameHeight / zoom);
    this.worldWidth = gameWidth;
    this.worldHeight = gameHeight;
    this.zoom = zoom;

    this.viewW = this.mapWidth;    // one area / play window, world units
    this.viewH = this.mapHeight;
    // The pitch between areas. Usually an area IS a window, so it follows the screen's shape.
    // A larger land (worldGrid.land) fixes the size of its areas instead (land.areaW/areaH,
    // world units), so the same area is the same ground whatever the window: each window is
    // centred on its area, cropping it on a narrower screen and taking in a little of its
    // neighbours on a wider one.
    const L = this._landCfg;
    this._pitchX = (L && L.areaW) || this.viewW;
    this._pitchY = (L && L.areaH) || this.viewH;
    // Full continuous world extent (world units): every area's window. Classic levels: one window.
    this.worldW = this._pitchX * (this.worldGridCols - 1) + this.viewW;
    this.worldH = this._pitchY * (this.worldGridRows - 1) + this.viewH;
    // The whole land this grid is part of (worldGrid.land), and where world (0, 0) lies on it,
    // in world units: area (c, r)'s window centre is land cell (land.col + c, land.row + r)'s
    // centre. Without one the grid is the whole land, at no offset.
    this._landOffX = L ? (L.col || 0) * this._pitchX + (this._pitchX - this.viewW) / 2 : 0;
    this._landOffY = L ? (L.row || 0) * this._pitchY + (this._pitchY - this.viewH) / 2 : 0;
    this._landW = L ? (L.cols || this.worldGridCols) * this._pitchX : this.worldW;
    this._landH = L ? (L.rows || this.worldGridRows) * this._pitchY : this.worldH;

    // Island Y-pad: on a classic (single-window) level the island falloff spans
    // mapHeight + 2·worldPadY so the window is the centre of a larger island (the 3D over-scan
    // reveals the rest). A world grid needs no pad; the neighbouring areas are the "beyond".
    this.worldPadY = this.hasWorldGrid ? 0
      : Math.max(0, (config.view3DWorldPad != null ? config.view3DWorldPad : 0)) * this.mapHeight;

    this.gridCols = Math.ceil(this.worldW * this.invScale);
    this.gridRows = Math.ceil(this.worldH * this.invScale);

    this._updateActiveOrigin();
    // Camera scroll (world units) = top-left of the visible window. Settled → the
    // active area's origin; animates between areas during a year's pan.
    this.scrollX = this._activeOriginX;
    this.scrollY = this._activeOriginY;
    this._pan = null;   // { fromX, fromY, toX, toY, t } while a year pan runs
  }

  // Widen (or narrow) the play window to a new view zoom and regenerate the same land (seed,
  // tour position and glacial advance kept) at the new extent. Heavy, like setGlacialAdvance;
  // the caller re-fits whatever is sized to the window (projection, view, spatial grids).
  resizeWindow(zoom) {
    this._setWindowSize(zoom);
    this.generate();
  }

  // World-space top-left of the active area (window). Camera settles here.
  _updateActiveOrigin() {
    this._activeOriginX = this.activeCol * this._pitchX;
    this._activeOriginY = this.activeRow * this._pitchY;
  }

  _smoothstep(edge0, edge1, x) {
    if (edge1 === edge0) return x < edge0 ? 0 : 1;
    let t = (x - edge0) / (edge1 - edge0);
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    return t * t * (3 - 2 * t);
  }

  _lerp(a, b, t) { return a + (b - a) * t; }

  // Reshape a raw elevation for the world's year (glacial advance). This only controls
  // how high the high country climbs (the alps→shore slope comes from the island falloff).
  // At the opening the land scales toward the coast (gentler); over the years the scale
  // releases to 1.0 so the alps rise back. Coast/sea (≤ seaLevel) are untouched.
  _applyGridProfile(e, y = 0) {
    if (!this.hasWorldGrid) return e;
    const sea = this.gridSeaLevel;
    if (e <= sea) return e;
    const advance = this.glacialAdvance || 0;
    const norm = this.gridGlacialFull > 0
      ? Math.min(1, advance / this.gridGlacialFull) : (advance > 0 ? 1 : 0);
    const F = this._steady();   // (worldGrid.steady: the scale each row of this land wants)
    const scale = F ? this._rowMix(F.scale, y) : this._lerp(this.gridOpenLandScale, 1.0, norm);
    e = sea + (e - sea) * scale;
    return e < 0 ? 0 : (e > 1 ? 1 : e);
  }

  // ---- A steadier land (worldGrid.steady) ----------------------------------------------------------
  // The noise alone gives one seed a high quarter that is a twentieth ice and another one that is
  // half ice, in the same year (tools/landspread.js). With this, how much of the land the sea and the
  // ice take follows the year, and the seed still draws where:
  //   shore  { share, keep, give }     the bare shore and sea in each quarter by the sea, % of it
  //   ice    { from, to, keep, give }  the scree and ice in each high quarter, % of it: `from` as the
  //          run opens, `to` once the ice is as far down as it comes, evenly between
  // Each land is measured as the noise makes it, and brought to that share: `keep` of the difference
  // stays (a cold seed is still the colder), `give` points of it at most. Two numbers a row of the
  // grid do it, found here: how far its shore is moved, and how tall its land stands (in place of
  // openLandScale's climb). Everything else is the noise's own: ranges, valleys, bays.
  // Found again whenever the ice, the window or the seed is another (so the land being made ahead,
  // LAND_PREP, and the forecast, NICHES.next, each get their own). Null where a level doesn't ask.
  _steady() {
    const S = this._worldGridCfg.steady;
    if (!S || !this.hasWorldGrid || this._engineLand || this.config.useLakes) return null;
    if (this._fitting) return this._fitting;   // (being found: with what is known so far)
    const F = this._steadyFit;
    if (F && F.advance === this.glacialAdvance && F.w === this.viewW && F.h === this.viewH && F.seed === this.seed) return F;
    return (this._steadyFit = this._fitSteady(S));
  }

  // A value given for each row of the grid, at world height y: the row's own but near the line
  // between two, where it eases from one to the other.
  _rowMix(v, y) {
    const u = y / this._pitchY, r = Math.max(0, Math.min(v.length - 1, Math.floor(u - 0.5)));
    return r + 1 < v.length ? v[r] + (v[r + 1] - v[r]) * this._smoothstep(0.75, 1.25, u - r) : v[r];
  }

  _fitSteady(S) {
    const cols = this.worldGridCols, rows = this.worldGridRows, sea = this.gridSeaLevel, N = 30, M = 18;
    const F = { advance: this.glacialAdvance, w: this.viewW, h: this.viewH, seed: this.seed, shore: new Array(rows).fill(0), scale: [] };
    const norm = this.gridGlacialFull > 0 ? Math.min(1, (this.glacialAdvance || 0) / this.gridGlacialFull) : 0;
    const natural = this._lerp(this.gridOpenLandScale, 1.0, norm);
    F.scale = new Array(rows).fill(natural);
    // The heights a plant can first grow at, and those above which nothing can walk.
    const grows = this.biomeList.find(b => b.canHavePlants), top = this.biomeList.find(b => !b.walkable && b.minElevation > (grows ? grows.minElevation : 0));
    if (!grows || !top) return F;
    // The quarter at column c, row r, asked point by point (on the whole land: getElevation's lx, ly).
    const points = (c, r, ask) => {
      const out = [];
      for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
        const y = r * this._pitchY + (j + 0.5) / M * this.viewH + this._landOffY;
        out.push(ask(c * this._pitchX + (i + 0.5) / N * this.viewW + this._landOffX, y));
      }
      return out;
    };
    const quarters = (c, ask) => F.shore.map((_, r) => points(c, r, ask));
    const share = (n, of) => n / of * 100;
    const want = (is, aim, keep = 0.35, give = 5) => aim + Math.max(-give, Math.min(give, (is - aim) * keep));
    // The number for each row, by halving, that brings its share to what is wanted (`rises`: a bigger
    // number, a bigger share). Three rounds, as each row's number reaches a little into the next.
    const solve = (v, lo, hi, wants, shareOf) => {
      for (let round = 0; round < 3; round++) for (let r = 0; r < rows; r++) {
        let a = lo, b = hi;
        for (let k = 0; k < 12; k++) { v[r] = (a + b) / 2; if (shareOf(r) < wants[r]) a = v[r]; else b = v[r]; }
      }
    };
    this._fitting = F;   // (the heights below are asked with what of F is found so far: _steady)
    if (S.shore) {
      // (A moved shore changes the ground itself, so each point is kept in the parts its height is made of.)
      const low = quarters(0, (x, y) => { const at = this._shoreAt(x, y); return { y, raw: this._rawHeight(x, y), nx: at.nx, coast: at.coast, ridge: this._coastRidge(x, y), soft: this._edgeSoftness(at.ny) }; });
      const height = (p) => p.raw * this._falloffAt(p.nx, Math.max(COAST_LEAST, p.coast + this._rowMix(F.shore, p.y)), p.ridge, p.soft);
      const bare = (r) => { let n = 0; for (const p of low[r]) if (sea + (height(p) - sea) * natural < grows.minElevation) n++; return share(n, low[r].length); };
      const wants = F.shore.map((_, r) => want(bare(r), S.shore.share, S.shore.keep, S.shore.give));
      solve(F.shore, -0.12, 0.12, wants, bare);
    }
    if (S.ice) {
      const high = quarters(cols - 1, (x, y) => ({ y, h: this._rawHeight(x, y) * this.getIslandFalloff(x, y) }));
      const ice = (r) => { let n = 0; for (const p of high[r]) if (sea + (p.h - sea) * this._rowMix(F.scale, p.y) >= top.minElevation) n++; return share(n, high[r].length); };
      const aim = this._lerp(S.ice.from, S.ice.to, norm), wants = F.scale.map((_, r) => want(ice(r), aim, S.ice.keep, S.ice.give));
      solve(F.scale, 0.3, 1.8, wants, ice);
    }
    this._fitting = null;
    return F;
  }

  _initBiomeIndex() {
    this.biomeArray = this.biomeList.slice();
    this.biomeIndexByKey = {};
    for (let i = 0; i < this.biomeArray.length; i++) {
      this.biomeIndexByKey[this.biomeArray[i].key] = i;
    }
    
    // Cache commonly-needed biome roles by scanning properties
    // instead of assuming fixed keys exist
    this._waterBiome = null;
    this._snowBiome = null;
    this._fallbackBiome = null;
    
    for (const biome of this.biomeList) {
      // Water: the lowest non-walkable biome, or anything flagged isWater
      if (biome.isWater || (!biome.walkable && biome.maxElevation <= 0.15)) {
        if (!this._waterBiome || biome.minElevation < this._waterBiome.minElevation) {
          this._waterBiome = biome;
        }
      }
      // Snow: highest biome
      if (biome.key === 'snow' || biome.minElevation >= 0.85) {
        this._snowBiome = biome;
      }
      // Fallback: first walkable biome with plants
      if (!this._fallbackBiome && biome.walkable && biome.canHavePlants) {
        this._fallbackBiome = biome;
      }
    }
    
    // If no water biome found, use the lowest biome
    if (!this._waterBiome) {
      this._waterBiome = this.biomeList[0];
    }
    // If no snow biome, disable snow features
    // _snowBiome can stay null; we'll check before using
    // If no fallback, use the middle biome
    if (!this._fallbackBiome) {
      this._fallbackBiome = this.biomeList[Math.floor(this.biomeList.length / 2)];
    }
  }
  
  setSeasonManager(manager) {
    this.seasonManager = manager;
  }
  
  _initSnowColors() {
    if (!this._snowBiome) return;
    this._snowColorsRGB = this._snowBiome.colors.map(hex => {
      const c = this._getCachedColor(hex);
      return [red(c), green(c), blue(c)];
    });
  }
  
  getSnowLineElevation() {
    if (!this._snowBiome) return 1.0; // No snow in this level
    if (!this.seasonManager) {
      return this._snowBiome.minElevation;
    }
    
    const currentLine = this.seasonSnowLines[this.seasonManager.currentKey];
    const progress = this.seasonManager.transitionProgress;
    
    if (progress > 0) {
      const nextLine = this.seasonSnowLines[this.seasonManager.nextKey];
      return lerp(currentLine, nextLine, progress);
    }
    
    return currentLine;
  }
  
  isSeasonalSnow(elevation) {
    return elevation >= this.getSnowLineElevation();
  }
  
  getSnowCoverage(elevation) {
    if (!this._snowBiome) return 0;
    const snowLine = this.getSnowLineElevation();
    const permanentSnowLine = this._snowBiome.minElevation;
    
    if (elevation >= permanentSnowLine) return 1.0;
    if (elevation >= snowLine) {
      const range = permanentSnowLine - snowLine;
      if (range <= 0) return 1.0;
      return 0.4 + ((elevation - snowLine) / range) * 0.6;
    }
    return 0;
  }
  
  // ============================================
  // COORDINATE HELPERS
  // ============================================
  
  isInBounds(x, y) {
    return x >= 0 && x < this.mapWidth && y >= 0 && y < this.mapHeight;
  }
  
  clampToBounds(x, y) {
    return {
      x: Math.max(0, Math.min(this.mapWidth - 1, x)),
      y: Math.max(0, Math.min(this.mapHeight - 1, y))
    };
  }
  
  getRandomPosition(padding = 0) {
    return {
      x: padding + random() * (this.mapWidth - padding * 2),
      y: padding + random() * (this.mapHeight - padding * 2)
    };
  }
  
  // ============================================
  // NOISE GENERATION (unchanged)
  // ============================================
  
  fractalNoise(x, y) {
    let total = 0;
    let frequency = 1;
    let amplitude = 1;
    let maxValue = 0;
    
    const noiseScale = this.config.noiseScale;
    const seed = this.seed;
    const persistence = this.config.persistence;
    const lacunarity = this.config.lacunarity;
    const octaves = this.config.octaves;
    
    for (let i = 0; i < octaves; i++) {
      total += noise(x * frequency * noiseScale + seed,
                     y * frequency * noiseScale + seed) * amplitude;
      maxValue += amplitude;
      amplitude *= persistence;
      frequency *= lacunarity;
    }
    return total / maxValue;
  }
  
  ridgeNoise(x, y) {
    const n = this.fractalNoise(x * 0.5, y * 0.5);
    return 1 - Math.abs(n * 2 - 1);
  }
  
  // How far across the land a point is, warped, and where the shore lies at its height of it: { nx, ny,
  // coast }, as shares of the land. (One object, used again: read it before the next is asked for.)
  _shoreAt(x, y) {
    // nx/ny normalise over the FULL land (worldW/worldH). On a classic level worldW ==
    // mapWidth and worldH == mapHeight, so this is unchanged; on a world grid the
    // falloff spans all cols×rows windows, making ONE continuous alps→shore descent
    // (low/sea at the west, high/alps at the east) that a single window only samples
    // part of. The pad still centres a classic island; a grid uses no pad (worldPadY 0).
    // (x, y) here are on the whole land (getElevation adds a grid's place in it), and the
    // falloff spans that land: _landW/_landH, which are worldW/worldH unless the grid is a
    // window of a larger land.
    const nx = x / this._landW;
    const pad = this.worldPadY || 0;
    const ny = (y + pad) / (this._landH + 2 * pad);

    const warpX = noise(x * 0.01 + this.seed, y * 0.01) * 0.2;
    const warpY = noise(x * 0.01 + this.seed * 2, y * 0.01 + this.seed) * 0.2;
    
    const warpedNx = nx + warpX - 0.1;
    const warpedNy = ny + warpY - 0.1;
    
    let coastNoise = 0;
    coastNoise += noise(warpedNy * 1.5 + this.seed, this.seed * 0.5) * 0.4;
    coastNoise += noise(warpedNy * 3 + this.seed * 1.5, warpedNx * 0.5) * 0.2;
    coastNoise += noise(x * 0.02 + this.seed * 2, y * 0.02 + this.seed * 2) * 0.1;

    // Coastline placement (how far east the sea reaches). Tunable per world grid so a
    // shore-heavy grid can pull the sea back off the western windows; defaults preserve the
    // original coast for every other level. A smaller range also lifts the near-shore land a
    // little (landProgress rises), so the lowland forest reaches a touch further downslope.
    const wg = this._worldGridCfg || {};
    const coastBase = (wg.coastBase != null) ? wg.coastBase : 0.02;
    const coastRange = (wg.coastRange != null) ? wg.coastRange : 0.4;
    const at = this._shorePoint || (this._shorePoint = { nx: 0, ny: 0, coast: 0 });
    at.nx = warpedNx; at.ny = ny; at.coast = coastBase + coastNoise * coastRange;
    return at;
  }

  _coastRidge(x, y) { return noise(x * 0.012 + this.seed * 4, y * 0.012) * 0.2; }

  // Clamp ny into [0,1] for the edge-softness term: the 3D relief bake samples rows above
  // the map (ny < 0) where pow(sin(neg),0.3) = NaN. Saturating keeps the over-scan low.
  // The term also drops off a cliff in its last 2%, right at the land's north and south edges.
  // The game keeps that ground, but the land as DRAWN (`drawn`: see drawnElevation) holds the
  // height it had just before, so the ground runs on past the edge with no step in it.
  _edgeSoftness(ny, drawn = false) {
    const e0 = drawn ? LAND_EDGE : 0;
    const nyC = ny < e0 ? e0 : (ny > 1 - e0 ? 1 - e0 : ny);
    return Math.pow(Math.sin(nyC * Math.PI), 0.3);
  }

  // The falloff of a point `nx` across the land with the shore at `coast`.
  _falloffAt(nx, coast, ridge, edgeSoftness) {
    let falloff;
    if (nx < coast) {
      const seaDepth = (coast - nx) / coast;
      falloff = (1 - seaDepth) * 0.12;
    } else {
      const landProgress = (nx - coast) / (1 - coast);
      falloff = 0.13 + Math.pow(landProgress, 0.7) * 0.87;
      falloff += ridge * landProgress;
    }
    falloff *= 0.6 + edgeSoftness * 0.4;

    return Math.max(0, Math.min(1, falloff));
  }

  getIslandFalloff(x, y, drawn = false) {
    const at = this._shoreAt(x, y), nx = at.nx, ny = at.ny;
    let coast = at.coast;
    const F = this._steady();   // (worldGrid.steady: how far each row's shore is moved)
    if (F) coast = Math.max(COAST_LEAST, coast + this._rowMix(F.shore, y));
    return this._falloffAt(nx, coast, nx < coast ? 0 : this._coastRidge(x, y), this._edgeSoftness(ny, drawn));
  }

  // The land's own height at a point of it, before the falloff to the shore and the year's scale.
  _rawHeight(lx, ly) {
    const base = this.fractalNoise(lx, ly);
    const ridge = this.ridgeNoise(lx, ly);
    const elevation = base * (1 - this.config.ridgeInfluence) + ridge * this.config.ridgeInfluence;
    return Math.pow(elevation, this.config.elevationPower);
  }
  
  getElevation(x, y, drawn = false) {
    // A level made in the Engine editor brings its own land (see _engineElevation).
    if (this._engineLand) return this._engineElevation(x, y);
    // (x, y) are full-world coordinates. The whole land is one continuous noise field, so
    // neighbouring areas flow into each other. A grid that is a window of a larger land
    // (worldGrid.land) reads that land's noise at its own place in it.
    const lx = x + this._landOffX, ly = y + this._landOffY;
    let elevation = this._rawHeight(lx, ly);

    if (this.config.useLakes) {
      // Inland terrain: no coastal falloff; instead depress low areas into lake basins.
      elevation = this._applyLakeBasins(x, y, elevation, drawn);
    } else {
      // Original coastal island behavior
      const falloff = this.getIslandFalloff(lx, ly, drawn);
      elevation *= falloff;
    }
    // Gentle alps + broad forest at the opening; glacial habitats spread over the years.
    elevation = this._applyGridProfile(elevation, ly);
    // Per-level window fit (see _fitElevationWindow); null on most levels.
    if (this._elevFit) elevation = this._elevFit.a * elevation + this._elevFit.b;
    if (this.features.length) elevation = this._applyFeatureHeights(x, y, elevation);
    return Math.max(0, Math.min(1, elevation));
  }

  // The height of the ground as the 3D view draws it, at any world point, on the land or past its
  // edge. The same as getElevation but for the last few rows at the north and south edges of a
  // world grid (see getIslandFalloff).
  drawnElevation(x, y) { return this.getElevation(x, y, true); }

  // How far in from the land's north and south edges (world units) the drawn ground differs from
  // the game's: nothing on a classic level, whose edges are far outside the window.
  drawnEdgeDepth() { return this.hasWorldGrid && !this.config.useLakes && !this._engineLand ? LAND_EDGE * this._landH : 0; }

  // The height to stand something at (x, y) (window coords) when drawing it: the ground there,
  // or, while a new land is easing in over the old (`_morph`: see YEAR_VIEW), what is on screen.
  // Something a step off the map stands on the ground drawn there.
  paintElevationAt(x, y) {
    const M = this._morph, wx = x + this._activeOriginX, wy = y + this._activeOriginY;
    const on = wx >= 0 && wy >= 0 && wx < this.gridCols * this.scale && wy < this.gridRows * this.scale;
    const now = on ? this.getElevationAt(x, y) : this.drawnElevation(wx, wy);
    return M ? this._lerp(M.from(wx, wy), now, M.m) : now;
  }

  // The height at world point (x, y) of a land made in the Engine editor. The editor's map is
  // laid over the play window, centred and keeping its proportions, at the size that just
  // covers it: on a screen wider or taller than the map, the map's middle is what shows. The
  // 3D over-scan above and below the window reads the spare rows the land was built with.
  // A level's window fit and its tarns apply as on any land.
  _engineElevation(x, y) {
    const land = this._engineLand;
    const s = Math.max(this.worldW / land.width, this.worldH / land.height);
    const u = 0.5 + (x - this.worldW / 2) / (land.width * s);
    const v = 0.5 + (y - this.worldH / 2) / (land.height * s);
    let elevation = EngineLand.at(land, u, v);
    if (this._elevFit) elevation = this._elevFit.a * elevation + this._elevFit.b;
    if (this.features.length) elevation = this._applyFeatureHeights(x, y, elevation);
    return Math.max(0, Math.min(1, elevation));
  }

  // Flatten the ground under each tarn to its water level, easing back to the natural height
  // between r and 2r so the lake sits in a gentle hollow. (x, y) are world coordinates.
  _applyFeatureHeights(x, y, elevation) {
    for (let i = 0; i < this.features.length; i++) {
      const f = this.features[i];
      if (f.type !== 'tarn') continue;
      const d = Math.hypot(x - f.x, y - f.y);
      if (d >= f.r * 2) continue;
      const t = this._smoothstep(f.r, f.r * 2, d);   // 0 inside the water, 1 at 2r
      elevation = f.level + (elevation - f.level) * t;
    }
    return elevation;
  }

  // Whether the world point (x, y) lies in a tarn's water.
  _inFeatureWater(x, y) {
    for (let i = 0; i < this.features.length; i++) {
      const f = this.features[i];
      if (f.type === 'tarn' && Math.hypot(x - f.x, y - f.y) < f.r) return true;
    }
    return false;
  }

  // Per-level elevation fit (terrain.elevationWindow: { lo, hi, pLo, pHi }). A small window can
  // come out as all forest or all ice depending on the seed. This stretches or squashes its
  // heights onto a set band instead: it samples the window, finds the height that a share pLo
  // of it lies below (and pHi), and maps those two heights onto lo and hi with a straight line.
  // The result (a, b) is applied at the end of getElevation, so the height map, the drawn
  // terrain and the 3D edges all agree.
  _fitElevationWindow() {
    this._elevFit = null;
    // A module carried on from the one before keeps that module's fit (set by the game), so
    // the shared land comes out the same height.
    if (this.fixedElevFit) { this._elevFit = Object.assign({}, this.fixedElevFit); return; }
    const fit = this.config.elevationWindow;
    if (!fit) return;
    const N = 48, M = 28, samples = new Float32Array(N * M);
    let k = 0;
    for (let j = 0; j < M; j++) {
      for (let i = 0; i < N; i++) {
        samples[k++] = this.getElevation(this._activeOriginX + ((i + 0.5) / N) * this.viewW,
                                         this._activeOriginY + ((j + 0.5) / M) * this.viewH);
      }
    }
    samples.sort();
    const q = (p) => samples[Math.min(samples.length - 1, Math.max(0, Math.round(p * (samples.length - 1))))];
    const eLo = q(fit.pLo ?? 0.1), eHi = q(fit.pHi ?? 0.9);
    if (eHi - eLo < 1e-4) return;
    const a = (fit.hi - fit.lo) / (eHi - eLo);
    this._elevFit = { a, b: fit.lo - a * eLo };
  }

  _applyLakeBasins(x, y, elevation, drawn = false) {
    const lakeNoiseScale = this.config.lakeNoiseScale || 0.008;
    const lakeThreshold = this.config.lakeThreshold || 0.12;
    
    // Secondary noise determines where lakes form
    const lakeNoise = noise(
      x * lakeNoiseScale + this.seed * 3,
      y * lakeNoiseScale + this.seed * 3.7
    );
    
    // Lakes form where both the terrain is low AND lake noise is high
    // This creates distinct basins rather than flooding all low ground
    if (elevation < 0.25 && lakeNoise > 0.5) {
      // How deep into the lake zone
      const basinStrength = (0.25 - elevation) * (lakeNoise - 0.5) * 4;
      elevation -= basinStrength * 0.3;
      
      // Clamp to create flat lake floors
      if (elevation < lakeThreshold * 0.5) {
        elevation = lakeThreshold * 0.3 + 
          noise(x * 0.05, y * 0.05) * lakeThreshold * 0.15;
      }
    }
    
    // Soft edge falloff at map borders (prevents entities walking off). Y runs through the
    // padded island domain so the play window is interior.
    const pad = this.worldPadY || 0;
    const nx = x / this.worldW;
    const ny = (y + pad) / (this.worldH + 2 * pad);
    // (As drawn, the land runs on past the far and near edges instead of sinking.)
    const edgeDist = drawn ? Math.min(nx, 1 - nx) : Math.min(nx, 1 - nx, ny, 1 - ny);
    const edgeFalloff = Math.min(1, edgeDist * 12);
    elevation *= 0.3 + edgeFalloff * 0.7;
    
    return elevation;
  }
  
  // ============================================
  // LOOKUPS
  // ============================================
  
  // Entity-facing lookups take WINDOW coords (0..viewW/viewH). Offset by the active
  // area's world origin so they read that area's slice of the continuous heightmap.
  // (_activeOriginX/Y are 0 on a classic single-window level.)
  getElevationAt(x, y) {
    const col = ((x + this._activeOriginX) * this.invScale) | 0;
    const row = ((y + this._activeOriginY) * this.invScale) | 0;
    if (col < 0 || row < 0 || col >= this.gridCols || row >= this.gridRows) return 0.5;
    return this.heightMap[row * this.gridCols + col];
  }
  
  // ---- Forest mixed into the land ----------------------------------------------------------------
  // Two ways a cell can be forest that its height alone wouldn't make it, both off unless a level asks:
  //   lowland patches  worldGrid.lowlandForest { from, to, scale, above, lean }: on ground from..to
  //                    high, forest where a slow noise of the land runs above `above` (less so,
  //                    by `lean`, nearer the band), so the lowland is open country with stands
  //                    of forest in it.
  //   forest given     forestGain { 'col,row': g } (QUADRANTS: Forest Seed): in that area the forest
  //                    band reaches g further down and up. Read when the land is made
  //                    (_forestBuiltGain), so it shows the next time the land is remade: an
  //                    endless run's next loop.
  // Only a cell that grows plants becomes forest. _mixOn: either is in force for the land as built.
  forestGain = null;
  _forestBuiltGain = null;
  _mixOn = false;
  _forestSig() { const g = this.forestGain; return g ? Object.keys(g).sort().map(k => k + ':' + g[k].toFixed(3)).join(';') : ''; }
  _areaKeyAt(wx, wy) {
    const c = Math.max(0, Math.min(this.worldGridCols - 1, Math.floor(wx / this._pitchX)));
    const r = Math.max(0, Math.min(this.worldGridRows - 1, Math.floor(wy / this._pitchY)));
    return c + ',' + r;
  }
  // The forest band's extra reach where the Simulation now stands (the area in the window), as built.
  forestGainHere() { const G = this._forestBuiltGain; return G ? (G[this.activeCol + ',' + this.activeRow] || 0) : 0; }
  _mixForest(b, elevation, wx, wy) {
    const F = this._forestBiome;
    if (!F || b === F || !b.canHavePlants) return b;
    const G = this._forestBuiltGain;
    if (G) {
      const g = G[this._areaKeyAt(wx, wy)] || 0;
      if (g > 0 && elevation >= F.minElevation - g && elevation < F.maxElevation + g) return F;
    }
    const L = this._worldGridCfg.lowlandForest;
    if (L && elevation >= L.from && elevation < L.to) {
      const lx = wx + this._landOffX, ly = wy + this._landOffY;
      const n = noise(lx * L.scale + this.seed * 5.3 + 31.7, ly * L.scale + this.seed * 2.9 + 17.1);
      if (n > L.above - (L.lean || 0) * (elevation - L.from) / (L.to - L.from)) return F;
    }
    return b;
  }
  // As the land is made: what forest it is made with.
  _beginForestMix() {
    const g = this.forestGain;
    this._forestBuiltGain = g && Object.keys(g).some(k => g[k] > 0) ? Object.assign({}, g) : null;
    this._forestBiome = this.biomeIndexByKey && this.biomeIndexByKey.forestRefuge != null ? this.biomeArray[this.biomeIndexByKey.forestRefuge] : null;
    this._mixOn = !!(this._forestBiome && (this._forestBuiltGain || this._worldGridCfg.lowlandForest));
    this._forestBuiltSig = this._forestSig();
  }
  // The biome of a point of the land at this height (world coords), forest mix and all.
  biomeAt(elevation, wx, wy) {
    const b = this.getBiomeFromElevation(elevation);
    return this._mixOn ? this._mixForest(b, elevation, wx, wy) : b;
  }

  getBiomeFromElevation(elevation) {
    for (let i = 0; i < this.biomeList.length; i++) {
      const biome = this.biomeList[i];
      if (elevation >= biome.minElevation && elevation < biome.maxElevation) {
        return biome;
      }
    }
    return this.biomeList[this.biomeList.length - 1];
  }
  

  getBiomeAt(x, y) {
    const col = ((x + this._activeOriginX) * this.invScale) | 0;
    const row = ((y + this._activeOriginY) * this.invScale) | 0;
    if (col < 0 || row < 0 || col >= this.gridCols || row >= this.gridRows) {
      return this._fallbackBiome;
    }
    return this.biomeArray[this.biomeIndexMap[row * this.gridCols + col]];
  }
  
  getEffectiveBiomeAt(x, y) {
    if (this._snowBiome) {
      const elevation = this.getElevationAt(x, y);
      if (this.isSeasonalSnow(elevation)) return this._snowBiome;
    }
    return this.getBiomeAt(x, y);
  }
  
  isWalkable(x, y) {
    return this.getEffectiveBiomeAt(x, y).walkable;
  }

  // ============================================
  // LAND REGIONS: which walkable ground connects to which
  // ============================================
  // The window's walkable ground, split wherever scree, ice, snow or water cuts it off: each
  // connected stretch is a region (see labelLandRegions). A ridge of tops with no pass through
  // it divides the land, and a bird on one side can never walk to the other. Regions follow the
  // seasonal snow, which can close a pass: `snow` is 'now' (the snow line as it stands), 'year'
  // (the lowest it comes all year, so only ground that stays open), 'none', or a snow-line
  // height. Sampled every TERRAIN_REGION_STEP units (or the grid's own cell, if coarser), and
  // cached until the land, the window or the snow line moves. Returns { step, cols, rows, ids
  // (Int32Array: a region per cell, -1 off the land), sizes (cells), count, largest, line }.
  landRegions(snow = 'now') {
    const line = this._regionSnowLine(snow);
    const cache = this._regionCache || (this._regionCache = {});
    const key = typeof snow === 'number' ? 'line' : snow;
    const c = cache[key];
    if (c && c.hm === this.heightMap && c.bm === this.biomeIndexMap && c.w === this.mapWidth &&
        c.h === this.mapHeight && c.ox === this._activeOriginX && c.oy === this._activeOriginY &&
        (c.line === line || Math.abs(c.line - line) < 0.005)) return c.regions;

    const step = Math.max(this.scale, TERRAIN_REGION_STEP);
    const cols = Math.max(1, Math.ceil(this.mapWidth / step)), rows = Math.max(1, Math.ceil(this.mapHeight / step));
    const walk = new Uint8Array(cols * rows), snowB = this._snowBiome;
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const x = (col + 0.5) * step, y = (r + 0.5) * step;
        // (As isWalkable: ground under the snow line is the snow biome.)
        const b = (snowB && this.getElevationAt(x, y) >= line) ? snowB : this.getBiomeAt(x, y);
        walk[r * cols + col] = b.walkable ? 1 : 0;
      }
    }
    const regions = Object.assign({ step, cols, rows, line }, labelLandRegions(walk, cols, rows));
    cache[key] = { hm: this.heightMap, bm: this.biomeIndexMap, w: this.mapWidth, h: this.mapHeight,
                   ox: this._activeOriginX, oy: this._activeOriginY, line, regions };
    return regions;
  }

  _regionSnowLine(snow) {
    if (!this._snowBiome || snow === 'none') return Infinity;
    if (typeof snow === 'number') return snow;
    if (snow === 'year') {
      const lines = Object.values(this.seasonSnowLines || {});
      return lines.length ? Math.min(...lines) : this._snowBiome.minElevation;
    }
    return this.getSnowLineElevation();
  }

  // The region at (x, y), or -1 (off the land: scree, ice, snow, water, or off the map).
  regionAt(x, y, snow = 'now') {
    const R = this.landRegions(snow);
    if (x < 0 || y < 0) return -1;
    const c = (x / R.step) | 0, r = (y / R.step) | 0;
    return (c < R.cols && r < R.rows) ? R.ids[r * R.cols + c] : -1;
  }

  // The region at p or, when p itself is off the land (a point at a ridge's foot, say), of the
  // nearest walkable ground within `cells` of it; -1 if there's none that close.
  regionNear(p, snow = 'now', cells = 3) {
    const R = this.landRegions(snow);
    const c0 = Math.floor(p.x / R.step), r0 = Math.floor(p.y / R.step);
    for (let k = 0; k <= cells; k++) {
      for (let dr = -k; dr <= k; dr++) {
        for (let dc = -k; dc <= k; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== k) continue;   // (this ring only)
          const c = c0 + dc, r = r0 + dr;
          if (c < 0 || r < 0 || c >= R.cols || r >= R.rows) continue;
          const id = R.ids[r * R.cols + c];
          if (id >= 0) return id;
        }
      }
    }
    return -1;
  }

  // Whether a bird at `a` could walk to `b` (both { x, y }).
  connected(a, b, snow = 'now') {
    const ra = this.regionNear(a, snow);
    return ra >= 0 && ra === this.regionNear(b, snow);
  }

  // The nearest point to p (a cell's centre) in region `id`, or null if it has none.
  nearestInRegion(p, id, snow = 'now') {
    const R = this.landRegions(snow);
    if (id < 0 || id >= R.count) return null;
    const c0 = Math.floor(p.x / R.step), r0 = Math.floor(p.y / R.step);
    let best = null, bestD = Infinity;
    for (let k = 0; k < Math.max(R.cols, R.rows); k++) {
      // Rings outward; once one has a match, the next ring can't be nearer than k cells.
      if (best && k * R.step > bestD) break;
      for (let dr = -k; dr <= k; dr++) {
        for (let dc = -k; dc <= k; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== k) continue;
          const c = c0 + dc, r = r0 + dr;
          if (c < 0 || r < 0 || c >= R.cols || r >= R.rows || R.ids[r * R.cols + c] !== id) continue;
          const q = { x: (c + 0.5) * R.step, y: (r + 0.5) * R.step };
          const d = Math.hypot(q.x - p.x, q.y - p.y);
          if (d < bestD) { bestD = d; best = q; }
        }
      }
    }
    return best;
  }

  // Is this point open water (sea/lake)? Distinct from un-walkable: alpine scree/glacier are
  // dry land a kea can cross. Only water is a true barrier. Used by the flyer passability check.
  isWater(x, y) {
    const b = this.getEffectiveBiomeAt(x, y);
    return b === this._waterBiome || !!b.isWater;
  }
  
  canPlace(x, y) {
    if (!this.isInBounds(x, y)) return false;
    return this.getEffectiveBiomeAt(x, y).canPlace;
  }
  
  _getCachedColor(hexColor) {
    let c = this._colorCache.get(hexColor);
    if (!c) {
      c = color(hexColor);
      this._colorCache.set(hexColor, c);
    }
    return c;
  }
  
  getColor(elevation, biome) {
    const colors = biome.colors;
    const range = biome.maxElevation - biome.minElevation;
    const position = (elevation - biome.minElevation) / range;
    const clampedPos = Math.max(0, Math.min(1, position));
    
    const colorIndex = clampedPos * (colors.length - 1);
    const lowerIndex = colorIndex | 0;
    const upperIndex = Math.min(lowerIndex + 1, colors.length - 1);
    const t = colorIndex - lowerIndex;
    
    if (t < 0.01) return this._getCachedColor(colors[lowerIndex]);
    if (t > 0.99) return this._getCachedColor(colors[upperIndex]);
    
    return lerpColor(
      this._getCachedColor(colors[lowerIndex]),
      this._getCachedColor(colors[upperIndex]),
      t
    );
  }
  
  hasAdjacentWater(row, col) {
    if (!this._waterBiome) return false;
    const gridCols = this.gridCols;
    const gridRows = this.gridRows;
    const waterMax = this._waterBiome.maxElevation;
    
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = row + dr;
        const nc = col + dc;
        if (nr >= 0 && nr < gridRows && nc >= 0 && nc < gridCols) {
          if (this.heightMap[nr * gridCols + nc] < waterMax) return true;
        }
      }
    }
    return false;
  }
  
  // ============================================
  // GENERATION
  // ============================================
  
  generate() {
    // A fresh terrain invalidates any cached relief bake; it must re-project
    // the new land the next time the 3D view is used.
    this._disposeReliefBuffers();

    this._genHeightMap();
    this._genBiomeMap();

    // Build high-resolution maps used only for rendering
    this._buildRenderMaps();

    this._initSnowColors();

    // Compute base cell colors (without snow)
    this._computeBaseCellColors();

    // Pre-bake all 4 seasonal buffers
    this._bakeAllSeasonBuffers();
  }

  // Allocate + fill the coarse gameplay height map. Split out of generate() so the
  // stepped loader (generateSteps) can run it as its own frame.
  // (The land-making passes are generators that stop after every row, so the next land of an
  // endless run can be made a little each frame while this one is played: LAND_PREP. The plain
  // methods run them through in one go.)
  _genHeightMap() { for (const _ of this._heightSteps()); }
  _genBiomeMap() { for (const _ of this._biomeSteps()); }
  _buildRenderMaps() { for (const _ of this._renderMapSteps()); }
  _computeBaseCellColors() { for (const _ of this._baseColorSteps()); }

  // All of generate() but the flat 2D bakes, a row at a time.
  *landSteps() {
    yield* this._heightSteps();
    yield* this._biomeSteps();
    yield* this._renderMapSteps();
    this._initSnowColors();
    yield* this._baseColorSteps();
  }

  *_heightSteps() {
    // A level made in the Engine editor: build its land first, since everything below reads
    // heights. (this.seed is this attempt's own, so a level with no fixed seed of its own
    // gets a new land each attempt and the same land on a replay.)
    this._engineLand = (this.config.engineLand && typeof EngineLand !== 'undefined')
      ? EngineLand.build(this.config.engineLand, this.seed) : null;
    // getElevation reads this.features, so clear them while the window fit and the level's
    // planner look at the bare land. Then let the level choose its features.
    this.features = [];
    this._fitElevationWindow();
    if (this.featurePlanner) this.features = this.featurePlanner(this) || [];
    const gridCols = this.gridCols;
    const gridRows = this.gridRows;
    const scale = this.scale;
    this.heightMap = new Float32Array(gridCols * gridRows);
    let idx = 0;
    for (let row = 0; row < gridRows; row++) {
      const y = row * scale;
      for (let col = 0; col < gridCols; col++) {
        this.heightMap[idx] = this.getElevation(col * scale, y);
        idx++;
      }
      yield;
    }
  }

  // Classify each coarse cell into a biome (depends on the height map). Split out of
  // generate() for the stepped loader.
  *_biomeSteps() {
    const gridCols = this.gridCols;
    const gridRows = this.gridRows;
    this.biomeIndexMap = new Uint8Array(gridCols * gridRows);
    this._beginForestMix();
    let idx = 0;
    for (let row = 0; row < gridRows; row++) {
      for (let col = 0; col < gridCols; col++) {
        const elevation = this.heightMap[idx];
        let biome = this.getBiomeFromElevation(elevation);
        // water type handling (lake or sea)
        if (biome === this.biomeList[1] && this._waterBiome) {
          if (!this.hasAdjacentWater(row, col)) {
            biome = this._fallbackBiome;
          }
        }
        if (this._mixOn) biome = this._mixForest(biome, elevation, col * this.scale, row * this.scale);
        // A tarn's cells are water whatever their height (see this.features).
        if (this.features.length && this._waterBiome &&
            this._inFeatureWater(col * this.scale, row * this.scale)) {
          biome = this._waterBiome;
        }
        this.biomeIndexMap[idx] = this.biomeIndexByKey[biome.key];
        idx++;
      }
      yield;
    }
  }

  // The same work as generate(), but as an ordered list of { label, fn } chunks a
  // caller can run one-per-frame while painting a progress bar between them (see
  // Game's LOADING flow). generate() stays the synchronous path (regenerate, area
  // rebakes, the benchmark). Labels describe what is being built, for the loading
  // screen's sub-caption.
  generateSteps() {
    const steps = [
      { label: 'Raising the land from fractal noise', fn: () => { this._disposeReliefBuffers(); this._genHeightMap(); } },
      { label: 'Sorting elevation into habitat bands', fn: () => this._genBiomeMap() },
      { label: 'Painting the ground and snow line', fn: () => { this._buildRenderMaps(); this._initSnowColors(); this._computeBaseCellColors(); } }
    ];
    // The flat season bakes only feed the 2D / top-down ground; skipped (baked on first use)
    // while the GPU relief terrain draws it. See _flatBakesNeeded.
    if (this._flatBakesNeeded()) {
      const seasonLabels = { summer: 'Baking the summer terrain', autumn: 'Baking the autumn terrain',
                             winter: 'Baking the winter snowpack', spring: 'Baking the spring terrain' };
      for (const season of ['summer', 'autumn', 'winter', 'spring']) {
        steps.push({ label: seasonLabels[season], fn: () => { this.seasonBuffers[season] = this._bakeSeasonBuffer(season); } });
      }
    }
    return steps;
  }

  // Whether the four flat season buffers are needed up front. They are world-sized canvases
  // (~70 MB at the Free Play world size, ~1.5 s to bake on an Iris Xe) that only the 2D /
  // top-down ground draws from; with the GPU relief terrain drawing the ground they would sit
  // unused, so they're skipped and baked on first use instead (_ensureSeasonBuffers: the V
  // top-down toggle, or the 2D fallback after a lost WebGL context).
  _flatBakesNeeded() {
    return !(typeof CONFIG !== 'undefined' && CONFIG.useGL && CONFIG.view3D &&
             typeof GLTerrain !== 'undefined' && GLTerrain.enabled);
  }

  // Bake the flat season buffers if they aren't there (see _flatBakesNeeded). A one-time
  // hitch the first time the flat ground is drawn.
  _ensureSeasonBuffers() {
    if (this.seasonBuffers.summer || !this._baseCellColors) return;
    for (const season of ['summer', 'autumn', 'winter', 'spring']) {
      freeGraphics(this.seasonBuffers[season]);
      this.seasonBuffers[season] = this._bakeSeasonBuffer(season);
    }
  }

  // Build render-resolution height/biome maps (detail × the gameplay grid), used only for
  // baking terrain buffers. Gameplay lookups stay on the coarse maps.
  *_renderMapSteps() {
    const detail = this.detail;

    if (detail === 1) {
      this.renderCols = this.gridCols;
      this.renderRows = this.gridRows;
      this.renderHeightMap = this.heightMap;
      this.renderBiomeIndexMap = this.biomeIndexMap;
      return;
    }

    const renderCols = Math.ceil(this.gridCols * detail);
    const renderRows = Math.ceil(this.gridRows * detail);
    const renderScale = this.scale / detail;

    this.renderCols = renderCols;
    this.renderRows = renderRows;
    this.renderHeightMap = new Float32Array(renderCols * renderRows);
    this.renderBiomeIndexMap = new Uint8Array(renderCols * renderRows);

    // PERF: the render map is visual-only. Instead of re-sampling getElevation() per cell
    // (~85% of world-gen time), bilinearly upscale the coarse heightMap the gameplay grid
    // built. Biome is derived from the interpolated elevation, keeping the water fallback.
    const gc = this.gridCols, gr = this.gridRows, hm = this.heightMap;
    let idx = 0;
    for (let row = 0; row < renderRows; row++) {
      const cy = row / detail;
      const r0 = Math.min(gr - 1, cy | 0), r1 = Math.min(gr - 1, r0 + 1);
      const fy = cy - (cy | 0);
      for (let col = 0; col < renderCols; col++) {
        const cx = col / detail;
        const c0 = Math.min(gc - 1, cx | 0), c1 = Math.min(gc - 1, c0 + 1);
        const fx = cx - (cx | 0);
        const h00 = hm[r0 * gc + c0], h01 = hm[r0 * gc + c1];
        const h10 = hm[r1 * gc + c0], h11 = hm[r1 * gc + c1];
        const top = h00 + (h01 - h00) * fx;
        const elevation = top + ((h10 + (h11 - h10) * fx) - top) * fy;
        this.renderHeightMap[idx] = elevation;

        let biome = this.getBiomeFromElevation(elevation);
        // Lake/sea fallback checked on the coarse grid so water bodies match gameplay.
        if (biome === this.biomeList[1] && this._waterBiome) {
          if (!this.hasAdjacentWater(r0, c0)) biome = this._fallbackBiome;
        }
        if (this._mixOn) biome = this._mixForest(biome, elevation, col * renderScale, row * renderScale);
        // Tarn water, matched to the gameplay grid's (see _genBiomeMap).
        if (this.features.length && this._waterBiome &&
            this._inFeatureWater(col * renderScale, row * renderScale)) {
          biome = this._waterBiome;
        }
        this.renderBiomeIndexMap[idx] = this.biomeIndexByKey[biome.key];
        idx++;
      }
      yield;
    }
  }

  // Compute base terrain colors once (reused for all seasons).
  *_baseColorSteps() {
    const gridCols = this.renderCols;
    const gridRows = this.renderRows;
    const totalCells = gridCols * gridRows;

    // Store RGB + contour flag for each cell
    this._baseCellColors = new Uint8Array(totalCells * 4); // R, G, B, isContour

    const showContours = this.config.showContours;
    const contourInterval = this.config.contourInterval;
    // Half-width of a contour band, in elevation units. The band spans
    // 2 x this out of every contourInterval, so it covers
    // (2 * contourWidth / contourInterval) of the map. At the old hardcoded
    // 0.008 against an interval of 0.045 that was ~36%; bands, not lines.
    const contourWidth = (this.config.contourWidth != null)
      ? this.config.contourWidth : 0.008;

    // PERF: precompute each biome's colour stops as raw [r,g,b] (once), then lerp in
    // plain numbers straight into the Uint8Array. The old path called getColor();
    // which allocates a fresh p5.Color via lerpColor(); then red()/green()/blue() on
    // every one of ~600K render cells (~5.7s). Numeric lerp is ~20× faster and pixel-
    // identical. (See MISTAKES.md.)
    const stops = this.biomeArray.map(b =>
      (b && b.colors && b.colors.length) ? b.colors.map(h => this._hexToRGB(h)) : [[128, 128, 128]]);

    let idx = 0;
    for (let row = 0; row < gridRows; row++) {
      for (let col = 0; col < gridCols; col++) {
        const cellIdx = row * gridCols + col;
        const elevation = this.renderHeightMap[cellIdx];
        const biomeIdx = this.renderBiomeIndexMap[cellIdx];
        const biome = this.biomeArray[biomeIdx];
        const bs = stops[biomeIdx];
        const colorIdx = cellIdx * 4;

        const range = biome.maxElevation - biome.minElevation;
        let pos = range > 0 ? (elevation - biome.minElevation) / range : 0;
        pos = pos < 0 ? 0 : (pos > 1 ? 1 : pos);
        const ci = pos * (bs.length - 1);
        const lo = ci | 0, hi = lo + 1 < bs.length ? lo + 1 : bs.length - 1, t = ci - lo;
        const a = bs[lo], b2 = bs[hi];
        this._baseCellColors[colorIdx] = a[0] + (b2[0] - a[0]) * t;
        this._baseCellColors[colorIdx + 1] = a[1] + (b2[1] - a[1]) * t;
        this._baseCellColors[colorIdx + 2] = a[2] + (b2[2] - a[2]) * t;

        // Check if this is a contour line
        if (showContours) {
          const mod = elevation % contourInterval;
          this._baseCellColors[colorIdx + 3] = (mod < contourWidth || mod > contourInterval - contourWidth) ? 1 : 0;
        } else {
          this._baseCellColors[colorIdx + 3] = 0;
        }
      }
      yield;
    }
    this._stampTrails();
  }

  // Mark the ground under each trail feature. A cell near a trail's line gets a strength
  // (0-127, strongest on the line, fading to its edge, a little ragged) stored in the upper
  // bits of its colour's 4th byte; bit 0 stays the contour flag. _computeSeasonCellColors
  // lightens marked cells in the trail's seasons, so the season cross-fade fades it in and out.
  _stampTrails() {
    const trails = this.features.filter(f => f.type === 'trail');
    if (!trails.length || !this._baseCellColors) return;
    const cols = this.renderCols, rows = this.renderRows, cs = this.scale / this.detail;
    const base = this._baseCellColors;
    const stamp = (px, py, w) => {
      const c0 = Math.max(0, Math.floor((px - w) / cs)), c1 = Math.min(cols - 1, Math.ceil((px + w) / cs));
      const r0 = Math.max(0, Math.floor((py - w) / cs)), r1 = Math.min(rows - 1, Math.ceil((py + w) / cs));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = c * cs, y = r * cs;
          const edge = w * (0.8 + 0.4 * noise(x * 0.06 + 37, y * 0.06 + 91));   // ragged edge
          const d = Math.hypot(x - px, y - py);
          if (d >= edge) continue;
          const s = Math.round(127 * Math.pow(1 - d / edge, 0.6));
          const i = (r * cols + c) * 4 + 3;
          if (s > (base[i] >> 1)) base[i] = (base[i] & 1) | (s << 1);
        }
      }
    };
    for (const tr of trails) {
      for (const p of tr.points) stamp(p.x, p.y, tr.width);
      // A wider worn patch at each end (the nest and the harakeke).
      const ends = [tr.points[0], tr.points[tr.points.length - 1]];
      for (const p of ends) stamp(p.x, p.y, tr.endWidth || tr.width * 2);
    }
  }

  // How strongly trails lighten the ground in a season (0 = not shown).
  _trailAmount(seasonKey) {
    for (const f of this.features) {
      if (f.type === 'trail' && (!f.seasons || f.seasons.includes(seasonKey))) return f.amount ?? 0.4;
    }
    return 0;
  }

  // Hex string → [r,g,b] (0-255), reusing the p5.Color parse cache. Used to build the
  // numeric colour-stop tables that keep _computeBaseCellColors off the p5.Color path.
  _hexToRGB(hex) {
    const c = this._getCachedColor(hex);
    if (c && c.levels) return [c.levels[0], c.levels[1], c.levels[2]];
    return [red(c), green(c), blue(c)];
  }
  
  /**
   * Pre-bake all 4 seasonal terrain buffers
   */
  _bakeAllSeasonBuffers() {
    const seasons = ['summer', 'autumn', 'winter', 'spring'];
    const bake = this._flatBakesNeeded();

    for (const season of seasons) {
      // A regenerate (glacial deepen / window resize) replaces the buffers; free the old
      // world-sized canvases rather than leaking a set each loop. With the GPU terrain up they
      // stay empty until the flat ground is first drawn (_ensureSeasonBuffers).
      freeGraphics(this.seasonBuffers[season]);
      this.seasonBuffers[season] = bake ? this._bakeSeasonBuffer(season) : null;
    }

    if (CONFIG.debugMode && bake) {
      console.log('Pre-baked all 4 seasonal terrain buffers');
    }
  }
  
  /**
   * Bake a single season's terrain buffer using direct pixel manipulation.
   * Sized to the FULL world (worldW×worldH); on a classic level that equals the
   * window; on a world grid it is the whole continuous land, which render() then
   * pans across. The px→render-cell mapping (invScale) is unchanged, so widening
   * the buffer simply covers more render cells.
   */
  _bakeSeasonBuffer(seasonKey) {
    const it = this._bakeSeasonBufferSteps(seasonKey);
    for (;;) { const s = it.next(); if (s.done) return s.value; }
  }

  // (In slices, for a land made ahead of time: LAND_PREP.)
  *_bakeSeasonBufferSteps(seasonKey) {
    const detail = this.detail;
    const buf = createGraphics(Math.ceil(this.worldW * detail),
                               Math.ceil(this.worldH * detail));
    if (this.hasWorldGrid && buf.pixelDensity) buf.pixelDensity(1);   // ¼ pixels; drawn scaled anyway
    buf.loadPixels();

    const d = buf.pixelDensity();
    const gridCols = this.renderCols;
    const gridRows = this.renderRows;
    const cellColors = new Uint8Array(gridCols * gridRows * 3);
    for (let r0 = 0; r0 < gridRows; r0 += 64) {
      this._computeSeasonCellColors(seasonKey, null, { r0, r1: Math.min(gridRows, r0 + 64), out: cellColors });
      yield;
    }

    // Fill buffer pixels. Buffer is (mapWidth*detail) wide; px→cell mapping is px * invScale / d.
    const fullWidth = buf.width * d;
    const fullHeight = buf.height * d;
    const invScaleD = this.invScale / d;
    const maxCol = gridCols - 1;
    const maxRow = gridRows - 1;

    for (let py = 0; py < fullHeight; py++) {
      if (py % 64 === 63) yield;
      const gridRow = Math.min(maxRow, (py * invScaleD) | 0);
      const rowOffset = gridRow * gridCols;

      for (let px = 0; px < fullWidth; px++) {
        const gridCol = Math.min(maxCol, (px * invScaleD) | 0);
        const colorIdx = (rowOffset + gridCol) * 3;
        const pixelIdx = (py * fullWidth + px) * 4;

        buf.pixels[pixelIdx] = cellColors[colorIdx];
        buf.pixels[pixelIdx + 1] = cellColors[colorIdx + 1];
        buf.pixels[pixelIdx + 2] = cellColors[colorIdx + 2];
        buf.pixels[pixelIdx + 3] = 255;
      }
    }

    buf.updatePixels();
    releasePixels(buf);
    return buf;
  }

  /**
   * Compute the per-render-cell RGB for one season: the base ground colour,
   * blended toward snow above the season's snow line, with contour shading.
   * Returns a Uint8Array of renderCols*renderRows*3. Shared by the flat bake
   * (_bakeSeasonBuffer) and the relief bake (_bakeReliefBuffer) so the two views
   * cannot drift apart in colour.
   */
  // `src` overrides the source maps (used by the fixed-3D relief bake, which works
  // over an over-scanned domain). Defaults to the render maps → the flat bake path.
  // `part` ({ r0, r1, out }) colours only those rows, into `out`: the same work in slices.
  _computeSeasonCellColors(seasonKey, src, part) {
    const gridCols = src ? src.cols : this.renderCols;
    const gridRows = src ? src.rows : this.renderRows;
    const heightMap = src ? src.heightMap : this.renderHeightMap;
    const baseCellColors = src ? src.baseColors : this._baseCellColors;
    const biomeMap = src ? src.biomeMap : this.renderBiomeIndexMap;
    const snowColorsRGB = this._snowColorsRGB;
    const hasSnow = this._snowBiome && snowColorsRGB;

    const snowLine = this.seasonSnowLines[seasonKey];
    const permanentSnowLine = hasSnow ? this._snowBiome.minElevation : 1.0;

    let snowContourRGB = [176, 176, 176]; // default grey
    if (hasSnow) {
      const snowContourColor = this._getCachedColor(this._snowBiome.contourColor);
      snowContourRGB = [red(snowContourColor), green(snowContourColor), blue(snowContourColor)];
    }

    // How strongly a contour cell is pulled toward contourColor (1 = flat replace, 0.35 =
    // gentle shading, 0 = invisible).
    const contourStrength = (this.config.contourStrength != null)
      ? this.config.contourStrength : 1.0;

    // Pre-compute cell colors with snow for this season
    const cellColors = (part && part.out) || new Uint8Array(gridCols * gridRows * 3);
    const firstRow = part ? part.r0 : 0, endRow = part ? part.r1 : gridRows;

    // Each biome's contour colour, resolved on its first contour cell and reused (the same
    // red()/green()/blue() values as before, so the output is unchanged). Resolving it on
    // every contour cell (about a third of the map) was ~95% of this pass's time.
    const biomeContourRGB = [];

    // Trails show (lightened ground) only in their seasons; 0 means none this season.
    const trailAmount = this._trailAmount(seasonKey);
    const TRAIL_RGB = [246, 236, 196];

    for (let row = firstRow; row < endRow; row++) {
      for (let col = 0; col < gridCols; col++) {
        const cellIdx = row * gridCols + col;
        const elevation = heightMap[cellIdx];
        const baseIdx = cellIdx * 4;
        const outIdx = cellIdx * 3;

        const isContour = (baseCellColors[baseIdx + 3] & 1) === 1;   // bits 1-7: trail strength

        // 1. Resolve the ground colour for this cell (base, or base blended
        //    toward snow for the season), ignoring contours entirely.
        let gR, gB, gG;
        let contourRGB = null;

        if (hasSnow && elevation >= snowLine) {
          // Calculate snow coverage
          let snowCoverage;
          if (elevation >= permanentSnowLine) {
            snowCoverage = 1.0;
          } else {
            const range = permanentSnowLine - snowLine;
            snowCoverage = range > 0 ? 0.4 + ((elevation - snowLine) / range) * 0.6 : 1.0;
          }

          // Add subtle noise for natural look
          const noiseVal = (Math.sin(elevation * 847 + col * 0.13 + row * 0.17) * 0.5 + 0.5) * 0.12;
          snowCoverage = Math.min(1, snowCoverage + noiseVal);

          const snowIdx = Math.min(snowColorsRGB.length - 1, (snowCoverage * snowColorsRGB.length) | 0);
          const snowRGB = snowColorsRGB[snowIdx];

          const baseR = baseCellColors[baseIdx];
          const baseG = baseCellColors[baseIdx + 1];
          const baseB = baseCellColors[baseIdx + 2];

          gR = baseR + (snowRGB[0] - baseR) * snowCoverage;
          gG = baseG + (snowRGB[1] - baseG) * snowCoverage;
          gB = baseB + (snowRGB[2] - baseB) * snowCoverage;

          if (isContour) contourRGB = snowContourRGB;
        } else {
          gR = baseCellColors[baseIdx];
          gG = baseCellColors[baseIdx + 1];
          gB = baseCellColors[baseIdx + 2];

          if (isContour) {
            const biomeIdx = biomeMap[cellIdx];
            contourRGB = biomeContourRGB[biomeIdx];
            if (!contourRGB) {
              const contourC = this._getCachedColor(this.biomeArray[biomeIdx].contourColor);
              contourRGB = biomeContourRGB[biomeIdx] = [red(contourC), green(contourC), blue(contourC)];
            }
          }
        }

        // 2. Shade the contour over the top, rather than replacing it.
        if (contourRGB && contourStrength > 0) {
          const s = contourStrength;
          gR += (contourRGB[0] - gR) * s;
          gG += (contourRGB[1] - gG) * s;
          gB += (contourRGB[2] - gB) * s;
        }
        // 3. A trail lightens the ground under it, in its seasons (see _stampTrails).
        if (trailAmount > 0) {
          const strength = baseCellColors[baseIdx + 3] >> 1;
          if (strength) {
            const k = (strength / 127) * trailAmount;
            gR += (TRAIL_RGB[0] - gR) * k;
            gG += (TRAIL_RGB[1] - gG) * k;
            gB += (TRAIL_RGB[2] - gB) * k;
          }
        }
        cellColors[outIdx]     = gR;
        cellColors[outIdx + 1] = gG;
        cellColors[outIdx + 2] = gB;
      }
    }

    return cellColors;
  }

  // ============================================
  // FIXED-3D RELIEF BAKE
  // ============================================
  // Re-project one season's ground into a taller buffer so the ranges STAND UP,
  // ported from Te Manawa's plan-oblique column painter. For each buffer column
  // it walks the source rows near→far, lifts each cell by elev·LIFT, and paints a
  // vertical span from the projected top down to whatever nearer terrain already
  // occluded (the "ceiling"). Higher ground therefore hides the ground behind it,
  // the lower part of a tall rise is shaded as a cliff FACE, a prominent silhouette
  // gets a dark ink lip, and the sky above the far ridge fades to haze.
  //
  // Colours come from _computeSeasonCellColors so 2D and 3D never diverge; the
  // billboarded cast (mauri_simulation.js) is placed with the SAME Projection so
  // feet land on the relief.

  // Build the over-scanned source the relief bake paints from: the render maps
  // plus extra rows generated ABOVE (far distance) and BELOW (near foreground) the
  // map. The in-domain rows are COPIED verbatim so the visible relief matches the
  // flat bake exactly; only the over-scan is sampled fresh. The far over-scan lets
  // the tilted distance recede past the top of the frame; the near over-scan lets
  // the foreground continue under the bottom HUD bar so neither end shows a cut.
  // Cached across the four season bakes; rebuilt when the terrain or knobs change.
  _buildReliefSource() {
    const cols = this.renderCols;
    const fullRows = this.renderRows;
    const detail = this.detail;
    const renderScale = this.scale / detail;

    const cfg = (typeof CONFIG !== 'undefined') ? CONFIG : {};
    const overFar = Math.max(0, cfg.view3DOverscan != null ? cfg.view3DOverscan : 0.45);
    const overNear = Math.max(0, cfg.view3DOverscanNear != null ? cfg.view3DOverscanNear : 0.28);

    // PER-ROW relief: bake only the active row's window depth, full width, so one window
    // fills the frame. The over-scan reads neighbouring rows (or the falloff past the edge).
    // An E–W pan scrolls X across this buffer; an N–S row change re-bakes.
    // (A larger land's areas are a set size, not a window: its window depth and the active
    // window's first row come from the view and the origin. Elsewhere area == window.)
    const winRows = !this.hasWorldGrid ? fullRows
      : this._landCfg ? Math.round(this.viewH / renderScale) : Math.round(fullRows / this.worldGridRows);
    const rowOff = !this.hasWorldGrid ? 0
      : this._landCfg ? Math.round(this._activeOriginY / renderScale) : (this.activeRow * winRows);
    const marginFar = Math.round(overFar * winRows);
    const marginNear = Math.round(overNear * winRows);
    const extRows = marginFar + winRows + marginNear;

    const extHeight = new Float32Array(cols * extRows);
    const extBiome = new Uint8Array(cols * extRows);
    const extBase = new Uint8Array(cols * extRows * 4);

    const showContours = this.config.showContours;
    const contourInterval = this.config.contourInterval;
    const contourWidth = (this.config.contourWidth != null) ? this.config.contourWidth : 0.008;

    for (let er = 0; er < extRows; er++) {
      const rw = er - marginFar;          // depth row within the window (<0 far, >=winRows near)
      const worldRow = rowOff + rw;       // world render-row
      const dstRow = er * cols;

      if (worldRow >= 0 && worldRow < fullRows) {
        // In the world (active window or a neighbouring row): copy the render maps so the
        // relief matches the flat bake.
        const srcRow = worldRow * cols;
        for (let c = 0; c < cols; c++) {
          extHeight[dstRow + c] = this.renderHeightMap[srcRow + c];
          extBiome[dstRow + c] = this.renderBiomeIndexMap[srcRow + c];
          const s4 = (srcRow + c) * 4, d4 = (dstRow + c) * 4;
          extBase[d4]     = this._baseCellColors[s4];
          extBase[d4 + 1] = this._baseCellColors[s4 + 1];
          extBase[d4 + 2] = this._baseCellColors[s4 + 2];
          extBase[d4 + 3] = this._baseCellColors[s4 + 3];
        }
      } else {
        // Past the world's top/bottom edge: sample fresh (the falloff tapers to coast).
        const worldY = worldRow * renderScale;
        for (let c = 0; c < cols; c++) {
          const elev = this.getElevation(c * renderScale, worldY);
          const biome = this.biomeAt(elev, c * renderScale, worldY);
          const col = this.getColor(elev, biome);
          const d4 = (dstRow + c) * 4;
          extHeight[dstRow + c] = elev;
          extBiome[dstRow + c] = this.biomeIndexByKey[biome.key];
          extBase[d4]     = red(col);
          extBase[d4 + 1] = green(col);
          extBase[d4 + 2] = blue(col);
          let isC = 0;
          if (showContours) {
            const m = elev % contourInterval;
            isC = (m < contourWidth || m > contourInterval - contourWidth) ? 1 : 0;
          }
          extBase[d4 + 3] = isC;
        }
      }
    }

    this._reliefMarginFar = marginFar;
    this._reliefMarginNear = marginNear;
    this._reliefExtRows = extRows;
    this._reliefInRows = winRows;         // the bake's in-domain depth (one window)
    this._reliefSrc = { heightMap: extHeight, biomeMap: extBiome, baseColors: extBase, cols, rows: extRows };
    this._reliefBakedOverFar = overFar;
    this._reliefBakedOverNear = overNear;
    this._reliefBakedRow = this.activeRow;   // which row this relief is baked for
  }

  _bakeReliefBuffer(seasonKey) {
    const P = Projection;
    const cols = this.renderCols;        // buffer width == render columns (projX identity)
    const inRows = this._reliefInRows || this.renderRows;   // ONE window's depth (per-row bake)
    const detail = this.detail;
    const renderScale = this.scale / detail;

    const marginFar = this._reliefMarginFar;
    const marginNear = this._reliefMarginNear;
    const extRows = this._reliefExtRows;
    const nearMostRw = inRows - 1 + marginNear;

    const K = P.K;
    // Relief height in render-row units, over ONE window's depth; matches the
    // window-based Projection.LIFT (billboards use liftFrac·viewH) and fills the frame.
    const LIFT = P.liftFrac * inRows;
    const P0 = marginFar * K;            // index offset so the far over-scan sits at buffer top

    // Buffer height: the near-most over-scan row (flat) → nearMostRw·K + LIFT + P0.
    const bufH = Math.ceil(nearMostRw * K + LIFT + P0) + 1;
    // World-unit draw height. bufH is in projected RENDER-ROW px; one render row is
    // renderScale world units, so scale by renderScale (= scale/detail). The old
    // `bufH/detail` assumed pixelScale 1 (renderScale = 1/detail); true for classic
    // levels but half-height on a world grid (pixelScaleMult raises scale), which left
    // a black gap under the relief. reliefDrawY already uses renderScale.
    this._reliefWorldH = bufH * this.scale / detail;   // = bufH * renderScale
    this._reliefDrawY = -P0 * renderScale;             // world y of the buffer's top row (< 0: above frame)

    const buf = createGraphics(cols, bufH);
    // Full-world grid buffers are large and always drawn scaled, so bake them at device
    // density 1 (¼ the pixels); a big win, invisible once scaled to the viewport.
    if (this.hasWorldGrid && buf.pixelDensity) buf.pixelDensity(1);
    buf.loadPixels();
    const d = buf.pixelDensity();
    const fullW = buf.width * d;
    const fullH = buf.height * d;
    const px = buf.pixels;

    const src = this._reliefSrc;
    const cellColors = this._computeSeasonCellColors(seasonKey, src);
    const heightMap = src.heightMap;
    const biomeIdxMap = src.biomeMap;
    const waterIdx = this._waterBiome ? this.biomeIndexByKey[this._waterBiome.key] : -1;

    // Look constants (device-pixel scaled). FACEMIN gates the dark cliff face so
    // only genuinely tall rises get it; gentle and moderate slopes stay lit,
    // which stops steep cel-faces (bright snow especially) from reading as
    // vertical streaks. TOPBAND is the lit cap above a real face.
    const SHADE = 6.0;                 // directional NW slope-shading strength (more defined relief)
    const SHLO = 0.55, SHHI = 1.18;    // wider clamp: deeper shaded slopes, brighter lit slopes
    const FACE = 0.60;                 // cliff-face brightness vs the top (darker face = more depth)
    const TOPBAND = Math.max(1, Math.round(3 * d));
    const FACEMIN = Math.max(2, Math.round(9 * d));   // min span (px) before a face is drawn at all
    const CLIFF = Math.max(2, Math.round(12 * d));    // min span (px) to ink a silhouette
    const EDGEW = Math.max(1, Math.round(1 * d));
    const haze = (typeof CONFIG !== 'undefined' && CONFIG.view3DHaze) || [206, 220, 230];
    const hazeR = haze[0], hazeG = haze[1], hazeB = haze[2];
    const edgeRGB = (typeof CONFIG !== 'undefined' && CONFIG.view3DEdge) || [38, 46, 42];
    const reR = edgeRGB[0], reG = edgeRGB[1], reB = edgeRGB[2];

    // Aerial perspective: blend each cell toward the haze colour by distance up-map, so the
    // far end dissolves into haze while the near end stays crisp.
    const FADE_MAX = (typeof CONFIG !== 'undefined' && CONFIG.view3DHazeFade != null) ? CONFIG.view3DHazeFade : 0.72;
    const FADE_POW = 1.5;
    const distDen = (inRows - 1 + marginFar) || 1;    // rw at near map edge → 0, farthest → 1

    for (let pc = 0; pc < fullW; pc++) {
      const scol = Math.min(cols - 1, (pc / d) | 0);
      let ceiling = fullH;
      let farR = 0, farG = 0, farB = 0, painted = false;

      for (let er = extRows - 1; er >= 0; er--) {           // near → far
        const rw = er - marginFar;
        const i = er * cols + scol;
        const e = heightMap[i];
        let liftE = (biomeIdxMap[i] === waterIdx) ? 0 : e;  // water stays flat (no cliff at the shore)
        // Taper relief to zero across the coastal shelf so the waterline is a clean edge.
        if (liftE > 0 && liftE < 0.25) {
          const ct = (liftE - 0.10) / 0.15;
          liftE *= ct < 0 ? 0 : ct > 1 ? 1 : ct;
        }

        let yTop = ((rw * K - liftE * LIFT + LIFT + P0) * d) | 0;
        if (yTop < 0) yTop = 0;
        if (yTop >= ceiling) continue;                      // occluded by nearer terrain

        const ci = i * 3;
        let cr = cellColors[ci], cg = cellColors[ci + 1], cb = cellColors[ci + 2];

        // Directional (NW-lit) slope shade; north = the farther row (er-1).
        const eN = (er > 0) ? heightMap[i - cols] : e;
        const eW = (scol > 0) ? heightMap[i - 1] : e;
        let sh = 1 - ((e - eN) + (e - eW)) * 0.5 * SHADE;
        if (sh < SHLO) sh = SHLO; else if (sh > SHHI) sh = SHHI;
        let tr = (cr * sh) | 0, tg = (cg * sh) | 0, tb = (cb * sh) | 0;
        if (tr > 255) tr = 255; if (tg > 255) tg = 255; if (tb > 255) tb = 255;

        // Distance haze (aerial perspective) on this cell.
        if (FADE_MAX > 0) {
          let dt = (inRows - 1 - rw) / distDen;
          if (dt < 0) dt = 0; else if (dt > 1) dt = 1;
          const f = Math.pow(dt, FADE_POW) * FADE_MAX;
          if (f > 0) {
            tr = (tr + (hazeR - tr) * f) | 0;
            tg = (tg + (hazeG - tg) * f) | 0;
            tb = (tb + (hazeB - tb) * f) | 0;
          }
        }
        const fr = (tr * FACE) | 0, fg = (tg * FACE) | 0, fb = (tb * FACE) | 0;

        const spanH = ceiling - yTop;
        const isFront = (er === extRows - 1);
        const showFace = !isFront && spanH > FACEMIN;       // only real cliffs get a dark face
        const lip = (showFace && spanH > CLIFF) ? EDGEW : 0;

        for (let y = yTop; y < ceiling; y++) {
          const band = y - yTop;
          let rr, gg, bb;
          if (band < lip) { rr = reR; gg = reG; bb = reB; }          // dark silhouette ink
          else if (!showFace || band < TOPBAND) { rr = tr; gg = tg; bb = tb; }
          else { rr = fr; gg = fg; bb = fb; }                        // cliff face
          const pi = (y * fullW + pc) * 4;
          px[pi] = rr; px[pi + 1] = gg; px[pi + 2] = bb; px[pi + 3] = 255;
        }
        ceiling = yTop;
        farR = tr; farG = tg; farB = tb; painted = true;
      }

      // Sky above the far-most ridge → fade the ridge colour up into haze. With the over-scan
      // this is now just a thin band above the highest distant peak.
      for (let y = 0; y < ceiling; y++) {
        let rr, gg, bb;
        if (painted) {
          const t = y / ceiling, tt = t * t, inv = 1 - tt;
          rr = (hazeR * inv + farR * tt) | 0;
          gg = (hazeG * inv + farG * tt) | 0;
          bb = (hazeB * inv + farB * tt) | 0;
        } else { rr = hazeR; gg = hazeG; bb = hazeB; }
        const pi = (y * fullW + pc) * 4;
        px[pi] = rr; px[pi + 1] = gg; px[pi + 2] = bb; px[pi + 3] = 255;
      }
    }

    buf.updatePixels();
    releasePixels(buf);
    return buf;
  }

  // Bake all four relief buffers on demand (first 3D switch, or after a regen).
  // A one-time hitch of a few hundred ms; the same cost class as the flat bake.
  _ensureReliefBuffers() {
    if (typeof Projection === 'undefined') return;
    // Re-bake if any bake-time 3D knob changed since the cached bake; else reuse the cache
    // so toggling stays instant.
    const cfg = (typeof CONFIG !== 'undefined') ? CONFIG : {};
    const overFar = cfg.view3DOverscan != null ? cfg.view3DOverscan : 0.45;
    const overNear = cfg.view3DOverscanNear != null ? cfg.view3DOverscanNear : 0.28;
    const hazeFade = cfg.view3DHazeFade != null ? cfg.view3DHazeFade : 0.72;
    // Re-bake on a knob change OR (world grid) when the camera has moved to a new ROW,
    // since the relief is baked per-row (one window's depth) to fill the frame.
    const knobChanged = this._reliefBakedK !== Projection.K || this._reliefBakedLift !== Projection.liftFrac ||
      this._reliefBakedOverFar !== overFar || this._reliefBakedOverNear !== overNear ||
      this._reliefBakedFade !== hazeFade;
    const rowChanged = this.hasWorldGrid && this._reliefBakedRow !== this.activeRow;
    if (this.reliefBuffers.summer && (knobChanged || rowChanged)) {
      // An N–S year move re-bakes the relief for the new row (it's baked one window's
      // depth at a time). During the pan, KEEP the old row's buffers as _reliefPrev so
      // render() can CROSSFADE old→new; a clean row transition, since a literal vertical
      // pan can't be geometrically clean in per-row plan-oblique relief. Any other re-bake
      // (a knob change, or a row set with no pan) just disposes as before.
      if (rowChanged && !knobChanged && this._pan) {
        this._disposeReliefPrev();               // drop any stale prev first
        this._reliefPrev = this.reliefBuffers;    // hand the old row's buffers off (don't dispose)
        this._reliefPrevRow = this._reliefBakedRow;
        this.reliefBuffers = { summer: null, autumn: null, winter: null, spring: null };
      } else {
        this._disposeReliefBuffers();
      }
    }
    if (this.reliefBuffers.summer) return;

    const t0 = (typeof performance !== 'undefined') ? performance.now() : 0;
    this._buildReliefSource();
    const seasons = ['summer', 'autumn', 'winter', 'spring'];
    for (const season of seasons) {
      this.reliefBuffers[season] = this._bakeReliefBuffer(season);
    }
    this._reliefSrc = null;   // the per-season buffers are baked; drop the ~large source arrays
    this._reliefBakedK = Projection.K;
    this._reliefBakedLift = Projection.liftFrac;
    this._reliefBakedFade = hazeFade;   // _reliefBakedOver{Far,Near} are set in _buildReliefSource
    if (CONFIG.debugMode) {
      const t1 = (typeof performance !== 'undefined') ? performance.now() : 0;
      console.log(`[3D] baked 4 relief terrain buffers in ${(t1 - t0).toFixed(0)}ms`);
    }
  }

  _disposeReliefBuffers() {
    for (const key in this.reliefBuffers) {
      freeGraphics(this.reliefBuffers[key]);   // free the GPU-backed canvas
      this.reliefBuffers[key] = null;
    }
  }

  // Free the previous-row relief buffers held for an N–S crossfade (see _ensureReliefBuffers).
  _disposeReliefPrev() {
    if (!this._reliefPrev) return;
    for (const key in this._reliefPrev) freeGraphics(this._reliefPrev[key]);
    this._reliefPrev = null;
    this._reliefPrevRow = null;
  }

  // Free every canvas this terrain holds; call when a new terrain replaces it (level load,
  // restart). p5 keeps each createGraphics canvas in the page until remove(), so a replaced
  // terrain otherwise leaked its four season buffers (~70 MB at the Free Play world size) on
  // every load; the kind of growth that gets a tab reloaded on an iPad.
  dispose() {
    for (const key in this.seasonBuffers) {
      freeGraphics(this.seasonBuffers[key]);
      this.seasonBuffers[key] = null;
    }
    this._disposeReliefBuffers();
    this._disposeReliefPrev();
  }

  regenerate() {
    this.seed = random(10000);
    this._colorCache.clear();
    this.generate();
  }
  
  /**
   * Render terrain; draw the pre-baked FULL-WORLD buffer offset by the camera scroll,
   * so the active area's window fills the play area. On a classic level the buffer is
   * one window and scroll is 0, so this is the old behaviour. On a world grid the year
   * pan animates the scroll across the continuous land. Season crossfade preserved.
   */
  render(g) {
    // Split-resolution pipeline: draw the ground into the target buffer `g`
    // (Game._terrainLayer, a screen-size offscreen) rather than the live canvas, so the
    // season blits stay at screen res while the main canvas is supersampled for sprites.
    // R = g || window, so an omitted target falls back to the global canvas.
    const R = g || (typeof window !== 'undefined' ? window : this);
    const _dc = R.drawingContext;

    const use3D = (typeof CONFIG !== 'undefined' && CONFIG.view3D &&
                   typeof Projection !== 'undefined' && Projection.relief);
    if (use3D) this._ensureReliefBuffers();

    const curKey = this.seasonManager ? this.seasonManager.currentKey : 'summer';
    const sx = this.scrollX || 0, sy = this.scrollY || 0;
    const isRelief = !!(use3D && this.reliefBuffers && this.reliefBuffers[curKey]);
    if (!isRelief) this._ensureSeasonBuffers();
    const set = isRelief ? this.reliefBuffers : this.seasonBuffers;
    if (!set) return;
    const cur = set[curKey] || set.summer;
    if (!cur) return;

    // A world grid bakes the continuous land, but only the window is visible; so blit
    // just the scrolled window sub-rect (source crop) rather than the whole buffer every
    // frame. Classic levels (scroll 0, buffer == window) draw whole, exactly as before.
    // The relief is baked PER-ROW (one window's depth → fills the frame), full width, so
    // an E–W pan is an X source-crop and the row's depth is fixed (Y not scrolled).
    const dt = this.detail;
    const blit = (img, alpha) => {
      // Opaque buffers, so a partial blit uses globalAlpha, not tint() (tint() forces a tinted-
      // canvas composite in p5). alpha arrives 0..255, so scale it.
      const _ga = _dc.globalAlpha;
      if (alpha != null) _dc.globalAlpha = alpha / 255;
      if (this.hasWorldGrid) {
        if (isRelief) {
          // Per-row relief fills the frame (one window's depth), full width → an E–W
          // pan is just an X source-crop; the row's depth is fixed (Y not scrolled).
          const pxPerWorld = img.width / this.worldW;   // relief buffer is renderCols wide
          R.image(img, 0, this._reliefDrawY || 0,
                this.viewW, this._reliefWorldH || this.worldH,
                sx * pxPerWorld, 0, this.viewW * pxPerWorld, img.height);
        } else {
          R.image(img, 0, 0, this.viewW, this.viewH,
                sx * dt, sy * dt, this.viewW * dt, this.viewH * dt);
        }
      } else {
        const h = isRelief ? (this._reliefWorldH || this.mapHeight) : this.mapHeight;
        const oy = isRelief ? (this._reliefDrawY || 0) : 0;
        R.image(img, 0, oy, this.worldW, h);
      }
      if (alpha != null) _dc.globalAlpha = _ga;
    };

    // N–S year move (3D): crossfade the old row's relief into the new one across the pan.
    // _reliefPrev is held only for a row-change pan; dropped when the pan settles.
    if (this._reliefPrev && !this._pan) this._disposeReliefPrev();
    if (isRelief && this._reliefPrev && this._pan) {
      const cf = this._smoothstep(0, 1, this._pan.t);       // 0 → old row, 1 → new row
      const prevCur = this._reliefPrev[curKey] || this._reliefPrev.summer;
      if (prevCur) blit(prevCur, (1 - cf) * 255);
      blit(cur, cf * 255);
      return;   // skip the season blend during the row transition (season is steady here)
    }

    const tp = this.seasonManager ? this.seasonManager.transitionProgress : 0;
    blit(cur, null);
    // The land before this one, going as this one comes (YEAR_VIEW).
    const was = !isRelief && this._morph && this._morph.flat;
    if (was && this._morph.m < 1) {
      const _ga = _dc.globalAlpha;
      _dc.globalAlpha = 1 - this._morph.m;
      R.image(was.img, -sx, -sy, was.w, was.h);
      // (The new land is the larger: past the old one's edges, its last cells carry on.)
      const gx = this.worldW - was.w, gy = this.worldH - was.h, iw = was.img.width, ih = was.img.height;
      if (gx > 0) R.image(was.img, was.w - sx, -sy, gx, was.h, iw - 1, 0, 1, ih);
      if (gy > 0) R.image(was.img, -sx, was.h - sy, was.w, gy, 0, ih - 1, iw, 1);
      if (gx > 0 && gy > 0) R.image(was.img, was.w - sx, was.h - sy, gx, gy, iw - 1, ih - 1, 1, 1);
      _dc.globalAlpha = _ga;
    }
    if (tp >= 0.01) {
      const nxt = set[this.seasonManager.nextKey];
      if (nxt) blit(nxt, tp * 255);
    }
  }

  // ============================================
  // WORLD-GRID CAMERA PAN (year boundary)
  // ============================================

  _quadIndexForCycle(cycle) {
    const n = this._quadOrder.length;
    return ((cycle % n) + n) % n;
  }

  // The [col,row] area this cycle's year should occupy (circular tour).
  quadrantForCycle(cycle) {
    return this._quadOrder[this._quadIndexForCycle(cycle)];
  }

  // Whether a year pan is currently animating.
  isPanning() { return !!this._pan; }

  // Pan the camera to a new area of the SAME continuous world (no regeneration; the
  // land is generated once). Sets the active area immediately (so terrain lookups for
  // the freshly-spawned cast read the new ground) and animates the camera there.
  panToArea(col, row, opts = {}) {
    if (!this.hasWorldGrid) return;
    this.activeCol = col;
    this.activeRow = row;
    this._updateActiveOrigin();
    if (opts.animate === false) {
      this.scrollX = this._activeOriginX;
      this.scrollY = this._activeOriginY;
      this._pan = null;
      return;
    }
    this._pan = {
      fromX: this.scrollX, fromY: this.scrollY,
      toX: this._activeOriginX, toY: this._activeOriginY, t: 0
    };
  }

  // Advance the camera pan; call once per frame with dt (frames). Returns true while
  // panning, false the frame it finishes. `durFrames` is the pan length (~1.5s @ 60).
  updatePan(dt, durFrames = 90) {
    const p = this._pan;
    if (!p) return false;
    p.t += (dt || 1) / durFrames;
    const e = p.t >= 1 ? 1 : this._smoothstep(0, 1, p.t);   // ease in/out
    this.scrollX = this._lerp(p.fromX, p.toX, e);
    this.scrollY = this._lerp(p.fromY, p.toY, e);
    if (p.t >= 1) {
      this.scrollX = p.toX; this.scrollY = p.toY; this._pan = null;
      this._disposeReliefPrev();   // pan done; drop the crossfade's old-row buffers
      return false;
    }
    return true;
  }

  // Deepen the glacial share. Regenerates the same land (seed kept) at the new advance +
  // re-bakes; heavy, so used sparingly (e.g. once per grid loop).
  setGlacialAdvance(adv) {
    if (Math.abs((this.glacialAdvance || 0) - adv) < 1e-4) return;
    this.glacialAdvance = adv;
    this.generate();   // disposes + re-bakes flat; relief re-baked lazily
  }

  // ============================================
  // MINIMAP SUPPORT
  // ============================================
  
  getTerrainBuffer() {
    this._ensureSeasonBuffers();
    if (!this.seasonManager) return this.seasonBuffers.summer;
    return this.seasonBuffers[this.seasonManager.currentKey];
  }
  
  getDimensions() {
    return {
      width: this.mapWidth,
      height: this.mapHeight,
      worldWidth: this.worldWidth,
      worldHeight: this.worldHeight
    };
  }
}