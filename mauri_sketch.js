// p5's Friendly Error System checks the arguments of every p5 call (fill, translate, tint,
// text, random, lerp, …): thousands of checks a frame, and ~4× slower world-gen colouring.
// Off for play; add ?fes=1 to the URL to get p5's friendly errors back while debugging. Set
// here, before p5 starts on window load, so the globals are also bound as plain functions.
if (typeof p5 !== 'undefined') {
  p5.disableFriendlyErrors = !(typeof location !== 'undefined' && /[?&]fes=1(&|$)/.test(location.search));
}

// ---- Browser-drawn text for loadFont() fonts -----------------------------------------------
// p5 draws text in a font from loadFont() as vector outlines: opentype.js rebuilds each glyph's
// path and the canvas fills it, on every text() call. FreckleFace (the HUD numbers, season name,
// timer, titles) was the single most expensive thing in the HUD that way: ~25 ms of GPU-process
// time for 8 strings on an Iris Xe, against ~1 ms for the same strings as browser text.
// loadFont() also registers the file as a CSS @font-face named after it, so once the browser has
// that face loaded, the text is filled with fillText instead: the same glyphs, at the baseline
// and x p5's own alignment maths gives the path, drawn from the browser's glyph cache. Until the
// face is ready (and for clip shapes) p5's outline drawing is used, so nothing ever falls back to
// a stand-in font.
const _P5_FONT_RENDER_PATH = (typeof p5 !== 'undefined' && p5.Font) ? p5.Font.prototype._renderPath : null;

function useBrowserTextForFont(font, family) {
  if (!font || !_P5_FONT_RENDER_PATH || typeof document === 'undefined' || !document.fonts) return;
  p5.Font.prototype._renderPath = _browserFontRenderPath;
  document.fonts.load(`16px "${family}"`)
    .then(faces => { if (faces && faces.length) font._cssFamily = family; })
    .catch(() => {});
}

function _browserFontRenderPath(line, x, y, options) {
  const family = this._cssFamily;
  const R = (options && options.renderer) || (this.parent && this.parent._renderer);
  if (!family || typeof line !== 'string' || !R || !R.drawingContext || R._clipping) {
    return _P5_FONT_RENDER_PATH.call(this, line, x, y, options);
  }
  // p5 wraps this call in push()/pop(), so the font/align settings below don't leak.
  const ctx = R.drawingContext;
  const pos = this._handleAlignment(R, line, x, y);
  ctx.font = `${R._textSize}px "${family}"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  if (R._doStroke && R._strokeSet) ctx.strokeText(line, pos.x, pos.y);
  if (R._doFill) {
    if (!R._fillSet) R._setFill(p5.prototype._DEFAULT_TEXT_FILL || '#000000');
    ctx.fillText(line, pos.x, pos.y);
  }
  return this;
}

let tutorialMantisSprite = null;
// The loading screen's vine (sprites/Vine/): 25 frames of a branch growing left to right, then
// fading, played on a loop above the progress bar (Game.renderLoading).
let loadingVineFrames = [];
const LOADING_VINE = { frames: 25, fps: 12 };
let splashScreenMoa = null;
// The upper South Island, behind the journey's tiles (level select). A vector traced from
// sprites/journey_map.png by tools/trace_map.js; Game._journeyMapRaster draws it at the size
// it is shown at, so it stays crisp at any screen size.
let journeyMapSvg = null;

let plantSprites = {};
let portraitPlantSprites = {};
// Delta time management
let lastFrameTime = 0;
let deltaTime = 16.667;
let deltaMultiplier = 1.0;
const TARGET_FRAME_TIME = 16.667;

// FPS tracking
let fpsHistory = [];
const FPS_HISTORY_SIZE = 30;
let currentFPS = 60;

// ---- Frame-cost tracking (perf HUD) ----------------------------------------
// CPU Update/Render timings miss the GPU cost; deltaTime (rAF wall clock) is the
// true frame time. EMA the real frame time, the two CPU spans, and a decaying
// worst frame that surfaces hitches.
let perfFrameMs = 16.667;   // EMA of the real (unclamped) frame time
let perfUpdateMs = 0;       // EMA of game.update() CPU time
let perfRenderMs = 0;       // EMA of game.render() CPU submit time
let perfWorstMs = 16.667;   // slowly-relaxing worst frame (hitch detector)
const PERF_EMA = 0.1;       // smoothing for the averages
const PERF_WORST_DECAY = 0.98;

// ---- Dynamic resolution (terrain-targeted) ---------------------------------
// Scales only the GPU terrain buffer (sprites/HUD keep their supersample): drop it
// when frame time is bad, raise it with headroom. Hysteresis + cooldown stop
// oscillation. Off unless CONFIG.dynamicResolution is set.
let dynResCooldownUntil = 0;    // millis() before which we won't change again
const DYNRES_UP_MS = 13.5;      // frame faster than this (~74fps) → raise terrain res
const DYNRES_DOWN_MS = 20.0;    // frame slower than this (~50fps) → drop terrain res
const DYNRES_COOLDOWN = 1200;   // ms between changes
const DYNRES_TERRAIN_MIN = 0.5; // floor for the terrain buffer scale (soft, hazed distance)
const DYNRES_TERRAIN_MAX = 1.0; // ceiling; terrain gains nothing above native 1080
const PERF_TERRAIN_MAX = 0.75;  // ceiling in performance mode (see setPerfMode)

// Terrain buffer ceiling for the current mode.
function dynResTerrainMax() {
  return (typeof CONFIG !== 'undefined' && CONFIG.perfMode) ? PERF_TERRAIN_MAX : DYNRES_TERRAIN_MAX;
}

// ============================================
// PERFORMANCE MODE (Graphics: Low; see setGraphics below)
// A lighter render for integrated graphics and tablets. Gameplay is untouched; it trades:
//   • the GPU terrain mesh, built at the gameplay grid's resolution (¼ of the triangles at the
//     default 2× terrain detail), colours averaged down so the contour lines hold up
//   • one caustic step in the water shader instead of two
//   • the terrain drawn into a ¾-resolution buffer and scaled up (dynamic resolution still
//     drops it further under load)
//   • no sprite shadows under plants, 8-stamp highlight outlines instead of 16, and no soft
//     glow on placed items' range rings (a canvas blur, costly on tablets)
// Graphics (setGraphics) puts it in force and saves it; ?perf=1 / ?perf=0 overrides it. With no
// saved choice, touch-first devices (tablets, phones) start with it on.
// ============================================
const PERF_PREF_KEY = 'mauri_perfMode';

function resolvePerfModePreference() {
  try {
    const q = (typeof window !== 'undefined' && window.location)
      ? new URLSearchParams(window.location.search).get('perf') : null;
    if (q === '1' || q === 'on') return true;
    if (q === '0' || q === 'off') return false;
  } catch (_) {}
  try {
    const saved = localStorage.getItem(PERF_PREF_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch (_) {}
  try {
    return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  } catch (_) {
    return false;
  }
}

// Apply performance mode (and save the choice when `persist`). The terrain mesh change lands
// on the next GLTerrain.build(): the next level load, since the toggle lives on level select.
function setPerfMode(on, persist = true) {
  on = !!on;
  CONFIG.perfMode = on;
  if (persist) { try { localStorage.setItem(PERF_PREF_KEY, on ? '1' : '0'); } catch (_) {} }
  if (typeof GLTerrain !== 'undefined' && GLTerrain.setQuality) {
    GLTerrain.setQuality({ decimate: on, waterSteps: on ? 1 : 2 });
  }
  // Restart the terrain buffer at the new ceiling; dynamic resolution lowers it under load.
  CONFIG.terrainMaxSS = dynResTerrainMax();
  return on;
}

// ============================================
// GRAPHICS: Low, Medium or High (Settings, or the pause card's Graphics Settings). Each is a preset
// over performance mode (setPerfMode) and the 3D land's look (GLStyle, mauri_glstyles.js):
//   Low     performance mode, with the Classic look
//   Medium  the Classic look
//   High    the adaptive atmosphere: Seasons, or Tuhi (ink on paper) in its place (Settings'
//           Style row, or G in play)
// High needs WebGL2; without it the choice stays at Medium. Saved per browser (mauri_graphics;
// High's look as mauri_terrainStyle). ?gfx=low|medium|high picks one for a visit; ?perf= and
// ?style= still work as before for testing. With no saved choice, the settings from before
// Graphics decide (performance mode, the look), else Low on touch devices and Medium elsewhere.
// ============================================
const GRAPHICS_PREF_KEY = 'mauri_graphics';
const GRAPHICS_LEVELS = [
  { id: 'low', name: 'Low', blurb: 'Lighter terrain and effects, for tablets and older machines' },
  { id: 'medium', name: 'Medium', blurb: 'The classic topographic look' },
  { id: 'high', name: 'High', blurb: 'Light, air and weather that turn with the seasons' }
];
const HIGH_STYLES = ['seasons', 'topo'];

function graphicsHighOK() { return typeof GLStyle !== 'undefined' && GLStyle.available(); }

// The look a URL asked for (?style=), which no preset overrides.
function graphicsUrlLook() {
  try { return new URLSearchParams(window.location.search).get('style'); } catch (_) { return null; }
}

// High's look: the last one chosen (Seasons or Tuhi), Seasons at first.
function graphicsHighStyle() {
  let id = null;
  try { id = localStorage.getItem('mauri_terrainStyle'); } catch (_) {}
  return HIGH_STYLES.includes(id) ? id : 'seasons';
}

function resolveGraphicsPreference() {
  const ok = (v) => GRAPHICS_LEVELS.some(l => l.id === v);
  try {
    const q = new URLSearchParams(window.location.search);
    if (ok(q.get('gfx'))) return q.get('gfx');
    if (q.get('perf') === '1' || q.get('perf') === 'on') return 'low';
  } catch (_) {}
  try { const saved = localStorage.getItem(GRAPHICS_PREF_KEY); if (ok(saved)) return saved; } catch (_) {}
  if (resolvePerfModePreference()) return 'low';
  let look = null;
  try { look = localStorage.getItem('mauri_terrainStyle'); } catch (_) {}
  return HIGH_STYLES.includes(look) ? 'high' : 'medium';
}

// Put a graphics level in force (and save it when `persist`). Returns the level now in force.
function setGraphics(level, persist = true) {
  if (!GRAPHICS_LEVELS.some(l => l.id === level)) level = 'medium';
  if (level === 'high' && !graphicsHighOK()) level = 'medium';
  CONFIG.graphics = level;
  if (persist) { try { localStorage.setItem(GRAPHICS_PREF_KEY, level); } catch (_) {} }
  setPerfMode(level === 'low', persist);
  if (typeof GLStyle !== 'undefined' && !graphicsUrlLook()) {
    // (Classic is set unsaved, so High's own look stays remembered.)
    if (level === 'high') GLStyle.set(graphicsHighStyle(), true);
    else GLStyle.set('classic', false);
  }
  return level;
}

// "Random seed on restart" (the level splash's switch, under Start Level; saved). On (the
// default), Restart deals a new seed. Off, Restart plays the run's seed again, and the pause and
// end cards add "Restart with new seed" under it. Leaving to the menu always drops the seed.
const RESTART_SEED_PREF_KEY = 'mauri_randomSeedOnRestart';

function resolveRestartSeedPreference() {
  try { return localStorage.getItem(RESTART_SEED_PREF_KEY) !== '0'; } catch (_) { return true; }
}

function setRandomSeedOnRestart(on, persist = true) {
  CONFIG.randomSeedOnRestart = !!on;
  if (persist) { try { localStorage.setItem(RESTART_SEED_PREF_KEY, on ? '1' : '0'); } catch (_) {} }
  return CONFIG.randomSeedOnRestart;
}

// The start zoom: how close the land is at the start of a run, on a level whose land widens each
// loop (worldGrid.zoomByLoop: the endless ones). A notched slider on the level's start screen
// (saved). Every loop's zoom is scaled by it, so the land still widens as before. The same seed at
// another zoom is another land and another game, so the zoom goes with the seed wherever a run is
// kept or shared: high scores and their replays, Restart, the end card's seed, "Play a seed..." and
// ?seed=. A seed's code is the bare number at the zoom the levels were built at (DEFAULT), else the
// number and its notch, counted from the wide end: "4821-z6".
const START_ZOOM = {
  KEY: 'mauri_startZoom',
  NOTCHES: [1.4, 1.5, 1.6, 1.75, 1.9, 2.1, 2.3],   // wide to close (the opening view zoom)
  DEFAULT: 4,                                        // 1.9: as the levels were built and balanced
  _i: null,
  applies(level) { const zl = level && level.worldGrid && level.worldGrid.zoomByLoop; return !!(zl && zl.length); },
  ok(i) { return Number.isInteger(i) && i >= 0 && i < this.NOTCHES.length; },
  index() {
    if (this._i == null) {
      let v = null;
      try { const s = localStorage.getItem(this.KEY); if (s != null && s !== '') v = Number(s); } catch (_) {}
      this._i = this.ok(v) ? v : this.DEFAULT;
    }
    return this._i;
  },
  choose(i) {
    if (!this.ok(i)) return;
    this._i = i;
    try { localStorage.setItem(this.KEY, String(i)); } catch (_) {}
  },
  // The zoom of a level's loop at notch i: its own, scaled so the first loop opens at NOTCHES[i].
  zoom(level, loop, i) {
    const zl = level.worldGrid.zoomByLoop, z = zl[Math.min(Math.max(0, loop), zl.length - 1)];
    return (i == null || !this.ok(i) || i === this.DEFAULT) ? z : z * this.NOTCHES[i] / this.NOTCHES[this.DEFAULT];
  },
  code(seed, i) { return (i == null || i === this.DEFAULT) ? String(seed) : seed + '-z' + (i + 1); },
  // "4821", "4821-z6", "4821 z6": { seed, zoom } (zoom the notch, DEFAULT when the code names
  // none), or null.
  parse(s) {
    const m = /^\s*(\d+)\s*(?:[-\s,]*z\s*(\d+))?\s*$/i.exec(String(s == null ? '' : s));
    if (!m) return null;
    const z = m[2] != null ? Number(m[2]) - 1 : this.DEFAULT;
    return { seed: Number(m[1]), zoom: this.ok(z) ? z : this.DEFAULT };
  }
};

function preload(){
  OpenDyslexic = loadFont('typefaces/OpenDyslexic.ttf');
  GroceryRounded = loadFont('typefaces/GroceryRounded.ttf');
  FreckleFace = loadFont('typefaces/FreckleFace-Regular.ttf');
  const spritePlants = ['Tussock', 'Flax', 'Fern', 'Rimu', 'Beech', 'Patotara', 'Speargrass', 'Coprosma', 'Dracophyllum'];
  const states = ['Mature', 'Thriving', 'Wilting', 'Dormant'];

  for (const plant of spritePlants) {
    const key = plant.toLowerCase();
    plantSprites[key] = {};
    for (const state of states) {
      plantSprites[key][state.toLowerCase()] = loadImage(`sprites/${plant}_${state}.png`);
    }
  }
  // Wharariki (mountain flax) has no art of its own yet: it draws with the flax sprites.
  plantSprites.wharariki = plantSprites.flax;

  // Lancewood: one juvenile sprite for every state, and the adult tree a planted stand grows
  // into after its first year (Plant.mature), out of a moa's reach.
  const lancewoodJuvenile = loadImage('sprites/Lancewood.png');
  const lancewoodMature = loadImage('sprites/Lancewood_Mature.png');
  plantSprites.lancewood = {};
  plantSprites.lancewood_mature = {};
  for (const state of states) {
    plantSprites.lancewood[state.toLowerCase()] = lancewoodJuvenile;
    plantSprites.lancewood_mature[state.toLowerCase()] = lancewoodMature;
  }

  // Portrait plant variants: alternate sprites in sprites/<Plant>/<plant>1.png, 2.png, ...,
  // anchored at bottom-centre and rendered by a dedicated path (see mauri_plant.js). Each plant
  // lists how many it has; a plant picks one of them at random (Plant.portraitVariant).
  const portraitPlants = { Rimu: 2, Beech: 3, Dracophyllum: 2, Matagouri: 2 };
  for (const plant in portraitPlants) {
    const key = plant.toLowerCase();
    portraitPlantSprites[key] = [];
    for (let i = 1; i <= portraitPlants[plant]; i++) {
      portraitPlantSprites[key].push(loadImage(`sprites/${plant}/${key}${i}.png`));
    }
  }

  splashScreenMoa = loadImage('sprites/moa_idle.png')
  journeyMapSvg = new Image();   // (not loadImage: that would fix it at the SVG's own pixel size)
  journeyMapSvg.src = 'sprites/journey_map.svg';
  tutorialMantisSprite = loadImage('sprites/mantis_talk.png');
  for (let i = 0; i < LOADING_VINE.frames; i++) {
    loadingVineFrames.push(loadImage(`sprites/Vine/vine_${String(i).padStart(2, '0')}.png`, () => {},
      () => console.warn(`Could not load vine_${i}.png`)));
  }

  loadPlaceableSprites();
  loadEntitySprites();
  preloadAudio();
}

// ============================================
// CONFIGURATION
// ============================================
const CONFIG = {
  // ===== ENGINE CONSTANTS (never change between levels) =====
  version: 'alpha 3.0 [ENDLESS SIMULATION]',

  // The SHORT edge of the canvas is always 1080 (referenceHeight is kept as the name for
  // backwards compatibility). In landscape the short edge is the height; in portrait it is the
  // width. The long edge is derived from the window aspect ratio. See recalculateLayout.
  referenceHeight: 1080,

  // Canvas dimensions (set by recalculateLayout, defaults to 16:9)
  canvasWidth: 1920,
  canvasHeight: 1080,

  // True when the window is taller than wide (aspect < 1). Set by recalculateLayout.
  portrait: false,

  // Game area (set by recalculateLayout)
  gameAreaX: 0,
  gameAreaY: 180,
  gameAreaWidth: 1360,
  gameAreaHeight: 760,

  // Panel heights (fixed)
  topBarHeight: 180,
  bottomBarHeight: 140,

  // Sidebar (set by recalculateLayout)
  rightSidebarWidth: 560,
  rightSidebarX: 1360,

  // Sidebar sizing constraints
  minSidebarWidth: 400,
  maxSidebarWidth: 600,
  sidebarWidthRatio: 0.2917,   // ≈560/1920, the 16:9 baseline proportion

  // Supported aspect ratio range. Below 1.0 the layout is portrait (short edge = width);
  // 9:16 (0.5625) is the narrowest supported phone-portrait shape.
  minAspectRatio: 9 / 16,      // 0.5625 (e.g. 1080×1920 portrait)
  maxAspectRatio: 21 / 9,      // 2.333  (e.g. 2520×1080)

  // Convenience getters (used throughout simulation code)
  get width() { return this.gameAreaWidth; },
  get height() { return this.gameAreaHeight; },

  pixelScale: 1,
  terrainDetail: 2,  // render-only: 1 = single-res terrain buffers (fast gen), 2 = double-res
                     // bake (crisper terrain, ~2-3x slower gen), 4 = quad-res (the slider's
                     // top end; heavy). 2x is the default.

  // WebGL renderer preference: the GPU path (entity batch + GPU terrain/water). false =
  // Classic 2D. Set by setRenderGL (menu toggle, persisted) or a ?render override.
  useGL: false,

  // Frame supersample factor (backing = spriteSupersample × logical 1080). 1 = native 1080p;
  // the mipmapped atlas keeps sprites crisp at 1×. Raise to 2 for extra sharpness on a strong
  // GPU. ?sprites=1|2|3 overrides at startup.
  spriteSupersample: 1,

  // Dynamic resolution: when the frame is GPU fill-bound, shrink the terrain buffer
  // (terrainMaxSS); sprites/HUD keep their supersample. Raise it back with headroom.
  // Set false to pin the terrain buffer at terrainMaxSS.
  dynamicResolution: true,

  // Performance mode: a lighter render for integrated GPUs and tablets (see setPerfMode).
  // Set at startup from the saved choice (resolvePerfModePreference); toggled on level select.
  perfMode: false,

  // Random seed on restart (see setRandomSeedOnRestart): set at startup from the saved choice.
  randomSeedOnRestart: true,

  // Terrain-resolution scale. The GPU height-field renders into an offscreen buffer at this
  // fraction of 1080 and blits up; 1 (native) is the default, floated down toward 0.5 under
  // load. Raise to 2 to supersample the ground too. See GLTerrain.
  terrainMaxSS: 1,
  zoom: 2.5,
  debugMode: false,

  // ===== VIEW TRANSFORM =====
  // The transform the world renders through. Normal mode mirrors gameAreaX/Y + zoom;
  // fullscreen scales the map to fill the canvas. Written by Game._updateViewTransform();
  // read, never set, elsewhere.
  fullscreen: true,   // default view: maximised play area with the overlay HUD (toggle with F)
  viewX: 0,
  viewY: 180,
  viewZoom: 2.5,

  // ===== FIXED 3D VIEW (plan-oblique) =====
  // Toggled with V. When on, the terrain is re-drawn from a relief bake and the cast is
  // billboarded onto it. view3DK + view3DLiftFrac are the angle the game starts with: the player
  // can lean the view over more or less, and stretch the hills, from Settings or in play (A, and
  // [ ]; VIEW_ANGLE in mauri_landview.js, Projection.fromView). Keep their sum ≈ 1.0.
  view3D: true,          // default view: fixed 3D (plan-oblique). Toggle to top-down with V.
  view3DK: 0.72,         // pitch squash (1 = top-down, lower = more tilt). Keep K + liftFrac ≈ 1.0
  view3DLiftFrac: 0.28,  // range height at elevation 1.0, as a fraction of map height
  view3DHaze: [206, 220, 230],   // atmospheric haze behind the far ridge
  view3DEdge: [38, 46, 42],      // dark ink lip on prominent relief silhouettes
  // World pad: the island domain extends this far beyond the play area on each side, so the
  // play area is a window into a larger island that 3D reveals. Applied at gen. 0 = whole-island.
  view3DWorldPad: 0.5,
  // Over-scan of the old CPU relief bake: how much of that larger island it draws beyond the play
  // window. FAR fills the distance past the top; NEAR continues under the HUD bar. Keep ≤
  // view3DWorldPad. (The GPU terrain draws as far as any view angle can see: Projection.OVERSCAN.)
  view3DOverscan: 0.45,       // far (up-map) over-scan
  view3DOverscanNear: 0.28,   // near (down-map) over-scan; hides the near cut under the HUD
  // Aerial perspective: 0 = off (the over-scan renders as plain terrain). Raise toward ~0.5
  // to mute a busy far distance into haze.
  view3DHazeFade: 0,

  col_UI: [40, 70, 30, 180],
  col_panelBg: [25, 35, 30, 240],
  col_panelBorder: [60, 90, 70],
  col_panelHeader: [45, 75, 55],

  showContours: true,
  contourInterval: 0.045,
  contourStrength: 0.45,
  showLabels: false,
  showDebug: false,
  showHungerBars: true,

  // ===== LEVEL-VARIABLE PARAMS (written by loadLevel) =====
  noiseScale: 0.005,
  octaves: 3,
  persistence: 0.3,
  lacunarity: 3.0,
  ridgeInfluence: 1.3,
  elevationPower: 1.5,
  islandFalloff: 0.6,
  plantDensity: 0.006,

  initialMoaCount: 7,
  maxMoaPopulation: 60,
  eagleCount: 2,
  startingSpecies: 'upland_moa',

  startingMauri: 60,
  eggIncubationTime: 500,
  securityTimeToLay: 800,
  securityTimeVariation: 200,
  layingHungerThreshold: 28,
  seasonDuration: 2100,
  eagleSpawnMilestones: [12, 18, 25, 35, 45, 55],
  targetPopulation: 30,
  survivalTimeGoal: 3600,

  // ===== RESPONSIVE LAYOUT =====
  /**
   * Canvas dimensions for a given window size, using the fixed short-edge model:
   * the short edge is always referenceHeight (1080); the long edge follows the window's
   * aspect ratio, clamped to [minAspectRatio, maxAspectRatio]. Landscape (aspect >= 1) keeps
   * height = 1080 and grows width; portrait (aspect < 1) keeps width = 1080 and grows height.
   * Pure — used by both recalculateLayout and the draw() first-frame resize guard so the two
   * never disagree. Returns { width, height, portrait }.
   */
  expectedCanvas(windowW, windowH) {
    const s = this.referenceHeight;
    let aspect = windowW / windowH;
    // A frame that isn't laid out yet (e.g. an itch.io embed created hidden) reports 0×0, and
    // 0/0 = NaN would size the canvas NaN, throw in the first draw and stop p5's loop for good.
    if (!(aspect > 0 && isFinite(aspect))) aspect = 16 / 9;
    aspect = Math.max(this.minAspectRatio, Math.min(this.maxAspectRatio, aspect));
    const portrait = aspect < 1;
    return portrait
      ? { width: s, height: Math.round(s / aspect), portrait: true }
      : { width: Math.round(s * aspect), height: s, portrait: false };
  },

  /**
   * Recomputes all layout dimensions from the current window size.
   * The short edge is always referenceHeight (1080); the long edge follows the clamped
   * window aspect ratio (see expectedCanvas). Sidebar width is proportional to canvas width,
   * clamped to min/max. Game area fills the remaining horizontal space.
   *
   * Call once in setup() and again whenever the window dimensions change
   * (though during gameplay the canvas dimensions are locked and CSS-scaled).
   */
  recalculateLayout(windowW, windowH) {
    const dims = this.expectedCanvas(windowW, windowH);
    const w = dims.width;
    const h = dims.height;

    this.canvasWidth = w;
    this.canvasHeight = h;
    this.portrait = dims.portrait;

    // Sidebar width: proportional to canvas width, clamped
    let sidebarW = Math.round(w * this.sidebarWidthRatio);
    sidebarW = Math.max(this.minSidebarWidth, Math.min(this.maxSidebarWidth, sidebarW));

    this.rightSidebarWidth = sidebarW;
    this.rightSidebarX = w - sidebarW;

    // Game area fills remaining space
    this.gameAreaX = 0;
    this.gameAreaY = this.topBarHeight;
    this.gameAreaWidth = w - sidebarW;
    this.gameAreaHeight = h - this.topBarHeight - this.bottomBarHeight;
  }
};

// ============================================
// LEVEL MECHANICS (optional, per-level, opt-in)
// Read by mauri_moa.js / mauri_simulation.js. Empty = disabled,
// so levels that don't set `mechanics` behave exactly as before.
// ============================================
let LEVEL_MECHANICS = {};
let FOREST_BIOMES = new Set();

// ============================================
// GLOBAL TEXT SCALE
// One knob for all small screen-space UI text. Call sites with base sizes ≤ 13
// use smallTextSize(base) instead of textSize(base); SMALL_TEXT_BUMP nudges them
// together. World-space text (inside the zoomed view) keeps plain textSize.
// ============================================
let SMALL_TEXT_BUMP = 2;
function smallTextSize(base) { textSize(base + SMALL_TEXT_BUMP); }

// Player-toggled species highlights: speciesKeys whose moa pulse a halo in
// their species highlightColor. Toggled from the population panel (full UI)
// and the focus-species buttons (fullscreen). Cleared on level load.
let SPECIES_HIGHLIGHT = new Set();

// Applies level parameters onto CONFIG
function applyLevelToConfig(levelDef) {
  // Opt-in gameplay mechanics (habitat stress, forest competition, ...)
  LEVEL_MECHANICS = levelDef.mechanics || {};
  FOREST_BIOMES = new Set(LEVEL_MECHANICS.forestBiomes || []);
  // Restore the base eagle target ratio and hard cap (the yearly ramp in
  // Game._applyFreeplayYearPressure mutates these live) so a restart doesn't inherit last
  // run's ramped predator pressure.
  if (LEVEL_MECHANICS._eagleTargetRatioBase != null) {
    LEVEL_MECHANICS.eagleTargetRatio = LEVEL_MECHANICS._eagleTargetRatioBase;
  }
  if (LEVEL_MECHANICS._eagleMaxPopulationBase != null) {
    LEVEL_MECHANICS.eagleMaxPopulation = LEVEL_MECHANICS._eagleMaxPopulationBase;
  }

  // View & calendar (per-level, with engine defaults for levels that omit them). An endless
  // world grid can widen its view each 4-year loop (worldGrid.zoomByLoop, see
  // Game._zoomForLoop); the run opens at the first loop's zoom.
  const _zoomByLoop = levelDef.worldGrid && levelDef.worldGrid.zoomByLoop;
  CONFIG.zoom = (_zoomByLoop && _zoomByLoop.length) ? _zoomByLoop[0]
              : (levelDef.zoom != null) ? levelDef.zoom : 2.5;
  const _seasonOrder = ['summer', 'autumn', 'winter', 'spring'];
  CONFIG.startSeasonIndex = levelDef.startSeason ? Math.max(0, _seasonOrder.indexOf(levelDef.startSeason)) : 0;

  const t = levelDef.terrain;
  CONFIG.noiseScale = t.noiseScale;
  CONFIG.octaves = t.octaves;
  CONFIG.persistence = t.persistence;
  CONFIG.lacunarity = t.lacunarity;
  CONFIG.ridgeInfluence = t.ridgeInfluence;
  CONFIG.elevationPower = t.elevationPower;
  CONFIG.islandFalloff = t.islandFalloff;

  // Optional terrain features
  CONFIG.useLakes = levelDef.terrain.useLakes || false;
  CONFIG.lakeThreshold = levelDef.terrain.lakeThreshold || 0.12;
  CONFIG.lakeNoiseScale = levelDef.terrain.lakeNoiseScale || 0.008;
  
  if (levelDef.terrain.seasonSnowLines) {
    CONFIG.seasonSnowLines = levelDef.terrain.seasonSnowLines;
  } else {
    delete CONFIG.seasonSnowLines; // Use TerrainGenerator defaults
  }

  CONFIG.plantDensity = t.plantDensity;
  // Optional per-level elevation fit of the play window (TerrainGenerator._fitElevationWindow).
  CONFIG.elevationWindow = t.elevationWindow || null;
  // A land made in the Engine editor (levels/editor/*.js); null on every other level.
  CONFIG.engineLand = t.engineLand || null;

  // Endless "years" world grid (a 2×2 grid of terrain areas the world scrolls
  // through, one per year). Null on classic levels → the terrain behaves exactly
  // as a single window. See TerrainGenerator + Game._scrollWorldGrid.
  // A journey tile is an area of the journey's one land: its grid is the few areas of that land
  // it and its ways on need (CAMPAIGN.worldGridFor), so the next tile's ground is already there
  // to pan to (Game._journeyOnward).
  CONFIG.worldGrid = levelDef.worldGrid ||
    ((levelDef.journey && typeof CAMPAIGN !== 'undefined') ? CAMPAIGN.worldGridFor(levelDef) : null);

  const e = levelDef.economy;
  CONFIG.startingMauri = e.startingMauri;
  CONFIG.seasonDuration = e.seasonDuration;
  CONFIG.eggIncubationTime = e.eggIncubationTime;
  CONFIG.securityTimeToLay = e.securityTimeToLay;
  CONFIG.securityTimeVariation = e.securityTimeVariation;
  CONFIG.layingHungerThreshold = e.layingHungerThreshold;
  CONFIG.eagleSpawnMilestones = [...e.eagleSpawnMilestones];
  CONFIG.maxMoaPopulation = e.maxPopulation;
  
  const c = levelDef.initialEntityCounts;
  CONFIG.initialMoaCount = c.moa;
  CONFIG.eagleCount = c.eagle;
  CONFIG.startingSpecies = levelDef.startingSpecies;
}

// ============================================
// COLOR UTILITIES 
// ============================================
function fillColor(colorArray, alphaOverride = null) {
  if (!colorArray) { fill(128); return; }
  const a = alphaOverride ?? colorArray[3];
  a !== undefined
    ? fill(colorArray[0], colorArray[1], colorArray[2], a)
    : fill(colorArray[0], colorArray[1], colorArray[2]);
}

function strokeColor(colorArray) {
  if (!colorArray) { stroke(128); return; }
  colorArray.length === 4
    ? stroke(colorArray[0], colorArray[1], colorArray[2], colorArray[3])
    : stroke(colorArray[0], colorArray[1], colorArray[2]);
}

// ============================================
// PRE-CACHED COLORS
// ============================================
const CACHED_COLORS = {};

// The green outline of where the item in hand can go (Game._placeableArea): its grid step in
// world px, and the marching-squares table (corner mask -> pairs of side midpoints to join;
// sides 0 top, 1 right, 2 bottom, 3 left; the two saddles keep their corners apart).
const OUTLINE_MAX_PX = 4.5e6;   // the most pixels its picture takes (Game._outlinePicture): softer past that, on a large screen
const PLACE_AREA_STEP = 6;
const PLACE_AREA_BAND = 5;   // (the faint strip on the outline's inner side, world px)
const PLACE_AREA_CASES = [[], [[3, 2]], [[2, 1]], [[3, 1]], [[0, 1]], [[0, 1], [3, 2]], [[0, 2]], [[3, 0]],
                          [[3, 0]], [[0, 2]], [[3, 0], [2, 1]], [[0, 1]], [[3, 1]], [[2, 1]], [[3, 2]], []];

function initCachedColors() {
  Object.assign(CACHED_COLORS, {
    placementValid: [100, 255, 100, 100],
    placementInvalid: [255, 100, 100, 100],
    placementValidStrong: [100, 255, 100, 200],
    placementInvalidStrong: [255, 100, 100, 200],
    spacingValid: [100, 200, 255, 60],
    spacingInvalid: [255, 150, 100, 80],
    blockerLine: [255, 100, 100, 150],
    blockerHighlight: [255, 100, 100, 200],
    floatingGreen: [100, 220, 100],
    menuBg: [25, 35, 30],
    menuTitle: [180, 220, 180],
    menuSubtitle: [140, 180, 140],
    menuText: [160, 180, 160],
    menuHint: [120, 150, 130],
    menuFooter: [100, 120, 100],
    btnNormal: [60, 120, 60],
    btnHover: [80, 140, 80],
    btnStroke: [100, 160, 100],
    notifSuccess: [60, 120, 60],
    notifSuccessText: [180, 255, 180],
    notifError: [120, 60, 60],
    notifErrorText: [255, 180, 180],
    notifInfo: [60, 80, 100],
    notifInfoText: [200, 220, 240],
    panelBg: CONFIG.col_panelBg,
    panelBorder: CONFIG.col_panelBorder,
    panelHeader: CONFIG.col_panelHeader,
    panelDivider: [50, 80, 60],
    sidebarBg: [30, 45, 35, 250],
  });
}

// ============================================
// GAME STATE
// ============================================
const GAME_STATE = {
  LEVEL_SELECT: 'level_select',
  MENU: 'menu',
  LOADING: 'loading',
  PLAYING: 'playing',
  PAUSED: 'paused',
  WON: 'won',
  LOST: 'lost'
};

// How far (canvas px) a press must travel before letting go counts as a drag-and-drop rather
// than a click (Game.handleRelease). A finger's wobble on a tap stays under it.
const DRAG_SLOP_PX = 12;

// Sprouting by hand (Game._sproutTap): SPROUT_TAPS quick taps on an unsprouted pātōtara or
// wharariki, each a press shorter than SPROUT_TAP_MAX_MS, the next within SPROUT_TAP_GAP_MS of
// the last. A press held on a patch is still a move (updateHoldToMove), so a patch can be both
// sprouted and moved.
const SPROUT_TAPS = 3;
const SPROUT_TAP_GAP_MS = 650;
const SPROUT_TAP_MAX_MS = 450;

// How long a line said large over the play area stays (Game.sayBig: a catch, a kind gone from
// the patch, one moa out-competing another).
const CATCH_CAPTION_MS = 2800;
// Their colours, by what they say.
const BIG_WORDS_COL = { catch: [255, 214, 196], gone: [255, 168, 150], compete: [255, 226, 150], hard: [196, 226, 255],
                        thriving: [150, 245, 150], place: [244, 240, 220] };
// Tones said larger, and longer, than the rest (the forest-thriving win's lines:
// Game._keepPlayingThriving; the name of the place a year is spent in: Game._beginFreeplayYear).
const BIG_WORDS_SIZE = { thriving: 1.35, place: 2.1 };
const BIG_WORDS_MS = { thriving: 4200, place: 4600 };

// Terrain resolution options for the splash-screen slider (left to right).
// Low resolutions coarsen the terrain cells (pixelScale) rather than
// shrinking the baked buffer, so pixels stay crisp instead of blurring.
const TERRAIN_DETAIL_OPTIONS = [
  { label: '4x',   pixelScale: 1, detail: 4 },
  { label: '2x',   pixelScale: 1, detail: 2 },
  { label: '1x',   pixelScale: 1, detail: 1 },
  { label: '0.5x', pixelScale: 2, detail: 1 }
];

// The Pouākai's head in sprites/eagle_fly_1.png (480×480): the square (x, y, side s), in
// that image's pixels, cropped for its talking portrait (Game._eagleHeadSprite).
const EAGLE_HEAD_CROP = { x: 158, y: 40, s: 165 };

// ============================================
// PLACEABLE ITEMS
// `fauna` names the species a tool is meant for (a SPECIES_UI_COLORS key): the toolbar
// frames and backs its button in that colour and groups same-fauna tools together.
// ============================================
const PLACEABLES = {
  kawakawa: {
    name: "Kawakawa Grove",
    description: "Hardy + nutritious (and spicy!)",
    cost: 25,
    icon: '🌿',
    iconDraw: 'kawakawa',      // one heart-leaf sprig of the plant's tuft (GameUI._drawToolIcon)
    color: '#2d8a4e',
    fauna: 'moa',
    effect: 'feeding',
    radius: 40,
    duration: 1200, 
    minSpacing: 30,
    ignoresSpacing: false,
    feedingRate: 0.2,
    baseFeedingRate: 0.2,
    plantSpawnCount: 5,
    plantType: 'kawakawa',
    seasonalBonus: { summer: 1.2, autumn: 0.8, winter: 0.5, spring: 1.0 },
    attractsHungryMoa: true,
    attractionStrength: 1.3
  },
  
  shelter: {
    name: "Fern Shelter",
    description: "Eagles can't see moa here",
    cost: 40,
    icon: '🌴',
    iconSprite: 'Fern_Mature.png',   // the mamaku frond the shelter grows
    color: '#1a5c32',
    fauna: 'moa',
    effect: 'shelter',
    radius: 50,
    duration: 3200,
    securityBonus: 4.0,
    blocksEagleVision: true,
    minSpacing: 30,
    ignoresSpacing: false,
    // Cover, not a larder: a sheltering moa still grows hungry, just a little slower.
    feedingRate: 0.015,
    baseFeedingRate: 0.015,
    seasonalBonus: { summer: 1.0, autumn: 1.0, winter: 1.3, spring: 1.0 }
  },
  
  nest: {
    name: "Nesting Site",
    description: "Safe place to lay eggs",
    cost: 55,
    icon: '🪺',
    iconDraw: 'nest',
    color: '#8b7355',
    fauna: 'moa',
    effect: 'nesting',
    radius: 32,
    duration: 3600,
    securityBonus: 2.5,
    eggSpeedBonus: 2.0,
    attractsReadyMoa: true,
    attractionStrength: 2.0,
    minSpacing: 20,
    ignoresSpacing: false,
    seasonalBonus: { summer: 0.8, autumn: 1.0, winter: 0.6, spring: 1.5 }
  },
  
  Storm: {
    name: "Storm",
    description: "A thunderous gust to divert flighted birds!",
    cost: 40,
    icon: '🌩️',
    iconDraw: 'storm',         // the storm's own cloud + bolt sprites
    color: '#c4a35a',
    fauna: 'eagle',
    effect: 'Storm',
    radius: 70,
    duration: 600,
    distractsEagles: true,
    distractionStrength: 1.0,
    minSpacing: 0,
    ignoresSpacing: true,
    seasonalBonus: { summer: 1.0, autumn: 1.0, winter: 1.2, spring: 1.0 }
  },
  
  // A GLOBAL one-shot interactable (Free Play), not a spatial placement: invoking it makes
  // the NEXT year a mast year (forest fruits abundantly, fruit edible through the cold, the
  // fruit-birds boom). Costly. Handled by Game._useGlobalInteractable / triggerMastYear; the
  // `global` flag routes it past tryPlace's spatial checks. The one-year delay mirrors a real
  // mast, cued a year ahead by the previous summer's warmth.
  mastYear: {
    name: "Mast Year",
    description: "Invoke a bumper year: next year the podocarp forest blooms and the fruit-birds boom",
    cost: 200,
    icon: '🌰',
    iconSprite: 'Rimu_Thriving.png',   // a podocarp in fruit
    color: '#c98a3a',
    fauna: 'kakapo',
    effect: 'mastYear',
    global: true,           // gamewide one-shot, no map placement
    cooldown: 3600,         // recharge (~1 year @ this level's seasonDuration); also gated by "next year"
    radius: 0,
    minSpacing: 0,
    ignoresSpacing: true,
    seasonalBonus: { summer: 1.0, autumn: 1.0, winter: 1.0, spring: 1.0 }
  },

  waterhole: {
    name: "Waterhole",
    description: "Rest and slow hunger",
    cost: 45,
    icon: '💧',
    iconDraw: 'waterhole',
    color: '#4a90a4',
    fauna: 'moa',
    effect: 'water',
    radius: 35,
    duration: 2400,
    hungerSlowdown: 0.4,
    feedingRate: 0.1,
    baseFeedingRate: 0.1,
    attractsMoa: true,
    attractionStrength: 1.2,
    minSpacing: 30,
    ignoresSpacing: false,
    seasonalBonus: { summer: 2.0, autumn: 1.0, winter: 0.5, spring: 1.2 }
  },
  
  harakeke: {
    name: "Harakeke Flax",
    description: "Food and light cover",
    cost: 30,
    icon: '🌾',
    iconSprite: 'Flax_Mature.png',
    color: '#5a8a3a',
    fauna: 'moa',
    effect: 'feeding',
    radius: 36,
    duration: 1800,
    minSpacing: 30,
    ignoresSpacing: false,
    feedingRate: 0.15,
    baseFeedingRate: 0.15,
    plantSpawnCount: 3,
    plantType: 'flax',
    securityBonus: 1.4,
    seasonalBonus: { summer: 1.3, autumn: 1.5, winter: 0.7, spring: 1.0 },
    attractsHungryMoa: true,
    attractionStrength: 1.2
  },

  lancewood: {
    name: "Lancewood Stand",
    description: "Tough browse the bush moa favour",
    cost: 30,
    icon: '🌲',
    iconSprite: 'Lancewood.png',
    color: '#6a7a3a',
    fauna: 'little_bush_moa',
    effect: 'feeding',
    radius: 40,
    // No duration: the stand doesn't wear out. After a year its plants grow into mature
    // lancewood, which moa can't eat, and it stays as scenery (remembered with its area on
    // a world-grid level; see Simulation._rememberStands).
    matureAfterYears: 1,
    minSpacing: 30,
    ignoresSpacing: false,
    // Modest food (less than pātōtara): a favoured stand's worth is founding its moa's nests.
    feedingRate: 0.08,
    baseFeedingRate: 0.08,
    plantSpawnCount: 4,
    plantType: 'lancewood',
    favouredSpecies: 'little_bush_moa',
    // Plantable in tussock region too, to help if bush moa wander too far upslope.
    allowedBiomes: ['forestRefuge', 'shrubland', 'subalpine', 'glacialFlats'],
    seasonalBonus: { summer: 1.0, autumn: 1.2, winter: 1.1, spring: 1.0 },
    attractsHungryMoa: true,
    attractionStrength: 1.4
  },

  speargrass: {
    name: "Speargrass Patch",
    description: "Spiny herb the upland moa favour",
    cost: 30,
    icon: '🌵',
    iconSprite: 'Speargrass.png',
    color: '#8f9a55',
    fauna: 'upland_moa',
    effect: 'feeding',
    radius: 40,
    duration: 2400,
    minSpacing: 30,
    ignoresSpacing: false,
    feedingRate: 0.08,         // modest food, as lancewood
    baseFeedingRate: 0.08,
    plantSpawnCount: 4,
    plantType: 'speargrass',
    favouredSpecies: 'upland_moa',
    allowedBiomes: ['subalpine', 'shrubland', 'glacialFlats'],
    seasonalBonus: { summer: 1.2, autumn: 1.0, winter: 0.9, spring: 1.1 },
    attractsHungryMoa: true,
    attractionStrength: 1.4
  },

  // Module levels: patches of food the story puts down for the player to move (press and hold);
  // the director makes them standing (they don't wear out). Module 1 also grows pātōtara from
  // the toolbar. Richer food than the favoured stands, for any moa, but its berries draw kea
  // and it bears nothing in winter.
  patotara: {
    name: "Pātōtara Patch",
    description: "Sweet orange berries of the open tops",
    cost: 20,
    moveCost: 10,
    icon: '🫐',
    iconSprite: 'Patotara_Mature.png',
    color: '#c94c5a',
    fauna: 'moa',
    effect: 'feeding',
    radius: 34,
    duration: 3600,
    minSpacing: 30,
    ignoresSpacing: false,
    feedingRate: 0.18,
    baseFeedingRate: 0.18,
    plantSpawnCount: 4,
    plantType: 'patotara',
    seasonalBonus: { summer: 1.3, autumn: 0.8, winter: 0.2, spring: 0.9 },
    attractsHungryMoa: true,
    attractionStrength: 1.1
  },

  wharariki: {
    name: "Wharariki",
    description: "Mountain flax: food and light cover",
    cost: 20,
    moveCost: 10,
    icon: '🌾',
    iconSprite: 'Flax_Mature.png',
    color: '#5a7a30',
    fauna: 'moa',
    effect: 'feeding',
    radius: 34,
    duration: 3600,
    minSpacing: 30,
    ignoresSpacing: false,
    feedingRate: 0.15,
    baseFeedingRate: 0.15,
    plantSpawnCount: 3,
    plantType: 'wharariki',
    securityBonus: 1.4,
    seasonalBonus: { summer: 1.2, autumn: 1.3, winter: 0.9, spring: 1.0 },
    attractsHungryMoa: true,
    attractionStrength: 1.2
  },

  // Year-1 kea interaction (Free Play). A cache of subalpine berries that the food-driven
  // kea flock to; placed DOWNSLOPE to draw the kea onto the forest, where they rob moa nests
  // and start the cascade. Behaviour read by mauri_kea.js (attractsKea / keaAttractRadius).
  keaLure: {
    name: "Berry Cache",
    description: "Can station Kea by moa nests....",
    cost: 30,
    icon: '🫐',
    iconSprite: 'Patotara_Mature.png',   // the cache's signature subalpine berry
    color: '#6a4a7a',
    fauna: 'kea',
    effect: 'keaLure',
    radius: 70,                // berry + forest cultivation footprint (tight, around the cache)
    // The RENDERED ring is this larger COVERAGE radius: the effective area to lay over the
    // target moa nest. A nest inside it is where the drawn kea settle and can raid it.
    coverRadius: 150,
    duration: 3600,
    minSpacing: 30,
    ignoresSpacing: false,
    // Berries (kea food) planted on placement…
    plantSpawnCount: 4,
    plantType: 'coprosma',
    // …but the berry SPECIES follows the biome it's cached on, read in
    // Placeable.spawnPlantsInRadius() (falls back to plantType where a biome isn't listed):
    // pātōtara in subalpine tussock, coprosma across the lowland shrub/flats/forest floor.
    biomePlantType: {
      subalpine:    'patotara',      // alpine/subalpine cushion berry up high
      shrubland:    'coprosma',      // frost-shrubland berry
      glacialFlats: 'coprosma',      // glacial-flats berry
      forestRefuge: 'coprosma',      // understorey berry beneath the forest it cultivates
      coastal:      'coprosma',      // glacial-outwash flats
      grassland:    'patotara'       // other levels' grassland key
    },
    // …and podocarp forest cultivated over the cache's life.
    growsForest: true,
    growEverySec: 5,           // seed a rimu/beech in-radius this often
    growCap: 9,                // stop once the grove holds this many forest trees
    attractsKea: true,
    // Invisible far-draw: kea within this range are pulled toward the cache (wider than the
    // rendered ring, so a cache gathers the flock from across the map).
    keaAttractRadius: 820,
    // No allowedBiomes: a Berry Cache goes anywhere the terrain allows a placeable.
    seasonalBonus: { summer: 1.0, autumn: 1.0, winter: 1.0, spring: 1.0 }
  },

  // Year-2 forest cultivator (Free Play). Draws no kea and spawns no berries: it simply
  // CULTIVATES podocarp forest, seeding rimu/beech in its radius over its life. Placed on
  // lowland NEAR an existing grove (requiresNearForest), so it extends the podocarp refuge
  // that feeds the kākā rather than founding forest anywhere.
  forestBoost: {
    name: "Forest Seed",
    description: "Sprouts trees for Kākā!",
    cost: 35,
    icon: '🌱',
    iconSprite: 'Beech_Mature.png',   // the forest grove it cultivates
    color: '#3b6a50',
    fauna: 'kaka',
    effect: 'forestBoost',
    radius: 95,                // wide grove so the spread reads clearly
    duration: 3600,
    minSpacing: 30,
    ignoresSpacing: false,
    // Podocarp forest cultivated over the seed's life (reuses the Berry Cache path), tuned
    // for a much more visible spread: a burst of saplings on placement, then a fast
    // multi-tree cadence up to a big cap, filling the radius into an obvious new grove.
    growsForest: true,
    growInitial: 8,            // saplings dropped the instant it's placed (immediate feedback)
    growPerTick: 2,            // trees seeded per grow tick
    growEverySec: 2,           // and it ticks this often
    growCap: 24,               // stop once the grove holds this many forest trees
    // Lowland ground near existing forest only.
    allowedBiomes: ['forestRefuge', 'shrubland', 'glacialFlats'],
    requiresNearForest: true,
    nearForestRadius: 140,     // "near" = a live podocarp grove within this range
    nearForestMinTrees: 1,
    seasonalBonus: { summer: 1.0, autumn: 1.0, winter: 1.0, spring: 1.0 }
  },

  // A toolbar INTERACTION (not a placement): selecting it toggles the non-modal nest-raid
  // panel (Game._openRaidPanel) listing the moa nesting sites to raid. Cost is charged per
  // raid from the panel (mechanics.keaRaid.cost), so this shows 0 and opensDialog routes it
  // past selection's affordability check.
  nestRaid: {
    name: "KEA: Nest Raid",
    description: "Attempt to raid eggs and chase out moa!",
    cost: 0,
    icon: '🥚',
    iconDraw: 'egg',           // a moa egg, drawn like the in-world clutch
    color: '#8a3a3a',
    fauna: 'kea',
    effect: 'nestRaid',
    opensDialog: true,
    global: true,              // not a spatial placement
    radius: 0, minSpacing: 0, ignoresSpacing: true,
    seasonalBonus: { summer: 1.0, autumn: 1.0, winter: 1.0, spring: 1.0 }
  },

  // Mast-year interaction (Free Play): shakes a fifth of the mature rimu into a berry glut.
  // Ripe berry patches spring up beside them and nearby kākāpō gorge (fed + crop-full, so
  // they can breed). A gamewide one-shot; replaces Nest Raid in mast years. Handled by
  // Game._useGlobalInteractable.
  rimuScramble: {
    name: "Rimu Berry Scramble",
    description: "Shakes the trees for fruit!",
    cost: 40,
    icon: '🍒',
    iconSprite: 'Rimu_Mature.png',   // rimu laden with red fruit
    color: '#a23a4a',
    fauna: 'kakapo',
    effect: 'rimuScramble',
    global: true,              // gamewide one-shot, no map placement
    cooldown: 1800,            // ~half a year at this seasonDuration
    radius: 0, minSpacing: 0, ignoresSpacing: true,
    seasonalBonus: { summer: 1.0, autumn: 1.0, winter: 1.0, spring: 1.0 }
  }
};

// Reorders a resolved palette so tools for the same fauna sit side by side on the
// toolbar. Groups keep the order their first tool was authored in, and tools keep their
// authored order within a group. Hotkeys follow the key order, so they match the toolbar.
function groupPaletteByFauna(palette) {
  const groups = new Map();
  for (const key of Object.keys(palette)) {
    const fauna = palette[key].fauna || '';
    if (!groups.has(fauna)) groups.set(fauna, []);
    groups.get(fauna).push(key);
  }
  const out = {};
  for (const keys of groups.values()) for (const key of keys) out[key] = palette[key];
  return out;
}

// Orders a resolved palette for the toolbar. A level with `paletteOrder` (an array of key
// groups) gets exactly that order, each tool tagged with its group index (paletteGroup) so the
// toolbar gaps fall between groups; unlisted tools follow, grouped by fauna. Otherwise the
// palette is grouped by fauna. Defs are fresh per resolve, so tagging them is safe.
function arrangePalette(palette, level) {
  const order = level && level.paletteOrder;
  if (!order) return groupPaletteByFauna(palette);
  const out = {};
  order.forEach((keys, gi) => {
    for (const key of keys) if (palette[key] && !out[key]) { palette[key].paletteGroup = gi; out[key] = palette[key]; }
  });
  const rest = {};
  for (const key of Object.keys(palette)) if (!out[key]) rest[key] = palette[key];
  return Object.assign(out, groupPaletteByFauna(rest));
}

function initPlaceableColors() {
  for (const key in PLACEABLES) {
    PLACEABLES[key]._parsedColor = color(PLACEABLES[key].color);
  }
}

// ============================================
// BIOME DEFINITIONS
// ============================================
const BIOMES = {
  sea: {
    key: 'sea', name: "Sea", minElevation: 0, maxElevation: 0.1,
    colors: ['#1a3a52', '#1e4d6b', '#236384'], contourColor: '#112b3b',
    walkable: false, canHavePlants: false, canPlace: false
  },
  coastal: {
    key: 'coastal', name: "Coastal/Beach", minElevation: 0.1, maxElevation: 0.15,
    colors: ['#c2b280', '#d4c794', '#e6dca8'], contourColor: '#93855d',
    walkable: true, canHavePlants: false, canPlace: true
  },
  grassland: {
    key: 'grassland', name: "Lowland Grassland", minElevation: 0.15, maxElevation: 0.3,
    colors: ['#7fb069', '#8fbc79', '#9fc889'], contourColor: '#658c53',
    walkable: true, canHavePlants: true, plantTypes: ['tussock', 'flax'], canPlace: true
  },
  podocarp: {
    key: 'podocarp', name: "Podocarp Forest", minElevation: 0.3, maxElevation: 0.4,
    colors: ['#2d5a3d', '#346644', '#3b724b'], contourColor: '#295438',
    walkable: true, canHavePlants: true, plantTypes: ['fern', 'rimu'], canPlace: true
  },
  montane: {
    key: 'montane', name: "Montane Forest", minElevation: 0.4, maxElevation: 0.60,
    colors: ['#4a7c59', '#528764', '#5a926f'], contourColor: '#406f52',
    walkable: true, canHavePlants: true, 
    plantTypes: ['beech', 'fern', 'patotara'],
    canPlace: true
  },
  subalpine: {
    key: 'subalpine', name: "Subalpine Tussock", minElevation: 0.60, maxElevation: 0.80,
    colors: ['#a8a060', '#b5ad6d', '#c2ba7a'], contourColor: '#827c4a',
    walkable: true, canHavePlants: true, 
    plantTypes: ['tussock', 'patotara'],
    canPlace: true
  },
  alpine: {
    key: 'alpine', name: "Alpine Rock", minElevation: 0.77, maxElevation: 0.9,
    colors: ['#8b8b8b', '#9a9a9a', '#a9a9a9'], contourColor: '#696969',
    walkable: false, canHavePlants: false, canPlace: false
  },
  snow: {
    key: 'snow', name: "Permanent Snow", minElevation: 0.9, maxElevation: 1.0,
    colors: ['#e8e8e8', '#f0f0f0', '#ffffff'], contourColor: '#b0b0b0',
    walkable: false, canHavePlants: false, canPlace: false
  }
};

// ============================================
// PLANT DEFINITIONS
// ============================================
// winterEdibility (0..1): fraction of a plant's food value that survives the cold. Read
// only by the Free Play winter-inedibility mechanic (LEVEL_MECHANICS.winterInedibility),
// inert elsewhere. NZ's flora is evergreen, so winter takes FOOD not the plant: berry/fruit
// sources drop to ~0, the evergreen beech refuge keeps the most. A deepening glacial erodes
// these floors further (in Plant).
const PLANT_TYPES = {
  tussock: { name: "Tussock", nutrition: 25, color: '#8ea040', size: 24, growthTime: 200,
    winterEdibility: 0.20, description: "Hardy grass that covers the high country" },
  flax: { name: "Flax", nutrition: 35, color: '#487020', size: 26, growthTime: 280,
    winterEdibility: 0.10, description: "Harakeke: versatile, with sweet nectar" },
  wharariki: { name: "Wharariki", nutrition: 32, color: '#5a7a30', size: 21, growthTime: 260,
    winterEdibility: 0.15, description: "Mountain flax: harakeke's smaller cousin of the tops" },
  fern: { name: "Fern", nutrition: 30, color: '#228B22', size: 36, growthTime: 240,
    winterEdibility: 0.10, description: "The iconic Ponga's fronds populate forests" },
  rimu: { name: "Rimu", nutrition: 50, color: '#8B0000', size: 48, growthTime: 400,
    winterEdibility: 0.0, description: "Ancient podocarp with bright red fruit" },
  beech: { name: "Beech", nutrition: 40, color: '#8b430f', size: 52, growthTime: 350,
    winterEdibility: 0.35, description: "Tawhai: produces mast seed in good years" },
  kawakawa: { name: "Kawakawa", nutrition: 40, color: '#3d9a5e', size: 22, growthTime: 150,
    winterEdibility: 0.15, description: "Heart-shaped leaves with peppery fruit" },
  // Rich summer berries (more than the favoured plants below), but they draw kea, and none in winter.
  patotara: { name: "Pātōtara", nutrition: 42, color: '#c94c5a', size: 28, growthTime: 160,
    winterEdibility: 0.0, description: "Alpine shrub with summer berries" },

  // --- Glacial-flora (LGM) additions. Coprosma & dracophyllum are sprite-rendered;
  // matagouri, toatoa & pohuehue are procedural (no sprite assets yet, generic blob). ---
  coprosma: { name: "Coprosma", nutrition: 30, color: '#5c7d3e', size: 22, growthTime: 190,
    winterEdibility: 0.15, description: "Divaricating shrub; hardy glacial browse with orange berries" },
  dracophyllum: { name: "Dracophyllum", nutrition: 28, color: '#9a7b4f', size: 30, growthTime: 250,
    winterEdibility: 0.15, description: "Inaka grass-tree of the cold subalpine tops" },
  matagouri: { name: "Matagouri", nutrition: 26, color: '#7a6f4a', size: 24, growthTime: 210,
    winterEdibility: 0.15, description: "Tūmatakuru: thorny shrub of the glacial outwash flats" },
  toatoa: { name: "Mountain Toatoa", nutrition: 32, color: '#3f6b4f', size: 34, growthTime: 320,
    winterEdibility: 0.30, description: "Cold-hardy celery pine (Phyllocladus alpinus) of the subalpine tops" },
  pohuehue: { name: "Pōhuehue", nutrition: 24, color: '#75794a', size: 20, growthTime: 180,
    winterEdibility: 0.18, description: "Wiry scrambling Muehlenbeckia of the glacial scrub and outwash" },

  // --- Favoured, browse-resistant plants (planted via the palette) ---
  // Modest food, kept below pātōtara: their worth is drawing one species and founding its nests.
  lancewood: { name: "Juvenile Lancewood", nutrition: 26, color: '#6a5a33', size: 30, growthTime: 300,
    winterEdibility: 0.25, description: "Horoeka: tough and spiky when growing." },
  speargrass: { name: "Speargrass", nutrition: 24, color: '#8f9a55', size: 26, growthTime: 260,
    winterEdibility: 0.25, description: "Taramea: spiny herb of the hills" }
};

// ============================================
// MAURI MANAGER
// ============================================
class MauriManager {
  constructor(startingAmount) {
    this.mauri = startingAmount;
    this.totalEarned = 0;
    this.totalSpent = 0;
    this.earnedBy = {};   // what it was earned for ('passive', 'goal', 'hatch', ...): for the stats and the bench
    
    this.perMoaPerSecond = 0;
    this.onMoaEat = 1;
    this.onEggLaid = 5;
    this.onEggHatch = 10;
    this.onMoaThriving = 0.1;
    this.populationMilestoneBonus = 50;

    // Scales the passive income you earn just for having moa (population-based
    // stream in Game.update). Halved so a large flock is worth less per second.
    this.passiveIncomeScale = 0.5;

    this.eatMauriThreshold = 50;
    this.floatingTexts = [];
    this.populationMilestones = [10, 15, 20, 25, 30, 40, 50];
    this.lastMilestone = 0;
    this.eagleSpawnedAt = new Set();
  }

  // Seed the milestone tracker to the starting population, so milestones already met at
  // level start don't retroactively pay out; only genuine growth is rewarded.
  primeMilestones(startPop) {
    let m = 0;
    for (const t of this.populationMilestones) if (startPop >= t) m = t;
    this.lastMilestone = m;
  }
  
  earn(amount, x, y, reason) {
    // (mechanics.mauriDecay: worth less each loop of the land. Game.mauriDecay)
    if (reason !== 'passive' && typeof game !== 'undefined' && game && game.mauriDecay) amount *= game.mauriDecay(reason);
    this.mauri += amount;
    this.totalEarned += amount;
    const why = reason || 'other';
    this.earnedBy[why] = (this.earnedBy[why] || 0) + amount;
    
    if (x !== undefined && y !== undefined) {
      this.floatingTexts.push({
        text: `+${amount | 0}`,
        x, y,
        life: 60,
        maxLife: 60
      });
    }
  }
  
  earnFromEating(amount, x, y) {
    if (this.mauri < this.eatMauriThreshold) {
      this.earn(amount, x, y, 'eat');
      return true;
    }
    return false;
  }
  
  spend(amount) {
    if (this.mauri >= amount) {
      this.mauri -= amount;
      this.totalSpent += amount;
      return true;
    }
    return false;
  }
  
  canAfford(amount) {
    return this.mauri >= amount;
  }
  
  checkMilestones(moaCount, simulation, game) {
    const mauriMilestones = this.populationMilestones;
    for (const m of mauriMilestones) {
      if (moaCount >= m && this.lastMilestone < m) {
        this.lastMilestone = m;
        this.earn(this.populationMilestoneBonus, CONFIG.width / 2 / CONFIG.zoom, 50, 'milestone');
        game.addNotification(`Population milestone: ${m} moa! +${this.populationMilestoneBonus} mauri`, 'success');
        if (audioManager) audioManager.playMoaMilestone();
      }
    }
    
    for (const threshold of CONFIG.eagleSpawnMilestones) {
      if (moaCount >= threshold && !this.eagleSpawnedAt.has(threshold)) {
        this.eagleSpawnedAt.add(threshold);
        simulation.spawnEagle();
        game.addNotification(`A new Haast's Eagle has arrived!`, 'error');
        if (game.tutorial) game.tutorial.fireEvent(TUTORIAL_EVENTS.EAGLE_SPAWNED);
        return threshold;
      }
    }
    
    return null;
  }
  
  updateFloatingTexts(dt = 1) {
    const texts = this.floatingTexts;
    for (let i = texts.length - 1; i >= 0; i--) {
      const ft = texts[i];
      ft.life -= dt;
      ft.y -= 0.5 * dt;
      if (ft.life <= 0) {
        texts[i] = texts[texts.length - 1];
        texts.pop();
      }
    }
  }
  
  renderFloatingTexts() {
    const texts = this.floatingTexts;
    if (texts.length === 0) return;
    
    noStroke();
    textSize(10);
    textAlign(CENTER, CENTER);
    
    for (let i = 0; i < texts.length; i++) {
      const ft = texts[i];
      fill(100, 220, 100, (ft.life / ft.maxLife) * 255);
      text(ft.text, ft.x, ft.y);
    }
  }
}

// ============================================
// GAME MANAGER
// ============================================
// ============================================
// THE LEVEL SELECT'S SECTIONS
// ============================================
// One section per architecture (ENGINE_ASSESSMENT.md §12). `key` is what a level's `section`
// names; `label` is what the player reads (placeholders: rename them here); `style` is how the
// section draws its levels: 'modules' (small square cards), 'sketches' (one card per family of
// sketches with a button per sketch under it), or 'cards' (the wide challenge cards). Settings
// is added last by renderLevelSelect. A section with no levels isn't drawn.
// The player's zoom steps (Game.zoomStep): the whole land, then three closer views.
const USER_ZOOMS = [1, 1.5, 2.25, 3.2];
// How far from an animal a tap still picks it out, in screen px at the whole land's zoom: any
// tap, and one in the Follow mode, where nothing else takes a tap (Game._animalAt).
const ANIMAL_TAP_REACH = 20, FOLLOW_TAP_REACH = 34;

const MENU_SECTIONS = [
  { key: 'journey',  label: "The journey", style: 'journey' },   // the map of tiles (mauri_campaign.js)
  { key: 'stories',  label: "Stories",  style: 'modules', hidden: true },
  { key: 'chapters', label: "Chapters", style: 'sketches', hidden: true },
  // The versions of Endless Simulation (its rule sets), a row each (_renderVersionRows). The journey's
  // last tile plays one of them, with no choice; here the player chooses.
  { key: 'endless',  label: "Endless",  style: 'versions', level: 'endless_simulation' },
  { key: 'classic',  label: "Classic",  style: 'cards' },
  { key: 'workshop', label: "Workshop", style: 'cards', hidden: true }   // levels sent from the Engine editor (levels/editor/)
];
// (`hidden: true` keeps a section, and its levels, off the level select; delete the flag to show it again.)

const VERSION_ROW = { h: 64, gap: 10 };   // a version's row on the Endless tab

// Which section a level belongs in: its own `section`, else by what it is.
function levelSection(l) {
  return l.section || (l.chapters ? 'chapters' : l.module ? 'stories' : l.endless ? 'endless' : 'classic');
}

class Game {
  // Outline colours for a marked animal (EntitySprites.mark): the selected one, and the storm
  // cover preview's (one the storm in hand would hide).
  static SELECT_OUTLINE = [255, 236, 150];
  static COVER_OUTLINE = [140, 240, 160];

  constructor() {
    this.state = GAME_STATE.LEVEL_SELECT;

    // Fast-forward toggle: when true, draw() advances the sim twice per frame (2× progression).
    this.fastForward = false;

    // now we allow biome, placeable, species redef. per level
    this.currentLevel = null;
    this.activeBiomes = null;
    this.activePlaceables = null;
    this.activeSpecies = null;

    this.terrain = null;
    this.simulation = null;
    this.mauri = null;
    this.ui = null;
    this.seasonManager = null;
    this.tutorial = null;
    this.module = null;   // the ModuleDirector on module levels (mauri_module.js), else null
    this.menuArt = new MenuArtManager();
    
    this.selectedPlaceable = null;
    this.placePreview = null;
    this._stormCooldownUntil = 0;
    // The Storms and Follow modes (mechanics.skyStorms, mechanics.followMode: the buttons at the
    // bottom left of the land), and the storms called this year ({ year, used }: STORM_SKY).
    this.stormMode = false;
    this.followMode = false;
    this._stormCalls = null;

    // Touch-and-hold move: press a placed item for ~1s to pick it up, click
    // to set it down elsewhere for half its mauri price.
    this._holdCandidate = null;   // { p, heldFrames, startMX, startMY }
    this.movingPlaceable = null;
    // Sprouting by hand: the press that may be a sprouting tap (_sproutPress: { p, mx, my, t,
    // tx, ty }), and the taps counted so far on one plant (_sproutTaps: { p, n, last }).
    this._sproutPress = null;
    this._sproutTaps = null;

    // Drag to place (see handleRelease): the press that may become a drag onto the map, from
    // a toolbar button (_toolDrag: { type, x0, y0 }) or from a just-lifted item still held
    // after its touch-and-hold (_moveDrag: { p, x0, y0 }). Press point in canvas px.
    this._toolDrag = null;
    this._moveDrag = null;

    this.playTime = 0;
    this.maxPlayTime = 0;
    this._menuBtnBounds = null;

    // Free Play climate drift (see mauri_climate_drift.js). Inert unless the level
    // sets mechanics.climateDrift; _climateCfg stays null on every other level.
    this._climateCfg = null;
    this.coldIndex = 0;
    this.cycle = 0;
    // Free Play endless yearly-goal engine state.
    this._freeplayYear = -1;      // which year's goals are currently built
    this.freeplayFocus = [];      // the two species this year's goals protect
    this._yearsSurvived = 0;
    // Flighted-bird goal ramp: the last population target set for each flighted focus species,
    // so each time one returns as focus its goal climbs at least +2 (see _beginFreeplayYear).
    this._flyerFocusTargets = {};
    // World-grid year transition (endless): a phased fade-out → camera pan → fade-in
    // when the year moves to a new area. Null when no transition is running. See
    // _scrollWorldGrid / _updateWorldGridPan / _ownCast, and YEAR_VIEW for what is seen.
    this._yearTransition = null;
    this._fadeOutFrames = 36;     // ~0.6s cast fade-out before the pan
    this._fadeInFrames = 42;      // ~0.7s cast fade-in after the new area is populated
    // Level-start cast fade-in: the cast (fauna/plants/placed items) rises out of the
    // freshly-drawn terrain instead of popping in. frameCount-based so it advances even
    // while the opening tutorial tip pauses the sim. See _castRenderAlpha / _initFinalize.
    this._castFadeStartFrame = null;
    this._castFadeFrames = 48;    // ~0.8s materialise-in
    // A full-screen fade to/from black (a module's opening and ending; see fadeScreen).
    this._screenFade = { a: 0, to: 0, step: 0 };
    // A module hand-off loads the next module behind a still of the last frame, then fades the
    // new one in over it (see startModuleHandoff), so there's no loading screen between them.
    this._handoffPending = null;
    this._handoffShot = null;
    this._handoffFade = null;
    this._journeyPan = null;      // a journey tile's way on, panning to the next tile (_journeyOnward)
    this._kawakawaBanned = false; // set at the first winter (endless): kawakawa unplantable for good
    // Mast Year interactable (see triggerMastYear): the cycle a bought mast lands on
    // (-1 = none). Global one-shot cooldowns live here, keyed by placeable type.
    this._mastYearTargetCycle = -1;
    this._globalCooldownUntil = {};

    // Gamewide field guide / encyclopedia (opened with E).
    this.encyclopedia = (typeof Encyclopedia !== 'undefined') ? new Encyclopedia() : null;

    this.goals = [];
    this.phases = null;
    this._phaseIndex = -1;
    
    this.notifications = [];
    this.gameOverReason = '';
    this._runEndedByChoice = false;   // set when a Free Play run is ended from the pause menu

    this._cachedMoaCount = 0;
    this._cachedEggCount = 0;
    this._cachedThrivingCount = 0;
    this._tempVec = null;
    this._incomeAccumulator = 0;
  }

  loadLevel(levelId) {
    if (typeof RAIDS !== 'undefined') RAIDS.reset();   // (no raid carries into another level)
    const rawDef = LEVEL_REGISTRY.get(levelId);
    if (!rawDef) {
      console.error(`Level not found: ${levelId}`);
      return;
    }

    const levelDef = resolveLevelDef(rawDef);
    this.currentLevel = levelDef;
    // A seed to replay is chosen for one level, after loading it (see _initTerrainAndSeason).
    this._replaySeed = null;
    this._journeyPan = null;
    // A module hand-off only carries into the level it leads to (see startModuleHandoff).
    if (this._moduleHandoff && this._moduleHandoff.levelId !== levelId) this._moduleHandoff = null;

    applyLevelToConfig(levelDef);

    this.activeBiomes = levelDef.biomes;
    this.activePlaceables = levelDef._resolvedPlaceables;
    this.activeSpecies = levelDef.species;

    // Phased levels build their goal list dynamically per phase; classic
    // levels use the static goals array exactly as before.
    if (levelDef.phases) {
      this.phases = levelDef.phases;
      this._phaseIndex = -1;
      this.goals = [];
    } else {
      this.phases = null;
      this.goals = (levelDef.goals || []).map(goalDef => ({
        name: goalDef.name,
        condition: () => goalDef.condition(this.simulation, this),
        reward: goalDef.reward,
        achieved: false
      }));
    }

    // Timed end (classic-goals levels): when set, the level always runs to this playTime
    // then completes; goals are en-route rewards, not the win condition. Phased levels
    // have their own built-in timed end.
    this.timeLimit = levelDef.timeLimit || null;

    // Load illustration assets for this level's start screen.
    this.menuArt.loadForLevel(levelDef);

    // init() is intentionally NOT called here: the level splash only needs the level def +
    // menu art. The heavy work (terrain gen, buffer baking, sim setup) is deferred to
    // _startLoading(), triggered by the Start Level button.
  }

  // Enter the loading screen. The heavy work (terrain gen, sim seed, setup) then
  // runs one chunk per frame from a plan built lazily on the first loading frame,
  // so the browser paints the progress bar between chunks instead of freezing on a
  // single blocking init(). See _buildLoadingPlan + the LOADING branch of render().
  _startLoading() {
    this.state = GAME_STATE.LOADING;
    this._loadingPlan = null;         // built on the first painted frame
    this._loadingStep = 0;
    this._loadingProgress = 0;        // target fill [0..1] (jumps a notch per chunk)
    this._loadingShownProgress = 0;   // eased fill actually drawn (smooths the notches)
    this._loadingLabel = 'Preparing the ecosystem';
    this._loadingT0 = millis();       // the vine's loop runs on the clock (a chunk may hold a frame up)
  }

  // The ordered chunks that stand up a level: terrain (as sub-steps), then the
  // simulation object, its seeding, and the finalize pass. Each { label, fn } runs
  // on its own frame; the label is shown under the bar as it runs.
  _buildLoadingPlan() {
    const plan = this.terrain.generateSteps();
    plan.push({ label: 'Laying the spatial grids',        fn: () => this._initCreateSim() });
    plan.push({ label: 'Sowing plants and founding the flock', fn: () => this.simulation.init() });
    // The GPU relief mesh is built here, under the progress bar, instead of on the first frame
    // of play (a multi-second freeze on integrated GPUs and tablets).
    if (CONFIG.useGL && CONFIG.view3D && typeof GLTerrain !== 'undefined' && GLTerrain.enabled) {
      plan.push({ label: 'Raising the mountains',         fn: () => this._buildGLRelief() });
    }
    plan.push({ label: 'Waking the ecosystem',            fn: () => this._initFinalize() });
    return plan;
  }

  // Whether the ground is drawn by the GPU height-field (GLTerrain) this frame: the GL layer
  // is up and the plan-oblique relief view is on. Mirrors what render() draws.
  _glReliefActive() {
    return typeof GLBatch !== 'undefined' && GLBatch.domStack &&
           typeof GLTerrain !== 'undefined' && GLTerrain.enabled &&
           CONFIG.view3D && typeof Projection !== 'undefined' && Projection.relief && !!this.terrain;
  }

  // Build the GPU relief mesh for the current terrain now (a no-op when it's already built, or
  // when the GPU terrain isn't drawing). Needs the projection configured (_initCreateSim).
  _buildGLRelief() {
    if (this._glReliefActive()) GLTerrain.build(this.terrain);
  }

  // Advance the loading plan by one chunk per frame. renderLoading() has already
  // painted THIS frame (with the label of the chunk about to run), so the browser
  // shows progress before the chunk blocks. Returns when the level is playing.
  _stepLoading() {
    // First loading frame: create the (cheap) terrain generator + season manager and
    // build the plan. The bar shows the first chunk's label; the chunk runs next frame.
    if (!this._loadingPlan) {
      if (!this.currentLevel) return;
      this._initTerrainAndSeason();
      this._loadingPlan = this._buildLoadingPlan();
      this._loadingStep = 0;
      this._loadingLabel = this._loadingPlan[0] ? this._loadingPlan[0].label : '';
      return;
    }
    if (this._loadingStep < this._loadingPlan.length) {
      this._loadingPlan[this._loadingStep].fn();   // run the chunk whose label was just shown
      this._loadingStep++;
      this._loadingProgress = this._loadingStep / this._loadingPlan.length;
      this._loadingLabel = (this._loadingStep < this._loadingPlan.length)
        ? this._loadingPlan[this._loadingStep].label : 'Ready';
    }
    // _initFinalize (the last chunk) flips state to PLAYING; nothing more to do.
  }

  // Synchronous full init (used by the benchmark's restart path). The loading screen runs
  // the SAME pieces stepped across frames (see _buildLoadingPlan).
  init() {
    if (!this.currentLevel) return;
    this._initTerrainAndSeason();
    this.terrain.generate();
    this._initCreateSim();
    this.simulation.init();
    this._buildGLRelief();
    this._initFinalize();
  }

  // ---- init pieces (shared by the synchronous init and the stepped loader) ----

  // Terrain generator + season manager (cheap; terrain data is filled afterwards).
  _initTerrainAndSeason() {
    // A level load / restart replaces the terrain: free the old one's canvases first, or each
    // load leaks its season buffers (see TerrainGenerator.dispose).
    if (this.terrain && this.terrain.dispose) this.terrain.dispose();
    // Every attempt is seeded: the land, and with every roll on p5's generator, the play, come
    // back the same from the same seed. A research batch's seed first, then one being replayed
    // (_replaySeed: Restart with "Random seed on restart" off, a high score's REPLAY), then ?seed=, else
    // a fresh one. The seed is logged with the attempt's result (mauri_save.js).
    const benchSeed = (typeof BENCHMARK !== 'undefined' && BENCHMARK.nextSeed) ? BENCHMARK.nextSeed() : null;
    let seedFrom = 'bench', seed = benchSeed;
    if (seed == null && this._replaySeed != null) { seed = this._replaySeed; seedFrom = 'replay'; }
    if (seed == null && this._urlSeed != null) { seed = this._urlSeed; seedFrom = 'url'; }
    if (seed == null) { seed = SAVEGAME.newSeed(); seedFrom = 'new'; }
    this._replaySeed = null;
    this.runSeed = seed;
    // The start zoom (START_ZOOM): a replayed run's own, then ?zoom=, then the player's choice; a
    // research batch plays at the built zoom unless the address names one.
    if (START_ZOOM.applies(this.currentLevel)) {
      let zi = this._replayZoom != null ? this._replayZoom : this._urlZoom != null ? this._urlZoom : START_ZOOM.index();
      if (benchSeed != null && this._urlZoom == null) zi = START_ZOOM.DEFAULT;
      this.runZoom = START_ZOOM.ok(zi) ? zi : START_ZOOM.DEFAULT;
      CONFIG.zoom = this._zoomForLoop(0);
    } else this.runZoom = null;
    this._replayZoom = null;
    // The land's noise comes from the run seed, except on a level carried on from another (a
    // module's "Continue", a journey tile's way on): it keeps that level's, or the shared
    // ground would come out different. (landNoise goes into the next hand-off.)
    const _hand = (this._moduleHandoff && this.currentLevel && this._moduleHandoff.levelId === this.currentLevel.id)
      ? this._moduleHandoff : null;
    this.landNoise = (_hand && _hand.noise != null) ? _hand.noise : this.runSeed;
    randomSeed(this.runSeed); noiseSeed(this.landNoise);
    this._beginAttempt(seedFrom);
    this.terrain = new TerrainGenerator(CONFIG, this.activeBiomes);
    this.seasonManager = new SeasonManager(CONFIG);
    this.terrain.setSeasonManager(this.seasonManager);

    // Module levels (a level with a `story`) are run by a ModuleDirector (mauri_module.js). It
    // picks the nest, tarn and storm sites from the bare land while the terrain generates
    // (featurePlanner runs inside the height-map step), and runs the story once play starts.
    // story.director names the director class (MODULE_DIRECTORS); Module 0's is the base one.
    const story = this.currentLevel && this.currentLevel.story;
    const Director = story && typeof ModuleDirector !== 'undefined'
      ? ((typeof MODULE_DIRECTORS !== 'undefined' && MODULE_DIRECTORS[story.director]) || ModuleDirector) : null;
    this.module = Director ? new Director(this, this.currentLevel) : null;
    if (this.module) this.terrain.featurePlanner = (t) => this.module.planTerrain(t);
    // Quadrants that live on (mauri_quadrants.js): their glades are part of the land.
    SCENERY.reset(); YEAR_VIEW.reset(); LAND_PREP.reset();   // (mauri_landview.js)
    ALPINE_FLORA.reset();
    if (typeof QUADRANTS !== 'undefined') {
      QUADRANTS.reset();
      if (QUADRANTS.on()) this.terrain.featurePlanner = (t) => QUADRANTS.planGlades(t);
    }
    // Carried on from the previous module's "Continue": the same land (seed and height fit),
    // so the area it panned to is the one this level opens on.
    const h = this.module && this.module.handoff;
    if (h) {
      if (h.seed != null) this.terrain.seed = h.seed;
      if (h.elevFit) this.terrain.fixedElevFit = h.elevFit;
    } else if (_hand && _hand.journey && _hand.seed != null) {
      // A journey tile carried on from the tile before: the same land. (Each tile fits the
      // heights of its own area to its own lesson, so no height fit is carried.)
      this.terrain.seed = _hand.seed;
    }
  }

  // A journey tile's way on (its win card): the tile it leads to, on the same land. The party
  // has already walked off (each tile's ending does that). If the next tile's area is another
  // one of this land, the land is cleared and the view pans across to it (_updateJourneyPan),
  // and the next tile loads there behind a still of the last frame (startModuleHandoff); if it
  // is this same area (a lesson's free play), it loads straight away. A level not on this
  // land (no world grid, or the next tile's area outside it) just starts, as before.
  _journeyOnward(levelId) {
    const t = this.terrain, wg = CONFIG.worldGrid, C = (typeof CAMPAIGN !== 'undefined') ? CAMPAIGN : null;
    if (C) C.useTileRules(C.tileOf(levelId));   // (a tile with a rule set: tile 7's Hard years)
    const cell = C && C.landCell(C.tileOf(levelId));
    const col = (cell && wg && wg.land) ? cell[0] - wg.land.col : -1;
    const row = (cell && wg && wg.land) ? cell[1] - wg.land.row : -1;
    if (!t || !t.hasWorldGrid || col < 0 || row < 0 || col >= t.worldGridCols || row >= t.worldGridRows) {
      this._startLevel(levelId);
      return;
    }
    const hand = { levelId, journey: true, seed: t.seed, noise: this.landNoise,
                   from: C.tileOf(this.currentLevel && this.currentLevel.id) };
    if (col === t.activeCol && row === t.activeRow) { this.startModuleHandoff(hand); return; }
    if (this.tutorial) { this.tutorial.enabled = false; this.tutorial.active = false; this.tutorial.currentTip = null; }
    this.selectedPlaceable = null;
    this.movingPlaceable = null;
    YEAR_VIEW.leavePlants(this);
    if (this.simulation && this.simulation.unloadAreaEntities) this.simulation.unloadAreaEntities();
    this.cameraTo({ zoom: 1 }, 60);
    t.panToArea(col, row);
    this._journeyPan = { hand };
  }

  // Each frame of a journey pan (the win card is hidden meanwhile): ease the view across, then
  // hand over to the next tile. Runs in real frames from update(), whatever the state.
  _updateJourneyPan(dt) {
    const jp = this._journeyPan, t = this.terrain;
    if (t && t.isPanning()) t.updatePan(dt, 180);
    if (t && t.isPanning()) return;
    this._journeyPan = null;
    this.startModuleHandoff(jp.hand);
  }

  // A module's "Continue" has walked the family off and panned to the next area: load the
  // next module there, on the same land, with the family carried over (see ModuleDirector's
  // handoff). The hand-off stays for restarts of that module; another level clears it.
  // The load starts at the end of this frame's render (_beginPendingHandoff), which keeps a
  // still of the frame to show while the next module loads, so there's no loading screen.
  startModuleHandoff(handoff) {
    this._moduleHandoff = handoff;
    this._handoffPending = handoff;
  }

  _beginPendingHandoff() {
    const h = this._handoffPending;
    this._handoffPending = null;
    this._handoffShot = this._snapshotScreen();
    this.loadLevel(h.levelId);
    this._startLoading();
  }

  // A still of what's on screen right now (call at the end of a render): the GL layers under
  // the main canvas and the main canvas itself, flattened into one canvas at the main canvas's
  // backing size. null if it can't be taken.
  _snapshotScreen() {
    try {
      const main = drawingContext.canvas;
      const c = document.createElement('canvas');
      c.width = main.width;
      c.height = main.height;
      const ctx = c.getContext('2d');
      ctx.fillStyle = 'rgb(20, 30, 25)';
      ctx.fillRect(0, 0, c.width, c.height);
      if (typeof GLBatch !== 'undefined' && GLBatch.domStack) {
        const b = GLBatch._bottomEl;
        if (b && b.style && b.style.display !== 'none') ctx.drawImage(b, 0, 0, c.width, c.height);
        if (GLBatch.canvas) ctx.drawImage(GLBatch.canvas, 0, 0, c.width, c.height);
      }
      ctx.drawImage(main, 0, 0, c.width, c.height);
      return c;
    } catch (e) {
      console.warn('Hand-off snapshot failed:', e);
      return null;
    }
  }

  // Draw a still (see _snapshotScreen) over the whole canvas at `alpha`.
  _drawScreenShot(shot, alpha = 1) {
    const ctx = drawingContext;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.drawImage(shot, 0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }

  // Fade the whole screen (world and HUD; tips stay on top) to `to` (1 = black, 0 = clear)
  // over `frames` real frames, so it runs while a tip has the game paused. 0 frames: at once.
  fadeScreen(to, frames = 60) {
    const f = this._screenFade;
    f.to = to;
    if (frames <= 1) f.a = to;
    f.step = Math.abs(to - f.a) / Math.max(1, frames);
  }

  screenFadeDone() { return this._screenFade.a === this._screenFade.to; }

  _renderScreenFade() {
    const f = this._screenFade;
    if (f.a !== f.to) f.a = f.a < f.to ? Math.min(f.to, f.a + f.step) : Math.max(f.to, f.a - f.step);
    if (f.a <= 0) return;
    push();
    noStroke();
    fill(0, 255 * f.a);
    rect(0, 0, CONFIG.canvasWidth, CONFIG.canvasHeight);
    pop();
  }

  // Projection/view (needs the generated map dimensions) + the simulation object.
  _initCreateSim() {
    this._configureProjection();   // 3D projection depends on the new map dimensions
    this._resetCamera();           // each level opens on the classic framing
    this._introShot = null;
    this._updateViewTransform();
    this.simulation = new Simulation(
      this.terrain, CONFIG, this, this.seasonManager
    );
    this.simulation.setActiveSpecies(this.activeSpecies);
  }

  // Everything after the terrain + simulation exist and are seeded: economy, UI,
  // per-run state, tutorial, benchmark, audio, and the switch into PLAYING.
  _initFinalize() {
    this.mauri = new MauriManager(CONFIG.startingMauri);
    // Don't pay population milestones the starting flock already satisfies
    // (removes the ~+100 mauri jump when a level opens above the 10/15 marks).
    this.mauri.primeMilestones(this.simulation.getMoaPopulation());
    this.ui = new GameUI(CONFIG, this.terrain, this.simulation, this.mauri, this, this.seasonManager);
    if (this.encyclopedia) this.encyclopedia.reset();
    
    this.playTime = 0;
    this.fastForward = false;   // each level starts at normal speed
    // Free Play: build the climate-drift config for this level (null = mode off).
    this._climateCfg = (typeof ClimateDrift !== 'undefined' && LEVEL_MECHANICS && LEVEL_MECHANICS.climateDrift)
      ? ClimateDrift.cfgFrom(LEVEL_MECHANICS) : null;
    this.coldIndex = 0;
    this.cycle = 0;
    this._lowSeasons = null;   // (seasonal arrivals: see _seasonalArrivals)
    this._seenSpecies = null;
    this._sentByYear = null;   // (...and departures: _seasonalDepartures)
    if (this.seasonManager) this.seasonManager.coldIndex = 0;
    this._freeplayYear = -1; this._competeAt = null; this._hardSaid = 0;
    this.freeplayFocus = [];
    this._yearsSurvived = 0;
    this._flyerFocusTargets = {};     // reset the flighted-bird goal ramp for a fresh run
    this._runEndedByChoice = false;   // fresh run: not a player-ended run
    this._thrivingWon = false;        // fresh run: the stretch goal's win not yet had (_winForestThriving)
    this._thrivingCard = false;
    this._resetRunStats();            // Free Play stats-export accumulator (see exportFreeplayStats)
    this._yearTransition = null;      // clear any in-flight area transition on (re)load
    this._areaMoaBest = {};           // per-area species memory for the year-start reset (fresh run)
    this._areaForest = {};            // per-area cultivated-forest memory (forest legacy)
    this._offMoaRun = {};             // off-focus zone moa's off-zone runs (see _applyZoneMoaCarry)
    this.freeplayOffMoa = [];         // this year's off-focus zone moa (highlighted, not a loss)
    this._kawakawaBanned = false;     // re-enable kawakawa for a fresh run (see _banKawakawa)
    this._mastYearTargetCycle = -1;   // reset the pending/active mast per level load
    // Year-2 mast-mauri objective (see _beginFreeplayYear / _checkFreeplayYear): reset
    // its latch + accumulator for a fresh run so year-3/4 branch to the "missed" arc
    // until the goal is genuinely met.
    this._mastGoalActive = false;
    this._mastGoalReached = false;
    this._mastGoalTarget = 0;
    this._mastGoalStartEarned = 0;
    this._globalCooldownUntil = {};
    this._stormCooldownUntil = 0;   // reset per level load, else a restart starts mid-cooldown
    this.stormMode = false; this.followMode = false; this._stormCalls = null;
    // Tools a level keeps locked (greyed out) until it unlocks them (see unlockTool).
    this._lockedTools = new Set();
    this._toolUnlockFrame = {};
    this._holdCandidate = null;     // stale refs would point into the old simulation
    this.movingPlaceable = null;
    this._sproutPress = null;
    this._sproutTaps = null;
    this._toolDrag = null;
    this._moveDrag = null;
    if (typeof HudCache !== 'undefined') HudCache.clear();   // a new level builds a new HUD
    // Species highlights: reset, then enable by default for the level's focus
    // species (fall back to its vulnerable-highlight list if no focal list).
    if (audioManager && audioManager.stopAllVoices) audioManager.stopAllVoices();
    SPECIES_HIGHLIGHT.clear();
    const _hlDefaults = LEVEL_MECHANICS.focalSpecies ||
      (LEVEL_MECHANICS.vulnerableHighlight ? Object.keys(LEVEL_MECHANICS.vulnerableHighlight) : []);
    for (const _k of _hlDefaults) SPECIES_HIGHLIGHT.add(_k);
    this.state = GAME_STATE.PLAYING;
    this._castFadeStartFrame = frameCount;   // begin the level-start cast fade-in
    this._screenFade = { a: 0, to: 0, step: 0 };   // (a module's setup may start it black)
    // Carried on from a module hand-off: the still of the last module fades out over this one.
    this._handoffFade = this._handoffShot ? { t: 0, frames: 45 } : null;
    this._tempVec = createVector(0, 0);
    
    for (const goal of this.goals) goal.achieved = false;
    this._goalsCompleted = 0;
    this._goalsTotal = null;   // computed lazily for the end-of-level tally

    this.tutorial = new TutorialManager(this);
    this.tutorial.setGuideSprite(
      this._getGuideSprite(this.currentLevel.tutorial?.guideSprite)
    );
    // Tip-script resolution: an inline levelDef override wins, else the
    // script registered for this level id, else the shared 'default' script.
    // Per-level scripts live in levels/tutorial_*.js (see TUTORIAL_REGISTRY).
    // Endless levels never fall back to the story's script: without their own, no tips.
    // Chapter levels (a `chapters` list; mauri_chapters.js) don't fall back to it either.
    const _endlessLevel = !!(this.currentLevel && this.currentLevel.endless);
    const _chapterLevel = !!(this.currentLevel && this.currentLevel.chapters);
    let _tips = this.currentLevel.tutorial?.tips ||
      TUTORIAL_REGISTRY.get(this.currentLevel.id) ||
      ((_endlessLevel || _chapterLevel) ? null : TUTORIAL_REGISTRY.get('default'));
    // Module levels all carry Te Whē's welcome and farewell (levels/tutorial_module_bookends.js);
    // the director decides which module shows which.
    const _bookends = this.module && TUTORIAL_REGISTRY.get('module_bookends');
    if (_bookends) _tips = Object.assign({}, _bookends, _tips || {});
    // Chapter levels are run by a ChapterRunner, which compiles the level's lines and banners
    // into tips of its own (see MODULE_ENGINE_PLAN.md).
    this.chapters = (_chapterLevel && typeof ChapterRunner !== 'undefined')
      ? new ChapterRunner(this, this.currentLevel) : null;
    if (this.chapters) _tips = Object.assign({}, _tips || {}, this.chapters.tips);
    this.tutorial.setLevelTips(_tips);
    if (BENCHMARK.pending) this.tutorial.enabled = false;   // benchmark runs clean
    this.tutorial.init();

    // Module levels: place the family, egg, food, storms and eagle, and start the story.
    if (this.module) this.module.setup();
    // Chapter levels: open the first chapter (its tools, focus, goals and opening words).
    if (this.chapters) this.chapters.start();

    // Benchmark: start an armed run; a reload mid-run abandons the old one
    if (BENCHMARK.pending) BENCHMARK.start(this);
    else if (BENCHMARK.active) BENCHMARK.cancel();

    if (audioManager) audioManager.playBackground();
  }

  isInGameArea(mx, my) {
    if (CONFIG.fullscreen && this.terrain) {
      return mx >= CONFIG.viewX &&
             mx < CONFIG.viewX + this.terrain.mapWidth * CONFIG.viewZoom &&
             my >= CONFIG.viewY &&
             my < CONFIG.viewY + this.terrain.mapHeight * CONFIG.viewZoom;
    }
    return mx >= CONFIG.gameAreaX &&
           mx < CONFIG.gameAreaX + CONFIG.gameAreaWidth &&
           my >= CONFIG.gameAreaY &&
           my < CONFIG.gameAreaY + CONFIG.gameAreaHeight;
  }

  toggleFullscreen() {
    touchSound('view');
    CONFIG.fullscreen = !CONFIG.fullscreen;
    this._updateViewTransform();
  }

  // Fixed 3D view (plan-oblique). Toggled with V. The relief terrain is baked
  // lazily on the first switch (a one-time hitch), then cached; entities are
  // billboarded onto it. No view-transform change is needed because K+liftFrac≈1
  // keeps the standing terrain inside the flat map's rect.
  toggleView3D() {
    if (!this.terrain) return;
    // The 3D view is GL-only (the CPU relief path is broken); in Classic 2D there is nothing
    // to toggle to, so keep top-down and point the player at the graphics setting instead.
    if (!CONFIG.useGL) {
      this._refuse("3D view needs Enhanced graphics", 'info');
      return;
    }
    touchSound('view');
    CONFIG.view3D = !CONFIG.view3D;
    this._configureProjection();
    this.addNotification(CONFIG.view3D ? "3D view" : "Top-down view", 'info');
  }

  // Point Projection at the current map + authored pitch/lift, and mirror the
  // 3D flag onto Projection.relief (the master switch the bake + billboards read).
  _configureProjection() {
    if (typeof Projection === 'undefined' || !this.terrain) return;
    Projection.configure(Object.assign(VIEW_ANGLE.shown(), {
      mapWidth: this.terrain.mapWidth,
      mapHeight: this.terrain.mapHeight
    }));
    // Relief (plan-oblique 3D) is GL-only: never enable it in Classic 2D, whose relief bake
    // is broken. This is the single master switch the bake, billboards and pointer maths read,
    // so gating it here keeps every consumer top-down in Classic 2D even if view3D drifts true.
    Projection.relief = !!CONFIG.view3D && !!CONFIG.useGL;
  }

  // Screen (canvas) point → world point, honouring the 3D projection so clicks
  // and placement previews land on the ground under the cursor. In 2D this is the
  // plain inverse of the view transform; in 3D it also inverts the plan-oblique
  // lift via Projection.screenToWorld (iterative, off the per-frame path).
  _pointerWorld(mx, my) {
    const invZoom = 1 / CONFIG.viewZoom;
    const px = (mx - CONFIG.viewX) * invZoom;
    const py = (my - CONFIG.viewY) * invZoom;
    const o = YEAR_VIEW.off;   // (the view may still be on its way to this window)
    if (CONFIG.view3D && typeof Projection !== 'undefined' && Projection.relief) {
      const p = Projection.screenToWorld(px, py, (x, y) => this.terrain.paintElevationAt(x + o.x, y + o.y));
      return { x: p.x + o.x, y: p.y + o.y };
    }
    return { x: px + o.x, y: py + o.y };
  }

  // Paint-space y for a world point: where a thing standing at (x, y) is drawn. In 2D this
  // is just y; in 3D it lifts onto the relief so placement rings and ghosts sit on the
  // ground like the billboarded cast. Used only by previews.
  _groundPaintY(x, y) {
    if (CONFIG.view3D && typeof Projection !== 'undefined' && Projection.relief) {
      return Projection.groundY(y, this.terrain.paintElevationAt(x, y));
    }
    return y;
  }

  // Recomputes the active render transform. Normal mode: the classic
  // game-area placement. Fullscreen: the map scaled to COVER the whole canvas
  // (no letterbox), centred, with the HUD drawn as an overlay. Because the map
  // aspect (sized to the docked game area) rarely matches the canvas — most
  // visibly in portrait, where the map is much narrower — a fit-to-contain
  // (min) would leave bars on the constraining axis. Using COVER (max) fills
  // the canvas edge-to-edge and crops the map's longer axis instead (in
  // portrait: the top/bottom alps + shore fringe, which the cast rarely uses).
  // In landscape the two are near-identical, so this is imperceptible there.
  _updateViewTransform() {
    const b = this._baseView();
    CONFIG.viewZoom = b.z;
    CONFIG.viewX = b.x;
    CONFIG.viewY = b.y;

    // Camera: magnify about its focus, holding the focus at the viewport anchor. Clamped to
    // the base framing's footprint, so a zoomed view never shows past the map's edge.
    const cam = this.camera;
    if (cam && cam.zoom > 1.0001 && this.terrain) {
      const mw = this.terrain.mapWidth, mh = this.terrain.mapHeight;
      const v = this._viewport();
      const z = b.z * cam.zoom;
      const x = v.x + v.w * cam.ax - cam.cx * z;
      const y = v.y + v.h * cam.ay - cam.cy * z;
      CONFIG.viewZoom = z;
      CONFIG.viewX = Math.min(b.x, Math.max(b.x + mw * b.z - mw * z, x));
      CONFIG.viewY = Math.min(b.y, Math.max(b.y + mh * b.z - mh * z, y));
    }
  }

  // The camera-free framing (zoom + top-left, canvas px) described above.
  _baseView() {
    if (CONFIG.fullscreen && this.terrain) {
      const z = Math.max(CONFIG.canvasWidth / this.terrain.mapWidth,
                         CONFIG.canvasHeight / this.terrain.mapHeight);
      return { z,
               x: Math.round((CONFIG.canvasWidth - this.terrain.mapWidth * z) / 2),
               y: Math.round((CONFIG.canvasHeight - this.terrain.mapHeight * z) / 2) };
    }
    return { z: CONFIG.zoom, x: CONFIG.gameAreaX, y: CONFIG.gameAreaY };
  }

  // The canvas rect the world pass clips to: the map's on-screen footprint in fullscreen,
  // else the game area (extendDown: on down under the bottom bar, for windowed 3D's near
  // over-scan). Not (viewX, viewY): a camera offset moves those off the game area.
  _worldClip(extendDown = false) {
    if (CONFIG.fullscreen) {
      return { x: CONFIG.viewX, y: CONFIG.viewY,
               w: this.terrain.mapWidth * CONFIG.viewZoom, h: this.terrain.mapHeight * CONFIG.viewZoom };
    }
    return { x: CONFIG.gameAreaX, y: CONFIG.gameAreaY, w: CONFIG.gameAreaWidth,
             h: extendDown ? CONFIG.canvasHeight - CONFIG.gameAreaY : CONFIG.gameAreaHeight };
  }

  // The canvas rect the play area shows in: the whole canvas in fullscreen, else the game area.
  _viewport() {
    return CONFIG.fullscreen
      ? { x: 0, y: 0, w: CONFIG.canvasWidth, h: CONFIG.canvasHeight }
      : { x: CONFIG.gameAreaX, y: CONFIG.gameAreaY, w: CONFIG.gameAreaWidth, h: CONFIG.gameAreaHeight };
  }

  // ---- Camera ----------------------------------------------------------------------------
  // A render-only zoom/focus over the base framing. zoom 1 is the classic view; above 1 it
  // magnifies about (cx, cy), a PAINT-space point (world x, relief-lifted y; see
  // _groundPaintY), held at the anchor (ax, ay), fractions of the play viewport. Groundwork
  // for a player-driven zoom/pan camera; today it frames the Free Play opening shot and
  // eases out as a loop widens the country.
  _resetCamera() {
    this.camera = { zoom: 1, cx: 0, cy: 0, ax: 0.5, ay: 0.5, tween: null };
    this._camHist = null; this._hatchCam = null;
    this._selected = null; this._follow = false; this._huntCam = null; this._panCand = null;   // (the player's camera)
    this._huntCamRest = 0;
    this._catchCaption = null; this._bigQueue = [];
  }

  // Ease the camera to `target` ({ zoom, cx, cy, ax, ay }; omitted keys hold) over `frames`
  // real frames, so it moves while the sim is paused (e.g. under a tutorial tip).
  cameraTo(target, frames = 90) {
    if (!this.camera) this._resetCamera();
    const c = this.camera, v = this._viewport();
    const ax = (target.ax != null) ? target.ax : c.ax;
    const ay = (target.ay != null) ? target.ay : c.ay;
    // Start from exactly the current view: the paint point now under the target's anchor.
    const pointUnder = (z, x, y) => ({ cx: (v.x + v.w * ax - x) / z, cy: (v.y + v.h * ay - y) / z });
    const from = Object.assign({ zoom: c.zoom, ax, ay },
                               pointUnder(CONFIG.viewZoom, CONFIG.viewX, CONFIG.viewY));
    const to = Object.assign({}, from, target);
    // Easing home with no focus given: end on the point the base view holds at the anchor,
    // so the move lands exactly on the classic framing.
    if (to.zoom <= 1.0001 && target.cx == null) {
      const b = this._baseView();
      Object.assign(to, pointUnder(b.z, b.x, b.y));
    }
    const lz0 = Math.log(Math.max(1e-4, from.zoom)), lz1 = Math.log(Math.max(1e-4, to.zoom));
    // A big change of scale takes its time, whatever the caller asked: about 1.25 s for each
    // doubling, so a close-in never lurches. (A cut, 1 or 2 frames, stays a cut.)
    const cutTo = frames <= 2;
    frames = cutTo ? Math.max(1, frames) : Math.max(frames, Math.round(Math.abs(lz1 - lz0) * 108));
    // A move that cuts into another (or into the view following a bird) carries on at the speed
    // the view was already moving, rather than stopping dead and starting again: the view's
    // rate of change over the last frame, under this move's anchor, is the ease's starting
    // slope (capped so it can't fling the view far past where it is going).
    const v0 = { lz: 0, cx: 0, cy: 0 };
    const h = this._camHist;
    if (!cutTo && h && h.length === 2 && frameCount - h[1].f <= 2) {
      const p1 = pointUnder(h[1].z, h[1].x, h[1].y), p0 = pointUnder(h[0].z, h[0].x, h[0].y);
      const rate = { lz: Math.log(h[1].z / h[0].z), cx: p1.cx - p0.cx, cy: p1.cy - p0.cy };
      const span = { lz: lz1 - lz0, cx: to.cx - from.cx, cy: to.cy - from.cy };
      const floor = { lz: 0.04, cx: 12, cy: 12 };
      // (A cut, not a move: a new level, a resized window. Nothing to carry on from.)
      const cut = Math.abs(rate.lz) > 0.12 || Math.hypot(rate.cx, rate.cy) > 40;
      if (!cut) for (const k in v0) {
        const cap = Math.max(Math.abs(span[k]) * 1.5, floor[k]);
        v0[k] = Math.max(-cap, Math.min(cap, rate[k] * frames));
      }
    }
    Object.assign(c, from);
    c.tween = { from, to, lz0, lz1, v0, t: 0, frames };
  }

  // Advance a camera ease by one frame (called from render) and re-fit the view. The ease is a
  // quintic Hermite curve: it leaves at the slope the view already had (v0; none from rest) and
  // arrives at rest, with no sudden change of pace at either end.
  _updateCamera() {
    const c = this.camera;
    if (c && c.tween) {
      const tw = c.tween;
      tw.t = Math.min(1, tw.t + 1 / tw.frames);
      const s = tw.t, s3 = s * s * s, s4 = s3 * s, s5 = s4 * s;
      const h0 = 1 - 10 * s3 + 15 * s4 - 6 * s5, hv = s - 6 * s3 + 8 * s4 - 3 * s5, h1 = 1 - h0;
      const ease = (a, b, v) => h0 * a + h1 * b + hv * v;
      // (Zoom eases in log space, so the scale changes at an even rate.)
      c.zoom = Math.exp(ease(tw.lz0, tw.lz1, tw.v0.lz));
      c.cx = ease(tw.from.cx, tw.to.cx, tw.v0.cx);
      c.cy = ease(tw.from.cy, tw.to.cy, tw.v0.cy);
      c.ax = tw.to.ax; c.ay = tw.to.ay;
      if (tw.t >= 1) {
        c.tween = null;
        if (tw.normalise) { this._updateViewTransform(); this._normaliseCamera(); }
      }
      this._updateViewTransform();
    }
    // The last two views shown, for the next ease's starting slope (see cameraTo).
    if (typeof frameCount !== 'undefined') {
      const h = this._camHist || (this._camHist = []);
      if (!h.length || h[h.length - 1].f !== frameCount) {
        h.push({ z: CONFIG.viewZoom, x: CONFIG.viewX, y: CONFIG.viewY, f: frameCount });
        if (h.length > 2) h.shift();
      }
    }
  }

  // A story egg's hatching (Egg.hatchScene; the simulation calls this): as it starts to rock
  // and crack, the camera closes in on the nest, as the modules' did; when the chick is out (or
  // the egg is lost) it eases back to where the view was. A moment on the chick may take the
  // view in between; it returns to the same place.
  onHatchScene(egg, phase) {
    if (phase === 'start') {
      if (this._hatchCam || this.state !== GAME_STATE.PLAYING) return;
      const c = this.camera, v = c ? (c.tween ? c.tween.to : c) : null;
      // (Over a hunt's view, back to where the view was before the hunt took it.)
      const hb = this._huntCam && this._huntCam.back;
      this._hatchCam = { egg, back: hb ? (hb.zoom > 1.0001 ? { zoom: hb.zoom, cx: hb.cx, cy: hb.cy, ax: 0.5, ay: 0.5 } : { zoom: 1 })
        : (v && v.zoom > 1.0001) ? { zoom: v.zoom, cx: v.cx, cy: v.cy, ax: v.ax, ay: v.ay } : { zoom: 1 } };
      this._huntCam = null;
      this._follow = false;
      this.cameraTo({ zoom: Math.max(2.8, v ? v.zoom : 1), cx: egg.pos.x, cy: this._groundPaintY(egg.pos.x, egg.pos.y),
                      ax: 0.5, ay: 0.5 }, 110);
      return;
    }
    const hc = this._hatchCam;
    if (!hc || hc.egg !== egg) return;
    this._hatchCam = null;
    this.cameraTo(hc.back, 120);
  }

  // ==========================================================================================
  // THE PLAYER'S CAMERA (levels with `userCamera: true`)
  // ==========================================================================================
  // Built on the render-only camera above, so none of it touches the simulation:
  //   zoomStep(±1)        the + and - buttons (and keys): 1x, 1.5x, 2.25x, 3.2x
  //   zoomWheel(delta)    the mouse wheel, about the pointer
  //   a drag on the land  pans, when zoomed in and nothing is in hand (_updatePan)
  //   a tap on an animal  selects it: a ring, a label saying who it is (its describe()), and
  //                       the view follows it; a second tap lets it go (selectAnimal)
  //   a hunt              with mechanics.huntCamera, when zoomed in elsewhere, the view eases to
  //                       an eagle starting on a focus animal and back when it is over
  // Each costs a few numbers a frame. The Stories' directors and a chapter's moments own the
  // camera while they run, and the player's controls stand down (userCameraOn).
  userCameraOn() {
    return !!(this.currentLevel && this.currentLevel.userCamera) && !this.module &&
      !(this.chapters && this.chapters.moment) && !this._yearTransition && !this._introShot &&
      (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED);
  }

  // The zoom the camera is at, or is easing to.
  _zoomGoal() { const c = this.camera; return (c && c.tween) ? c.tween.to.zoom : (c ? c.zoom : 1); }

  // The paint point now at the middle of the play viewport.
  _viewCentre() {
    const v = this._viewport();
    return { cx: (v.x + v.w / 2 - CONFIG.viewX) / CONFIG.viewZoom, cy: (v.y + v.h / 2 - CONFIG.viewY) / CONFIG.viewZoom };
  }

  // After the view has been clamped to the land's edge, make the camera's own focus agree with
  // what is on screen (anchored at the middle), so the next move starts from what the player sees.
  _normaliseCamera() {
    const c = this.camera;
    if (!c || c.zoom <= 1.0001) return;
    Object.assign(c, this._viewCentre(), { ax: 0.5, ay: 0.5 });
  }

  // Whether a world point is on screen, inside the viewport shrunk by `margin` (a fraction).
  _inView(pos, margin = 0) {
    const v = this._viewport();
    const sx = CONFIG.viewX + pos.x * CONFIG.viewZoom;
    const sy = CONFIG.viewY + this._groundPaintY(pos.x, pos.y) * CONFIG.viewZoom;
    return sx > v.x + v.w * margin && sx < v.x + v.w * (1 - margin) &&
           sy > v.y + v.h * margin && sy < v.y + v.h * (1 - margin);
  }

  zoomStep(dir) {
    if (!this.userCameraOn()) return;
    const cur = this._zoomGoal();
    let i = 0;
    for (let k = 0; k < USER_ZOOMS.length; k++) if (Math.abs(USER_ZOOMS[k] - cur) < Math.abs(USER_ZOOMS[i] - cur)) i = k;
    // (From between two steps, as the wheel leaves it, a press goes to the next step that way.)
    if (dir > 0 && USER_ZOOMS[i] > cur + 0.01) i--;
    if (dir < 0 && USER_ZOOMS[i] < cur - 0.01) i++;
    const z = USER_ZOOMS[Math.max(0, Math.min(USER_ZOOMS.length - 1, i + dir))];
    if (Math.abs(z - cur) < 0.01) return;
    touchSound('tick');     // (a step; the wheel, which glides, stays silent)
    this._huntCam = null;   // the player has the camera
    const f = (this._follow && this._selected && this._selected.alive) ? this._selected : null;
    if (z <= 1.0001) this.cameraTo({ zoom: 1 }, 30);
    else if (f) this.cameraTo({ zoom: z, cx: f.pos.x, cy: this._groundPaintY(f.pos.x, f.pos.y), ax: 0.5, ay: 0.5 }, 30);
    else this.cameraTo({ zoom: z, ax: 0.5, ay: 0.5 }, 30);
  }

  // The wheel: zoom smoothly about the pointer (canvas point mx, my). Each notch eases (a short
  // move from the zoom the last one was heading for), so a run of notches glides rather than
  // stepping; the point under the pointer stays put.
  zoomWheel(delta, mx, my) {
    if (!this.userCameraOn() || !this.isInGameArea(mx, my)) return false;
    const z0 = this._zoomGoal();
    const z = Math.max(1, Math.min(USER_ZOOMS[USER_ZOOMS.length - 1], z0 * Math.exp(-delta * 0.0015)));
    if (Math.abs(z - z0) < 0.001) return true;
    this._huntCam = null;
    const v = this._viewport();
    const ax = (mx - v.x) / v.w, ay = (my - v.y) / v.h;
    if (z <= 1.0001) { this.cameraTo({ zoom: 1, ax, ay }, 18); return true; }
    const px = (mx - CONFIG.viewX) / CONFIG.viewZoom, py = (my - CONFIG.viewY) / CONFIG.viewZoom;
    this.cameraTo({ zoom: z, cx: px, cy: py, ax, ay }, 18);
    this.camera.tween.normalise = true;   // (anchored back at the middle once it lands)
    return true;
  }

  // The animal drawn nearest a world point, within a finger's width (`px`, screen px at the whole
  // land's zoom): a moa, a bird or an eagle.
  _animalAt(tx, ty, px = ANIMAL_TAP_REACH) {
    const sim = this.simulation;
    if (!sim) return null;
    const reach = px / Math.sqrt(Math.max(1, this.camera ? this.camera.zoom : 1));
    let best = null, bestD = reach * reach;
    const look = (list) => {
      if (!list) return;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e.alive || !e.pos) continue;
        const dx = e.pos.x - tx, dy = e.pos.y - ty, d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = e; }
      }
    };
    look(sim.moas); look(sim.eagles);
    for (const k in (sim.otherEntities || {})) look(sim.otherEntities[k]);
    return best;
  }

  // Select an animal: it is ringed and labelled, and the view follows it (closing in on it
  // first when the whole land was in view).
  selectAnimal(e) {
    if (!e || !e.alive) return;
    this._selected = e;
    this._follow = true;
    this._huntCam = null;
    touchSound('animal');
    if (this.tutorial) this.tutorial.fireEvent(TUTORIAL_EVENTS.ANIMAL_SELECTED, { animal: e, speciesKey: e.speciesKey || (e.hunting !== undefined ? 'haasts_eagle' : '') });
    const cur = this._zoomGoal();
    const z = cur <= 1.05 ? USER_ZOOMS[2] : cur;
    this.cameraTo({ zoom: z, cx: e.pos.x, cy: this._groundPaintY(e.pos.x, e.pos.y), ax: 0.5, ay: 0.5 }, 40);
  }

  clearSelection() { this._selected = null; this._follow = false; }

  // A tap on the land of a userCamera level, decided on release: on an animal, select it (or
  // let it go if it was the one selected); else on a plant, rustle it as a tap always has. In the
  // Storms mode a tap on open land calls the year's storm instead, and in the Follow mode only an
  // animal takes a tap, from a little further off. Where the level has a Follow mode, an animal
  // is picked out (and followed) only in it (canFollow).
  _tapAt(pc) {
    if (pc.call) { STORM_SKY.call(this, pc.tx, pc.ty); return; }
    const e = this.canFollow() ? this._animalAt(pc.tx, pc.ty, pc.follow ? FOLLOW_TAP_REACH : ANIMAL_TAP_REACH) : null;
    if (e) { if (this._selected === e) { touchSound('release'); this.clearSelection(); } else this.selectAnimal(e); return; }
    if (pc.plantTap) this._tapPlant(pc.tx, pc.ty);
  }

  // ---- The Storms and Follow modes (mechanics.skyStorms, mechanics.followMode) --------------
  // Two buttons (GameUI.renderModeButtons): STORMS, a circle right of the toolbar, and Follow at the
  // bottom left of the land. One mode at a time.
  // Storms: a press on a storm lifts it (drag it, or tap where it should go: its moveCost), and a
  // tap on open land calls the year's storm (STORM_SKY.call). Esc or the button puts it away, and
  // so does taking up a tool. Follow: a tap only picks out an animal to follow (_tapAt), so a tap
  // meant for a bird can't shake, sprout or lift the plant beside it. It stays on until turned off.
  // Following is the Follow mode's alone: outside it a tap on an animal does nothing, and turning
  // the mode off (or Storms on) lets go of the animal followed (canFollow, _endFollowMode).
  stormModeOn() { return !!this.stormMode && typeof STORM_SKY !== 'undefined' && STORM_SKY.on(); }
  followModeOn() { return !!this.followMode && typeof LEVEL_MECHANICS !== 'undefined' && !!LEVEL_MECHANICS.followMode; }
  // Whether a tap may pick out an animal to follow: on a level with a Follow mode, only in it; on
  // another userCamera level (no Follow button), always, as before.
  canFollow() {
    const gated = typeof LEVEL_MECHANICS !== 'undefined' && !!LEVEL_MECHANICS.followMode;
    return !gated || this.followModeOn();
  }
  // The Follow mode has just gone off: stop following, and drop the ring and the chip.
  _endFollowMode() {
    if (this._selected) this.clearSelection();
  }

  toggleStormMode(on = !this.stormMode) {
    if (on && !(typeof STORM_SKY !== 'undefined' && STORM_SKY.on())) return;
    if (!!this.stormMode === on) return;
    this.stormMode = on;
    if (on) {
      if (this.followMode) { this.followMode = false; this._endFollowMode(); }
      if (this.selectedPlaceable) this.cancelPlacement();
      if (this.movingPlaceable && this.movingPlaceable.type !== 'Storm') this.cancelMove();
      this._holdCandidate = null;
      const n = STORM_SKY.callsLeft(this);
      this.addNotification(n ? "Storms: tap the land to call a storm" : "Storms: press a storm to move it", 'info');
    } else if (this.movingPlaceable && this.movingPlaceable.type === 'Storm') {
      this.cancelMove();
    }
    touchSound(on ? 'press' : 'back');
  }

  toggleFollowMode(on = !this.followMode) {
    if (!!this.followMode === on) return;
    this.followMode = on;
    if (on) {
      this.stormMode = false;
      if (this.selectedPlaceable) this.cancelPlacement();
      this.cancelMove();
      this._holdCandidate = null;
      this._sproutPress = null;
      this.addNotification("Follow: tap an animal", 'info');
    } else {
      this._endFollowMode();
    }
    touchSound(on ? 'press' : 'back');
  }

  // A press on the land in the Storms mode: on a storm (anywhere under it), lift it, to be dragged
  // or tapped down; on open land, the tap that may call a storm (decided on release, as a pan
  // when zoomed in may start there too).
  _stormModePress(mx, my, tx, ty) {
    if (this._yearTransition) return;   // (the view is moving on to the next place)
    const s = this.simulation && this.simulation.stormAt(tx, ty, 6, 1);
    if (s) {
      this._beginMove(s);
      if (this.movingPlaceable === s) this._moveDrag = { p: s, x0: mx, y0: my };
      return;
    }
    if (this.userCameraOn()) this._panCand = { x0: mx, y0: my, lx: mx, ly: my, tx, ty, active: false, held: false, plantTap: false, call: true };
    else STORM_SKY.call(this, tx, ty);
  }

  // A press on the land that moves more than a few pixels, with nothing in hand and the view
  // zoomed in, drags the land under the finger. (Called every real frame.)
  _updatePan() {
    const pc = this._panCand;
    if (!pc) return;
    if (!mouseIsPressed) return;   // (the release itself is handled in handleRelease)
    const s = spriteSS(), mx = mouseX / s, my = mouseY / s;
    const c = this.camera;
    if (!pc.active) {
      if (Math.hypot(mx - pc.x0, my - pc.y0) <= 14 || this.selectedPlaceable || this.movingPlaceable ||
          pc.held || c.zoom <= 1.0001) return;
      pc.active = true;
      this._holdCandidate = null;
      this._huntCam = null;
      this._follow = false;        // the player is looking round: stop following (the ring stays)
      c.tween = null;
      this._normaliseCamera();
      pc.lx = mx; pc.ly = my;
    }
    c.cx -= (mx - pc.lx) / CONFIG.viewZoom;
    c.cy -= (my - pc.ly) / CONFIG.viewZoom;
    pc.lx = mx; pc.ly = my;
    this._updateViewTransform();
    this._normaliseCamera();
  }

  // mechanics.huntCamera { focusOnly, zoomIn, maxZoom }: the view goes to a hunt.
  //   (always)   on a level with the player's camera, zoomed in elsewhere: when an eagle starts
  //              on a bird off screen, the view eases to frame hunter and hunted
  //   zoomIn     with the whole land in view (any level, the player's camera or not): the view
  //              closes in on the hunt, so the player sees what the Pouākai is after. It frames
  //              the hunted bird, and the eagle and the storm nearest the bird while they fit
  //              (maxZoom, 2 by default, down to 1.3), and follows the hunt as it goes
  //   focusOnly  only hunts of the focus species
  // Where the view was is remembered; _updateHuntCam eases back when the hunt is over. Not while
  // the player's hands are busy (a drag, an item being moved or placed), nor while something
  // else holds the camera (a story moment, a hatching, a year's turn, a chapter outside play).
  _huntCamCfg() {
    return (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS && LEVEL_MECHANICS.huntCamera) || null;
  }

  // Whether the hunt view may have the camera now.
  _huntCamFree() {
    if (this._hatchCam) return false;
    if (this.currentLevel && this.currentLevel.userCamera) return this.userCameraOn();
    // (A chapter with an empty toolbar is a story beat outside play: the finale, a taking.)
    const ch = this.chapters && this.chapters.cur;
    if (ch && ch.def && Array.isArray(ch.def.tools) && !ch.def.tools.length) return false;
    return !!this.currentLevel && !this.module && !(this.chapters && this.chapters.moment) &&
      !this._yearTransition && !this._introShot &&
      (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED);
  }

  _onHuntStart(eagle, target) {
    const H = this._huntCamCfg();
    if (!H || !eagle || !target || !target.pos || !this._huntCamFree()) return;
    if (H.focusOnly) {
      const focus = (this.chapters && this.chapters.focus) || this.freeplayFocus || [];
      if (!focus.includes(target.speciesKey)) return;
    }
    if (this._huntCam) { this._huntCam.eagle = eagle; this._huntCam.target = target; return; }   // the same hunt, its next bird
    if ((this._panCand && this._panCand.active) || this.movingPlaceable || this._moveDrag || this._toolDrag) return;
    const zoomIn = this._zoomGoal() <= 1.05;
    if (zoomIn) {
      if (!H.zoomIn) return;                                    // the whole land is in view already
    } else {
      if (!(this.currentLevel && this.currentLevel.userCamera)) return;   // (a script has the view close: leave it)
      if (this.selectedPlaceable) return;
      if (this._inView(target.pos, 0.12) && this._inView(eagle.pos, 0.04)) return;               // already on screen
    }
    this._huntCam = { eagle, target, frames: 0, quiet: 0, zoomIn,
                      back: Object.assign({ zoom: this._zoomGoal(), follow: this._follow }, this._viewCentre()) };
    this._follow = false;
    this._frameHunt(this._huntCam, zoomIn ? 70 : 45);
  }

  // The view a hunt wants: { zoom, cx, cy } (paint space).
  _huntFraming(hc) {
    const e = hc.eagle, t = hc.target, v = this._viewport(), b = this._baseView();
    const pt = (p) => ({ x: p.x, y: this._groundPaintY(p.x, p.y) });
    const fit = (pts, pad) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      return { zoom: Math.min(v.w * 0.8 / (x1 - x0 + pad), v.h * 0.8 / (y1 - y0 + pad)) / b.z,
               cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
    };
    if (!hc.zoomIn) {
      const f = fit([pt(e.pos), pt(t.pos)], 170);
      return { zoom: Math.max(1.15, Math.min(Math.max(1.5, hc.back.zoom), f.zoom)), cx: f.cx, cy: f.cy };
    }
    // Closing in from the whole land: the hunted bird, then the eagle, then the storm nearest the
    // bird (the player's answer to the hunt), each while the view can still hold them all.
    const H = this._huntCamCfg() || {}, hi = H.maxZoom || 2, lo = 1.3;
    const pts = [pt(t.pos)];
    const more = [];
    if (e && e.alive && e.pos) more.push(pt(e.pos));
    const sim = this.simulation;
    let storm = null, sd = 260;
    if (sim) for (const p of sim.placeables) {
      if (!p.alive || p.type !== 'Storm') continue;
      const d = Math.hypot(p.pos.x - t.pos.x, p.pos.y - t.pos.y);
      if (d < sd) { sd = d; storm = p; }
    }
    if (storm) more.push(pt(storm.pos));
    for (const p of more) if (fit([...pts, p], 150).zoom >= lo) pts.push(p);
    const f = fit(pts, 150);
    return { zoom: Math.max(lo, Math.min(hi, f.zoom)), cx: f.cx, cy: f.cy };
  }

  _frameHunt(hc, frames) {
    const f = this._huntFraming(hc);
    this.cameraTo({ zoom: f.zoom, cx: f.cx, cy: f.cy, ax: 0.5, ay: 0.5 }, frames);
  }

  _updateHuntCam(hc) {
    hc.frames++;
    const e = hc.eagle, live = e.alive && e.hunting;
    const t = (live && e.target && e.target.alive) ? e.target : null;
    if (t) { hc.target = t; hc.quiet = 0; } else hc.quiet++;
    const over = !live || hc.quiet > 90 || hc.frames > 60 * 25 || !hc.target || !hc.target.pos;
    // (A hunt that ends in a catch holds on it a moment, under the catch's words, before easing out.)
    if (!over) hc.endAt = null;
    else if (hc.endAt == null) hc.endAt = frameCount + (hc.target && !hc.target.alive ? 75 : 0);
    if (over && hc.frames > 90 && frameCount >= hc.endAt) {
      // Back to where the view was (or to the animal it was following).
      this._huntCam = null;
      this._huntCamRest = frameCount + 90;   // (a breath before the next hunt takes the view)
      const b = hc.back, f = (b.follow && this._selected && this._selected.alive) ? this._selected : null;
      this._follow = !!f;
      if (f) this.cameraTo({ zoom: b.zoom, cx: f.pos.x, cy: this._groundPaintY(f.pos.x, f.pos.y), ax: 0.5, ay: 0.5 }, 60);
      else if (b.zoom <= 1.0001) this.cameraTo({ zoom: 1 }, 80);
      else this.cameraTo({ zoom: b.zoom, cx: b.cx, cy: b.cy, ax: 0.5, ay: 0.5 }, 60);
      return;
    }
    const c = this.camera, tt = hc.target;
    // (Held still while the player sets something down, so the land doesn't slide under the tap.)
    if (c.tween || !tt || !tt.pos || this.movingPlaceable || this._moveDrag || this._toolDrag) return;
    if (hc.zoomIn) {
      // Follow the hunt: ease toward its framing, the zoom as well as the middle.
      const f = this._huntFraming(hc);
      c.zoom = Math.exp(Math.log(c.zoom) + (Math.log(f.zoom) - Math.log(c.zoom)) * 0.03);
      c.cx += (f.cx - c.cx) * 0.05; c.cy += (f.cy - c.cy) * 0.05; c.ax = c.ay = 0.5;
    } else {
      const mx = (e.pos.x + tt.pos.x) / 2;
      const my = (this._groundPaintY(e.pos.x, e.pos.y) + this._groundPaintY(tt.pos.x, tt.pos.y)) / 2;
      c.cx += (mx - c.cx) * 0.08; c.cy += (my - c.cy) * 0.08; c.ax = c.ay = 0.5;
    }
    this._updateViewTransform();
  }

  // A catch, on a level whose camera goes to hunts (mechanics.huntCamera): the hunt view has
  // drawn the eye to it, so it is said in words over the play area for a few seconds
  // (_renderCatchCaption), in place of the simulation's own notification. Returns whether it
  // was said. (The simulation calls this from handleEagleCatch and handleEagleCatchFlyer.)
  _onEagleCatch(eagle, prey) {
    if (!this._huntCamCfg() || !prey) return false;
    this.sayBig(`The Pouākai took ${this._preyWords(prey)}`, 'catch');
    return true;
  }

  // Say a line large over the play area (the catch's style), for CATCH_CAPTION_MS. One at a time:
  // a line said while another shows waits its turn. `tone`: a key of BIG_WORDS_COL. (A place's name
  // goes before the rest, and waits for the tips that open the year to be read: _renderCatchCaption.)
  sayBig(text, tone = 'catch') {
    if (!this._bigQueue) this._bigQueue = [];
    if (tone === 'place') { this._bigQueue = this._bigQueue.filter(b => b.tone !== 'place'); this._bigQueue.unshift({ text, tone }); this._placeHeld = frameCount; return; }
    if (this._bigQueue.length < 4) this._bigQueue.push({ text, tone });
    if (typeof QUADRANTS !== 'undefined' && QUADRANTS.note) QUADRANTS.note(text);   // (the second screen's list)
  }

  // Who was taken, in words: a named bird by its title, else "a" or "an" and its kind.
  _preyWords(p) {
    const ch = this.chapters;
    if (ch && p.castName && ch.castDefs && ch.castDefs[p.castName]) return ch.castDefs[p.castName].title;
    const name = this._freeplaySpeciesName(p.speciesKey) || 'bird';
    return (/^[aeiouāēīōū]/i.test(name) ? 'an ' : 'a ') + name;
  }

  // The catch's words, over the top of the play area, fading in and out (CATCH_CAPTION_MS).
  _renderCatchCaption() {
    let c = this._catchCaption;
    if (c && millis() - c.t0 > (BIG_WORDS_MS[c.tone] || CATCH_CAPTION_MS)) c = this._catchCaption = null;
    if (!c && this._bigQueue && this._bigQueue.length) {
      if (this._bigQueue[0].tone === 'place') {
        // (A tip opens a frame or two into the year: half a second clear of one, first.)
        const tip = this.tutorial && this.tutorial.currentTip;
        if (this.state !== GAME_STATE.PLAYING || (tip && !tip.banner)) this._placeHeld = frameCount;
        if (frameCount - this._placeHeld < 30) return;
      }
      const n = this._bigQueue.shift();
      c = this._catchCaption = { text: n.text, tone: n.tone, t0: millis() };
    }
    if (!c) return;
    const t = millis() - c.t0, ms = BIG_WORDS_MS[c.tone] || CATCH_CAPTION_MS;
    const a = 255 * Math.min(1, t / 250, (ms - t) / 450);
    const area = this.tutorial && this.tutorial.playArea ? this.tutorial.playArea()
      : { x: 0, y: 0, w: CONFIG.canvasWidth, h: CONFIG.canvasHeight };
    const size = 34 * (BIG_WORDS_SIZE[c.tone] || 1) * (typeof TIP_PANEL_SCALE !== 'undefined' ? TIP_PANEL_SCALE : 1) * (CONFIG.portrait ? 0.8 : 1);
    push();
    if (typeof FreckleFace !== 'undefined') textFont(FreckleFace);
    textSize(size);
    // (A long line is shrunk to fit the play area's width.)
    const fit = Math.min(1, area.w * 0.92 / Math.max(1, textWidth(c.text)));
    if (fit < 1) textSize(size * fit);
    textAlign(CENTER, CENTER);
    stroke(12, 22, 16, a * 0.9);
    strokeWeight(size * fit * 0.14);
    strokeJoin(ROUND);
    const col = BIG_WORDS_COL[c.tone] || BIG_WORDS_COL.catch;
    fill(col[0], col[1], col[2], a);
    // (Below the Nest Raid panel when it hangs under the season dial: UI.renderFullscreenOverlay.)
    const clear = this._hudTopClear && this._hudTopClear.f >= frameCount - 1 ? this._hudTopClear.y + size : 0;
    // (A place's name is larger: lower, clear of the panels.)
    text(c.text, area.x + area.w * 0.5, Math.max(area.y + area.h * (c.tone === 'place' ? 0.36 : 0.17), clear));
    pop();
  }

  // A level without the player's camera whose huntCamera zooms in: the hunt view alone. A hunt
  // that began while something else held the camera is taken up once it is free.
  _updateHuntOnly() {
    const H = this._huntCamCfg();
    if (!H || !H.zoomIn) { this._huntCam = null; return; }
    if (!this._huntCamFree()) return;    // (the hunt view waits while a moment, a hatching... has the view)
    if (this._huntCam) { this._updateHuntCam(this._huntCam); return; }
    const sim = this.simulation;
    if (!sim || frameCount < (this._huntCamRest || 0)) return;
    for (const e of sim.eagles || []) {
      if (!e.alive || !e.hunting || !e.target || !e.target.alive) continue;
      this._onHuntStart(e, e.target);
      if (this._huntCam) return;
    }
  }

  // Every real frame (from render, before the camera's own ease): the drag, the hunt, the follow.
  _updateUserCamera() {
    if (!this.currentLevel || !this.camera) return;
    if (!this.currentLevel.userCamera) { this._updateHuntOnly(); return; }
    if (this._selected && !this._selected.alive) this.clearSelection();
    if (!this.userCameraOn()) { this._panCand = null; return; }
    this._updatePan();
    if (this._huntCam) { this._updateHuntCam(this._huntCam); return; }
    const e = this._selected, c = this.camera;
    if (this._follow && e && !c.tween && c.zoom > 1.0001 && !(this._panCand && this._panCand.active)) {
      const ty = this._groundPaintY(e.pos.x, e.pos.y);
      c.cx += (e.pos.x - c.cx) * 0.1; c.cy += (ty - c.cy) * 0.1; c.ax = c.ay = 0.5;
      this._updateViewTransform();
    }
  }

  // The selected animal's ring and its label (who it is and how it is doing: its describe()).
  // Drawn in the world pass; the label grows less than the land does as the view closes in.
  _renderSelection() {
    const e = this._selected;
    if (!e || !e.alive || !e.pos || !this.currentLevel || !this.currentLevel.userCamera) return;
    const k = Math.pow(Math.max(1, this.camera ? this.camera.zoom : 1), -0.75);
    const x = e.pos.x, y = this._groundPaintY(e.pos.x, e.pos.y), sz = e.size || 12;
    push();
    // An animal with a sprite outline is outlined (EntitySprites.mark, drawn by its own render);
    // anything else keeps a ring round it.
    if (e.outlinable) EntitySprites.mark(e, Game.SELECT_OUTLINE);
    else {
      noFill();
      stroke(255, 236, 150, 170 + 60 * Math.sin(frameCount * 0.1));
      strokeWeight(1.5 * k);
      ellipse(x, y + 1, sz * 1.6 + 16 * k, sz * 0.8 + 8 * k);
    }
    const lines = [].concat(e.describe ? e.describe(this) : [], typeof NICHES !== 'undefined' ? NICHES.words(e) : []).filter(Boolean);
    if (lines.length) {
      textAlign(CENTER, BOTTOM);
      textSize(6.5 * k);
      let w = 0;
      for (const l of lines) w = Math.max(w, textWidth(l));
      const lh = 8.4 * k, h = lh * lines.length + 4 * k, top = y - sz - 12 * k - h;
      noStroke();
      fill(16, 22, 28, 215);
      rect(x - w / 2 - 5 * k, top, w + 10 * k, h, 3 * k);
      for (let i = 0; i < lines.length; i++) {
        if (i === 0) fill(255, 240, 170); else fill(226, 226, 214);
        text(lines[i], x, top + lh * (i + 1) + 1 * k);
      }
    }
    pop();
  }

  // Whether `type` could go at (x, y) right now: the ground, biome, forest and spacing rules
  // tryPlace enforces (not its cost or cooldowns).
  _canPlaceAt(type, x, y) {
    const def = this.activePlaceables && this.activePlaceables[type];
    if (!def || def.global || !this.terrain.canPlace(x, y)) return false;
    if (def.allowedBiomes && !def.allowedBiomes.includes(this.terrain.getBiomeAt(x, y).key)) return false;
    if (def.requiresNearForest && !this._nearForestOk(def, x, y)) return false;
    return this.canPlaceWithSpacing(x, y, type).allowed;
  }

  // Free Play opening shot: zoom in on one `speciesKey` moa beside a spot where `type` can
  // go, and mark the spot (renderIntroShotAboveUI). Started by the opening tutorial tip;
  // _endIntroShot eases back out when it closes.
  _beginIntroShot(speciesKey, type) {
    const sim = this.simulation, t = this.terrain;
    if (!sim || !t) return;
    const def = this.activePlaceables && this.activePlaceables[type];
    const radius = (def && def.radius) || 40;
    const mw = t.mapWidth, mh = t.mapHeight, edge = radius;
    // Each moa's spot: the first valid one on rings at a comfortable planting distance,
    // trying side-by-side first (a wide pair suits the landscape frame and keeps the pair
    // clear of the tip panel below).
    const ANGLES = [0, 180, 30, 150, 330, 210, 60, 120, 300, 240, 90, 270];
    const spotNear = (m) => {
      for (const r of [80, 60, 105]) {
        for (const deg of ANGLES) {
          const a = deg * Math.PI / 180;
          const x = m.pos.x + Math.cos(a) * r, y = m.pos.y + Math.sin(a) * r;
          if (x > edge && y > edge && x < mw - edge && y < mh - edge && this._canPlaceAt(type, x, y)) {
            return { x, y };
          }
        }
      }
      return null;
    };
    // Rank each moa: one with a spot first, then one standing in the item's own open country
    // (not lost under forest canopy), then the pair sitting furthest inside the map (so the
    // edge clamp doesn't push the framing off-centre).
    const openGround = (m) => !def || !def.allowedBiomes ||
      def.allowedBiomes.includes(t.getBiomeAt(m.pos.x, m.pos.y).key);
    let best = null;
    for (const m of sim.moas) {
      if (!m.alive || m.speciesKey !== speciesKey) continue;
      const spot = spotNear(m);
      const cx = spot ? (m.pos.x + spot.x) / 2 : m.pos.x;
      const cy = spot ? (m.pos.y + spot.y) / 2 : m.pos.y;
      const score = (spot ? 2e6 : 0) + (openGround(m) ? 1e6 : 0) + Math.min(cx, cy, mw - cx, mh - cy);
      if (!best || score > best.score) best = { moa: m, spot, score };
    }
    if (!best) return;

    const m = best.moa, s = best.spot;
    this._introShot = { moa: m, spot: s, type, radius };
    // Zoom so the moa + the spot's ring span about half the view's width (and under half its
    // height), framed a little above centre, clear of the tip panel below.
    const mPaintY = this._groundPaintY(m.pos.x, m.pos.y);
    const sPaintY = s ? this._groundPaintY(s.x, s.y) : mPaintY;
    const spanW = (s ? Math.abs(s.x - m.pos.x) : 0) + radius * 2;
    const spanH = (s ? Math.abs(sPaintY - mPaintY) : 0) + radius * 2;
    const v = this._viewport(), b = this._baseView();
    const zoom = constrain(Math.min(v.w * 0.55 / spanW, v.h * 0.42 / spanH) / b.z, 1.4, 2.4);
    this.cameraTo({ zoom, cx: s ? (m.pos.x + s.x) / 2 : m.pos.x, cy: (mPaintY + sPaintY) / 2,
                    ax: 0.5, ay: 0.36 }, 75);
  }

  // Close the opening shot: drop the marker and ease back out to the whole country.
  _endIntroShot() {
    if (!this._introShot) return;
    this._introShot = null;
    this.cameraTo({ zoom: 1 }, 100);
  }

  // The opening shot's subject, redrawn between the tutorial's dimming overlay and its panel
  // (the tip's renderAboveOverlay hook), in the world pass's clip + view transform: the framed
  // moa, and a pulsing ring with a ghost of the item on the spot to plant it.
  renderIntroShotAboveUI() {
    const shot = this._introShot;
    if (!shot) return;
    push();
    drawingContext.save();
    drawingContext.beginPath();
    const _clip = this._worldClip();
    drawingContext.rect(_clip.x, _clip.y, _clip.w, _clip.h);
    drawingContext.clip();
    translate(CONFIG.viewX, CONFIG.viewY);
    scale(CONFIG.viewZoom);

    if (shot.spot) {
      const def = this.activePlaceables && this.activePlaceables[shot.type];
      const col = speciesUIColor(toolColorKey(def));
      const pulse = 0.5 + 0.5 * Math.sin(frameCount * 0.08);
      const px = 1 / CONFIG.viewZoom;   // one screen pixel, in world units
      push();
      translate(shot.spot.x, this._groundPaintY(shot.spot.x, shot.spot.y));
      fill(col[0], col[1], col[2], 40 + 40 * pulse);
      stroke(col[0], col[1], col[2], 170 + 85 * pulse);
      strokeWeight(3 * px);
      drawingContext.setLineDash([10 * px, 7 * px]);
      const d = shot.radius * 2 * (1 + 0.06 * pulse);
      ellipse(0, 0, d, d);
      drawingContext.setLineDash([]);
      noStroke();
      if (def && this.ui) this.ui.renderPlaceableIcon(def, 0, 0, shot.radius * 0.6, shot.radius * 0.4, 130 + 60 * pulse);
      pop();
    }
    const m = shot.moa;
    if (m && m.alive) {
      // Billboarded like the sim's 3D pass: feet lifted onto the relief.
      push();
      translate(0, this._groundPaintY(m.pos.x, m.pos.y) - m.pos.y);
      m.render();
      pop();
    }

    drawingContext.restore();
    pop();
  }
  
  updateCachedCounts() {
    const moas = this.simulation.moas;
    let moaCount = 0, thrivingCount = 0;
    
    for (let i = 0; i < moas.length; i++) {
      if (moas[i].alive) {
        moaCount++;
        if (moas[i].hunger < 20) thrivingCount++;
      }
    }
    
    // Moa eggs only: this count backs the "all moa gone" loss check, and an
    // incubating EAGLE egg must not postpone that verdict on a moa-empty map.
    let eggCount = 0;
    const eggs = this.simulation.eggs;
    for (let i = 0; i < eggs.length; i++) {
      if (eggs[i].alive && eggs[i].offspringType !== 'eagle') eggCount++;
    }
    
    this._cachedMoaCount = moaCount;
    this._cachedEggCount = eggCount;
    this._cachedThrivingCount = thrivingCount;
  }
  
  getMoaPopulation() {
    return this._cachedMoaCount;
  }
  
  update(dt = 1) {
    this._watchAttempt();   // a win or loss this frame goes into the save with its seed
    // A journey tile's way on: the view pans across to the next tile (the world is cleared).
    if (this._journeyPan) { this._updateJourneyPan(dt); return; }
    if (this.state !== GAME_STATE.PLAYING && this.state !== GAME_STATE.PAUSED) return;
    // A module's "moment" (Free Play: a hatching, a catch) holds the whole world still while it
    // plays: no sim, no clock, no tips; only the moment's own timeline runs.
    // (A chapter level's moments do the same: see _storyMoment.)
    const _moment = this._storyMoment();
    if (_moment) { _moment.updateMoment(dt); return; }

    if (this.tutorial) this.tutorial.update(dt);
    this.updateHoldToMove(dt);   // like placement, works while paused
    if (this.state !== GAME_STATE.PLAYING) return;

    // A module's clock stops once its last goal is done (home), so the walk-off and pan to the
    // next area don't add to the time.
    if (!(this.module && this.module.clockStopped())) this.playTime += dt;
    if (this.playTime > this.maxPlayTime) this.maxPlayTime = this.playTime;

    // Free Play: track the year, and advance the deepening climate. The cycle (year)
    // drives the endless yearly goals; coldIndex is the glacial severity of the year,
    // which the season manager folds into its winter-end getters. Set BEFORE
    // seasonManager.update and simulation.update so this frame reads it.
    this.cycle = this.module ? this.module.cycle : Math.floor(this.playTime / (4 * CONFIG.seasonDuration));
    if (this._climateCfg) {
      this.coldIndex = ClimateDrift.severityOfCycle(this.cycle, this._climateCfg);
      this.seasonManager.coldIndex = this.coldIndex;
    }

    // Mast Year: a bought bumper year is live while cycle == its target. The season
    // manager folds it into forest growth + winter edibility; the simulation into the
    // fruit-birds' breeding. Set BEFORE seasonManager/simulation update so this frame reads it.
    const _mast = this._isMastYear();
    this.seasonManager.mastYear = _mast;
    this.simulation.mastYear = _mast;

    // (A module, or a chapter's holdSeason, can keep the season waiting.)
    const _seasonDt = this.module ? this.module.seasonStep(dt) : (this.chapters ? this.chapters.seasonStep(dt) : dt);
    if (this.seasonManager.update(_seasonDt)) this.onSeasonChange();

    this.simulation.update(this.mauri, dt);
    // A raid at a nest counts down to its roll (mauri_raid.js).
    if (typeof RAIDS !== 'undefined') RAIDS.update(this, dt);
    // The quadrants out of view live on too (mauri_quadrants.js; mechanics.livingQuadrants).
    if (typeof QUADRANTS !== 'undefined') QUADRANTS.tick(this, dt);
    // The sky keeps a storm up over the land in view (mauri_skies.js; mechanics.skyStorms).
    if (typeof STORM_SKY !== 'undefined') STORM_SKY.tick(this);
    // Module levels: the story moves on after the birds have moved.
    if (this.module) this.module.update(dt);
    // Chapter levels: the chapter reacts to what the birds just did, and checks its goals.
    if (this.chapters) this.chapters.update(dt);
    // Extended species voices: fade highlight tracks in/out and crossfade the kākāpō
    // ambience to match the flock (booming in a mast, territorial when males contest).
    if (audioManager && audioManager.update) audioManager.update(this.simulation, dt);
    // Advance a world-grid camera pan BEFORE caching counts: the frame the pan
    // settles it repopulates the new area, so the fresh cast is counted this frame
    // and the "all moa gone" check never sees the empty transition as a wipe.
    this._updateWorldGridPan(dt);
    this.updateCachedCounts();
    if (BENCHMARK.active) BENCHMARK.update(this);
    
    // Passive mauri income, with smooth diminishing returns at higher populations.
    // The "effective" earning population tapers above tStart: each extra moa is
    // worth a little less, so by population 25 income is worth ~15 moa at the base
    // rate, flattening beyond (discourages hoarding a huge flock).
    this._incomeAccumulator += dt;
    if (this._incomeAccumulator >= 64) {
      this._incomeAccumulator -= 64;
      let income;
      const _eco = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.ecosystemIncome) || null;
      if (_eco) {
        // Small-herd levels: a steady trickle for the families and for every other animal
        // on the land (see ecosystemIncomePerSec).
        income = this.ecosystemIncomePerSec(_eco) * (64 / 60);
      } else if (this.currentLevel && this.currentLevel.endless) {
        // Endless: a healthy, EVEN ecosystem pays (avg pop above floor × balance). See
        // ecosystemStats(). The tick is ~1.07s (64 frames), so scale the per-second rate.
        income = this.ecosystemStats().mauriPerSec * (64 / 60);
      } else {
        const pop = this._cachedMoaCount;
        income = (pop * this.mauri.perMoaPerSecond +
                  this._cachedThrivingCount * this.mauri.onMoaThriving)
                 * this.mauri.passiveIncomeScale;   // halved: mauri for having moa
        const tStart = 10, tScale = 5.3;   // asymptote ≈ tStart+tScale; tuned so pop 25 → ~15
        if (pop > tStart && income > 0) {
          const effPop = tStart + tScale * (1 - Math.exp(-(pop - tStart) / tScale));
          income *= effPop / pop;   // scale the whole passive income by the taper
        }
      }
      if (income > 0 && _eco) income *= this.mauriDecay('passive');   // (ecosystemStats has it already)
      if (income > 0) this.mauri.earn(income, undefined, undefined, 'passive');
    }

    this.checkGoals();
    // Endless skips the one-time total-moa milestone bonuses; its economy is the steady
    // ecosystem stream above, not lump-sum growth rewards.
    if (!(this.currentLevel && this.currentLevel.endless) &&
        !(typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.noPopulationMilestones)) {
      this.mauri.checkMilestones(this._cachedMoaCount, this.simulation, this);
    }

    // While the world grid is panning between areas (or waiting to repopulate the new one),
    // the cast is unloaded: an empty map then is a transition, not a wipe, so hold the loss /
    // fail / apex-extinction verdicts until it settles.
    const _areaTransition = this.terrain && this.terrain.hasWorldGrid && !!this._yearTransition;

    if (!_areaTransition && !this.module && this._cachedMoaCount === 0 && this._cachedEggCount === 0) {
      this.state = GAME_STATE.LOST;
      this.gameOverReason = "All moa here were hunted...";
      if (audioManager) audioManager.playLoss();
    }

    // Free Play loss: the FOCUS species (this year's one zone moa + its focus birds) are not
    // death-protected. Losing ANY of them to famine or eagles ends the run (the off-focus zone
    // moa hitting 0 does not). A focus species counts as lost when it has 0 alive and no egg of its own
    // still incubating. Held during an area transition (a newly-introduced focus species may
    // not be placed until the pan settles).
    if (!_areaTransition && this.state === GAME_STATE.PLAYING &&
        this.currentLevel && this.currentLevel.endless) {
      let lostKey = null;
      for (const k of this._freeplayFocusSet()) {
        if (this.simulation.getSpeciesCount(k) > 0) continue;
        let incubating = false;
        const eggs = this.simulation.eggs;
        for (let i = 0; i < eggs.length; i++) {
          const e = eggs[i];
          if (e.alive && !e.hatched && e.parentSpecies === k) { incubating = true; break; }
        }
        if (!incubating) { lostKey = k; break; }
      }
      if (lostKey) {
        this.state = GAME_STATE.LOST;
        this.gameOverReason = `${this._freeplaySpeciesName(lostKey)} disappeared from Kahurangi..`;
        if (audioManager) audioManager.playLoss();
      }
    }

    // Level-wide fail condition: the non-phased counterpart of a phase's `fail` hook. Lets
    // a level lose on conditions the generic all-moa check misses, e.g. level 1's focal
    // Upland Moa dying out while mutated cousin species carry the headcount.
    if (!_areaTransition && this.state === GAME_STATE.PLAYING && this.currentLevel &&
        this.currentLevel.fail && this.currentLevel.fail(this.simulation, this)) {
      this.state = GAME_STATE.LOST;
      this.gameOverReason = this.currentLevel.failReason || "A population you were protecting died out.";
      if (audioManager) audioManager.playLoss();
    }

    // Eagle extinction (emergent-eagle levels): the apex predator dying out is a loss,
    // EXCEPT in Free Play, where it instead unleashes a dominant-moa boom (handled in
    // _updateEagleBoom) and eagles re-immigrate next year. A grace period holds while an
    // eagle egg is still incubating.
    if (this.state === GAME_STATE.PLAYING && !(this.currentLevel && this.currentLevel.endless) &&
        typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.emergentEagles &&
        !LEVEL_MECHANICS.eagleReturns &&   // (a new bird takes the empty territory: _seasonalArrivals)
        this.simulation.countAliveEagles() === 0) {
      let eagleEggs = 0;
      const eggs = this.simulation.eggs;
      for (let i = 0; i < eggs.length; i++) {
        if (eggs[i].alive && !eggs[i].hatched && eggs[i].offspringType === 'eagle') { eagleEggs++; break; }
      }
      if (eagleEggs === 0) {
        this.state = GAME_STATE.LOST;
        this.gameOverReason = "The ecosystem lost its apex predator!";
        if (audioManager) audioManager.playLoss();
      }
    }
    
    this.mauri.updateFloatingTexts(dt);
    this.updateNotifications(dt);

    // Free Play stats: capture the new season's baseline AFTER this frame's sim update and
    // any year-boundary world-grid pan have settled, so per-season deltas start from the
    // area's real opening state (see onSeasonChange / _captureSeasonBaseline).
    if (this.currentLevel && this.currentLevel.endless && this._seasonSnapPending) {
      this._captureSeasonBaseline();
      this._seasonSnapPending = false;
    }
  }

  updateNotifications(dt = 1) {
    const notifs = this.notifications;
    for (let i = notifs.length - 1; i >= 0; i--) {
      notifs[i].life -= dt;
      if (notifs[i].life <= 0) notifs.splice(i, 1);
    }
  }
  
  // Snapshot passed to the (per-level tunable) score formula. See
  // computeLevelScore / defaultLevelScore in mauri_level_format.js.
  _scoreContext() {
    return {
      moaCount: this._cachedMoaCount,
      totalEarned: this.mauri.totalEarned,
      playTime: this.playTime,
      goalsCompleted: this._goalsCompleted || 0,
      // Free Play's scoreFormula rewards years survived; without this it always read
      // undefined and the score collapsed to moaCount×5.
      cyclesSurvived: this._yearsKept(),
      level: this.currentLevel
    };
  }

  // Whole years this run has lived through: Free Play's own count, else (a chapters level, such
  // as the Endless one) the seasons turned.
  _yearsKept() {
    if (this._yearsSurvived) return this._yearsSurvived;
    if (this.chapters && this.simulation) return Math.floor((this.simulation.seasonTurns || 0) / 4);
    return 0;
  }

  // ---- Attempts: each run's seed and result, into the save (mauri_save.js) -----------------
  // Begun as the level's land is seeded; closed by _watchAttempt at a win or loss, or by
  // _closeAttempt('quit') when the player leaves (Restart, Exit to Menu). A
  // research run is not recorded.
  _beginAttempt(seedFrom) {
    const L = this.currentLevel;
    this._attempt = (!L || SAVEGAME.research()) ? null
      : { level: L, seed: this.runSeed, zoom: this.runZoom, from: seedFrom, recorded: false, rank: 0, best: false };
  }

  _watchAttempt() {
    const a = this._attempt;
    if (!a || a.recorded) return;
    if (this.state === GAME_STATE.WON) this._closeAttempt('won');
    else if (this.state === GAME_STATE.LOST) this._closeAttempt(this._runEndedByChoice ? 'ended' : 'lost');
  }

  _closeAttempt(outcome) {
    const a = this._attempt;
    if (!a || a.recorded || !this.simulation || a.level !== this.currentLevel) return;
    if (outcome === 'quit' && this.state !== GAME_STATE.PLAYING && this.state !== GAME_STATE.PAUSED) return;
    a.recorded = true;
    const endless = SAVEGAME.isEndless(a.level);
    // Leaving an endless run part-way is where that run ended.
    if (outcome === 'quit' && endless) outcome = 'ended';
    const ctx = this._scoreContext();
    const r = SAVEGAME.record({
      level: a.level.id, seed: a.seed, zoom: a.zoom, source: a.from, outcome, endless, rules: a.level.rules,
      score: computeLevelScore(a.level, ctx), years: ctx.cyclesSurvived,
      moa: ctx.moaCount || 0, mauri: ctx.totalEarned || 0, seconds: (ctx.playTime || 0) / 60,
      goals: ctx.goalsCompleted || 0
    });
    a.rank = r.rank; a.best = r.best;
  }

  // The end card's line about the run's seed and where it placed.
  _attemptLine() {
    const a = this._attempt;
    if (!a || this.runSeed == null) return null;
    const place = !a.recorded ? '' : a.best ? ' · New best score!' : a.rank ? ` · #${a.rank} on this level's high scores` : '';
    return `Seed ${START_ZOOM.code(this.runSeed, this.runZoom)}${place}`;
  }

  checkGoals() {
    // Module levels: the director sets each season's goals, ticks them, and decides the win.
    // Chapter levels: the same, by the ChapterRunner (in its update).
    if (this.module || this.chapters) return;
    // Free Play is endless: rolling yearly goals, and NEVER a win (an empty goals array
    // would otherwise win on frame one). Loss stays with the all-moa-gone check in update().
    if (this.currentLevel && this.currentLevel.endless) { this._checkFreeplayYear(); return; }
    if (this.phases) { this._checkPhases(); return; }
    const goals = this.goals;
    const halfWidth = CONFIG.width / 2 / CONFIG.zoom;
    let allAchieved = true;
    
    for (const goal of goals) {
      if (!goal.achieved && goal.condition()) {
        goal.achieved = true;
        this._goalsCompleted = (this._goalsCompleted || 0) + 1;
        this.mauri.earn(goal.reward, halfWidth, 80, 'goal');
        this.addNotification(`Goal achieved: ${goal.name}! +${goal.reward} mauri`, 'success');
      }
      if (!goal.achieved) allAchieved = false;
    }
    
    // Timed levels run to the clock; goal completion alone never ends them.
    const timeUp = this.timeLimit && this.playTime >= this.timeLimit;
    if (timeUp || (!this.timeLimit && allAchieved)) {
      this.state = GAME_STATE.WON;
      if (audioManager) audioManager.playWin();

      const score = computeLevelScore(this.currentLevel, this._scoreContext());
      PROGRESS.completeLevel(this.currentLevel.id, score);
    }
  }

  _buildPhaseGoals(idx) {
    const ph = this.phases[idx] || { goals: [] };
    const fresh = (ph.goals || []).map(g => ({
      name: g.name,
      condition: g.condition ? (() => g.condition(this.simulation, this)) : (() => false),
      reward: g.reward || 0,
      survive: !!g.survive,
      achieved: false
    }));
    // Persist the previous spring/summer growth goals into this phase when it is a
    // survival (autumn/winter) phase, so those achievements don't vanish the moment
    // autumn arrives. They keep their achieved state (and an unmet one can still be
    // finished during autumn); they're cleared again when the next growth phase begins.
    const isSurvivePhase = fresh.some(g => g.survive);
    let carried = [];
    if (isSurvivePhase && idx > 0 && Array.isArray(this.goals)) {
      carried = this.goals.filter(g => !g.survive);
    }
    this.goals = carried.concat(fresh);
  }

  _checkPhases() {
    const phaseDur = 2 * CONFIG.seasonDuration;
    const total = this.phases.length * phaseDur;
    const halfWidth = CONFIG.width / 2 / CONFIG.zoom;
    const idx = Math.min(Math.floor(this.playTime / phaseDur), this.phases.length - 1);

    // Entering a new phase
    if (idx !== this._phaseIndex) {
      // Completing a survival phase means you endured it; mark its goals met.
      if (this._phaseIndex >= 0) {
        for (const g of this.goals) {
          if (g.survive && !g.achieved) {
            g.achieved = true;
            this._goalsCompleted = (this._goalsCompleted || 0) + 1;
            if (g.reward) this.mauri.earn(g.reward, halfWidth, 80, 'goal');
            this.addNotification(`Endured: ${g.name}! +${g.reward} mauri`, 'success');
          }
        }
      }
      this._phaseIndex = idx;
      this._buildPhaseGoals(idx);
      this.addNotification(`Phase ${idx + 1}: ${this.phases[idx].name}`, 'success');
    }

    // Growth objectives reward the moment they are met (soft; no penalty if missed)
    for (const goal of this.goals) {
      if (!goal.survive && !goal.achieved && goal.condition()) {
        goal.achieved = true;
        this._goalsCompleted = (this._goalsCompleted || 0) + 1;
        if (goal.reward) this.mauri.earn(goal.reward, halfWidth, 80, 'goal');
        this.addNotification(`Objective met: ${goal.name}! +${goal.reward} mauri`, 'success');
      }
    }

    // Phase fail condition (e.g. a focal population going extinct in winter)
    const ph = this.phases[idx];
    if (ph.fail && ph.fail(this.simulation, this)) {
      this.state = GAME_STATE.LOST;
      this.gameOverReason = ph.failReason || "A population you were protecting died out.";
      if (audioManager) audioManager.playLoss();
      return;
    }

    // Win: survived to the end of the final phase. Enduring to the clock completes the final
    // phase's SURVIVE goals (same rule as a phase transition), but unmet growth goals stay
    // unmet, so the end screen reports an honest tally rather than claiming a full clear.
    if (this.playTime >= total) {
      for (const g of this.goals) {
        if (g.survive && !g.achieved) {
          g.achieved = true;
          this._goalsCompleted = (this._goalsCompleted || 0) + 1;
          if (g.reward) this.mauri.earn(g.reward, halfWidth, 80, 'goal');
        }
      }
      this.state = GAME_STATE.WON;
      if (audioManager) audioManager.playWin();
      const score = computeLevelScore(this.currentLevel, this._scoreContext());
      PROGRESS.completeLevel(this.currentLevel.id, score);
    }
  }
  
  // ============================================
  // FREE PLAY: endless yearly goals, refounding & the eagle-loss boom.
  // Only reached for a level with endless:true.
  // ============================================

  _freeplaySpeciesName(key) {
    if (typeof MOA_SPECIES !== 'undefined' && MOA_SPECIES[key] && MOA_SPECIES[key].displayName) {
      return MOA_SPECIES[key].displayName;
    }
    // Non-moa focus species (kea / kākā / kākāpō, kererū, kōkako) resolve via the registry.
    if (typeof REGISTRY !== 'undefined') {
      const sp = REGISTRY.getSpecies(key);
      if (sp && sp.displayName) return sp.displayName;
      if (sp && sp.config && sp.config.displayName) return sp.config.displayName;
    }
    return key;
  }

  // A flighted bird's breeding cap (maxPopulation), used to cap the per-loop goal ramp so it
  // never asks for more than the flock can reach. null if unknown (then the ramp isn't capped).
  _flyerGoalCap(key) {
    if (typeof REGISTRY === 'undefined') return null;
    const sp = REGISTRY.getSpecies(key);
    const c = sp && (sp.config || sp);
    return (c && c.maxPopulation != null) ? c.maxPopulation : null;
  }

  // The authored schedule entry for a given year (0-based cycle), fully resolved, or null.
  // Primary format: level.freeplaySchedule = { years:[...], loopYears }, a repeating loop
  // where each position may carry a `branch: { reached, missed }` picked by this loop's
  // mast-goal outcome, plus a `moaFocus` pairing that eases in from `moaFromLoop`. A legacy
  // { opening, cycle } form is still honoured. Each resolved entry may carry focus/moaFocus/
  // nestingGoal/mast/mastGoalYear/kokakoStretch/introduce/note/availablePlaceables.
  _scheduledYearEntry(cycle) {
    const sched = this.currentLevel && this.currentLevel.freeplaySchedule;
    if (!sched) return null;

    // Repeating 4-year loop format (years[] + branches + moa pairing). Position in the
    // loop selects the base entry; years 3 & 4 carry a `branch` resolved by THIS loop's
    // mast-goal outcome (_mastGoalReached, finalised when year 2 ends).
    if (sched.years) {
      const loopYears = sched.loopYears || sched.years.length;
      const pos = ((cycle % loopYears) + loopYears) % loopYears;
      const loop = Math.floor(cycle / loopYears);
      const base = sched.years[pos];
      if (!base) return null;
      let entry = base;
      if (base.branch) {
        const key = this._mastGoalReached ? 'reached' : 'missed';
        entry = base.branch[key] || base.branch.missed || base.branch.reached;
        if (!entry) return null;
      }
      const resolved = Object.assign({}, entry);
      // One focus moa per year, from the zone the tour is in (upland / lowland; see
      // moaZones). Falls back to an authored moaFocus when the level has no zones.
      const zone = this._moaZoneForCycle(cycle);
      if (zone) resolved.moaFocus = zone.moa;
      // Ease-in: withhold the pos-0/pos-1 moa goals (population + nesting) until moaFromLoop.
      // The zone moa is still the year's focus. Branch years (3 & 4) always keep their goals.
      const moaFromLoop = (sched.moaFromLoop != null) ? sched.moaFromLoop : 0;
      if (!base.branch && loop < moaFromLoop) {
        resolved.moaGoalsWithheld = true;
        resolved.nestingGoal = false;
      }
      return resolved;
    }

    // Legacy opening/cycle format.
    const opening = sched.opening || [];
    const cyc = sched.cycle || [];
    if (cycle < opening.length) return opening[cycle] || null;
    if (cyc.length) return cyc[(cycle - opening.length) % cyc.length] || null;
    return null;
  }

  // The moa zone a year's area sits in (level.moaZones): 'upland' for the high east/right
  // column(s) of the world grid, 'lowland' for those by the sea. Returns the zone's
  // { key, moa, plant }, or null when the level has no zones or no world grid.
  _moaZoneForCycle(cycle) {
    const zones = this.currentLevel && this.currentLevel.moaZones;
    const t = this.terrain;
    if (!zones || !t || !t.hasWorldGrid || !t.quadrantForCycle) return null;
    const col = t.quadrantForCycle(cycle)[0];
    const key = (col >= t.worldGridCols / 2) ? 'upland' : 'lowland';
    return zones[key] ? Object.assign({ key }, zones[key]) : null;
  }

  // Every zone moa (the upland + bush backbone), for the off-focus bookkeeping.
  _zoneMoaKeys() {
    const zones = (this.currentLevel && this.currentLevel.moaZones) || {};
    return Object.values(zones).map(z => z.moa).filter(k => this._speciesUsable(k));
  }

  // Is this species registered and constructible? Guards schedule entries that name a
  // species not yet built (e.g. kākā / kākāpō before their slices land) so they are
  // skipped gracefully rather than leaving a dead goal or spawning nothing.
  _speciesUsable(key) {
    return (typeof REGISTRY !== 'undefined') && !!REGISTRY.getSpecies(key);
  }

  // mechanics.ecosystemIncome { base, perAnimal, perFocusAnimal }: mauri a second on a level of
  // small herds. `base` while any focus animal lives, `perFocusAnimal` for each of them, and
  // `perAnimal` for every other moa and bird on the land (eagles never count). After the
  // Stories' free play: the families, plus a little for every bird.
  ecosystemIncomePerSec(cfg) {
    const sim = this.simulation;
    if (!sim || !cfg) return 0;
    const focus = (this.chapters && this.chapters.focus) || this.freeplayFocus || [];
    const keys = [...((this.activeSpecies && this.activeSpecies.moa) || []),
                  ...((this.activeSpecies && this.activeSpecies.other) || [])];
    let focusN = 0, otherN = 0;
    for (const k of keys) {
      const c = sim.getSpeciesCount(k);
      if (focus.includes(k)) focusN += c; else otherN += c;
    }
    return (focusN > 0 ? (cfg.base ?? 0.3) : 0) + focusN * (cfg.perFocusAnimal ?? 0.06) + otherN * (cfg.perAnimal ?? 0.04);
  }

  // Newcomers at a season's turn, in place of population floors (both opt-in):
  //   mechanics.rescueImmigration { species: { below, count, afterSeasons = 2 } }: a species that
  //     has stood below `below` for `afterSeasons` turns is joined by `count` from over the pass.
  //   mechanics.eagleReturns { afterSeasons = 2 }: with no eagle left (and none in the egg), a
  //     new bird takes the empty territory after that many turns, and losing the last one is
  //     not a loss.
  // Each fires SPECIES_ARRIVED so a level can say so.
  _seasonalArrivals() {
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) || null;
    const sim = this.simulation;
    if (!M || !sim || !(M.rescueImmigration || M.eagleReturns || M.dispersal)) return;
    const low = this._lowSeasons || (this._lowSeasons = {});
    const arrived = (speciesKey, count) => {
      if (this.tutorial) this.tutorial.fireEvent(TUTORIAL_EVENTS.SPECIES_ARRIVED, { speciesKey, count });
    };
    const R = M.rescueImmigration;
    if (R) for (const key in R) {
      const r = R[key];
      if (!this._speciesUsable(key)) continue;
      // (Only a species that has lived here: one a level brings in later isn't "low" before then.)
      const seen = this._seenSpecies || (this._seenSpecies = {});
      const count = sim.getSpeciesCount(key);
      if (count > 0) seen[key] = true;
      if (!seen[key]) continue;
      if (count >= (r.below ?? 2)) { low[key] = 0; continue; }
      low[key] = (low[key] || 0) + 1;
      if (low[key] < (r.afterSeasons ?? 2)) continue;
      low[key] = 0;
      this._spawnFreeplaySpecies(key, r.count ?? 2);
      sim._invalidateCache();
      arrived(key, r.count ?? 2);
    }
    this._seasonalDepartures(M, sim);
    const E = M.eagleReturns;
    if (E && sim.countAliveEagles() === 0 &&
        !sim.eggs.some(e => e.alive && !e.hatched && e.offspringType === 'eagle')) {
      low._eagle = (low._eagle || 0) + 1;
      if (low._eagle >= (E.afterSeasons ?? 2)) {
        low._eagle = 0;
        sim.spawnEagle();
        arrived('haasts_eagle', 1);
      }
    } else if (E) low._eagle = 0;
  }

  // mechanics.dispersal { species: { above, maxPerYear = 2, season = 'spring' } }: the other half
  // of arrivals. At the turn into `season`, while a moa species stands above `above`, its oldest
  // grown young (hatched here, of age, not named by the level) set off for the nearest walkable
  // edge of the land and are gone (Moa.beginLeaving), so a tended herd stays small and what the
  // player raised goes on elsewhere. Fires SPECIES_LEFT as each sets off.
  _seasonalDepartures(M, sim) {
    const D = M.dispersal;
    if (!D || !this.terrain) return;
    const year = Math.floor((sim.seasonTurns || 0) / 4);
    const sent = this._sentByYear || (this._sentByYear = {});
    for (const key in D) {
      const d = D[key];
      if (this.seasonManager.currentKey !== (d.season || 'spring')) continue;
      const herd = sim.moas.filter(m => m.alive && m.speciesKey === key && !m._leaving);
      let over = herd.length - (d.above ?? 10);
      const young = herd.filter(m => !m.castName && !m.isPregnant && m._bornTurn != null && m._calYears() != null &&
                                     m._calYears() >= ((m._calendar() || {}).maturityYears || 1))
                        .sort((a, b) => a._bornTurn - b._bornTurn);
      const tag = key + ':' + year;
      while (over > 0 && young.length && (sent[tag] || 0) < (d.maxPerYear ?? 2)) {
        const m = young.shift();
        const edge = this._nearestEdge(m.pos.x, m.pos.y);
        if (!edge) break;
        m.beginLeaving(edge.x, edge.y);
        sent[tag] = (sent[tag] || 0) + 1;
        over--;
        if (this.tutorial) this.tutorial.fireEvent(TUTORIAL_EVENTS.SPECIES_LEFT, { moa: m, speciesKey: key });
      }
    }
  }

  // The nearest walkable point just inside the edge of the land (for a bird walking off it).
  _nearestEdge(x, y) {
    const t = this.terrain, w = t.mapWidth, h = t.mapHeight, inset = 12, n = 28;
    let best = null, bestD = Infinity;
    const tryAt = (px, py) => {
      if (!t.isWalkable(px, py)) return;
      const d = (px - x) * (px - x) + (py - y) * (py - y);
      if (d < bestD) { bestD = d; best = { x: px, y: py }; }
    };
    for (let i = 0; i <= n; i++) {
      const fx = inset + (w - 2 * inset) * i / n, fy = inset + (h - 2 * inset) * i / n;
      tryAt(fx, inset); tryAt(fx, h - inset); tryAt(inset, fy); tryAt(w - inset, fy);
    }
    return best;
  }

  // Spawn n of a species, routing moa vs other-entity (flighted bird) correctly.
  _spawnFreeplaySpecies(key, n) {
    if (n <= 0) return;
    const sim = this.simulation;
    if (typeof MOA_SPECIES !== 'undefined' && MOA_SPECIES[key]) sim._spawnDistributedMoas({ [key]: n });
    else if (sim._spawnOtherEntities) sim._spawnOtherEntities(key, n);
  }

  // Resolve a per-year interaction palette (schedule entry availablePlaceables) into
  // full placeable defs: base PLACEABLES, then the level's cost/tuning overrides, then
  // the year's own overrides. Lets each year present its own toolbar set.
  _resolvePalette(avail) {
    const base = (this.currentLevel && this.currentLevel.availablePlaceables) || {};
    const out = {};
    for (const key of Object.keys(avail || {})) {
      if (typeof PLACEABLES === 'undefined' || !PLACEABLES[key]) continue;
      out[key] = Object.assign({}, PLACEABLES[key], base[key] || {}, avail[key] || {});
    }
    return arrangePalette(out, this.currentLevel);
  }

  // A level can offer some tools by the season (level.seasonPlaceables { summer: { patotara: {} },
  // ... }), on top of the year's own: the toolbar changes at each season's turn, as the story
  // levels' does. No such list: the year's tools, unchanged.
  _withSeasonTools(avail) {
    const S = this.currentLevel && this.currentLevel.seasonPlaceables;
    return (S && avail) ? Object.assign({}, avail, S[this.seasonManager.currentKey] || {}) : avail;
  }

  _refreshSeasonTools() {
    if (!(this.currentLevel && this.currentLevel.seasonPlaceables) || !this._yearTools) return;
    this.activePlaceables = this._resolvePalette(this._withSeasonTools(this._yearTools));
    if (this.selectedPlaceable && !this.activePlaceables[this.selectedPlaceable]) this.selectedPlaceable = null;
    if (this.ui && this.ui._calculateLayoutPositions) this.ui._calculateLayoutPositions();
  }

  // Once the first winter has banned kawakawa, its toolbar slot goes to the level's
  // kawakawaReplacement (the waterhole), so the layout keeps its size.
  _kawakawaSwapped(avail) {
    if (!this._kawakawaBanned || !avail || !avail.kawakawa) return avail;
    const out = Object.assign({}, avail);
    delete out.kawakawa;
    const rep = this.currentLevel && this.currentLevel.kawakawaReplacement;
    if (rep && !out[rep]) out[rep] = {};
    return out;
  }

  // A year's palette with the focus moa's plants: the zone moa's favoured plant is added and
  // any other zone moa's favoured plant is dropped, so only the focus moa can found nests.
  _yearPaletteWithMoaPlant(avail, moaFocus) {
    const zones = (this.currentLevel && this.currentLevel.moaZones) || null;
    if (!zones) return avail;
    const out = Object.assign({}, avail);
    for (const z of Object.values(zones)) {
      if (!z.plant) continue;
      if (z.moa === moaFocus) out[z.plant] = out[z.plant] || {};
      else delete out[z.plant];
    }
    return out;
  }

  // Roster moa species ranked most-endangered first (lowest headcount).
  _rankFreeplaySpecies() {
    const roster = (this.activeSpecies && this.activeSpecies.moa) || [];
    const sim = this.simulation;
    return roster
      .map(k => ({ k, count: sim.getSpeciesCount(k) }))
      .sort((a, b) => (a.count - b.count) || (roster.indexOf(a.k) - roster.indexOf(b.k)));
  }

  _dominantNonFocusSpecies() {
    const roster = (this.activeSpecies && this.activeSpecies.moa) || [];
    const sim = this.simulation;
    let best = null, bestN = -1;
    for (const k of roster) {
      if (this.freeplayFocus.includes(k)) continue;
      const n = sim.getSpeciesCount(k);
      if (n > bestN) { bestN = n; best = k; }
    }
    return best;
  }

  // Free Play economy snapshot: the passive-income drivers, also shown in the HUD.
  //   avgPop      = mean population of the non-eagle species PRESENT this area
  //   balance     = equality coefficient: worst species' balance ratio (c / top), where a
  //                 FOCUS species' shortfall counts `focusInequalityWeight`× (2 = focus
  //                 inequality bites double). Raised to a power that grows each year (capped),
  //                 then rescaled into [minBalance, 1] so imbalance bites harder over the run
  //                 without ever craters income to nothing.
  //   mauriPerSec = avgPop × balance × scale
  // Only species actually present (count > 0) count, matching the POPULATION panel: a species
  // that isn't in play this area (a bird not yet introduced, one retired for the year) no
  // longer drags the coefficient toward zero. Eagles never count. Reused by the HUD dial.
  ecosystemStats() {
    const sim = this.simulation;
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    const cfg = M.freeplayPassive || {};
    const focus = this.freeplayFocus || [];
    const fW = cfg.focusInequalityWeight ?? 2;
    const keys = [...((this.activeSpecies && this.activeSpecies.moa) || []),
                  ...((this.activeSpecies && this.activeSpecies.other) || [])];
    let sum = 0, mx = 0, n = 0;
    const items = [];
    if (sim) for (const k of keys) {
      const c = sim.getSpeciesCount(k);
      if (c <= 0) continue;                            // absent species don't count (matches the HUD)
      sum += c; n++; if (c > mx) mx = c; items.push([k, c]);
    }
    if (n === 0) return { avgPop: 0, balance: 0, rawBalance: 0, mauriPerSec: 0, aboveFloor: 0 };
    const avgPop = sum / n;
    // Worst per-species balance ratio (c / top), with a FOCUS species' shortfall biting
    // fW× harder. The focus weight is applied as an EXPONENT on the ratio (ratio^w): every
    // counted species has ≥ 1 member, so ratio ∈ (0,1] and ratio^w ∈ (0,1]; always > 0.
    let worstBalance = 1, rawImbalance = 0;
    for (const [k, c] of items) {
      const ratio = mx > 0 ? c / mx : 1;              // (0,1]; 1 = at the top, →0 = far below
      if (1 - ratio > rawImbalance) rawImbalance = 1 - ratio;
      const w = focus.includes(k) ? fW : 1;
      const b = Math.pow(ratio, w);                   // focus inequality bites w× harder
      if (b < worstBalance) worstBalance = b;
    }
    const rawBalance = 1 - rawImbalance;              // == min/max (unweighted), for reference
    // Per-year ramp (imbalanceHarshness · year), CAPPED so a steady spread can't be taxed
    // into oblivion late in a long run, × an optional flat exponent (inequalityWeight).
    const ramp = Math.min(cfg.imbalanceHarshnessCap ?? 0.6, (cfg.imbalanceHarshness ?? 0) * (this.cycle || 0));
    const harsh = (1 + ramp) * (cfg.inequalityWeight ?? 1);
    // Rescale the coefficient into [minBalance, 1] so passive income eases with imbalance but
    // never fully craters (the old raw power crushed a 5:1 spread to ~0.01, stalling the run).
    const minBal = cfg.minBalance ?? 0.2;
    const balance = minBal + (1 - minBal) * Math.pow(worstBalance, harsh);
    const mauriPerSec = avgPop * balance * (cfg.scale ?? 1) * this.mauriDecay('passive');
    return { avgPop, balance, rawBalance, mauriPerSec, aboveFloor: n };
  }

  // mechanics.mauriDecay { every, passive, rewards }: each `every` years (a loop of the land), the
  // mauri earned each second is worth `passive` times what it was, and every other reward (goals,
  // hatchings, eggs, a Pouākai fed) `rewards` times. 1 where a level has none.
  mauriDecay(reason) {
    const D = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS && LEVEL_MECHANICS.mauriDecay;
    if (!D) return 1;
    const f = reason === 'passive' ? D.passive : D.rewards;
    if (f == null || f === 1) return 1;
    return Math.pow(f, Math.floor((this.cycle || 0) / (D.every || 4)));
  }

  // ============================================================================
  // FREE PLAY STATS EXPORT (see exportFreeplayStats / the 'X' key + game-over button)
  // A run accumulator: run-total placeable usage + a per-year record, each holding this
  // year's focus, goal tally, climate, palette usage, and a per-season snapshot of the
  // Mauri earned, average-population change, species-equality change, and focal-population
  // change. Season snapshots are baselined at each season's start (deferred to after any
  // year-boundary pan) and closed at the next season change.
  // ============================================================================
  _resetRunStats() {
    this._runStats = { placeablesTotal: {}, years: [] };
    this._curYearRec = null;
    this._seasonSnap = null;
    this._seasonSnapPending = true;   // capture the opening season's baseline on the first frame
  }

  _recordPlaceableUse(type) {
    if (!this._runStats || !type) return;
    this._runStats.placeablesTotal[type] = (this._runStats.placeablesTotal[type] || 0) + 1;
    if (this._curYearRec) this._curYearRec.placeables[type] = (this._curYearRec.placeables[type] || 0) + 1;
  }

  // Open this year's record. Also finalizes the OUTGOING year's mast-goal outcome (the
  // _mastGoalReached latch holds this loop's result until the next mast-goal year resets it).
  _beginYearStatRecord(goals, entry) {
    if (!this._runStats) return;
    const prev = this._curYearRec;
    if (prev && prev.mastGoalYear && prev.mastGoalResult == null) {
      prev.mastGoalResult = this._mastGoalReached ? 'reached' : 'missed';
    }
    const stage = (typeof ClimateDrift !== 'undefined' && this._climateCfg)
      ? ClimateDrift.stageName(this.coldIndex) : '';
    const rec = {
      year: this.cycle,
      place: this._placeOfYear(this.cycle),
      focus: [...(this.freeplayFocus || [])],
      focusNames: (this.freeplayFocus || []).map(k => this._freeplaySpeciesName(k)),
      goalNames: (goals || []).map(g => g.name),
      goalsOffered: (goals || []).length,
      goalsCompleted: 0,
      goalsMet: [],
      coldIndex: +(this.coldIndex || 0).toFixed(3),
      coldStage: stage,
      mastYear: !!this._isMastYear(),
      mastGoalYear: !!(entry && entry.mastGoalYear),
      mastGoalResult: null,
      placeables: {},
      seasons: {}
    };
    this._runStats.years[this.cycle] = rec;
    this._curYearRec = rec;
  }

  // Snapshot the current season's opening state, to delta against at the next season change.
  _captureSeasonBaseline() {
    if (!this.simulation || !this.mauri) return;
    const es = this.ecosystemStats();
    const focus = {};
    for (const k of (this.freeplayFocus || [])) focus[k] = this.simulation.getSpeciesCount(k);
    this._seasonSnap = {
      seasonKey: this.seasonManager ? this.seasonManager.currentKey : 'summer',
      year: this._freeplayYear,
      mauri: this.mauri.totalEarned,
      avgPop: es.avgPop,
      balance: es.balance,
      focus
    };
  }

  // Close the in-progress season: record its deltas into that season's slot of its year.
  _closeSeasonSnapshot() {
    const snap = this._seasonSnap;
    if (!snap || !this._runStats || !this.simulation || !this.mauri) return;
    const rec = this._runStats.years[snap.year];
    if (!rec) return;
    const es = this.ecosystemStats();
    const focusDelta = {};
    for (const k in snap.focus) focusDelta[k] = this.simulation.getSpeciesCount(k) - snap.focus[k];
    rec.seasons[snap.seasonKey] = {
      mauri: this.mauri.totalEarned - snap.mauri,
      avgPop: es.avgPop - snap.avgPop,
      equality: es.balance - snap.balance,
      focus: focusDelta
    };
  }

  // "+3", "-2", "+0.05"; signed, fixed decimals (a negative value already carries its sign).
  _sgnNum(v, dp) {
    const n = (typeof v === 'number' && isFinite(v)) ? v : 0;
    return (n >= 0 ? '+' : '') + n.toFixed(dp);
  }

  _placeableName(type) {
    return (typeof PLACEABLES !== 'undefined' && PLACEABLES[type] && PLACEABLES[type].name) || type;
  }

  _placeableBreakdown(map) {
    const parts = [];
    for (const k in map) if (map[k] > 0) parts.push(`${this._placeableName(k)} ${map[k]}`);
    return parts.length ? ` (${parts.join(', ')})` : '';
  }

  _placeableTotal(map) {
    let t = 0; for (const k in map) t += map[k]; return t;
  }

  // Assemble the run into a plain data object (also the .json payload).
  _buildFreeplayStatsData() {
    const sim = this.simulation;
    const moaKeys = (this.activeSpecies && this.activeSpecies.moa) || [];
    const bbs = (sim && sim.stats && sim.stats.birthsBySpecies) || {};
    const moaHatchedBySpecies = {};
    let moaHatched = 0;
    for (const k of moaKeys) { const c = bbs[k] || 0; moaHatchedBySpecies[k] = c; moaHatched += c; }

    const rs = this._runStats || { placeablesTotal: {}, years: [] };
    const years = rs.years.filter(Boolean).map(rec => {
      const missed = (rec.goalNames || []).filter(n => !(rec.goalsMet || []).includes(n));
      return Object.assign({}, rec, { goalsMissed: missed });
    });

    return {
      game: 'Avian Age',
      mode: 'freeplay',
      levelId: this.currentLevel ? this.currentLevel.id : null,
      levelName: this.currentLevel ? this.currentLevel.name : null,
      // (Endless Simulation's rule set, by its key and its name: ENDLESS_SIM_RULES.)
      rules: (this.currentLevel && this.currentLevel.rules) || null,
      rulesName: (this.currentLevel && this.currentLevel.rules && typeof ENDLESS_SIM_RULES !== 'undefined' &&
        ENDLESS_SIM_RULES[this.currentLevel.rules]) ? ENDLESS_SIM_RULES[this.currentLevel.rules].name : null,
      exportedAt: new Date().toISOString(),
      ended: this._runEndedByChoice ? 'ended-by-player'
           : (this.state === GAME_STATE.LOST) ? 'extinction' : 'in-progress',
      endReason: this.gameOverReason || null,
      summary: {
        yearsSurvived: this._yearsSurvived || 0,
        currentYear: (this.cycle || 0) + 1,
        finalScore: computeLevelScore(this.currentLevel, this._scoreContext()),
        goalsCompleted: this._goalsCompleted || 0,
        goalsOffered: years.reduce((n, y) => n + (y.goalsOffered || 0), 0),
        moaHatched,
        moaHatchedBySpecies,
        eagleStrikes: (sim && sim.stats && sim.stats.eagleStrikes) || 0,
        placeablesUsedTotal: this._placeableTotal(rs.placeablesTotal),
        placeablesUsed: rs.placeablesTotal,
        finalMoaPopulation: this._cachedMoaCount || 0,
        totalMauriEarned: Math.round(this.mauri ? this.mauri.totalEarned : 0),
        playTimeSeconds: Math.round((this.playTime || 0) / 60),
        finalColdIndex: +(this.coldIndex || 0).toFixed(3),
        // (The year the kōkako stretch goal was met: the forest-thriving win. Null if not yet.)
        forestThrivingYear: (this._runStats && this._runStats.forestThrivingYear) || null
      },
      years
    };
  }

  // Render the data object into the human-readable .txt report (array of lines).
  _buildFreeplayStatsText(data) {
    const s = data.summary;
    const L = [];
    L.push('AVIAN AGE: Free Play stats');
    if (data.levelName) L.push(data.levelName + (data.rulesName ? ` (rules: ${data.rulesName})` : ''));
    L.push(`Exported ${data.exportedAt}`);
    if (data.ended === 'extinction') L.push(`Ended: extinction${data.endReason ? '; ' + data.endReason : ''}`);
    L.push('');
    L.push(`Years survived: ${s.yearsSurvived}`);
    if (s.forestThrivingYear) L.push(`Forest thriving (kokako stretch goal met): year ${s.forestThrivingYear}`);
    L.push(`Final score: ${s.finalScore}`);
    L.push(`Goals completed: ${s.goalsCompleted}/${s.goalsOffered}`);
    L.push(`Moa hatched: ${s.moaHatched}`);
    L.push(`Eagle strikes: ${s.eagleStrikes}`);
    L.push(`Placeables used: ${s.placeablesUsedTotal}${this._placeableBreakdown(s.placeablesUsed)}`);
    L.push('');

    const order = ['summer', 'autumn', 'winter', 'spring'];
    const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
    for (const y of data.years) {
      L.push(`Year ${y.year + 1}${y.place ? ', ' + y.place : ''} (Focus: ${(y.focusNames || []).join(', ')}):`);
      if (y.coldStage) L.push(`  Deepening: ${y.coldStage} (cold index ${(+y.coldIndex).toFixed(2)})`);
      if (y.mastYear) L.push('  Mast year: the rimu bloom');
      if (y.mastGoalYear) L.push(`  Mast goal: ${y.mastGoalResult || 'pending'}`);
      L.push(`  Goals completed: ${y.goalsCompleted}/${y.goalsOffered}`);
      if ((y.goalsMet || []).length) L.push(`    met: ${y.goalsMet.join('; ')}`);
      if ((y.goalsMissed || []).length) L.push(`    missed: ${y.goalsMissed.join('; ')}`);
      L.push(`  Placeables used: ${this._placeableTotal(y.placeables)}${this._placeableBreakdown(y.placeables)}`);
      for (const sk of order) {
        const rec = y.seasons[sk];
        if (!rec) continue;
        let line = `  ${cap(sk)}: Mauri ${this._sgnNum(rec.mauri, 0)}` +
                   `, average population ${this._sgnNum(rec.avgPop, 1)}` +
                   `, species equality ${this._sgnNum(rec.equality, 2)}`;
        const fparts = [];
        for (const fk in rec.focus) fparts.push(`${this._freeplaySpeciesName(fk)} ${this._sgnNum(rec.focus[fk], 0)}`);
        if (fparts.length) line += `, ${fparts.join(', ')}`;
        L.push(line);
      }
      L.push('');
    }
    return L;
  }

  // Export the current Free Play run as a .txt (your format) + a .json (for aggregation).
  // Triggered by the 'X' key or the game-over "Export run stats" button.
  exportFreeplayStats() {
    if (!(this.currentLevel && this.currentLevel.endless) || !this._runStats ||
        !this.simulation || !this.mauri) {
      this._refuse('Stats export is only available during a Free Play run.');
      return;
    }
    const data = this._buildFreeplayStatsData();
    const lines = this._buildFreeplayStatsText(data);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
    const base = `mauri_freeplay_${data.summary.yearsSurvived}y_${stamp}`;
    try {
      if (typeof saveStrings === 'function') saveStrings(lines, base, 'txt');
      // Stagger the second download so the browser doesn't drop it as a duplicate gesture.
      setTimeout(() => {
        try { if (typeof saveJSON === 'function') saveJSON(data, base); }
        catch (e) { console.error('Stats JSON export failed:', e); }
      }, 220);
      this.addNotification('Exported run stats.', 'success');
    } catch (e) {
      console.error('Stats export failed:', e);
      console.log(lines.join('\n'));   // fallback: at least surface it
      this.addNotification('Export failed.', 'error');
    }
  }

  _checkFreeplayYear() {
    const sim = this.simulation;
    const halfWidth = CONFIG.width / 2 / CONFIG.zoom;

    if (this.cycle !== this._freeplayYear) {
      if (this._freeplayYear >= 0) this._yearsSurvived++;
      this._freeplayYear = this.cycle;
      this._beginFreeplayYear();
      this._competeAt = this.playTime + 6 * 60;   // (once the followers are in: _sayOutCompeting)
    }
    if (this._competeAt != null && this.playTime >= this._competeAt) {
      this._competeAt = null;
      this._sayHardening();
      this._sayOutCompeting();
    }

    // Mast-mauri objective (the kākā year): track mauri gained SINCE the year began and
    // latch success the moment the target is hit. The deadline is the end of this year's
    // run. A reached goal invokes the mast a year early (year 3); a miss defers it to year 4.
    if (this._mastGoalActive && this.mauri && !this._mastGoalReached) {
      if (this._mastGoalGained() >= (this._mastGoalTarget || Infinity)) {
        this._mastGoalReached = true;
        if (this._curYearRec && this._curYearRec.mastGoalYear) this._curYearRec.mastGoalResult = 'reached';
        const rew = (this.currentLevel.mastGoal && this.currentLevel.mastGoal.reward) || 0;
        if (rew) this.mauri.earn(rew, halfWidth, 80, 'goal');
        this.addNotification(`Mast goal reached! The rimu will mast early.${rew ? ' +' + rew + ' mauri' : ''}`, 'success');
        if (audioManager && audioManager.playMoaMilestone) audioManager.playMoaMilestone();
      }
    }

    // Population-dependent checks are HELD while a year's area transition runs: the new area's
    // cast isn't spawned until the pan settles (spawnAreaEntities), so until then
    // getSpeciesCount() still returns LAST year's carried population. Evaluating goals here
    // would spuriously complete a focus goal against last year's numbers (e.g. the kākā goal
    // ticking off at year start because last year's flock is still counted). The loss checks in
    // update() are held by the same _yearTransition flag.
    if (!this._yearTransition) {
      // Floor watch: keep every protected (NON-FOCUS) species at its floor so the background
      // cast never silently vanishes mid-year. dynamicFloors holds only non-focus species (focus
      // species are unprotected and may go extinct — a loss), so this quietly respawns a hunted
      // or thinned non-focus species back to its floor. Every ~1.5s; nothing is conjured anew.
      this._floorWatchTimer = (this._floorWatchTimer || 0) - 1;
      if (this._floorWatchTimer <= 0) {
        this._floorWatchTimer = 90;
        const floors = sim.dynamicFloors;
        if (floors) for (const k in floors) {
          const short = floors[k] - sim.getSpeciesCount(k);
          if (short <= 0) continue;
          // (Where the quadrants live on, moa that join a failing herd walk in over the edge.)
          if (typeof YEAR_CROSSING !== 'undefined' && YEAR_CROSSING.cfg() && YEAR_CROSSING.isMoa(k)) {
            const n = YEAR_CROSSING.newcomers(sim, k, short);
            if (n) this.addNotification(`${n} ${this._freeplaySpeciesName(k)} come in over the edge.`, 'info');
          } else this._spawnFreeplaySpecies(k, short);
        }
      }

      // Soft growth goals: reward when met. There is deliberately NO win path.
      for (const goal of this.goals) {
        if (!goal.achieved && goal.condition && goal.condition()) {
          goal.achieved = true;
          this._goalsCompleted = (this._goalsCompleted || 0) + 1;
          if (this._curYearRec) {   // stats export: tally this year's met goals
            this._curYearRec.goalsCompleted++;
            this._curYearRec.goalsMet.push(goal.name);
          }
          if (goal.reward) this.mauri.earn(goal.reward, halfWidth, 80, 'goal');
          this.addNotification(`Recovered: ${goal.name}!${goal.reward ? ' +' + goal.reward + ' mauri' : ''}`, 'success');
          // (A level with stretchWin: the kōkako stretch goal met is the run's win.)
          if (goal.stretch && this.currentLevel.stretchWin) this._winForestThriving();
        }
      }
    }

    this._updateEagleBoom();
  }

  // This year's starting populations for the area being entered. Each species falls back to
  // its default (moa: initialSpeciesDistribution; birds: initialEntityCounts, else
  // freeplayYearReset.birdDefault), nudged up by how many you held HERE last visit (per-area
  // memory): nudge = round((lastHere − default)·influence), capped at maxNudge. Then this
  // year's introduces and the focus floor are layered on. Birds appear only if part of the
  // default cast, established here, a focus, or introduced this year.
  _computeYearStartPops(entry, focus, protectFloor, enterIdx) {
    const reset = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.freeplayYearReset) || {};
    const influence = reset.influence ?? 0.25;
    const maxNudge = reset.maxNudge ?? 3;
    const birdDefault = reset.birdDefault ?? 3;
    const moaDefaults = this.currentLevel.initialSpeciesDistribution || {};
    const birdDefaults = this.currentLevel.initialEntityCounts || {};
    const hist = (this._areaMoaBest && this._areaMoaBest[enterIdx]) || {};
    const isMoaKey = (k) => (typeof MOA_SPECIES !== 'undefined' && !!MOA_SPECIES[k]);
    const nudge = (k, def) => Math.min(maxNudge, Math.max(0, Math.round(((hist[k] || 0) - def) * influence)));

    const moa = {}, others = {};
    // Moa: the persistent cast, every roster species resets to default + nudge.
    for (const k of ((this.activeSpecies && this.activeSpecies.moa) || [])) {
      if (!this._speciesUsable(k)) continue;
      const def = (moaDefaults[k] != null) ? moaDefaults[k] : birdDefault;
      moa[k] = def + nudge(k, def);
    }
    // Birds: present only if part of the default cast (initialEntityCounts), established
    // here last visit, a focus this year, or introduced this year.
    const focusSet = new Set(focus || []);
    const introSet = new Set(((entry && entry.introduce) || []).map(s => s && s.type).filter(Boolean));
    for (const k of ((this.activeSpecies && this.activeSpecies.other) || [])) {
      if (!this._speciesUsable(k)) continue;
      const isDefaultCast = (birdDefaults[k] != null);
      if (!(isDefaultCast || hist[k] > 0 || focusSet.has(k) || introSet.has(k))) continue;
      const def = isDefaultCast ? birdDefaults[k] : birdDefault;
      others[k] = def + nudge(k, def);
    }
    // This year's introduces: ensure at least the requested count.
    if (entry && entry.introduce) for (const spec of entry.introduce) {
      if (!spec || !this._speciesUsable(spec.type)) continue;
      const bucket = isMoaKey(spec.type) ? moa : others;
      bucket[spec.type] = Math.max(bucket[spec.type] || 0, spec.count || 0);
    }
    // Focus species never open below the protect floor.
    for (const k of (focus || [])) {
      if (!this._speciesUsable(k)) continue;
      const bucket = isMoaKey(k) ? moa : others;
      bucket[k] = Math.max(bucket[k] || 0, protectFloor);
    }
    // Year-start eagles stay low (a fresh area each year); they breed up during the year
    // toward moaN × the ramped ratio. A very mild per-loop bump keeps later years from opening
    // trivially safe, but year 1 always opens gentle at the base pair.
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    const t = this.terrain;
    const loopLen = (t && t._quadOrder && t._quadOrder.length) || 4;
    const loops = Math.floor((this.cycle || 0) / loopLen);
    const eagleCap = M.eagleMaxPopulation ?? 6;
    const eagles = Math.min(eagleCap, 2 + Math.floor(loops / 2));
    return { moa, others, eagles };
  }

  // Year 1 only (no camera pan): top the live cast UP to this year's start counts. The
  // initial spawn already placed the defaults, so this mainly adds introduced birds and
  // tops a focus species to its floor. Never removes anything.
  _applyYearStartTopUp(yearPops) {
    const sim = this.simulation;
    for (const k in yearPops.moa) {
      const short = yearPops.moa[k] - sim.getSpeciesCount(k);
      if (short > 0) sim._spawnDistributedMoas({ [k]: short });
    }
    for (const k in yearPops.others) {
      const short = yearPops.others[k] - sim.getSpeciesCount(k);
      if (short > 0 && sim._spawnOtherEntities) sim._spawnOtherEntities(k, short);
    }
  }

  // Free Play run pressure that ramps across the 4-year tour loop, recomputed each year:
  //   • eagles: the eagle:prey RATIO climbs eagleTargetRatioPerLoop each loop and the hard cap
  //     climbs eagleMaxPerLoop, so predator pressure rises over the run — but because the eagle
  //     target stays proportional to the moa count (mauri_eagle.js), eagle numbers still track
  //     the moa: a moa decline drops the target and the surplus predators starve off.
  //   • plants: natural regen density eases 1 → plantDensityFloor as the year approaches
  //     plantDensityFloorYear, tightening forage a little each year to a floor.
  // Loops come from the terrain's quad tour (falls back to cycle/4). Bases are stored so a
  // restart doesn't inherit last run's ramp (restored in applyLevelToConfig).
  _applyFreeplayYearPressure(M) {
    const t = this.terrain;
    const loopLen = (t && t._quadOrder && t._quadOrder.length) || 4;
    const loops = Math.floor((this.cycle || 0) / loopLen);

    // Eagles: ramp the eagle:prey RATIO and the hard cap off stored bases (keeps the target
    // proportional to moaN, so eagles rise and fall with the herd).
    if (M._eagleTargetRatioBase == null) M._eagleTargetRatioBase = M.eagleTargetRatio ?? (1 / 8);
    M.eagleTargetRatio = M._eagleTargetRatioBase + (M.eagleTargetRatioPerLoop || 0) * loops;
    if (M._eagleMaxPopulationBase == null) M._eagleMaxPopulationBase = M.eagleMaxPopulation ?? 6;
    M.eagleMaxPopulation = M._eagleMaxPopulationBase + Math.round((M.eagleMaxPerLoop || 0) * loops);

    // Plants: density multiplier eases 1 → floor as the year approaches plantDensityFloorYear.
    const pd = M.freeplayPlantDensity;
    const base = this.currentLevel && this.currentLevel.terrain && this.currentLevel.terrain.plantDensity;
    if (pd && base != null) {
      const floorMult = (pd.floor != null) ? pd.floor : 1;
      const frac = Math.max(0, Math.min(1, (this.cycle || 0) / (pd.floorYear || 8)));
      CONFIG.plantDensity = base * (1 + (floorMult - 1) * frac);
    }
  }

  // The FOCUS species for the current year: this year's goal species (freeplayFocus: the focus
  // birds plus the ONE zone moa, moaFocus). These are the species the player must keep alive —
  // they are excluded from the protection floor, and losing any of them ends the run. The
  // off-focus zone moa (freeplayOffMoa) is not in here: reaching 0 only carries forward.
  _freeplayFocusSet() {
    const set = new Set();
    for (const k of (this.freeplayFocus || [])) if (this._speciesUsable(k)) set.add(k);
    return set;
  }

  // Year-start count for each zone moa (the upland + bush backbone), applied over the default
  // reset in yearPops. Called before the pan, so live counts are what last year ended on.
  //   • Off-focus, still in its off zone (e.g. upland moa, lowland year 2 → year 3): carries
  //     its live count, 0 included. Entering its off zone, it starts its off-run at the reset.
  //   • Focus, returning to its own zone after an off-run: starts at a tier set by how many
  //     it had left when the off-run ended (freeplayYearReset.offFocusReturn: 3 if it died
  //     out, 4 if some survived, 5 if 8+ did), in place of the default reset.
  // Returns a notice for the return (announced after the year's own notes), else null.
  _applyZoneMoaCarry(yearPops, moaFocus, protectFloor) {
    const zone = this._moaZoneForCycle(this.cycle);
    if (!zone) return null;
    let msg = null;
    const sim = this.simulation;
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    const tiers = (M.freeplayYearReset || {}).offFocusReturn ||
      [{ atLeast: 8, start: 5 }, { atLeast: 1, start: 4 }, { atLeast: 0, start: 3 }];
    const prev = this.cycle > 0 ? this._moaZoneForCycle(this.cycle - 1) : null;
    const sameZone = !!(prev && prev.key === zone.key);
    if (!this._offMoaRun) this._offMoaRun = {};

    for (const k of this._zoneMoaKeys()) {
      const live = sim.getSpeciesCount(k);
      if (k === moaFocus) {
        const away = this._offMoaRun[k];
        delete this._offMoaRun[k];
        if (!away || sameZone) continue;
        const tier = tiers.find(t => live >= t.atLeast) || tiers[tiers.length - 1];
        const start = Math.max(protectFloor, tier.start);
        yearPops.moa[k] = start;
        const name = this._freeplaySpeciesName(k);
        msg = live === 0 ? `The ${name} died out while you were away; ${start} return to begin again.`
            : `${live} ${name} held on while you were away; ${start} return.`;
      } else if (sameZone && this._offMoaRun[k]) {
        yearPops.moa[k] = live;   // carried through its off zone, 0 included
      } else {
        this._offMoaRun[k] = true;   // its off-run begins here
      }
    }
    return msg;
  }

  // Upland and little bush moa share the low ground. A year that opens with one far ahead of the
  // other in the patch in view (at least three times as many, and four more) says which is
  // out-competing which, large. (In the long bench, long30 in ENDLESS_BENCH.md: about one year in
  // five under Living land, two in five under Emergent, where the upland moa do pull ahead.)
  // The land hardens as the ice ages (Hard years: QUADRANTS hardening). The year it takes a step
  // says so, large, and what it means in the log.
  _sayHardening() {
    if (typeof QUADRANTS === 'undefined' || !QUADRANTS.on()) return;
    const step = QUADRANTS.hardStep(), H = QUADRANTS.cfg().hardening;
    if (!step || step === this._hardSaid) return;
    this._hardSaid = step;
    this.sayBig(step >= H.steps ? 'The ice is old: the Pouākai hunt hard now.' : 'The ice ages: the Pouākai grow bolder.', 'hard');
    // (The herd's floor falls only while it is above the least: Hard years' falls once, at year 5.)
    const base = YEAR_CROSSING.cfg().floors.focus, floor = QUADRANTS.focusFloor(base, step);
    this.addNotification(floor < QUADRANTS.focusFloor(base, step - 1)
      ? `Fewer moa come in each year (${floor} at least).`
      : `The forest hides the moa less.`, 'info');
    if (step === H.nextDoor && H.nextKinds) {
      const names = H.nextKinds.map(k => this._freeplaySpeciesName(k)).join(' and ');
      this.addNotification(`From now on, lost ${names} come back only from next door.`, 'info');
    }
  }

  _sayOutCompeting() {
    const sim = this.simulation;
    if (!sim || !sim.moas) return;
    const n = { upland_moa: 0, little_bush_moa: 0 };
    for (const m of sim.moas) if (m.alive && m.speciesKey in n) n[m.speciesKey]++;
    const [a, b] = n.upland_moa >= n.little_bush_moa ? ['upland_moa', 'little_bush_moa'] : ['little_bush_moa', 'upland_moa'];
    if (n[b] < 1 || n[a] < 3 * n[b] || n[a] - n[b] < 4) return;
    this.sayBig(`${this._freeplaySpeciesName(a)} is out-competing ${this._freeplaySpeciesName(b)}!`, 'compete');
    // (Where a pair the player feeds can breed, mechanics.tendedPair: how to answer it.)
    const T = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.tendedPair;
    if (T) {
      const lays = { upland_moa: 'summer', little_bush_moa: 'spring' }[b];
      this.addNotification(`Feed the ${this._freeplaySpeciesName(b)} at pātōtara or wharariki you grow; they lay in ${lays}.`, 'info');
    }
  }

  _beginFreeplayYear() {
    const sim = this.simulation;
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    const protectFloor = M.freeplayProtectFloor ?? 2;
    const refoundCount = M.freeplayRefoundCount ?? 3;
    const targets = this.currentLevel.freeplayTargets || M.freeplayTargets || {};
    const defaultTarget = M.freeplayDefaultTarget ?? 8;

    // 0) Per-year run pressure. Both ease relative to the 4-year tour loop.
    this._applyFreeplayYearPressure(M);

    // 1) This year's FOCUS. An authored freeplaySchedule wins; its focus can name any
    //    species, moa or the flighted birds. Species not yet registered are dropped, and
    //    if that empties the scheduled focus we fall back to the dynamic "two most-endangered
    //    moa" ranker so a year never lacks a focus. Non-scheduled years use the ranker too.
    const ranked = this._rankFreeplaySpecies();
    const entry = this._scheduledYearEntry(this.cycle);

    // Per-area memory: what you hold as this year opens = what you carried out of LAST year's
    // area. Record it (every non-eagle species + the forest grown) against that departing
    // area, so returning next loop nudges your restart up and partly re-grows the forest.
    // Different areas are different habitats: populations do NOT haul across; they fall back
    // to defaults per area (see _computeYearStartPops).
    const t = this.terrain;
    if (t && t._quadIndexForCycle && this.cycle > 0) {
      if (!this._areaMoaBest) this._areaMoaBest = {};
      if (!this._areaForest) this._areaForest = {};
      const leaveIdx = t._quadIndexForCycle(this.cycle - 1);
      const rec = this._areaMoaBest[leaveIdx] || (this._areaMoaBest[leaveIdx] = {});
      const allKeys = [...((this.activeSpecies && this.activeSpecies.moa) || []),
                       ...((this.activeSpecies && this.activeSpecies.other) || [])];
      for (const k of allKeys) rec[k] = sim.getSpeciesCount(k);   // "on the last completion of that area"
      this._areaForest[leaveIdx] = sim.countForestTrees ? sim.countForestTrees() : 0;
    }

    // (A year that ended with every goal met: its quadrant's alpine flowers come up twice as thick.)
    ALPINE_FLORA.yearDone(this);

    // 1a) Mast-mauri goal lifecycle. STARTING the mast-goal year arms a fresh objective
    //     (gain `target` mauri this year). Starting any OTHER year closes it: the
    //     _mastGoalReached latch then stands as this loop's outcome for the year-3/4 branch.
    const mastGoalCfg = this.currentLevel.mastGoal || null;
    if (entry && entry.mastGoalYear && mastGoalCfg) {
      this._mastGoalActive = true;
      this._mastGoalReached = false;
      this._mastGoalTarget = mastGoalCfg.target ?? 200;
      this._mastGoalStartEarned = this.mauri ? this.mauri.totalEarned : 0;
      this._mastTreesAt = null;
      this._mastGoalStartTurn = this.simulation ? this.simulation.seasonTurns || 0 : 0;
    } else {
      this._mastGoalActive = false;
    }

    // 1b) Force a mast (rimu bloom) this year when the schedule says so: how a reached goal
    //     (mast in year 3) or a missed goal (late mast in year 4) lands.
    if (entry && entry.mast) this._mastYearTargetCycle = this.cycle;

    // 1c) FOCUS: the schedule's bird focus, plus the ONE focus moa (moaFocus: the zone moa,
    //     see _moaZoneForCycle). moaFocus is folded into the focus set so it is a loss
    //     condition, highlighted, topped to its floor, and given a population goal like any
    //     focus species. Any other moa named in the schedule's focus is dropped. The other
    //     zone moa is this year's off-focus moa (freeplayOffMoa).
    const isMoaKey = (k) => (typeof MOA_SPECIES !== 'undefined' && !!MOA_SPECIES[k]);
    let note = null, introduce = null, focus = null;
    let moaFocus = null, nestingGoal = false, kokakoStretch = false, moaGoalsWithheld = false;
    if (entry) {
      moaFocus = (entry.moaFocus && this._speciesUsable(entry.moaFocus)) ? entry.moaFocus : null;
      const f = (entry.focus || []).filter(k => this._speciesUsable(k) && !(isMoaKey(k) && moaFocus && k !== moaFocus));
      if (moaFocus && !f.includes(moaFocus)) f.push(moaFocus);
      if (f.length) { focus = f; note = entry.note || null; introduce = entry.introduce || null; }
      nestingGoal = !!entry.nestingGoal && !!moaFocus;
      kokakoStretch = !!entry.kokakoStretch;
      moaGoalsWithheld = !!entry.moaGoalsWithheld;
    }
    if (!focus) focus = ranked.slice(0, 2).map(s => s.k);   // dynamic fallback
    this.freeplayFocus = focus;
    this.freeplayOffMoa = this._zoneMoaKeys().filter(k => !focus.includes(k));

    // 2–4) YEAR-START POPULATIONS (reset-to-default + per-area nudge). Populations don't
    //   haul across areas: each species falls back to its default, nudged up by how many you
    //   held HERE last visit, then this year's introduces + the focus floor are layered on.
    //   Computed for the area we're MOVING to (enterIdx). The zone moa then take their
    //   off-focus carry / returning shortfall (_applyZoneMoaCarry).
    const enterIdx = (t && t._quadIndexForCycle) ? t._quadIndexForCycle(this.cycle) : 0;
    //   On a level whose quadrants live on (mechanics.livingQuadrants), the years after the first
    //   hold whoever lives in the one ahead, and no fewer than its floors (mauri_crossing.js).
    const crossCfg = (typeof YEAR_CROSSING !== 'undefined') ? YEAR_CROSSING.cfg() : null;
    const crossing = !!crossCfg && this.cycle > 0;
    const yearPops = crossing ? YEAR_CROSSING.startPops(this, entry, this.freeplayFocus)
                              : this._computeYearStartPops(entry, this.freeplayFocus, protectFloor, enterIdx);
    const zoneMoaNotice = crossing ? null : this._applyZoneMoaCarry(yearPops, moaFocus, protectFloor);

    // Announce this year's newcomers (species the area didn't already hold).
    const areaHistNow = (this._areaMoaBest && this._areaMoaBest[enterIdx]) || {};
    if (introduce) for (const spec of introduce) {
      if (spec && this._speciesUsable(spec.type) && !(areaHistNow[spec.type] > 0)) {
        this.addNotification(`${this._freeplaySpeciesName(spec.type)} are introduced to the forest.`, 'info');
      }
    }

    if (this.cycle === 0) {
      // Year 1: no camera pan; the initial spawn already placed the moa/bird defaults, so
      // just top up to this year's start (adds the introduced kākā, tops focus to floor).
      this._applyYearStartTopUp(yearPops);
      if (crossCfg) YEAR_CROSSING.openingHerds(sim);
    } else {
      // Later years: the pan regenerates the cast on the new ground; hand it the counts,
      // plus how much cultivated forest to re-grow here (forest legacy).
      sim._yearStartPops = yearPops;
      const forestBest = (this._areaForest && this._areaForest[enterIdx]) || 0;
      const legacyFrac = (M.freeplayYearReset || {}).forestLegacy ?? 0;
      sim._forestLegacyTarget = Math.round(forestBest * legacyFrac);
    }

    // 5) Protect the NON-FOCUS background species present this year from any wipe (dynamic
    //    floor). Each holds at the floor: it doesn't starve (Moa.update) and can't be hunted
    //    below it (handleEagleCatch), and the per-frame floor watch in _checkFreeplayYear
    //    respawns any that are thinned. Only species the area holds this year are floored
    //    (start count > 0), so an absent bird isn't conjured into existence.
    //    The FOCUS species are NOT floored: this year's goal species (freeplayFocus, with its
    //    one zone moa). They are what you must keep alive — a focus species that starves or is
    //    hunted to extinction ends the run (see the loss check in update()). The off-focus zone
    //    moa isn't floored either: it may die out here, and simply carries that forward.
    const focusSet = this._freeplayFocusSet();
    const offMoa = new Set(crossCfg ? [] : this.freeplayOffMoa);   // (where the quadrants live on it is one of the residents, floored as they are)
    const floors = {};
    // (Living quadrants with `returns`: no floor for the rest either; one that dies out here is
    // quietly back next year. QUADRANTS._quietReturns.)
    const noFloors = crossCfg && typeof QUADRANTS !== 'undefined' && QUADRANTS.on() && !!QUADRANTS.cfg().returns;
    if (!noFloors) for (const k in yearPops.moa) if (yearPops.moa[k] > 0 && !focusSet.has(k) && !offMoa.has(k)) floors[k] = protectFloor;
    if (!noFloors) for (const k in yearPops.others) if (yearPops.others[k] > 0 && !focusSet.has(k)) floors[k] = protectFloor;
    if (crossing) QUADRANTS.yearFloors = floors;   // (for the quadrant ahead, not the one still in view)
    else sim.dynamicFloors = floors;

    // 6) Highlight the focus species in the UI, and the off-focus zone moa alongside (its
    //    population stays on show, though losing it isn't a loss).
    if (typeof SPECIES_HIGHLIGHT !== 'undefined') {
      SPECIES_HIGHLIGHT.clear();
      for (const k of this.freeplayFocus) SPECIES_HIGHLIGHT.add(k);
      for (const k of this.freeplayOffMoa) SPECIES_HIGHLIGHT.add(k);
    }

    // 6b) Per-year interaction palette: swap the toolbar to this year's tools (a new
    // set each year), falling back to the level's base palette. The focus moa's favoured
    // plant is added (and the other zone moa's dropped). Rebuild the toolbar layout, and drop
    // a selected tool that isn't in the new set.
    const yearTools = entry && entry.availablePlaceables &&
      this._kawakawaSwapped(this._yearPaletteWithMoaPlant(entry.availablePlaceables, moaFocus));
    this._yearTools = yearTools || null;   // (before the season's own: see _refreshSeasonTools)
    const yearPalette = this._withSeasonTools(yearTools);
    if (yearPalette) this.activePlaceables = this._resolvePalette(yearPalette);
    else if (this.currentLevel._resolvedPlaceables) this.activePlaceables = this.currentLevel._resolvedPlaceables;
    // Once the first winter has banned kawakawa, keep it out of every later year's palette.
    if (this._kawakawaBanned && this.activePlaceables) delete this.activePlaceables.kawakawa;
    if (this.ui && this.ui._calculateLayoutPositions) this.ui._calculateLayoutPositions();
    if (this.selectedPlaceable && this.activePlaceables && !this.activePlaceables[this.selectedPlaceable]) {
      this.selectedPlaceable = null;
    }

    // 7) Eagles re-immigrate if the apex predator was lost (this ends any boom).
    if (M.emergentEagles && sim.countAliveEagles() === 0 && !crossing) {
      sim.spawnEagle(); sim.spawnEagle();
      sim.boomSpecies = null;
    }

    // 7b) Moa nest founding: every year, growing a patch of the focus moa's favoured plant
    //     (lancewood / speargrass) with that moa drawn in founds a NEW nest; the only way the
    //     focus moa gets nests (the off-focus moa is given one; see _designatedNestSpecies
    //     below). See Simulation._updateMoaNestingFormation.
    const zone = this._moaZoneForCycle(this.cycle);
    const FAVOURED_PLANT = { little_bush_moa: 'lancewood', upland_moa: 'speargrass' };
    if (sim) {
      const plantType = (zone && zone.moa === moaFocus && zone.plant) || FAVOURED_PLANT[moaFocus];
      sim.moaNestingWatch = (moaFocus && plantType) ? { speciesKey: moaFocus, plantType } : null;
    }

    // 8) Build this year's goals: a population goal per focus species, plus, for a
    //    nesting-goal year, a "settle N new nesting sites" goal for the paired moa. A
    //    kōkako goal in the reached branch is a bonus STRETCH (worth more, opt-in). The
    //    first loop's opening years withhold the moa's goals (moaGoalsWithheld).
    const goalReward = Math.round((M.freeplayGoalReward ?? 80) * (1 + this.coldIndex));
    const nestTarget = this.currentLevel.freeplayNestingGoal ?? M.freeplayNestingGoal ?? 2;
    const goals = [];
    for (const k of this.freeplayFocus) {
      if (moaGoalsWithheld && k === moaFocus) continue;
      let target = targets[k] || defaultTarget;
      // Where the quadrants live on, the goal is more of them than lived there (mauri_crossing.js).
      if (crossCfg) target = YEAR_CROSSING.goalTarget(k, yearPops.moa[k] ?? yearPops.others[k] ?? 0);
      // Flighted-bird ramp: each time a flighted focus species returns, its goal climbs at least
      // +2 over the last time it was focus (capped at the species' breeding cap so it stays
      // reachable). Kākāpō is flightless — in FLYER_TYPES only for egg routing — so it's excluded.
      if (!crossCfg && typeof FLYER_TYPES !== 'undefined' && FLYER_TYPES.has(k) && k !== 'kakapo') {
        const last = this._flyerFocusTargets[k];
        if (last != null && target < last + 2) target = last + 2;
        const cap = this._flyerGoalCap(k);
        if (cap != null) target = Math.min(target, cap);
        this._flyerFocusTargets[k] = target;
      }
      const stretch = kokakoStretch && k === 'kokako';
      goals.push({
        name: `${stretch ? 'Stretch: ' : ''}${this._freeplaySpeciesName(k)} ≥ ${target}`,
        condition: () => this.simulation.getSpeciesCount(k) >= target,
        reward: stretch ? Math.round(goalReward * 1.5) : goalReward,
        stretch, bird: k !== moaFocus, full: (yearPops.others[k] || 0) >= target,
        achieved: false
      });
    }
    if (nestingGoal && moaFocus) {
      const base = (sim.stats && sim.stats.nestingSitesMade) || 0;
      goals.push({
        name: `Settle ${nestTarget} new ${this._freeplaySpeciesName(moaFocus)} nests`,
        condition: () => (((this.simulation.stats && this.simulation.stats.nestingSitesMade) || 0) - base) >= nestTarget,
        reward: goalReward,
        achieved: false
      });
    }
    // Mast years are the ONLY time the kākāpō breed, so every mast year carries a kākāpō
    // population goal. Added here when kākāpō aren't already this year's focus (that path
    // already sets their goal) and some exist to grow, so the goal is always meetable.
    if (this._isMastYear() && this._speciesUsable('kakapo') &&
        !this.freeplayFocus.includes('kakapo') && (crossing ? yearPops.others.kakapo || 0 : sim.getSpeciesCount('kakapo')) > 0) {
      const kt = crossCfg ? YEAR_CROSSING.goalTarget('kakapo', yearPops.others.kakapo || 0) : (targets['kakapo'] || defaultTarget);
      goals.push({
        name: `${this._freeplaySpeciesName('kakapo')} ≥ ${kt}`,
        condition: () => this.simulation.getSpeciesCount('kakapo') >= kt,
        reward: goalReward, bird: true,
        achieved: false
      });
    }
    this.goals = crossCfg && crossCfg.goals === 'ways' && moaFocus && !moaGoalsWithheld
      ? YEAR_CROSSING.yearGoals(this, goals, moaFocus, yearPops.moa[moaFocus] ?? 0, goalReward) : goals;

    // 8b) Stats export: open this year's record (focus, goals offered, climate, palette
    //     usage + per-season snapshots fill in as the year plays). See exportFreeplayStats.
    this._beginYearStatRecord(this.goals, entry);

    // 9) Announce the year: its place's name, large (where the quadrants have names), and in the
    //    log the generic "protect X & Y", and the schedule's own note if it has one.
    const place = this._placeOfYear(this.cycle);
    if (place) this.sayBig(place, 'place');
    const stage = (typeof ClimateDrift !== 'undefined' && this._climateCfg)
      ? ClimateDrift.stageName(this.coldIndex) : '';
    const names = this.freeplayFocus.map(k => this._freeplaySpeciesName(k)).join(' & ');
    this.addNotification(`Year ${this.cycle + 1}${stage ? '; ' + stage : ''}: protect ${names}`, 'info');
    if (note) this.addNotification(note, 'info');
    if (zoneMoaNotice) this.addNotification(zoneMoaNotice, 'info');

    // 10) Mast year onset: announce the boom and seed a few extra fruit-birds to the
    // feast so it reads at once (forest growth + faster breeding do the rest all year).
    if (this._isMastYear()) {
      this.addNotification('Mast year! The podocarp forest blooms.', 'success');
      // Seed a few extra forest fruit-birds to the feast (kererū is retired from Free Play,
      // so the boom is carried by the kākā and kōkako). Only species active this level.
      if (sim._spawnOtherEntities && !crossing) {
        const active = (this.activeSpecies && this.activeSpecies.other) || [];
        if (active.includes('kaka')) sim._spawnOtherEntities('kaka', 2);
        if (active.includes('kokako')) sim._spawnOtherEntities('kokako', 1);
      }
    }

    // Per-year nesting-site override (e.g. the kea year: two fewer sites, all on the
    // LEFT/forest half, so you must drive moa off a live forest nest, not claim an empty
    // one). Read by Simulation._seedNestingSites. Year 1 has no camera pan, so re-seed here;
    // later years re-seed inside the pan's spawnAreaEntities with this set.
    sim._nestingOverride = (entry && entry.nesting) ? entry.nesting : null;
    // The off-focus zone moa can't found nests this year (only the focus moa's favoured plant is
    // on the toolbar), so it starts the year with a designated nest of its own, set among its
    // herd once the year's cast is on the ground (Simulation._placeDesignatedNest).
    // (Where the quadrants live on, every kind has its own nests there: mauri_quadrants.js.)
    sim._designatedNestSpecies = crossCfg ? [] : this.freeplayOffMoa.slice();
    if (this.cycle === 0) {
      sim._seedNestingSites();
      if (crossCfg) QUADRANTS.begin(this);
    }

    // World grid: LAST, once this year's populations are settled, pan the camera to the
    // year's area of the continuous land and regenerate the cast there (a no-op on year 1 /
    // classic levels). Snapshots the populations above, so they carry across.
    this._scrollWorldGrid();

    // Tutorial: the year's toolbar, focus and goals now exist for tips to point at.
    if (this.tutorial) this.tutorial.fireEvent(TUTORIAL_EVENTS.YEAR_START, { cycle: this.cycle });
  }

  // What the place the year `cycle` is spent in is called, or null (QUADRANTS.placeName).
  _placeOfYear(cycle) {
    const t = this.terrain;
    return typeof QUADRANTS !== 'undefined' && t && t._quadIndexForCycle ? QUADRANTS.placeName(t._quadIndexForCycle(cycle)) : null;
  }

  // World grid (endless years): at each year boundary, move to this year's area of the one
  // continuous landmass via a staged transition: fadeOut (the old cast's last moments), pan (it is
  // unloaded), fadeIn (the new area's cast is there). Kicks off the transition here;
  // _updateWorldGridPan drives its phases. Those are the simulation's times. What is SEEN is one
  // long move of the view across the land, on its own clock: YEAR_VIEW (mauri_landview.js). Year 1
  // opens on the start area with no move.
  _scrollWorldGrid() {
    const t = this.terrain;
    if (!t || !t.hasWorldGrid) return;
    if (this.cycle === 0) return;   // opening area is already framed at init

    const q = t.quadrantForCycle(this.cycle);
    if (q[0] === t.activeCol && q[1] === t.activeRow) return;   // already here

    // Begin the transition on the still-living area; nothing is unloaded until the
    // fade-out completes (see _updateWorldGridPan).
    const fromCol = t.activeCol;
    // (A level with the player's camera: it backs out to the whole area along the move.)
    this._huntCam = null;
    if (this.camera) this.camera.tween = null;
    this._yearTransition = { phase: 'fadeOut', timer: 0, col: q[0], row: q[1] };

    const place = QUADRANTS.said({ i: t._quadIndexForCycle(this.cycle) });
    const dir = q[0] < fromCol ? 'downslope to the west'
              : q[0] > fromCol ? 'upslope to the east'
              : 'across the range';
    this.addNotification(`The kāhui moves ${place ? 'to ' + place : dir}.`, 'info');
  }

  // Glacial deepening: once per full loop (returning to the tour's start), reshape the
  // SAME land colder so glacial habitats climb higher over the run, and widen the play
  // window to the loop's zoom (worldGrid.zoomByLoop). The land is made ahead of time over the
  // half year before (LAND_PREP), or here if it isn't ready; the view eases from the old ground
  // to the new as it moves (YEAR_VIEW).
  _maybeGlacialDeepen() {
    const t = this.terrain, want = this._landChangeAt(this.cycle);
    if (!want) return;
    YEAR_VIEW.beforeLand(this);
    const ready = LAND_PREP.take(this, want);
    if (want.zoom != null) {
      CONFIG.zoom = want.zoom;
      if (!ready) { t.glacialAdvance = want.advance; t.resizeWindow(want.zoom); }   // one regeneration covers both changes
      this._fitPlayWindow();
    } else if (!ready) {
      t.glacialAdvance = want.advance;   // (as setGlacialAdvance, but the land may change for its forest alone)
      t.generate();
    }
    // (Eagle & plant pressure now ramps every year in _applyFreeplayYearPressure, not here.)
  }

  // How the land will change as `cycle` begins: { advance, zoom } (zoom null if the window stays
  // as it is), or null if it won't.
  _landChangeAt(cycle) {
    const t = this.terrain;
    if (!t || !t._quadIndexForCycle || cycle < 1 || t._quadIndexForCycle(cycle) !== 0) return null;  // tour start only
    const loops = Math.floor(cycle / t._quadOrder.length);
    const wg = (this.currentLevel && this.currentLevel.worldGrid) || {};
    const perLoop = (wg.glacialPerLoop != null) ? wg.glacialPerLoop : 0;
    const cap = (wg.glacialCap != null) ? wg.glacialCap : 0.6;
    const advance = (perLoop > 0) ? Math.min(cap, loops * perLoop) : t.glacialAdvance;
    const z = this._zoomForLoop(loops), zoom = z != null && Math.abs(z - CONFIG.zoom) > 1e-4 ? z : null;
    // (Forest given to an area since the land was made, TerrainGenerator.forestGain, remakes it too.)
    const forest = t._forestSig && t._forestSig() !== (t._forestBuiltSig || '');
    if (zoom == null && Math.abs((t.glacialAdvance || 0) - advance) < 1e-4 && !forest) return null;
    return { advance, zoom };
  }

  // A loop's view zoom from worldGrid.zoomByLoop (the last entry holds); null when the
  // level keeps one fixed zoom.
  _zoomForLoop(loop) {
    const zl = this.currentLevel && this.currentLevel.worldGrid && this.currentLevel.worldGrid.zoomByLoop;
    if (!zl || !zl.length) return null;
    return START_ZOOM.zoom(this.currentLevel, loop, this.runZoom);   // (scaled by the run's start zoom)
  }

  // The play window has changed size mid-run (the land made again at a new view zoom): re-fit
  // everything sized to it (projection, spatial grids, view). Runs inside a year transition with
  // the cast unloaded; YEAR_VIEW then draws the view back from the old scale to the new one.
  _fitPlayWindow() {
    this._configureProjection();
    this.simulation.resizeWorld(this.terrain.mapWidth, this.terrain.mapHeight);
    this._resetCamera();
    this._updateViewTransform();
  }

  // Per-frame: drive the year transition. fadeOut → (unload + pan) → fadeIn. How much of the cast
  // shows comes from _ownCast; the loss checks are held while a transition runs (the empty pan
  // window is not a wipe).
  _updateWorldGridPan(dt) {
    const t = this.terrain;
    if (!t || !t.hasWorldGrid) return;
    if (this._yearTransition) this._stepYearTransition(dt);
    YEAR_VIEW.step(this, dt);
  }

  _stepYearTransition(dt) {
    const t = this.terrain, tr = this._yearTransition;

    if (tr.phase === 'fadeOut') {
      tr.timer += dt;
      if (tr.timer >= this._fadeOutFrames) {
        // Snapshot + unload the old area's cast and clear placed items, deepen the glacial if
        // this loop is due, then start the pan.
        YEAR_VIEW.beforeUnload(this);
        if (this.simulation && this.simulation.unloadAreaEntities) this.simulation.unloadAreaEntities();
        this._maybeGlacialDeepen();
        t.panToArea(tr.col, tr.row);
        YEAR_VIEW.start(this);
        tr.phase = 'pan';
      }
    } else if (tr.phase === 'pan') {
      if (t.isPanning()) t.updatePan(dt);
      if (!t.isPanning()) {
        // Pan settled: compute the new area's distributions, then fade the cast back in.
        if (this.simulation && this.simulation.spawnAreaEntities) this.simulation.spawnAreaEntities();
        tr.phase = 'fadeIn';
        tr.timer = 0;
      }
    } else {   // fadeIn
      tr.timer += dt;
      if (tr.timer >= this._fadeInFrames) this._yearTransition = null;
    }
  }

  // How much of the simulation's own cast shows [0..1] during a year transition: its animals and
  // placed items (`cast`) and its plants (`plants`). Where the next quadrant is peopled afresh, the
  // animals fade out before the move and the new ones in after; the old plants stay behind as the
  // view leaves them, and the new ones take over from the scenery there. Where the quadrants live
  // on (mauri_quadrants.js) everything simply stays, but for the years the land changes.
  _ownCast() {
    const tr = this._yearTransition, o = this._own || (this._own = { cast: 1, plants: 1 });
    const lives = typeof QUADRANTS !== 'undefined' && QUADRANTS.on();
    o.cast = o.plants = 1;
    if (tr && !lives) {
      if (tr.phase === 'fadeOut') o.cast = Math.max(0, 1 - tr.timer / this._fadeOutFrames);
      else o.cast = o.plants = tr.phase === 'fadeIn' ? Math.min(1, tr.timer / this._fadeInFrames) : 0;
    } else if (lives) o.cast = YEAR_VIEW.animals();
    o.plants = Math.min(o.plants, YEAR_VIEW.newPlants());
    return o;
  }

  // Whether the view is on its way to the next quadrant (fast-forward waits for it).
  viewMoving() { return !!this._yearTransition || YEAR_VIEW.on; }

  // Render alpha [0..1] for the whole cast: the one-shot level-start fade-in. frameCount-based so
  // it plays even while the opening tutorial tip holds the sim paused. Multiplies
  // drawingContext.globalAlpha in render(), which GL honours too (tryCapture reads it).
  _castRenderAlpha() {
    let a = 1;
    if (this._castFadeStartFrame != null) {
      const f = (frameCount - this._castFadeStartFrame) / this._castFadeFrames;
      if (f >= 1) { this._castFadeStartFrame = null; }
      else { const e = Math.max(0, f); a = Math.min(a, e * e * (3 - 2 * e)); }  // smoothstep ease
    }
    return a;
  }

  // Endless eagle-loss consequence: with no apex predator, the current dominant (non-focus)
  // moa surges unchecked, filling the population budget and crowding the focus species out
  // of the forest, until eagles re-immigrate next year.
  _updateEagleBoom() {
    const sim = this.simulation;
    if (!(typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.emergentEagles)) return;
    if (LEVEL_MECHANICS.yearCrossing) return;   // (there the calendar paces breeding: no surge)
    if (sim.countAliveEagles() === 0) {
      if (!sim.boomSpecies) {
        const dom = this._dominantNonFocusSpecies();
        if (dom) {
          sim.boomSpecies = dom;
          this.addNotification(`No eagles: ${this._freeplaySpeciesName(dom)} surge unchecked.`, 'error');
        }
      }
    } else if (sim.boomSpecies) {
      sim.boomSpecies = null;
    }
  }

  // Free Play HUD: the deepening-climate gauge (current year, glacial stage, a cold
  // thermometer, years survived). Drawn in screen space over the game.
  _renderClimateGauge() {
    if (this.state !== GAME_STATE.PLAYING && this.state !== GAME_STATE.PAUSED) return;
    const W = CONFIG.canvasWidth;
    const gw = 190, gh = 42, gx = W / 2 - gw / 2, gy = 44;
    push();
    noStroke();
    fill(20, 26, 34, 205); rect(gx, gy, gw, gh, 8);
    fill(224, 232, 226); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(13);
    text(`Year ${this.cycle + 1}`, gx + 10, gy + 14);
    textStyle(NORMAL); textSize(10); fill(168, 190, 178);
    const stage = (typeof ClimateDrift !== 'undefined') ? ClimateDrift.stageName(this.coldIndex) : '';
    text(stage, gx + 10, gy + 30);
    // thermometer
    const bx = gx + 84, by = gy + 11, bw = gw - 96, bh = 8;
    fill(40, 50, 58); rect(bx, by, bw, bh, 4);
    const t = Math.max(0, Math.min(1, this.coldIndex));
    fill(lerp(92, 208, t), lerp(172, 224, t), lerp(150, 246, t));
    rect(bx, by, bw * t, bh, 4);
    fill(150, 168, 158); textAlign(LEFT, CENTER); textSize(10);
    text(`survived: ${this._yearsSurvived}`, bx, gy + 30);

    // Mast Year tag: shown while a mast is booked ("coming" next year, then live this year),
    // so the player sees their costly investment on its way and landing.
    if (this._mastYearTargetCycle >= 0 && this._mastYearTargetCycle >= this.cycle) {
      const active = this._isMastYear();
      const label = active ? 'MAST YEAR' : 'mast year next';
      textAlign(CENTER, CENTER); textStyle(BOLD); textSize(10);
      const tw = textWidth(label) + 16, px = gx + gw / 2 - tw / 2, py = gy + gh + 4;
      fill(70, 138, 62, active ? 235 : 150); rect(px, py, tw, 16, 6);
      fill(242, 250, 236); text(label, gx + gw / 2, py + 8);
      textStyle(NORMAL);
    }
    pop();
  }

  // ============================================
  // KEA RAID: the player-driven raid action
  // ============================================

  // World ground point → screen pixel (inverse of _pointerWorld; uses the relief lift
  // so an indicator sits on the nest like the billboarded cast).
  _worldToScreen(x, y) {
    const py = this._groundPaintY(x, y);
    return { x: x * CONFIG.viewZoom + CONFIG.viewX, y: py * CONFIG.viewZoom + CONFIG.viewY };
  }

  _keaRaidCfg() {
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    return M.keaRaid || null;
  }

  // How many kea are STATIONED at a site: alive kea whose perch tree sits within the
  // station radius (a kea with no perch yet doesn't count; it hasn't settled).
  keaStationedCount(site) {
    const cfg = this._keaRaidCfg(); if (!cfg) return 0;
    const list = this.simulation.otherEntities && this.simulation.otherEntities.kea;
    if (!list) return 0;
    const rSq = (cfg.stationRadius ?? 140) ** 2;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const k = list[i];
      if (!k.alive || !k._perchTree || !k._perchTree.alive) continue;
      const dx = k._perchTree.pos.x - site.pos.x, dy = k._perchTree.pos.y - site.pos.y;
      if (dx * dx + dy * dy <= rSq) n++;
    }
    return n;
  }

  _moaNearSite(site, radius) { return this.simulation.moaNear(site.pos, radius); }

  // Success chance of raiding a site right now: high when the moa have left, low while
  // they're still crowding the nest (they drive the kea off). The formula is the
  // simulation's (Simulation.raidSuccessChance), shared with kea raiding on their own.
  _raidSuccessChance(site) {
    const cfg = this._keaRaidCfg(); if (!cfg) return 0;
    return this.simulation.raidSuccessChance(site);
  }

  // Attempt the raid: spend mauri, roll against the success chance, and on success
  // consume the site's eggs + destroy it + scatter its moa (destroyNestingSite).
  attemptRaid(site) {
    const cfg = this._keaRaidCfg();
    if (!cfg || !site || !site.alive) return;
    if ((site.eggCount || 0) <= 0) {   // nothing to raid; an empty site can't be claimed
      this._refuse(`No clutch to raid here.`);
      return;
    }
    if (this.keaStationedCount(site) < (cfg.stationCount ?? 3)) return;   // not enough kea
    const cost = cfg.cost ?? 60;
    if (this.mauri.mauri < cost) {
      this._refuse(`Not enough mauri to loose the kea (need ${cost}).`);
      return;
    }
    this.mauri.spend(cost);
    const chance = this._raidSuccessChance(site);
    const success = random() < chance;
    if (success) {
      const eaten = this.simulation.destroyNestingSite(site);
      this.addNotification(`The kea raid the nest; ${eaten} egg${eaten === 1 ? '' : 's'} taken.`, 'success');
      if (audioManager && audioManager.playEagleCatch) audioManager.playEagleCatch();
    } else {
      this.addNotification(`The moa drove the kea off; the raid failed.`, 'error');
      if (audioManager && audioManager.playMoaCall) audioManager.playMoaCall();   // the moa that saw them off
    }
    if (this.tutorial) this.tutorial.fireEvent(TUTORIAL_EVENTS.NEST_RAID, { site, success });
  }

  // Nest Raid is a NON-MODAL side panel (it does NOT grey out the play area), drawn in the
  // right column. It lists the moa nesting sites with their stationed-kea count and live
  // success%; hovering a row tints that nest in the play area (green = raidable, red = not)
  // and shows its success% at the nest's centre (see NestingSite.render). Selecting the Nest
  // Raid tool toggles the panel.
  _openRaidPanel() {
    this._raidPanelOpen = !this._raidPanelOpen;   // the tool toggles it
    this._raidPanelRows = null;
    if (!this._raidPanelOpen) this._clearRaidHover();
  }
  _closeRaidPanel() { this._raidPanelOpen = false; this._raidPanelRows = null; this._clearRaidHover(); }

  // Clear the per-site hover cue so the play-area tint/percent doesn't linger.
  _clearRaidHover() {
    const sites = this.simulation && this.simulation.nestingSites;
    if (sites) for (let i = 0; i < sites.length; i++) sites[i]._raidHover = null;
  }

  // Should the panel render? Open AND this level has the raid mechanic.
  _raidPanelActive() { return !!this._raidPanelOpen && !!this._keaRaidCfg(); }

  // ============================================
  // MAST-MAURI GOAL PANEL (the kākā year's objective; takes the Nest-Raid slot)
  // ============================================

  // What counts toward it: the mauri earned since the year began, and, where the level says so
  // (mastGoal.treeWorth), so much for each tree the player has sown this year that still stands.
  _mastGoalGained() {
    const gained = this.mauri ? Math.max(0, this.mauri.totalEarned - (this._mastGoalStartEarned || 0)) : 0;
    const worth = this.currentLevel && this.currentLevel.mastGoal && this.currentLevel.mastGoal.treeWorth;
    if (!worth || !this.simulation) return gained;
    if (this._mastTreesAt == null || Math.abs(this.playTime - this._mastTreesAt) >= 30) {   // (counted twice a second)
      this._mastTreesAt = this.playTime;
      let n = 0;
      for (const p of this.simulation.plants) if (p.alive && p.sown > this._mastGoalStartTurn) n++;
      this._mastTrees = n;
    }
    return gained + worth * this._mastTrees;
  }

  // Live progress of the year-2 mast objective. gained = mauri earned since the year
  // began; frac clamps to [0,1]; reached latches once the target is met.
  _mastGoalProgress() {
    const target = this._mastGoalTarget || 0;
    const gained = this._mastGoalGained();
    const frac = target > 0 ? Math.max(0, Math.min(1, gained / target)) : 0;
    return { gained: Math.round(gained), target, frac, reached: !!this._mastGoalReached };
  }

  // The mast-goal bar shows in place of the Nest-Raid panel during the active kākā mast-goal
  // year. They never both apply; that year carries no nest-raid tool.
  _mastGoalPanelActive() { return !!this._mastGoalActive; }

  // Draw the mast objective (non-modal, no clicks) in the box (x, y, w, h), set above the Mauri
  // dial and the tools (GameUI.renderMastBar): a rounded backing in the dial's colours, "MAST YEAR"
  // and the count on one line, and the fill toward the target under them.
  _renderMastGoalPanel(x, y, w, h) {
    const p = this._mastGoalProgress();
    push();
    fill(22, 32, 27, 215); stroke(100, 200, 130, 225); strokeWeight(2.5);
    rect(x, y, w, h, 14);
    noStroke();

    const pad = 16, lineY = y + 17;
    fill(232, 208, 150); textAlign(LEFT, CENTER); textSize(18);
    push(); if (typeof FreckleFace !== 'undefined') textFont(FreckleFace);
    text('MAST YEAR', x + pad, lineY); pop();
    fill(p.reached ? 160 : 205, p.reached ? 240 : 240, p.reached ? 170 : 215);
    textAlign(RIGHT, CENTER); textSize(13); textStyle(BOLD);
    text(p.reached ? `${p.gained} / ${p.target}  reached` : `${p.gained} / ${p.target}`, x + w - pad, lineY);
    textStyle(NORMAL);

    const barH = 12, barY = y + h - pad - barH + 4, barW = w - pad * 2;
    fill(12, 20, 16); rect(x + pad, barY, barW, barH, 6);
    const col = p.reached ? [120, 255, 150] : [214, 176, 96];
    fill(col[0], col[1], col[2]);
    rect(x + pad, barY, Math.max(barH, barW * p.frac), barH, 6);
    pop();
  }

  // Draw the panel at (x,y,w,h). Non-modal: no backdrop, records row rects for clicks,
  // and sets each live site's _raidHover from the mouse so the play area echoes the hover.
  _renderRaidPanel(x, y, w, h) {
    const cfg = this._keaRaidCfg();
    const sites = (this.simulation && this.simulation.nestingSites)
      ? this.simulation.nestingSites.filter(s => s.alive) : [];
    const need = cfg ? (cfg.stationCount ?? 3) : 3;
    const cost = cfg ? (cfg.cost ?? 60) : 60;
    this._clearRaidHover();

    push();
    fill(28, 36, 30, 238); stroke(120, 92, 70); strokeWeight(1.5);
    rect(x, y, w, h, 10); noStroke();

    const headH = 22;
    fill(232, 208, 150); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(14);
    push(); if (typeof FreckleFace !== 'undefined') textFont(FreckleFace);
    text('Nest Raid', x + 12, y + headH / 2 + 3); pop();
    textStyle(NORMAL);
    const close = { x: x + w - 24, y: y + 5, w: 18, h: 18 };
    fill(60, 46, 40); rect(close.x, close.y, close.w, close.h, 4);
    fill(220, 200, 190); textAlign(CENTER, CENTER); textSize(14);
    text('×', close.x + close.w / 2, close.y + close.h / 2 - 1);

    const rows = [];
    const bodyTop = y + headH + 4;
    const bodyH = Math.max(0, h - headH - 10);
    if (sites.length === 0) {
      fill(180, 160, 120); textAlign(CENTER, CENTER); textSize(12);
      text('No moa nests to raid yet.', x + w / 2, bodyTop + bodyH / 2);
    } else {
      const rowH = Math.max(18, Math.min(32, bodyH / sites.length));
      const mx = (typeof mouseX !== 'undefined') ? mouseX : -1;
      const my = (typeof mouseY !== 'undefined') ? mouseY : -1;
      for (let i = 0; i < sites.length; i++) {
        const s = sites[i];
        const ry = bodyTop + i * rowH;
        if (ry + rowH - 4 > y + h - 2) break;   // clip overflow rather than spill
        const stationed = this.keaStationedCount(s);
        const ready = stationed >= need;
        const afford = this.mauri.mauri >= cost;
        const hasClutch = (s.eggCount || 0) > 0;   // an empty nest can't be raided (drive moa onto it first, then off)
        const raidable = ready && afford && hasClutch;
        const pct = Math.round(this._raidSuccessChance(s) * 100);
        const rx = x + 7, rw = w - 14, rh = rowH - 4;
        const hovered = mx >= rx && mx <= rx + rw && my >= ry && my <= ry + rh;

        fill(raidable ? (hovered ? 72 : 54) : 46, raidable ? (hovered ? 100 : 78) : 54,
             raidable ? (hovered ? 66 : 56) : 48, 236);
        stroke(raidable ? 130 : 82, raidable ? 182 : 104, 120, 190); strokeWeight(1);
        rect(rx, ry, rw, rh, 5); noStroke();

        fill(230, 240, 230); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(11);
        text(`${s.habitat === 'forest' ? 'Forest' : 'Open'} · ${s.eggCount}`, rx + 8, ry + rh / 2);
        textStyle(NORMAL); textAlign(RIGHT, CENTER); textSize(10);
        let tag, tc;
        if (!hasClutch)   { tag = `no clutch`;               tc = [150, 162, 150]; }
        else if (!ready)  { tag = `${stationed}/${need} kea`; tc = [200, 150, 120]; }
        else if (!afford) { tag = `need ${cost}`;            tc = [200, 150, 120]; }
        else              { tag = `RAID · ${pct}%`;          tc = [242, 212, 120]; }
        fill(tc[0], tc[1], tc[2]); textStyle(raidable ? BOLD : NORMAL);
        text(tag, rx + rw - 8, ry + rh / 2); textStyle(NORMAL);

        rows.push({ x: rx, y: ry, w: rw, h: rh, site: s, clickable: raidable });
        if (hovered) s._raidHover = { raidable, pct };
      }
    }
    pop();
    this._raidPanelRows = { rows, close, panel: { x, y, w, h } };
  }

  // Non-modal click routing: consume clicks that land on the panel (raiding a clickable
  // row, or the × close); return false for anything else so the play area stays live.
  _raidPanelClick(mx, my) {
    if (!this._raidPanelOpen) return false;
    const d = this._raidPanelRows;
    if (!d) return false;
    const c = d.close;
    if (c && mx >= c.x && mx <= c.x + c.w && my >= c.y && my <= c.y + c.h) { touchSound('back'); this._closeRaidPanel(); return true; }
    for (let i = 0; i < d.rows.length; i++) {
      const r = d.rows[i];
      if (mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h) {
        if (r.clickable) { touchSound('animal'); this.attemptRaid(r.site); }   // the kea loosed
        else touchSound('refuse');
        return true;   // consume clicks on any row (the panel is non-modal only OUTSIDE it)
      }
    }
    const p = d.panel;
    return !!(p && mx >= p.x && mx <= p.x + p.w && my >= p.y && my <= p.y + p.h);   // swallow clicks on the panel body
  }

  // Tap a moa egg on the map → the nearest HUNGRY kea within range flies over to eat it:
  // a quick, direct nudge, distinct from the strategic site raid.
  _tryDirectKeaToEgg(mx, my) {
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : {};
    if (!M.keaTapEgg || !this.simulation) return false;
    const world = this._pointerWorld(mx, my);
    const tapR = M.keaTapClickRadius ?? 26;
    const eggs = this.simulation.getNearbyEggs ? this.simulation.getNearbyEggs(world.x, world.y, tapR) : [];
    let egg = null, bestSq = Infinity;
    for (let i = 0; i < eggs.length; i++) {
      const e = eggs[i];
      if (!e.alive || e.hatched) continue;
      if (e.offspringType && e.offspringType !== 'moa') continue;
      const dx = e.pos.x - world.x, dy = e.pos.y - world.y, d2 = dx * dx + dy * dy;
      if (d2 < bestSq) { bestSq = d2; egg = e; }
    }
    if (!egg) return false;
    const kea = this.simulation.otherEntities && this.simulation.otherEntities.kea;
    if (!kea) return false;
    const eatRSq = (M.keaEatRadius ?? 220) ** 2, hungerGate = M.keaTapHunger ?? 30;
    let best = null, bSq = Infinity;
    for (let i = 0; i < kea.length; i++) {
      const k = kea[i];
      if (!k.alive || k.hunger < hungerGate) continue;
      const dx = k.pos.x - egg.pos.x, dy = k.pos.y - egg.pos.y, d2 = dx * dx + dy * dy;
      if (d2 <= eatRSq && d2 < bSq) { bSq = d2; best = k; }
    }
    if (!best) { this._refuse('No hungry kea close enough to take that egg.', 'info'); return true; }
    best._directedEgg = egg;
    if (typeof KERERU_STATE !== 'undefined') best.state = KERERU_STATE.FLYING;
    this.addNotification('A kea darts in to take the egg.', 'info');
    // Its wings, and its own voice answering (a short snippet of the kea recording).
    touchSound('animal');
    if (audioManager && audioManager.playVoiceCue) audioManager.playVoiceCue('kea', 1.6);
    return true;
  }

  // The player asked for something that can't be done: say why, over a dull knock.
  _refuse(text, type = 'error') {
    this.addNotification(text, type);
    touchSound('refuse');
  }

  addNotification(text, type = 'info') {
    if (typeof QUADRANTS !== 'undefined') QUADRANTS.note(text);   // (for the second screen's list)
    this.notifications.push({
      text, type,
      life: 600,
      maxLife: 600,
      time: this.playTime,
      _cachedWidth: null
    });
    if (this.notifications.length > 8) this.notifications.shift();
  }
  
  onSeasonChange() {
    const season = this.seasonManager.current;
    const seasonKey = this.seasonManager.currentKey;

    // Free Play stats: close out the season that just ended (record its Mauri / avg-pop /
    // equality / focal-population deltas against the baseline), then re-arm the baseline so
    // the incoming season starts fresh once this frame's pan settles (see update()).
    if (this.currentLevel && this.currentLevel.endless) {
      this._closeSeasonSnapshot();
      this._seasonSnapPending = true;
    }

    this.addNotification(`Season changed to ${season.name} ${season.icon}`, 'info');
    if (audioManager) audioManager.playSeasonChange(seasonKey);
    if (this.simulation) this.simulation.seasonTurns = (this.simulation.seasonTurns || 0) + 1;
    this._seasonalArrivals();
    this._refreshSeasonTools();   // (level.seasonPlaceables)

    // Module levels: the story moves into the new season (its goals, moves and prompts).
    if (this.module) this.module.onSeasonChange(seasonKey);

    // Glacial predation: winter drives an extra hungry eagle to hunt.
    if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.winterPredation && seasonKey === 'winter') {
      this.simulation.spawnEagle();
      this.addNotification("The glacial winter drives a hungry eagle to hunt.", 'error');
    }

    // Endless (the area entering the LGM): the FIRST winter closes the door on the warm
    // forest. Kawakawa, a frost-tender lowland plant of the mild opening, can no longer be
    // established (stripped from the palette for good), and any standing groves wither out
    // over that winter. One-shot per run; the year opens on summer, so this ban still falls
    // within Year 1. See _banKawakawa.
    if (this.currentLevel && this.currentLevel.endless && seasonKey === 'winter' && !this._kawakawaBanned &&
        this.currentLevel.kawakawaReplacement) {   // (only where the level has kawakawa to lose)
      this._banKawakawa();
    }
    if (this.tutorial) {
      this.tutorial.fireEvent(TUTORIAL_EVENTS.SEASON_CHANGE, { season, seasonKey });
    }
    
    const aliveMoas = this.simulation.moas.filter(m => m.alive);
    const migrationMessages = this.seasonManager.getMigrationMessages(aliveMoas);
    
    if (migrationMessages.current) {
      setTimeout(() => this.addNotification(migrationMessages.current, 'info'), 500);
    }
  }

  // First-winter kawakawa lock (endless mode, see onSeasonChange). Removes kawakawa from
  // the toolbar permanently for this run, drops it if it was the selected tool, and
  // frost-kills any standing groves so they wither out over the winter.
  _banKawakawa() {
    this._kawakawaBanned = true;
    if (this.activePlaceables && this.activePlaceables.kawakawa) {
      // Swap the level's kawakawaReplacement (the waterhole) into kawakawa's slot, keeping
      // every other tool's resolved def (and its year overrides) as is.
      const rep = this.currentLevel && this.currentLevel.kawakawaReplacement;
      const next = {};
      for (const k of Object.keys(this.activePlaceables)) {
        if (k !== 'kawakawa') next[k] = this.activePlaceables[k];
        else if (rep && !this.activePlaceables[rep]) Object.assign(next, this._resolvePalette({ [rep]: {} }));
      }
      this.activePlaceables = arrangePalette(next, this.currentLevel);
      if (this.selectedPlaceable === 'kawakawa') this.selectedPlaceable = null;
      if (this.ui && this.ui._calculateLayoutPositions) this.ui._calculateLayoutPositions();
    }
    if (this.simulation && this.simulation.placeables) {
      for (const p of this.simulation.placeables) {
        if (p.type === 'kawakawa' && p.frostKill) p.frostKill();
      }
    }
    const repName = this.activePlaceables && this.currentLevel && this.activePlaceables[this.currentLevel.kawakawaReplacement]
      ? this.activePlaceables[this.currentLevel.kawakawaReplacement].name : null;
    this.addNotification(`The kawakawa cannot hold in the cold.${repName ? ` The ${repName} takes its place.` : ''}`, 'info');
  }

  // Leave the current level and return to the habitat-select menu (from the pause
  // screen's "Exit to Menu" button). Mirrors the WON/LOST "return to menu" path.
  _exitToMenu() {
    this._closeAttempt('quit');
    if (this.encyclopedia) this.encyclopedia.close();
    this.selectedPlaceable = null;
    this.movingPlaceable = null;
    // Unlike a natural win/loss (playWin/playLoss stop the audio for us), this manual
    // exit has no sound call, so silence the gameplay track and voices ourselves.
    if (audioManager) { audioManager.stopBackground(); audioManager.stopAllVoices(); }
    this._replaySeed = null;   // (the menu always starts the next run on a new seed)
    this.state = GAME_STATE.LEVEL_SELECT;
  }

  // The player's pause (Esc / Space / P, the HUD's pause button, the card's Resume). While a
  // tutorial tip has the game paused, it opens (and closes) the pause card over the tip
  // instead (_pauseMenu), leaving the game paused for the tip.
  togglePause() {
    if (this.state !== GAME_STATE.PAUSED && this.state !== GAME_STATE.PLAYING) return;
    if (this._thrivingCard) { this._keepPlayingThriving(); touchSound('resume'); return; }   // (the forest-thriving card)
    const tipPaused = this.state === GAME_STATE.PAUSED && this.tutorial && this.tutorial._pausedByTutorial;
    if (tipPaused) this._pauseMenu = !this._pauseMenu;
    else if (this.state === GAME_STATE.PAUSED) this.state = GAME_STATE.PLAYING;
    else if (this.state === GAME_STATE.PLAYING) this.state = GAME_STATE.PAUSED;
    touchSound(this._pauseCardUp() ? 'pause' : 'resume');
  }

  // Whether the PAUSED card shows: a pause the player asked for (a tip's own pause shows just
  // the tip, unless the player opened the card over it).
  _pauseCardUp() {
    if (this.state !== GAME_STATE.PAUSED) return false;
    if (this._thrivingCard) return true;   // (the forest-thriving card stands in for it)
    return !(this.tutorial && this.tutorial._pausedByTutorial) || !!this._pauseMenu;
  }

  // Whoever has a moment playing (a module's director, or a chapter level's runner), else null:
  // while one plays the world stands still and its big words show (see MomentPlayer).
  _storyMoment() {
    if (this.module && this.module.moment) return this.module;
    if (this.chapters && this.chapters.moment) return this.chapters;
    return null;
  }

  // A tip (or a module's big words) is on screen: the pause card then draws over it.
  _tipOnScreen() {
    return !!(this._storyMoment() ||
              (this.tutorial && this.tutorial.active && this.tutorial.currentTip));
  }

  // Restart the current level from the top (the pause and end cards' Restart, the R key). A new
  // seed when `newSeed` (by default the "Random seed on restart" setting), else this run's seed
  // again (see setRandomSeedOnRestart).
  _restartLevel(newSeed = CONFIG.randomSeedOnRestart) {
    if (!this.currentLevel) return;
    const seed = this.runSeed;
    this._closeAttempt('quit');
    this.loadLevel(this.currentLevel.id);
    this._replaySeed = (!newSeed && seed != null) ? seed : null;
    this._replayZoom = this.runZoom;   // (the land as it was: the zoom is part of it)
    this._startLoading();
  }

  // The pause and end cards' restart buttons: Restart (as the setting says), and with "Random
  // seed on restart" off, "Restart with new seed" under it. `label` renames the first.
  _restartButtons(label = "Restart") {
    const btns = [{ label, action: () => this._restartLevel() }];
    if (!CONFIG.randomSeedOnRestart) btns.push({ label: "Restart with new seed", action: () => this._restartLevel(true) });
    return btns;
  }

  // Straight into a level, no splash (the win card's "Next module", the URL's ?level=).
  _startLevel(id) {
    this.loadLevel(id);
    if (this.currentLevel && this.currentLevel.id === id) this._startLoading();
  }

  // ?level=<id or family>&sketch=<label>&seed=<n>&bench=<runs>&years=<n>: start a level as the
  // page opens, with no menu and no splash (a sketch to test, or a research run; tools/batch.js
  // drives it this way). ?seed on its own seeds the next level the player starts.
  autoStartFromURL() {
    if (typeof window === 'undefined' || !window.location) return false;
    const q = new URLSearchParams(window.location.search);
    // (?seed= takes a seed's code, "4821-z6", and ?zoom= a notch of the start zoom, 1 the widest.)
    const seed = START_ZOOM.parse(q.get('seed'));
    if (seed) { this._urlSeed = seed.seed; if (/z/i.test(q.get('seed'))) this._urlZoom = seed.zoom; }
    const zq = Number(q.get('zoom'));
    if (q.get('zoom') && START_ZOOM.ok(zq - 1)) this._urlZoom = zq - 1;
    const want = q.get('level');
    if (!want) return false;
    let def = LEVEL_REGISTRY.get(want);
    if (!def && LEVEL_REGISTRY.getFamily) {   // a family name, with ?sketch=<label> (else its default)
      const fam = LEVEL_REGISTRY.getFamily(want), label = (q.get('sketch') || '').toLowerCase();
      const sketches = fam ? LEVEL_REGISTRY.sketchesOf(want) : [];
      def = sketches.find(l => ((l.sketch && l.sketch.label) || '').toLowerCase() === label) ||
            (fam && fam.defaultSketch ? LEVEL_REGISTRY.get(fam.defaultSketch) : null) || sketches[0] || null;
    }
    if (!def) { console.warn(`[url] no level or family "${want}"`); return false; }
    // A journey tile past this release's end can't be started from the URL either, except on
    // localhost (tools/batch.js runs there).
    if (typeof CAMPAIGN !== 'undefined') {
      const tile = CAMPAIGN.tileOf(def.id);
      if (tile && CAMPAIGN.isPastEnd(tile) && !CAMPAIGN._isLocal()) return false;
    }
    const bench = Number(q.get('bench') || 0);
    if (bench > 0 && typeof BENCHMARK !== 'undefined') {
      BENCHMARK.armBatch(bench);
      BENCHMARK.seedBase = this._urlSeed != null ? this._urlSeed : null;
      const years = Number(q.get('years') || 0);
      BENCHMARK.maxYears = years > 0 ? years : 0;
    }
    this._startLevel(def.id);
    return true;
  }

  // Win / loss screen's "Back to Menu" button (and the R key there). playWin/playLoss already
  // stopped the gameplay audio, so unlike _exitToMenu this doesn't cut the end fanfare.
  _returnToMenuFromEnd() {
    this._replaySeed = null;   // (the menu always starts the next run on a new seed)
    this.state = GAME_STATE.LEVEL_SELECT;
  }

  // End a Free Play run on the player's terms (pause screen's "End Run" button): stop play and
  // drop to the final-stats card (a neutral "RUN ENDED", not an extinction), which offers the
  // run-stats export. Reuses the LOST state's stats screen via the _runEndedByChoice flag.
  _endFreeplayRun() {
    if (this.encyclopedia) this.encyclopedia.close();
    this.selectedPlaceable = null;
    this.movingPlaceable = null;
    this._runEndedByChoice = true;
    this.gameOverReason = `You ended the run after ${this._yearsSurvived || 0} year${(this._yearsSurvived === 1) ? '' : 's'}.`;
    // Neutral "RUN ENDED", so no defeat fanfare (we skip playLoss on purpose) — but that
    // also means nothing stops the gameplay audio, so quiet it here instead.
    if (audioManager) { audioManager.stopBackground(); audioManager.stopAllVoices(); }
    this.state = GAME_STATE.LOST;
  }

  // ---- The forest-thriving win -------------------------------------------------------------
  // A level with `stretchWin` (Endless Simulation) is won when its kōkako stretch goal is met:
  // the game pauses under a "Forest thriving!" card (Keep playing, Export stats, Restart, Quit
  // to menu), and the level counts as completed (so its Journey tile, 7, reads as won). The run
  // itself goes on: Keep playing resumes it, and its score and stats are kept to the end.
  _winForestThriving() {
    if (this._thrivingWon) return;
    this._thrivingWon = true;
    this._thrivingCard = true;
    this._thrivingYear = (this.cycle || 0) + 1;
    if (this._runStats) this._runStats.forestThrivingYear = this._thrivingYear;
    this.selectedPlaceable = null;
    this.movingPlaceable = null;
    if (this.encyclopedia) this.encyclopedia.close();
    PROGRESS.completeLevel(this.currentLevel.id, computeLevelScore(this.currentLevel, this._scoreContext()));
    // (The fanfare, without stopping the music: the run goes on.)
    if (audioManager && audioManager.sounds && audioManager.sounds.win) audioManager._playSound(audioManager.sounds.win, audioManager._getVolume() * 0.9);
    if (this.state === GAME_STATE.PLAYING) this.state = GAME_STATE.PAUSED;
  }

  // The card's Keep playing (and Esc / Space / P): back to the run, and three lines said large,
  // in green, one after another.
  _keepPlayingThriving() {
    this._thrivingCard = false;
    if (this.state === GAME_STATE.PAUSED && !(this.tutorial && this.tutorial._pausedByTutorial)) this.state = GAME_STATE.PLAYING;
    this._bigQueue = [];
    this._catchCaption = null;
    this.sayBig("You've completed the hardest goal :)", 'thriving');
    this.sayBig("Now, keep the Rimu forest lush for as long as you can!", 'thriving');
    this.sayBig("Export your stats to help future development <3", 'thriving');
  }

  _renderThrivingCard() {
    this._renderOverlay(...CONFIG.col_UI.slice(0, 3), 150, {
      title: "Forest thriving!",
      titleColor: [180, 255, 180],
      lines: [
        { text: `The kōkako stretch goal is met, in year ${this._thrivingYear || 1}.`, color: [200, 240, 200], size: 16 },
        { text: `Score so far: ${computeLevelScore(this.currentLevel, this._scoreContext())} points`, color: [226, 226, 214], size: 15 }
      ],
      boxColor: [30, 60, 40, 250],
      strokeColor: [100, 180, 120],
      buttons: [
        { label: "Keep playing", action: () => this._keepPlayingThriving() },
        { label: "Export stats", action: () => this.exportFreeplayStats() },
        ...this._restartButtons(),
        { label: "Quit to menu", action: () => this._exitToMenu() }
      ]
    });
  }

  // ---- Locked tools ----------------------------------------------------------------------
  // A level can keep a tool greyed out until the story needs it (module levels list them in
  // story.lockedTools). unlockTool lights it up; the toolbar glows it for a few seconds.
  isToolLocked(type) { return !!(this._lockedTools && this._lockedTools.has(type)); }

  lockTool(type) {
    if (!this._lockedTools) this._lockedTools = new Set();
    this._lockedTools.add(type);
  }

  unlockTool(type) {
    if (!this.isToolLocked(type)) return;
    this._lockedTools.delete(type);
    this._toolUnlockFrame[type] = frameCount;
    if (audioManager && audioManager.playTutorialTip) audioManager.playTutorialTip();
  }

  // Real frames since a tool unlocked (drives the toolbar's glow), or null if it never was.
  toolUnlockAge(type) {
    const f = this._toolUnlockFrame && this._toolUnlockFrame[type];
    return (f == null) ? null : frameCount - f;
  }

  selectPlaceable(type) {
    if (this.module && this.module.inputLocked()) return;   // a module's outro is hands-off
    if (this.chapters && this.chapters.moment) return;      // (a chapter's moment, too)
    if (this.isToolLocked(type)) {
      this._refuse("That isn't ready yet.", 'info');
      return;
    }
    if (this.movingPlaceable) this.cancelMove();   // one mode at a time
    this.stormMode = false;                        // (a tool in hand puts the Storms mode away)
    // Check against level's active placeables, not global PLACEABLES
    const def = this.activePlaceables[type];
    // Dialog interactions (Nest Raid) open a chooser instead of entering placement
    // mode; the mauri cost is charged per raid inside the dialog, not on selection.
    if (def && def.opensDialog) {
      this.selectedPlaceable = null;
      this._openRaidPanel();
      if (!this._raidPanelOpen) touchSound('back');
      else if (audioManager && audioManager.playPickUp) audioManager.playPickUp(def);
      return;
    }
    if (def && this.mauri.canAfford(def.cost)) {
      this.selectedPlaceable = type;
      if (audioManager && audioManager.playPickUp) audioManager.playPickUp(def);
    } else if (!def) {
      this._refuse("Not available in this area!");
    } else {
      this._refuse("Not enough mauri!");
    }
  }
  
  cancelPlacement() {
    this.selectedPlaceable = null;
  }

  // ============================================
  // TOUCH-AND-HOLD MOVE
  // ============================================

  _moveDef(p) {
    return (this.activePlaceables && this.activePlaceables[p.type]) || p.def;
  }

  // How much of a moved storm's remaining time it gains: mechanics.stormMoveExtend, else half
  // (0.5) on a journey level, else none.
  _stormMoveExtend() {
    const M = typeof LEVEL_MECHANICS !== 'undefined' ? LEVEL_MECHANICS : null;
    if (M && M.stormMoveExtend != null) return M.stormMoveExtend;
    return this.currentLevel && this.currentLevel.journey ? 0.5 : 0;
  }

  // Moving a placed item costs half its price, unless the level gives it its own moveCost.
  _moveCost(p) {
    const def = this._moveDef(p);
    if (def.moveCost != null) return def.moveCost;
    return Math.ceil((def.cost || 0) / 2);
  }

  // Ticks an armed hold candidate toward becoming a move; called every frame
  // in PLAYING and PAUSED. The candidate dies if the button lifts early, the
  // cursor drifts, a tool is selected, or the item expires.
  updateHoldToMove(dt = 1) {
    if (this.movingPlaceable && !this.movingPlaceable.alive) {
      this.addNotification("It faded away before it could be moved.", 'error');
      this.movingPlaceable = null;
    }

    const hc = this._holdCandidate;
    if (!hc) return;

    if (!hc.p.alive || this.selectedPlaceable || this.movingPlaceable || !mouseIsPressed ||
        dist(mouseX, mouseY, hc.startMX, hc.startMY) > 14) {
      this._holdCandidate = null;
      return;
    }

    hc.heldFrames += dt;
    if (hc.heldFrames >= 60) {   // ~1 second
      this._holdCandidate = null;
      this._sproutPress = null;                       // (a hold, not a sprouting tap)
      if (this._panCand) this._panCand.held = true;   // (not a tap: see handleRelease)
      this._beginMove(hc.p);
      // Still held: dragging on from here and letting go sets it down there (handleRelease).
      if (this.movingPlaceable === hc.p) this._moveDrag = { p: hc.p, x0: mouseX, y0: mouseY };
    }
  }

  // ---- Sprouting by hand: three quick taps ------------------------------------------------
  // An unsprouted pātōtara or wharariki (a patch, or a wild plant; Plant.sproutsByHand) is
  // brought into fruit (pātōtara) or grown (wharariki) by SPROUT_TAPS quick taps on it. Each tap shakes it (and a
  // plant with food on it draws the hungry over, as any tap on a plant does); pips over it
  // count the taps (renderSproutTaps). A press held on a patch is a move instead, so a patch
  // can be both sprouted and moved.

  // The unsprouted plant a press at world (tx, ty) is on, if any: a patch first (within 26), then
  // a wild plant (within 14). (A direct search, not the placeable grid: that's only rebuilt while
  // the game runs, and a patch planted while a prompt has it paused must be found at once.)
  _sproutTargetAt(tx, ty) {
    const sim = this.simulation;
    if (!sim) return null;
    let best = null, bestD = 26;
    for (const pl of sim.placeables) {
      if (!pl.alive || !pl.unsprouted) continue;
      const dd = Math.hypot(pl.pos.x - tx, pl.pos.y - ty);
      if (dd < bestD) { bestD = dd; best = pl; }
    }
    return best || sim.getClosestPlant(tx, ty, 14, (pl) => pl.alive && pl.unsprouted && !pl.isSpawned) || null;
  }

  // A press on a sprout target: remembered, and counted as a tap if it lets go soon and close
  // by (handleRelease).
  _armSproutTap(p, mx, my, tx, ty) {
    this._sproutPress = { p, mx, my, tx, ty, t: millis() };
  }

  // The press is over (handleRelease): was it a quick tap on the plant it began on?
  _sproutPressIsTap(mx, my) {
    const sp = this._sproutPress;
    return !!sp && sp.p.alive && sp.p.unsprouted && !this.movingPlaceable &&
      millis() - sp.t <= SPROUT_TAP_MAX_MS && Math.hypot(mx - sp.mx, my - sp.my) <= 14;
  }

  // Count a tap; the third in quick succession sprouts it.
  _sproutTap(sp) {
    const p = sp.p, now = millis(), T = this._sproutTaps;
    const n = (T && T.p === p && now - T.last <= SPROUT_TAP_GAP_MS) ? T.n + 1 : 1;
    this._sproutTaps = { p, n, last: now };
    // It shakes: a patch's plants together, or the wild plant itself; a tap on one with food on
    // it (wharariki in leaf) also draws the hungry over, as a tap on a plant does.
    const plants = p.spawnedPlants ? p.spawnedPlants.filter(pl => pl.alive) : [p];
    // (Out of its season, a pātōtara has no berries to give: it shakes with a frosty outline.)
    const season = this.seasonManager ? this.seasonManager.currentKey : 'summer';
    const frost = !Plant.canSproutIn(p.type || 'patotara', season) && (p.type || 'patotara') === 'patotara';
    for (const pl of plants) frost ? pl.frostShake() : pl.shake();
    const fed = plants.find(pl => pl.hasFood());
    if (fed && this.simulation) {
      this.simulation.lurePlant(fed);
      if (this.tutorial) this.tutorial.fireEvent(TUTORIAL_EVENTS.PLANT_TAPPED, { plant: fed, type: fed.type });
    }
    if (n >= SPROUT_TAPS) { this._sproutTaps = null; this._sprout(p); return; }
    if (audioManager && audioManager.playPlantRustle) audioManager.playPlantRustle();
  }

  // Brought into fruit, or grown (the third tap). Only in its seasons (HAND_SPROUT): pātōtara
  // fruits in the warm months, not winter; wharariki grows in any season. A module hears of both
  // (onSprouted, onSproutRefused). A pātōtara comes into leaf first and into fruit a moment
  // later, a wharariki swells to full size (Plant.sprout's `staged`), quietly: no rustle, only
  // the small patter of the 'sprout' touch cue.
  _sprout(t) {
    if (!t || !t.alive || !t.unsprouted) return;
    const type = t.type || 'patotara', season = this.seasonManager ? this.seasonManager.currentKey : 'summer';
    if (!Plant.canSproutIn(type, season)) {
      this._refuse((HAND_SPROUT[type] && HAND_SPROUT[type].refuse) || "It can't be sprouted now.", 'info');
      if (this.module && this.module.onSproutRefused) this.module.onSproutRefused(t);
      return;
    }
    t.sprout(true);
    touchSound('sprout');
    if (this.module && this.module.onSprouted) this.module.onSprouted(t);
    if (this.tutorial) this.tutorial.fireEvent(TUTORIAL_EVENTS.PLANT_SPROUTED, { sprouted: t, type });
  }

  _beginMove(p) {
    const def = this._moveDef(p);
    const cost = this._moveCost(p);
    if (!this.mauri.canAfford(cost)) {
      this._refuse(`Need ${cost} mauri to move ${def.name}`);
      return;
    }
    this.cancelPlacement();
    this.movingPlaceable = p;
    this.addNotification(`Moving ${def.name}: click to set it down`, 'info');
    // A storm lifts with a gust of wind; plants rustle.
    if (audioManager) p.type === 'Storm' && audioManager.playWindGust ? audioManager.playWindGust() : audioManager.playPlantRustle();
  }

  // ============================================
  // DRAG TO PLACE
  // Both ways of placing are always live: click a tool, then click the map (the tool stays
  // selected in between), or press a tool and drag it onto the map, where letting go places
  // it. A press that ends back over the button, or anywhere on the HUD, is just a click and
  // leaves the tool selected for click-to-place. A lifted item (touch-and-hold) works the
  // same way: click where it should go, or keep holding and drag it there.
  // ============================================

  // A press on a toolbar button that selected `type` (GameUI.handleToolbarClick).
  beginToolDrag(type, mx, my) {
    this._toolDrag = { type, x0: mx, y0: my };
  }

  // The press is over: if it travelled off its start onto open map, drop the dragged tool or
  // lifted item there. (mx, my) in canvas px.
  handleRelease(mx, my) {
    if (this._savePress) {   // (a Settings save button: it acts on release, over itself)
      const act = this._savePress;
      this._savePress = null;
      const b = (this._saveBtnBounds || []).find(sb => sb.act === act);
      if (b && mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h) this._saveAction(act);
      return;
    }
    if (this._detailSliderDrag) { this._endDetailSliderDrag(mx); return; }
    if (VIEW_ANGLE.release()) return;
    const tool = this._toolDrag, lift = this._moveDrag;
    this._toolDrag = null;
    this._moveDrag = null;
    const pc = this._panCand;   // (a userCamera level's press on the land: a pan, or a tap)
    this._panCand = null;
    const sproutTap = this._sproutPressIsTap(mx, my) ? this._sproutPress : null;
    this._sproutPress = null;
    if (this.state !== GAME_STATE.PLAYING && this.state !== GAME_STATE.PAUSED) return;
    if (pc && pc.active) return;   // the end of a pan: nothing was tapped or dropped
    const dropsHere = (d) => Math.hypot(mx - d.x0, my - d.y0) > DRAG_SLOP_PX &&
                             this.isInGameArea(mx, my) && !this._pointerOverChrome(mx, my);
    const tapHere = pc && !pc.held && !this.movingPlaceable && !this.selectedPlaceable &&
                    Math.hypot(mx - pc.x0, my - pc.y0) <= 14 && this.userCameraOn();
    if (tool && this.selectedPlaceable === tool.type && dropsHere(tool)) {
      const { x, y } = this._pointerWorld(mx, my);
      this.tryPlace(x, y);            // a refused spot leaves the tool selected, as a click does
    } else if (lift && this.movingPlaceable === lift.p && dropsHere(lift)) {
      const { x, y } = this._pointerWorld(mx, my);
      this.tryDropMove(x, y);
    } else if (sproutTap && !(tapHere && this._animalNearerThan(sproutTap))) {
      this._sproutTap(sproutTap);     // (a quick tap on a bare pātōtara or a young wharariki)
    } else if (tapHere) {
      this._tapAt(pc);
    }
  }

  // On a userCamera level a tap selects an animal: one standing nearer the tap than the plant
  // being sprouted takes the tap instead.
  _animalNearerThan(sp) {
    if (!this.canFollow()) return false;   // (outside the Follow mode no animal takes a tap)
    const e = this._animalAt(sp.tx, sp.ty);
    return !!e && Math.hypot(e.pos.x - sp.tx, e.pos.y - sp.ty) < Math.hypot(sp.p.pos.x - sp.tx, sp.p.pos.y - sp.ty);
  }

  // Whether (mx, my) is over something a click there would hit instead of the map: HUD
  // chrome, the tutorial tip, the nest-raid panel, an overlay button.
  _pointerOverChrome(mx, my) {
    const inR = (r) => r && mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h;
    if (this._overlayBtns && this._overlayBtns.some(inR)) return true;
    if (this.tutorial && this.tutorial.active && inR(this.tutorial.panelBounds)) return true;
    if (this._raidPanelOpen && this._raidPanelRows && inR(this._raidPanelRows.panel)) return true;
    return !!(this.ui && this.ui.pointerOverHud(mx, my));
  }

  cancelMove() {
    if (this.movingPlaceable) {
      this.movingPlaceable = null;
      this.addNotification("Move cancelled", 'info');
      touchSound('back');
    }
  }

  tryDropMove(x, y) {
    const p = this.movingPlaceable;
    if (!p || !p.alive) { this.movingPlaceable = null; return false; }
    const def = this._moveDef(p);

    if (!this.terrain.canPlace(x, y)) {
      this._refuse("Cannot place here!");
      return false;
    }
    if (def.allowedBiomes) {
      const biome = this.terrain.getBiomeAt(x, y);
      if (!def.allowedBiomes.includes(biome.key)) {
        this._refuse(`${def.name} can't take root in ${biome.name}`);
        return false;
      }
    }
    if (def.requiresNearForest && !this._nearForestOk(def, x, y)) {
      this._refuse(`${def.name} must be planted near existing podocarp forest`);
      return false;
    }
    // Spacing must ignore the item being moved, or it blocks itself
    const spacingCheck = this.canPlaceWithSpacing(x, y, p.type, p);
    if (!spacingCheck.allowed) {
      this._refuse(spacingCheck.reason);
      return false;
    }

    const cost = this._moveCost(p);
    if (!this.mauri.spend(cost)) {
      this._refuse("Not enough mauri!");
      return false;
    }

    // A storm that wears out and is moved gets half again the time it had left (the journey's
    // rule, mechanics.stormMoveExtend), in place of a level's refreshOnMove top-up.
    const ext = p.type === 'Storm' ? this._stormMoveExtend() : 0;
    const lifeBefore = p.life, wears = !p.standing || p.fading;
    p.moveTo(x, y);
    let extended = false;
    if (ext > 0 && wears && lifeBefore > 0) {
      p.life = lifeBefore * (1 + ext);
      p.maxLife = Math.max(p.maxLife, p.life);
      extended = true;
    }
    this._lastPlacedMs = millis();
    if (p.type === 'nest') this.simulation._nestCacheValid = false;
    if (p.type === 'Storm') this.simulation.stats.stormsMoved = (this.simulation.stats.stormsMoved || 0) + 1;
    this.movingPlaceable = null;
    this.addNotification(extended ? `Moved ${def.name} (-${cost} mauri, +50% time left)`
                                  : `Moved ${def.name} (-${cost} mauri)`, 'info');
    if (audioManager) audioManager.playSetDown(def);
    if (this.tutorial) this.tutorial.fireEvent(TUTORIAL_EVENTS.PLACEABLE_MOVED, { type: p.type });
    return true;
  }
  
  canPlaceWithSpacing(x, y, type, exclude = null) {
    // An item off the level's palette (a module's movable food patch) uses its base def.
    const def = this.activePlaceables[type] || PLACEABLES[type];
    if (def.ignoresSpacing) return { allowed: true };

    const mySpacing = def.minSpacing || 40;
    this._tempVec.set(x, y);

    for (const p of this.simulation.placeables) {
      if (!p.alive || p === exclude) continue;
      const otherDef = PLACEABLES[p.type];
      if (otherDef.ignoresSpacing) continue;
      
      const requiredDist = (mySpacing + (otherDef.minSpacing || 40)) * 0.5;
      const dist = p5.Vector.dist(this._tempVec, p.pos);
      
      if (dist < requiredDist) {
        return { 
          allowed: false, 
          reason: `Too close to ${otherDef.name}`,
          blocker: p,
          requiredDist,
          actualDist: dist
        };
      }
    }
    
    return { allowed: true };
  }

  // requiresNearForest gate: the spot must have a live podocarp grove within reach, so a
  // forest cultivator SPREADS existing forest rather than founding it in open country.
  _nearForestOk(def, x, y) {
    if (!def || !def.requiresNearForest) return true;
    if (!this.simulation || !this.simulation.isForestPatch) return true;
    return this.simulation.isForestPatch(x, y, def.nearForestRadius ?? 140, def.nearForestMinTrees ?? 1);
  }

  tryPlace(x, y) {
    if (!this.selectedPlaceable) return false;

    const def = this.activePlaceables[this.selectedPlaceable];
    if (!def || this.isToolLocked(this.selectedPlaceable)) return false;

    // Global one-shot interactables (e.g. Mast Year) fire a gamewide effect instead of
    // placing an object; route them past the spatial checks below.
    if (def.global) return this._useGlobalInteractable(this.selectedPlaceable, def);

    const _stormFree = !!(this.module && this.module.stormCooldownFree());   // module spring: no recharge
    if (this.selectedPlaceable === 'Storm' && !_stormFree && this.playTime < this._stormCooldownUntil) {
      const secs = Math.ceil((this._stormCooldownUntil - this.playTime) / 60);
      this._refuse(`Storm is recharging (${secs}s)`);
      return false;
    }
    
    if (!this.terrain.canPlace(x, y)) {
      this._refuse("Cannot place here!");
      return false;
    }

    if (def.allowedBiomes) {
      const biome = this.terrain.getBiomeAt(x, y);
      if (!def.allowedBiomes.includes(biome.key)) {
        this._refuse(`${def.name} can't take root in ${biome.name}`);
        return false;
      }
    }
    if (def.requiresNearForest && !this._nearForestOk(def, x, y)) {
      this._refuse(`${def.name} must be planted near existing podocarp forest`);
      return false;
    }

    const spacingCheck = this.canPlaceWithSpacing(x, y, this.selectedPlaceable);
    if (!spacingCheck.allowed) {
      this._refuse(spacingCheck.reason);
      return false;
    }
    
    if (!this.mauri.spend(def.cost)) {
      this._refuse("Not enough mauri!");
      return false;
    }
    
    const placed = this.simulation.addPlaceable(x, y, this.selectedPlaceable);
    BENCHMARK.recordPlacement(this.selectedPlaceable);
    this._recordPlaceableUse(this.selectedPlaceable);   // stats export tally
    if (this.selectedPlaceable === 'Storm' && !_stormFree) {
      this._stormCooldownDuration = 600;   // 10s @60fps (UI reads this for the cooldown sweep)
      this._stormCooldownUntil = this.playTime + this._stormCooldownDuration;
    }
    if (this.module) this.module.onPlaced(placed);   // a module's storms join its weather
    // A lancewood stand in the forest brings up ferns round it (the journey's grove:
    // Simulation.seedGroveUnderstorey).
    if (placed) this.simulation.seedGroveUnderstorey(placed);
    // A lone patch of the focus moa's plant (or the journey's lancewood) can't found a nest
    // yet: say it needs a partner.
    this.addNotification(`Placed ${def.name}`, 'info');
    // The opening shot's marker has done its job once its item goes in.
    if (this._introShot && this._introShot.type === this.selectedPlaceable) this._introShot.spot = null;
    if (this.tutorial) {
      this.tutorial.fireEvent(TUTORIAL_EVENTS.PLACEMENT, { type: this.selectedPlaceable });
    }
    
    if (audioManager) audioManager.playSetDown(def);

    if (!keyIsDown(SHIFT)) this.selectedPlaceable = null;
    this._lastPlacedMs = millis();   // (a quick second tap isn't a plant tap; see handleClick)
    return true;
  }

  // Use a GLOBAL one-shot interactable (a placeable flagged `global`): spend its cost, fire
  // its gamewide effect, and start its own recharge, with no map placement.
  _useGlobalInteractable(type, def) {
    const until = this._globalCooldownUntil[type] || 0;
    if (this.playTime < until) {
      const secs = Math.ceil((until - this.playTime) / 60);
      this._refuse(`${def.name} is recharging (${secs}s)`);
      return false;
    }
    // Feature precondition: a mast is already booked for next year.
    if (type === 'mastYear' && this._mastYearTargetCycle > this.cycle) {
      this._refuse('A mast year is already on the way.');
      return false;
    }
    // Feature precondition: the Rimu Berry Scramble needs mature rimu to shake.
    if (type === 'rimuScramble' &&
        !this.simulation.plants.some(p => p.alive && p.type === 'rimu' && p.growth >= 0.4)) {
      this._refuse('No mature rimu to shake for berries.');
      return false;
    }
    if (!this.mauri.spend(def.cost)) {
      this._refuse('Not enough mauri!');
      return false;
    }

    if (type === 'mastYear') this.triggerMastYear();
    if (type === 'rimuScramble') this._triggerRimuScramble();

    this._globalCooldownUntil[type] = this.playTime + (def.cooldown || 3600);
    if (typeof BENCHMARK !== 'undefined') BENCHMARK.recordPlacement(type);
    this._recordPlaceableUse(type);   // stats export tally
    touchSound('setSeeds');           // seed cast wide (the rimu's own rustle is the scramble's)
    if (!keyIsDown(SHIFT)) this.selectedPlaceable = null;
    return true;
  }

  // Rimu Berry Scramble (mast-year interaction): shake a fifth of the mature rimu into fruit.
  // A ripe berry patch springs up beside each shaken tree (lasting kākāpō forage), and every
  // kākāpō near a shaken rimu gorges at once (hunger eased and crop filled), so a mast-year
  // female is breeding-ready.
  _triggerRimuScramble() {
    const sim = this.simulation;
    const rimus = [];
    for (const p of sim.plants) if (p.alive && p.type === 'rimu' && p.growth >= 0.4) rimus.push(p);
    if (!rimus.length) { this._refuse('No mature rimu to shake for berries.'); return false; }

    // Pick 20% of the rimu (shuffle the front of the list, take that many).
    const count = Math.max(1, Math.round(rimus.length * 0.2));
    for (let i = 0; i < count && i < rimus.length; i++) {
      const j = i + ((random() * (rimus.length - i)) | 0);
      const t = rimus[i]; rimus[i] = rimus[j]; rimus[j] = t;
    }
    const picked = rimus.slice(0, count);
    sim._shakenTurn = sim.seasonTurns || 0;   // (see Kereru._fedByPlayer)

    // A ripe berry patch beside each shaken rimu, AND a gather site on the tree: the berries
    // are lasting forage; the gather site is a brief rendezvous that draws the flock together
    // so pairs form (see sim.scrambleSites / Kakapo.behave). Without the gather the fed birds
    // stay scattered across their spaced lek courts and never meet a mate.
    let berries = 0;
    const now = (typeof frameCount !== 'undefined') ? frameCount : 0;
    const gatherFrames = 15 * 60;   // ~15s window for the flock to converge and pair
    for (const tree of picked) {
      tree._berryDropFrame = now;   // (visual hook)
      sim.scrambleSites.push({ x: tree.pos.x, y: tree.pos.y, radius: 60, expireFrame: now + gatherFrames });
      const a = random() * Math.PI * 2, rr = 14 + random() * 22;
      const bx = tree.pos.x + Math.cos(a) * rr, by = tree.pos.y + Math.sin(a) * rr;
      const biome = sim.terrain.getBiomeAt(bx, by);
      if (biome && biome.canHavePlants && sim.terrain.isWalkable(bx, by) && typeof Plant !== 'undefined') {
        const berry = new Plant(bx, by, 'coprosma', sim.terrain, biome.key);
        berry.growth = 1.0;                          // ripe at once, immediate forage
        sim.addPlant(berry);
        berries++;
      }
    }

    // Food + breeding security to the kākāpō, and un-settle the males so they abandon their
    // scattered courts and re-form them on the berry glut (where the females are now drawn).
    // A generous reach so the whole small flock joins the scramble, not just birds already on it.
    const flock = (sim.otherEntities && sim.otherEntities.kakapo) || [];
    let fed = 0;
    const R2 = 360 * 360;
    for (const k of flock) {
      if (!k.alive) continue;
      let near = false;
      for (const tree of picked) {
        const dx = k.pos.x - tree.pos.x, dy = k.pos.y - tree.pos.y;
        if (dx * dx + dy * dy < R2) { near = true; break; }
      }
      if (!near) continue;
      k.crop = k._cropCapacity || 1;                          // crop-full → breeding-ready (security)
      k.hunger = Math.max(0, k.hunger - (k._feedRelief || 60)); // gorged (food)
      if (!k.isFemale) { k._settled = false; k._territory = null; k._settleTimer = 0; } // re-gather at the glut
      else if (typeof QUADRANTS !== 'undefined' && QUADRANTS.boom()) k.callToLay(sim);   // (ready now)
      fed++;
    }

    // mechanics.scrambleSeeds { perTree, radius }: the fruit that falls seeds young rimu and beech
    // round each tree shaken, the player's sowing (growForestAt's `sown`: it counts toward the mast,
    // and the kākā's clutches, as Forest Seed's trees do). A part of perTree (1.4) is a chance of one
    // more at that tree.
    const SS = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.scrambleSeeds;
    let seeded = 0;
    if (SS) for (const tree of picked) {
      const per = SS.perTree ?? 2, whole = Math.floor(per), part = per - whole;
      const n = whole + (part > 0 && random() < part ? 1 : 0);
      for (let i = 0; i < n; i++) if (sim.growForestAt(tree.pos.x, tree.pos.y, SS.radius ?? 55, SS.cap ?? 99, true)) seeded++;
    }

    this.addNotification(`Rimu berry scramble! ${berries} rimu drop berries.`, 'success');
    if (audioManager && audioManager.playPlantRustle) audioManager.playPlantRustle();
    return true;
  }

  // Book a mast year for the NEXT full year (a real mast is cued a year ahead by the previous
  // summer's warmth). While that year runs, _isMastYear() is true: mauri_seasons.js surges
  // forest growth and keeps forest fruit edible through the cold, and the fruit-birds breed
  // hard. The onset is announced in _beginFreeplayYear.
  triggerMastYear() {
    this._mastYearTargetCycle = this.cycle + 1;
    this.addNotification('Mast year invoked for next year.', 'success');
  }

  // Is the current game year the booked mast year?
  _isMastYear() {
    if (this._lessonMastYear(0)) return true;
    return this._mastYearTargetCycle >= 0 && this.cycle === this._mastYearTargetCycle;
  }

  // A lesson can set which years are mast years (mechanics.mastYears: [2], or every: 4 for
  // years 4, 8, 12...), counted by the turn of the seasons so a held season does not move it.
  // ahead: 1 asks about next year (the rimu carry green fruit the year before a mast).
  _lessonMastYear(ahead = 0) {
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) || null;
    const my = M && M.mastYears;
    if (!my || !this.simulation) return false;
    const year = Math.floor((this.simulation.seasonTurns || 0) / 4) + 1 + ahead;
    return Array.isArray(my) ? my.includes(year) : (!!my.every && year % my.every === 0);
  }

  // ---- A kea raid's odds, where kea gather at a moa nest -----------------------------------
  // On a level whose kea raid at the odds (mechanics.keaRaidsEggs 'odds'): wherever kea are
  // within raid reach of a moa egg, the chance a raid would work right now (Simulation.
  // raidSuccessChance), with the nest's own moa that guard it on one side of the figure and the
  // kea on the other. Drawn in the world pass; reads the simulation, changes nothing.
  // (Where raids come one at a time, keaRaid.oneAtATime: none while a raid counts down, whose own
  // figure is then the only one, and never two over each other: the nest with more kea is shown.)
  _renderRaidOdds() {
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) || null;
    const sim = this.simulation;
    if (!M || M.keaRaidsEggs !== 'odds' || !sim || !sim.eggs.length) return;
    const kea = sim.otherEntities && sim.otherEntities.kea;
    if (!kea || !kea.length) return;
    const R = M.keaRaidRadius ?? 95, moaR = (M.keaRaid && M.keaRaid.moaRadius) ?? 90;
    const alone = M.keaRaid && M.keaRaid.oneAtATime != null;
    if (alone && typeof RAIDS !== 'undefined' && RAIDS.list.some(r => !r.done)) return;
    const shown = alone ? [] : null;
    const done = new Set();
    for (const egg of sim.eggs) {
      if (!egg.alive || egg.hatched || (egg.offspringType && egg.offspringType !== 'moa')) continue;
      // (A raid already counting down there draws its own odds: RAIDS. A story's egg is no kea's.)
      if (egg._story || (typeof RAIDS !== 'undefined' && RAIDS.find(egg))) continue;
      const site = (sim.nestingSites || []).find(s => s.alive !== false && s.isInRange && s.isInRange(egg.pos)) || null;
      if (done.has(site || egg)) continue;
      done.add(site || egg);
      const at = site ? site.pos : egg.pos;
      let keaN = 0;
      for (const b of kea) if (b.alive && (b.pos.x - at.x) ** 2 + (b.pos.y - at.y) ** 2 <= R * R) keaN++;
      if (!keaN) continue;
      if (shown) { shown.push({ at, keaN, site, egg }); continue; }
      this._drawRaidOdds(at, moaR, sim.raidSuccessChance(site, egg.pos, egg.parentSpecies, keaN), keaN, sim.moaNear(at, moaR, egg.parentSpecies),
                         egg.parentSpecies || 'upland_moa', 0.75);
    }
    if (!shown) return;
    shown.sort((a, b) => b.keaN - a.keaN);
    const drawn = [];
    for (const o of shown) {
      if (drawn.some(d => (d.x - o.at.x) ** 2 + (d.y - o.at.y) ** 2 < (2 * moaR) ** 2)) continue;   // (their rings would overlap)
      drawn.push(o.at);
      this._drawRaidOdds(o.at, moaR, sim.raidSuccessChance(o.site, o.egg.pos, o.egg.parentSpecies, o.keaN), o.keaN,
                         sim.moaNear(o.at, moaR, o.egg.parentSpecies), o.egg.parentSpecies || 'upland_moa', 0.75);
    }
  }

  // A raid's odds over a nest (world pass): a dashed ring round who counts, and over it the
  // chance in big figures (red when the kea have the better of it, green when the moa do),
  // flanked by the nest's moa (its species' sprite and how many) and the kea (and how many).
  // `s` scales the words and sprites (1: module 1's size). opts (a raid that counts down before
  // it is rolled: RAIDS in mauri_raid.js, and module 1's kea raid):
  //   countdown   whole seconds left, drawn big in a ring over the figure
  //   attacker    'kea' (default) or 'haasts_eagle': whose picture is on the raiders' side
  //   raid        the RAIDS entry: each side's picture is a button that gives it mana, with a
  //               pip under it for each mana given and an empty one for each still to give
  _drawRaidOdds(at, radius, chance, keaN, moaN, moaSpecies = 'upland_moa', s = 1, opts = {}) {
    const px = 1 / CONFIG.viewZoom, k = px * s;   // (one screen pixel, in world units)
    const col = chance < 0.5 ? [140, 230, 150] : [255, 140, 110];
    const paintY = this._groundPaintY(at.x, at.y);
    push();
    translate(at.x, paintY);
    noFill();
    stroke(col[0], col[1], col[2], 200);
    strokeWeight(2 * px);
    drawingContext.setLineDash([8 * px, 6 * px]);
    ellipse(0, 0, radius * 2, radius * 1.24);
    drawingContext.setLineDash([]);
    // (Over the nest, or under it where there is no room over it: a nest by the top of the land.)
    let y0 = -radius * 0.62 - 40 * k;
    const vp = this._viewport ? this._viewport() : { y: 0 };
    const below = (paintY + y0 - 124 * k) * CONFIG.viewZoom + CONFIG.viewY < vp.y + 6;
    if (below) y0 = radius * 0.62 + 44 * k;
    textAlign(CENTER, CENTER);
    if (typeof FreckleFace !== 'undefined') textFont(FreckleFace);
    strokeJoin(ROUND);
    stroke(15, 20, 15, 230);
    strokeWeight(7 * k);
    fill(col[0], col[1], col[2]);
    textSize(52 * k);
    const label = `RAID ${Math.round(chance * 100)}%`;
    const half = textWidth(label) / 2 + 16 * k;
    // (A dark pill behind it all, so it reads over any ground.)
    textSize(38 * k);
    const sideW = 64 * k * 1.3 + 6 * k + textWidth('00');
    noStroke();
    fill(14, 20, 16, 175);
    rect(-half - sideW - 14 * k, y0 - 40 * k, (half + sideW + 14 * k) * 2, 80 * k, 40 * k);
    stroke(15, 20, 15, 230);
    textSize(52 * k);
    fill(col[0], col[1], col[2]);
    text(label, 0, y0);
    // The moa on the left, facing in; the kea on the right.
    const sp = (typeof MOA_SPECIES !== 'undefined' && MOA_SPECIES[moaSpecies]) || {};
    let moaImg = typeof EntitySprites !== 'undefined' ? EntitySprites.getMoaSprite(0, false, false, sp.spriteSet || null) : null;
    if (moaImg && !sp.spriteSet && sp.tint && EntitySprites.getTintedMoaFrame) moaImg = EntitySprites.getTintedMoaFrame(moaImg, sp.tint);
    const moaFace = (typeof EntitySprites !== 'undefined' && EntitySprites.getMoaFaceSign) ? EntitySprites.getMoaFaceSign(sp.spriteSet || null) : 1;
    const eagleSide = opts.attacker === 'haasts_eagle';
    const keaImg = typeof EntitySprites === 'undefined' ? null
      : (eagleSide ? ((this._eagleHeadSprite && this._eagleHeadSprite()) || EntitySprites.getEagleSprite(0, 'flying')) : EntitySprites.getKeaSprite());
    const left = this._raidOddsSide(-1, half, y0, moaImg, moaFace, moaN, [228, 238, 214], k);
    const right = this._raidOddsSide(1, half, y0, keaImg, 1, keaN, eagleSide ? [255, 150, 120] : [255, 196, 120], k);
    // The countdown to the roll: whole seconds, big, in a ring over the figure.
    if (opts.countdown != null) {
      const cy = below ? y0 + 86 * k : y0 - 86 * k, R = 34 * k;
      noStroke(); fill(14, 20, 16, 200); ellipse(0, cy, R * 2, R * 2);
      noFill(); stroke(col[0], col[1], col[2], 230); strokeWeight(4 * k); ellipse(0, cy, R * 2, R * 2);
      stroke(15, 20, 15, 230); strokeWeight(6 * k); fill(255, 250, 235);
      textAlign(CENTER, CENTER); textSize(46 * k);
      text(`${opts.countdown}`, 0, cy + 2 * k);
    }
    // Mana: each side's picture is a button; a pip under it for each mana given (filled) and
    // still to give (empty). Where each picture is on the screen goes to RAIDS for its taps.
    const r = opts.raid;
    if (r && typeof RAIDS !== 'undefined') {
      const pipY = below ? y0 - 54 * k : y0 + 54 * k, pipR = 11 * k, gap = 28 * k, mcol = [200, 170, 255];
      for (const [side, s0, given] of [['def', left, r.mana.def], ['att', right, r.mana.att]]) {
        const n = r.manaCfg.max;
        for (let i = 0; i < n; i++) {
          const x = s0.cx + (i - (n - 1) / 2) * gap;
          stroke(15, 20, 15, 220); strokeWeight(2 * k);
          if (i < given) fill(mcol[0], mcol[1], mcol[2]); else fill(40, 36, 60, 200);
          ellipse(x, pipY, pipR * 2, pipR * 2);
        }
        const sx = (at.x + s0.cx) * CONFIG.viewZoom + CONFIG.viewX, sy = (paintY + y0) * CONFIG.viewZoom + CONFIG.viewY;
        RAIDS._hit(r, side, sx, sy, Math.max(28, (s0.h / 2 + 10 * k) * CONFIG.viewZoom));
      }
      // (The hint, on a dark strip of its own so it reads over any ground.)
      const hy = pipY + (below ? -36 : 36) * k, hint = `Tap to give MANA! [${r.manaCfg.cost} mauri]`;
      textSize(28 * k); textAlign(CENTER, CENTER);
      noStroke(); fill(14, 20, 16, 190);
      rect(-textWidth(hint) / 2 - 12 * k, hy - 18 * k, textWidth(hint) + 24 * k, 36 * k, 18 * k);
      fill(mcol[0], mcol[1], mcol[2]); text(hint, 0, hy);
    }
    pop();
  }

  // One side of the odds: a bird's sprite beside the figure (`dir` -1 left, 1 right; `face`
  // the art's own facing, flipped to look in toward the figure) and its count beyond it.
  _raidOddsSide(dir, half, y0, img, face, n, col, k) {
    const h = 64 * k;
    let w = h;
    if (img && img.height > 0) w = img.width * h / img.height;
    const cx = dir * (half + w / 2);
    push();
    translate(cx, y0);
    if (img) {
      if (face * -dir < 0) scale(-1, 1);
      noStroke();
      imageMode(CENTER);
      image(img, 0, 0, w, h);
    } else {
      stroke(15, 20, 15, 230); strokeWeight(3 * k);
      fill(col[0], col[1], col[2]);
      ellipse(0, 0, h * 0.7, h * 0.7);
    }
    pop();
    stroke(15, 20, 15, 230);
    strokeWeight(6 * k);
    fill(col[0], col[1], col[2]);
    textSize(38 * k);
    textAlign(dir < 0 ? RIGHT : LEFT, CENTER);
    text(`${n}`, dir * (half + w + 6 * k), y0);
    return { cx, w, h };   // (where the picture is: a raid's mana button, _drawRaidOdds)
  }

  // The signs of the journey's rules, drawn in the world pass over the birds: green fruit on the
  // rimu the year before a mast, and a ring round a lone favoured patch that a second patch
  // would make a nest. (A mark over a moa whose meal was cut short was dropped on 2026-12-15, at
  // the user's ask; the meal is still noted, for the story's messages.)
  // Each is switched on by the level's mechanics; none touches the sim.
  // PLACEHOLDER ART: plain shapes, to be replaced by sprites.
  _renderWorldSigns() {
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) || null;
    const sim = this.simulation;
    if (!M || !sim) return;
    if (typeof NICHES !== 'undefined') NICHES.renderSigns(this);   // (those passing through)
    const k = Math.pow(Math.max(1, this.camera ? this.camera.zoom : 1), -0.75);
    push();
    if (M.greenFruitSign && this._lessonMastYear(1)) {
      // (The rimu list is refreshed once a second; trees do not move.)
      if (!this._rimuList || this.playTime - (this._rimuListAt || 0) > 60) {
        this._rimuList = sim.plants.filter(p => p.alive && p.type === 'rimu' && !p.dormant && p.growth >= 0.5);
        this._rimuListAt = this.playTime;
      }
      noStroke();
      for (const p of this._rimuList) {
        if (!p.alive) continue;
        const x = p.pos.x, y = this._groundPaintY(p.pos.x, p.pos.y), s = (p.size || 10) * 0.32;
        fill(20, 40, 24, 190);
        ellipse(x - s, y - s * 2.1, 3.4 * k, 3.4 * k); ellipse(x + s * 0.9, y - s * 1.5, 3.4 * k, 3.4 * k); ellipse(x, y - s * 3, 3.4 * k, 3.4 * k);
        fill(150, 232, 96);
        ellipse(x - s, y - s * 2.1, 2.2 * k, 2.2 * k); ellipse(x + s * 0.9, y - s * 1.5, 2.2 * k, 2.2 * k); ellipse(x, y - s * 3, 2.2 * k, 2.2 * k);
      }
    }
    if (M.nestFoundingSign && sim.moaNestingWatch) {
      const r = sim._nestFoundRadius(), r2 = r * r;
      const patches = sim._focusPlantPatches();
      noFill();
      for (const p of patches) {
        if (patches.some(q => q !== p && (q.pos.x - p.pos.x) ** 2 + (q.pos.y - p.pos.y) ** 2 <= r2)) continue;
        const x = p.pos.x, y = this._groundPaintY(p.pos.x, p.pos.y);
        stroke(255, 236, 150, 120 + 50 * Math.sin(frameCount * 0.08));
        strokeWeight(1.2 * k);
        drawingContext.setLineDash([5 * k, 5 * k]);
        ellipse(x, y, r * 2, r * 1.0 * 2 * 0.62);
        drawingContext.setLineDash([]);
      }
    }
    pop();
  }

  // ---- split-resolution ground tier ---------------------------------------
  // The screen-size offscreen buffer the terrain is composited into. Lazily (re)allocated
  // to the LOGICAL canvas size (never × SS) so terrain work stays cheap. A p5 createGraphics
  // is a real canvas, so remove() the old one on resize.
  _ensureTerrainLayer() {
    const w = CONFIG.canvasWidth, h = CONFIG.canvasHeight;
    let tg = this._terrainLayer;
    if (!tg || tg.width !== w || tg.height !== h) {
      if (tg && tg.remove) tg.remove();
      tg = this._terrainLayer = createGraphics(w, h);
      if (tg.pixelDensity) tg.pixelDensity(1);   // the manual supersample lives on the MAIN canvas only
    }
    return this._terrainLayer;
  }

  // Drop the buffer on resize; _ensureTerrainLayer rebuilds it next frame.
  _resizeTerrainLayer() {
    if (this._terrainLayer && this._terrainLayer.remove) this._terrainLayer.remove();
    this._terrainLayer = null;
  }

  // Paint the ground into the screen-size buffer `tg` under the same camera transform and
  // footprint clip the cast uses, so the blit up (in render) lands pixel-aligned with the
  // entities. Cleared each frame; its letterbox stays transparent, so the canvas background
  // shows through when blitted.
  _composeTerrainLayer(tg, clip) {
    tg.clear();
    tg.push();
    const _dc = tg.drawingContext;
    _dc.save();
    _dc.beginPath();
    _dc.rect(clip.x, clip.y, clip.w, clip.h);
    _dc.clip();
    tg.translate(CONFIG.viewX, CONFIG.viewY);
    tg.scale(CONFIG.viewZoom);
    this.terrain.render(tg);
    // GL mode: the main canvas is the transparent top layer, so ground overlays that
    // must sit UNDER the animals (winter frost) are drawn into this bottom buffer
    // rather than on main (where render() skips them when _domGL).
    if (typeof GLBatch !== 'undefined' && GLBatch.domStack) {
      const _frost = (this.seasonManager && this.seasonManager.getWinterness)
        ? this.seasonManager.getWinterness() : 0;
      if (_frost > 0.001) {
        tg.noStroke();
        tg.rectMode(CORNER);
        tg.fill(216, 232, 245, 72 * _frost);
        tg.rect(0, 0, this.terrain.mapWidth, this.terrain.mapHeight);
      }
    }
    _dc.restore();
    tg.pop();
  }

  render() {
    // GL_PORT.md Phase 2: in DOM-stacked GL mode the main canvas is the TOP layer (indicators
    // + HUD) and must be transparent so the terrain (bottom) and GL sprites (middle) show
    // through; clear() instead of an opaque background().
    const _domGL = (typeof GLBatch !== 'undefined' && GLBatch.domStack);
    if (_domGL) clear(); else background(20, 30, 25);
    if (this.state !== GAME_STATE.PAUSED) this._pauseMenu = false;   // (a card opened over a tip)

    if (this.state === GAME_STATE.LEVEL_SELECT){
      this.renderLevelSelect();
      return;
    }
    
    if (this.state === GAME_STATE.MENU) {
      this.renderMenu();
      return;
    }

    if (this.state === GAME_STATE.LOADING) {
      // (A module hand-off loads behind a still of the last module instead of the bar.)
      if (this._handoffShot) this._drawScreenShot(this._handoffShot);
      else this.renderLoading();   // paints the bar with the CURRENT chunk's label…
      this._stepLoading();    // …then runs that chunk (browser already showed the bar)
      return;
    }

    VIEW_ANGLE.clear();
    LAND_PREP.update(this);      // (the next land, a little each frame: mauri_landview.js)
    VIEW_ANGLE.update(this);
    this._updateUserCamera();   // the player's drag, follow and hunt view (userCamera levels)
    this._updateCamera();   // advance any camera ease (real frames, so it runs while paused)
    if (!CONFIG.fullscreen) this.ui.renderPanels();

    // In 3D (windowed) the terrain is allowed to fill DOWN under the bottom HUD
    // bar so the near over-scan continues off-frame instead of ending in a hard
    // cut at the game-area edge; the bar is redrawn opaque over it after the world.
    SCENERY.update(this);       // what stands beyond the window
    ALPINE_FLORA.update(this);  // the plants of the scree
    const _clip3D = CONFIG.view3D && !CONFIG.fullscreen && this.terrain;
    const _clip = this._worldClip(!!_clip3D);

    // ---- GROUND TIER (screen res) --------------------------------------------
    // The terrain is composited into a screen-size offscreen buffer and blitted up as one
    // quad, so the season blits stay cheap however large the backing canvas is
    // (CONFIG.spriteSupersample). Everything ABOVE the ground is drawn straight onto the
    // supersampled canvas below.
    // GL_PORT.md Phase 5: when the GPU height-field terrain is active, the terrain is drawn
    // as a lit mesh INSIDE the GL canvas (after GLBatch.begin(), below), so the CPU relief
    // bake + DOM bottom layer are skipped entirely. Frost + haze move into the terrain shader.
    const _glTerrain = this._glReliefActive();
    if (_glTerrain) {
      // Ensure no stale DOM bottom layer shows under the GL terrain.
      if (GLBatch._bottomEl && GLBatch._bottomEl.style) GLBatch._bottomEl.style.display = 'none';
    } else {
    const tg = this._ensureTerrainLayer();
    this._composeTerrainLayer(tg, _clip);
    if (_domGL) {
      // The terrain buffer IS the bottom DOM layer (it also carries the winter-frost ground
      // overlay in this mode, drawn into it by _composeTerrainLayer); no blit to the main
      // canvas, which stays a transparent top layer.
      GLBatch.setBottom(tg.canvas || tg.elt);
    } else {
      push();
      // Soft (bilinear) upscale of the screen-res ground onto the supersampled backing,
      // the same enlargement the browser used to do when it CSS-scaled the whole canvas.
      if ('imageSmoothingEnabled' in drawingContext) drawingContext.imageSmoothingEnabled = true;
      image(tg, 0, 0, CONFIG.canvasWidth, CONFIG.canvasHeight);
      pop();
    }
    }   // end !_glTerrain (CPU terrain compose/blit)

    // ---- ABOVE THE GROUND (supersampled) -------------------------------------
    // Frost, every entity and the placement previews: clipped to the same footprint and
    // drawn in the same camera transform, straight onto the high-res backing.
    push();
    drawingContext.save();
    drawingContext.beginPath();
    drawingContext.rect(_clip.x, _clip.y, _clip.w, _clip.h);
    drawingContext.clip();

    translate(CONFIG.viewX, CONFIG.viewY);
    scale(CONFIG.viewZoom);
    // (The view on its way to this window: everything in it is that far off yet.)
    const _far = YEAR_VIEW.off;
    if (_far.x || _far.y) translate(-_far.x, -_far.y * (Projection.relief ? Projection.K : 1));

    // Winter frost: a single cool haze laid over the ground (under the animals), fading in
    // through late autumn and out into spring. One rect, no perf cost. In GL mode this ground
    // overlay is drawn into the terrain (bottom) buffer by _composeTerrainLayer instead, so it
    // stays UNDER the GL sprites; skip it here.
    const _frost = this.seasonManager.getWinterness ? this.seasonManager.getWinterness() : 0;
    if (_frost > 0.001 && !_domGL) {
      push();
      noStroke();
      rectMode(CORNER);
      fill(216, 232, 245, 72 * _frost);
      rect(0, 0, this.terrain.mapWidth, this.terrain.mapHeight);
      pop();
    }

    // A level's opening: the whole cast (plants + placed items + fauna) fades in. globalAlpha
    // multiplies every fill AND image the sim draws, so the fade is uniform over the opaque
    // terrain. (A year's change fades by kind, inside simulation.render: _ownCast.)
    const _castAlpha = this._castRenderAlpha();
    if (_castAlpha < 1) drawingContext.globalAlpha = _castAlpha;
    // GL_PORT.md Phase 2: open a batch span so the sprite image()/ellipse() calls in
    // simulation.render() enqueue GPU quads. It composites at the seam before the
    // indicator over-pass (see Simulation.render). The safety composite below closes
    // the span if that seam was ever missed, so an open span can't swallow later draws.
    if (typeof GLBatch !== 'undefined' && GLBatch.enabled) GLBatch.begin();
    // GL_PORT.md Phase 5: draw the GPU height-field terrain into the GL canvas AFTER the
    // clear (in begin) but BEFORE the sprite quads, so sprites composite on top. build()
    // is a no-op once the mesh exists for this land; draw() restores the sprite program.
    if (_glTerrain) { GLTerrain.build(this.terrain); GLTerrain.draw(this, _clip.x, _clip.y, _clip.w, _clip.h); }
    if (this.module) this.module.renderGround();
    this._markHeldStorm();
    this.simulation.render();
    if (typeof GLBatch !== 'undefined' && GLBatch.enabled && GLBatch._open) GLBatch.composite(drawingContext);
    if (this.module) this.module.renderOver();   // a module's markers, over the birds
    else this._renderRaidOdds();                 // (kea at a moa nest: the raid's odds)
    if (typeof RAIDS !== 'undefined') RAIDS.render(this);   // (a raid counting down: odds, count, mana)
    this._renderInspect();
    this._renderWorldSigns();
    if (this.chapters && this.chapters.renderNameTags) this.chapters.renderNameTags();   // (Pukepuke and Koukou)
    this._renderSelection();
    this.mauri.renderFloatingTexts();
    if (_castAlpha < 1) drawingContext.globalAlpha = 1;

    if (this.selectedPlaceable &&
        (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED)) {
      this.renderPlacementPreview();
    } else if ((this.movingPlaceable || this._holdCandidate) &&
        (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED)) {
      this.renderMovePreview();
    } else if (this.stormModeOn() && (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED)) {
      this.renderStormModePreview();
    }
    if (this._sproutTaps && (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED)) this.renderSproutTaps();

    // Debug lenses: world-space balance overlays, on TOP of the cast, still inside the
    // game-area clip + camera transform (so they align with the world). Inert unless on.
    if (typeof Lens !== 'undefined') Lens.renderWorld(this);

    drawingContext.restore();
    pop();

    // 3D: the terrain filled behind the bottom bar; repaint the bar over it so the near
    // over-scan is hidden and the palette sits on a clean panel again.
    if (_clip3D) {
      const bb = this.ui.bottomBar;
      this.ui.renderPanelBackground(bb.x, bb.y, bb.width, bb.height, 'bottom');
    }

    // Benchmark: the run ends with the level (update() no longer ticks in
    // WON/LOST states, so the final sample + CSV save happens here)
    if (BENCHMARK.finishIfEnded(this)) {
    }

    // Overlay button hit-rects are rebuilt each frame by _renderOverlay (only the paused /
    // game-over screens set them); clear them so a stale rect never eats a click.
    this._overlayBtns = null;

    // The paused / won / lost card sits under the HUD (drawn after it so the HUD's panels and
    // buttons stay bright above the tint). While the screen is faded (a module's opening or
    // ending), the HUD fades with the world and the card shows over the black instead.
    const _faded = this._screenFade.a > 0 || this._screenFade.to > 0;
    if (!_faded) this._renderStateOverlay();

    if (CONFIG.fullscreen) this.ui.renderFullscreenOverlay();
    else this.ui.render();

    if (_faded) {
      this._renderScreenFade();
      this._renderStateOverlay();
    }

    // Carried on from the last module: its still fades out over this one (and is then let go).
    const hf = this._handoffFade;
    if (hf && this._handoffShot) {
      hf.t++;
      if (hf.t >= hf.frames) { this._handoffFade = null; this._handoffShot = null; }
      else this._drawScreenShot(this._handoffShot, 1 - hf.t / hf.frames);
    }

    const _moment = this._storyMoment();
    if (!_moment && (this._catchCaption || (this._bigQueue && this._bigQueue.length))) this._renderCatchCaption();   // (big words: sayBig)
    if (_moment) {
      _moment.renderMoment();   // its big words, in place of any tip
    } else if (this.tutorial) {
      this.tutorial.render();
      // Tips flagged ringsAboveUI (e.g. "Say hello to the new Moa!") re-draw
      // the vulnerable-founder rings above the tutorial overlay so the player
      // can spot the highlighted moa while the tip is up.
      if (this.tutorial.active && this.tutorial.currentTip &&
          this.tutorial.currentTip.ringsAboveUI) {
        this.renderVulnerableRingsAboveUI();
      }
      // Tips flagged spotlightHuntingEagle (e.g. "Drop It on the Eagle!")
      // re-draw the hunting eagle's sprite above the overlay, flashing white,
      // so the player knows exactly which bird to storm.
      if (this.tutorial.active && this.tutorial.currentTip &&
          this.tutorial.currentTip.spotlightHuntingEagle) {
        this.renderHuntingEagleAboveUI();
      }
      // Tips flagged speciesHighlightAboveUI (e.g. "The Upland Moa need your
      // help!") re-draw every SPECIES_HIGHLIGHT moa above the overlay, so the
      // flock the tip introduces glows through the dimmed world.
      if (this.tutorial.active && this.tutorial.currentTip &&
          this.tutorial.currentTip.speciesHighlightAboveUI) {
        this.renderHighlightedMoaAboveUI();
      }
    }

    // The pause card over a tip (Esc while a tip is up), so the tip can't cover its buttons.
    if (this._pauseCardUp() && this._tipOnScreen()) this._renderPauseCard();

    VIEW_ANGLE.renderPanel(this);
    SECOND_SCREEN.renderLine();

    // A module hand-off waits for the end of this frame, so its still shows this frame whole.
    if (this._handoffPending) this._beginPendingHandoff();
  }

  // The card over the game for the paused / won / lost states (see render).
  _renderStateOverlay() {
    if (this.state === GAME_STATE.PAUSED) {
      // (Over a tip, the card is drawn after the tip instead; see render.)
      if (this._pauseCardUp() && !this._tipOnScreen()) this._renderPauseCard();
    } else if (this.state === GAME_STATE.WON && this.module) {
      // Module levels: the family made it home. "Continue" walks them off the map and pans
      // on to the next area; once that has played, the card points on to the next module.
      // The card shows what the next module is about: "Next up", its focus item's picture and
      // name (its level's menu.focusItem).
      const m = this.module, done = m.outroDone;
      const buttons = [];
      if (m.hasOutro()) buttons.push({ label: "Continue", action: () => m.beginOutro() });
      else if (m.hasContinue && m.hasContinue()) buttons.push({ label: "Continue", action: () => m.beginContinue() });
      buttons.push({ label: "Back to Menu", action: () => this._returnToMenuFromEnd() });
      const next = !done && m.nextModuleDef ? m.nextModuleDef() : null;
      const item = next && next.menu && next.menu.focusItem;
      this._renderOverlay(...CONFIG.col_UI.slice(0,3), done ? 90 : 150, {
        title: done ? "ONWARD" : "STAGE COMPLETE!",
        titleColor: [180, 255, 180],
        lines: done
          ? [{ text: m.cfg.nextText || "The next module is on its way.", color: [150, 220, 150], size: 18 }]
          : [],
        art: item ? { h: 190, draw: (cx, top) => this._renderNextUp(item, cx, top) } : null,
        boxColor: [30, 60, 40, 250],
        strokeColor: [100, 180, 120],
        buttons
      });
    } else if (this.state === GAME_STATE.LOST && this.module) {
      // Module levels: a family member was taken. Straight back in, or out to the menu.
      this._renderOverlay(80, 30, 30, 150, {
        title: "TAKEN",
        titleColor: [255, 190, 180],
        lines: [{ text: this.gameOverReason, color: [230, 160, 150], size: 18 }],
        boxColor: [60, 35, 35, 250],
        strokeColor: [150, 100, 100],
        buttons: [
          ...this._restartButtons("Try Again"),
          { label: "Back to Menu", action: () => this._returnToMenuFromEnd() }
        ]
      });
    } else if (this.state === GAME_STATE.WON && (this._journeyPan || this._handoffPending)) {
      // (A journey tile's way on is panning to the next tile: no card meanwhile.)
    } else if (this.state === GAME_STATE.WON) {
      // Kept short: a generic header, and only what the player needs. A journey stage says
      // who was lost here, what it unlocked, and each way on (a subheading over a "Continue
      // journey · N years" button); any other level its score and seed. A chapters module
      // offers the next module (its nextLevel), with that module's focus item as "Next up".
      const L = this.currentLevel || {};
      const nextDef = L.nextLevel ? LEVEL_REGISTRY.get(L.nextLevel) : null;
      const nextItem = nextDef && nextDef.menu && nextDef.menu.focusItem;
      const buttons = [];
      if (nextDef && PROGRESS.isUnlocked(nextDef.id)) buttons.push({ label: "Next module", action: () => this._startLevel(nextDef.id) });
      // A journey level offers its ways on (mauri_campaign.js): west or north after the four
      // years, the free play after a lesson, the next tile. Each goes on across the same land
      // (_journeyOnward).
      const _journey = (typeof CAMPAIGN !== 'undefined' && L.journey) ? CAMPAIGN : null;
      if (_journey) for (const w of _journey.waysOn(L)) buttons.push({ label: w.label, caption: w.sub, action: () => this._journeyOnward(w.id) });
      if (!_journey && buttons.length < 3) buttons.push(...this._restartButtons());
      const unlocked = _journey ? _journey.unlocks(L).map(id => ({ placeable: id })) : [];
      const art = unlocked.length ? { h: 190, w: unlocked.length * 170 + 40, draw: (cx, top) => this._renderItemsBlock("YOU'VE UNLOCKED:", unlocked, cx, top) }
        : nextItem ? { h: 190, draw: (cx, top) => this._renderNextUp(nextItem, cx, top) } : null;
      buttons.push({ label: "Back to Menu", action: () => this._returnToMenuFromEnd() });
      const _seedLine = this._attemptLine();
      this._renderOverlay(...CONFIG.col_UI.slice(0,3), 150, {
        title: "STAGE COMPLETE!",
        titleColor: [180, 255, 180],
        lines: _journey
          ? _journey.cardLines(L).map(text => ({ text, color: [226, 226, 214], size: 15 }))
          : [
              { text: `Score: ${computeLevelScore(this.currentLevel, this._scoreContext())} points`, color: [200, 240, 200], size: 16 },
              ...(_seedLine ? [{ text: _seedLine, color: [255, 240, 170], size: 14 }] : [])
            ],
        art,
        boxColor: [30, 60, 40, 250],
        strokeColor: [100, 180, 120],
        buttons
      });
    } else if (this.state === GAME_STATE.LOST) {
      const _endless = !!(this.currentLevel && this.currentLevel.endless);
      // A run ended from the pause menu isn't an extinction: show a neutral "RUN ENDED"
      // final-stats card instead of the red loss screen.
      const _byChoice = !!this._runEndedByChoice;
      const _seedLine = this._attemptLine();
      const _scoreLine = SAVEGAME.isEndless(this.currentLevel)
        ? [{ text: `Score: ${computeLevelScore(this.currentLevel, this._scoreContext())} points`, color: [220, 220, 190], size: 15 }] : [];
      this._renderOverlay(...(_byChoice ? [30, 45, 35] : [80, 30, 30]), 150, {
        title: _byChoice ? "RUN ENDED" : "EXTINCTION",
        titleColor: _byChoice ? [200, 230, 200] : [255, 180, 180],
        lines: [
          { text: this.gameOverReason, color: _byChoice ? [180, 210, 180] : [220, 150, 150], size: 16 },
          { text: this._goalsTally(), color: [200, 180, 140], size: 14 },
          { text: `Years survived: ${this._yearsKept()}`, color: [180, 190, 170], size: 14 },
          { text: `Time survived: ${(this.playTime / 60) | 0} seconds`, color: [180, 190, 170], size: 14 },
          { text: `Moa hatched: ${this.simulation.stats.births}`, color: [180, 190, 170], size: 14 },
          { text: `Total mauri earned: ${this.mauri.totalEarned | 0}`, color: [180, 190, 170], size: 14 },
          ..._scoreLine,
          ...(_seedLine ? [{ text: _seedLine, color: [255, 240, 170], size: 14 }] : [])
        ],
        boxColor: _byChoice ? [30, 50, 38, 250] : [60, 35, 35, 250],
        strokeColor: _byChoice ? [100, 160, 120] : [150, 100, 100],
        // Free Play also gets a one-click export of the whole run's season-by-season stats.
        buttons: [
          ...(_endless ? [{ label: "Export run stats", action: () => this.exportFreeplayStats() }] : []),
          ...this._restartButtons(),
          { label: "Back to Menu", action: () => this._returnToMenuFromEnd() }
        ]
      });
    }
  }

  // The PAUSED card: a pause the player asked for (see _pauseCardUp).
  _renderPauseCard() {
    if (VIEW_ANGLE.open) return;   // (stepped aside for Graphics Settings, so the land can be seen)
    if (this._thrivingCard) { this._renderThrivingCard(); return; }
    if (this.encyclopedia && this.encyclopedia.shown) return;   // (nor over a page being read: it comes back as that shuts)
    // Free Play: an "End Run" button ends the run to the final-stats screen (with export).
    const _endless = !!(this.currentLevel && this.currentLevel.endless);
    // Every action is a button (touch has no keyboard); the keys stay as a small hint.
    const _pauseButtons = [
      { label: "Resume", action: () => this.togglePause() },
      ...this._restartButtons(),
      { label: "Graphics Settings", action: () => VIEW_ANGLE.toggle(this, true) },
      { label: "Exit to Menu", action: () => this._exitToMenu() }
    ];
    if (_endless) _pauseButtons.splice(_pauseButtons.length - 1, 0, { label: "End Run", action: () => this._endFreeplayRun() });
    this._renderOverlay(...CONFIG.col_UI.slice(0,3), 100, {
      title: "PAUSED",
      titleColor: [255, 255, 255],
      lines: [
        { text: "ESC/ SPACE/ P resumes", color: [150, 170, 150], size: 14 }
      ],
      boxColor: [30, 45, 35, 240],
      strokeColor: [70, 110, 80],
      buttons: _pauseButtons
    });
  }

  // Re-draws every moa of a highlighted species (outline + sprite) in world
  // space, above the tutorial overlay (same clip + view transform as the main
  // game-area pass). Used by tips flagged speciesHighlightAboveUI.
  renderHighlightedMoaAboveUI() {
    if (typeof SPECIES_HIGHLIGHT === 'undefined' || SPECIES_HIGHLIGHT.size === 0) return;
    push();
    drawingContext.save();
    drawingContext.beginPath();
    const _clip = this._worldClip();
    drawingContext.rect(_clip.x, _clip.y, _clip.w, _clip.h);
    drawingContext.clip();
    translate(CONFIG.viewX, CONFIG.viewY);
    scale(CONFIG.viewZoom);

    const moas = this.simulation.moas;
    for (let i = 0; i < moas.length; i++) {
      const m = moas[i];
      if (m.alive && SPECIES_HIGHLIGHT.has(m.speciesKey)) this._renderLifted(m, 'render');
    }

    drawingContext.restore();
    pop();
  }

  // Draw one world entity's `method` with its feet on the relief (the sim's 3D billboard
  // lift; a no-op offset in 2D). For the above-overlay spotlight passes.
  _renderLifted(e, method = 'render') {
    const q = e._dragPos || e.pos;   // a storm being moved draws under the pointer
    push();
    translate(0, this._groundPaintY(q.x, q.y) - q.y);
    e[method]();
    pop();
  }

  // Tutorial spotlight for chosen entities (a tip's renderAboveOverlay hook): each live one in
  // `list` (moa, eagle, storm...) drawn again above the dimming overlay, in the world pass's
  // clip + view transform. `method` per entity: 'render', or the eagle's flashing
  // 'renderSpotlight'.
  renderEntitiesAboveUI(list, method = 'render') {
    const ents = (list || []).filter(e => e && e.alive !== false);
    if (!ents.length) return;
    push();
    drawingContext.save();
    drawingContext.beginPath();
    const _clip = this._worldClip();
    drawingContext.rect(_clip.x, _clip.y, _clip.w, _clip.h);
    drawingContext.clip();
    translate(CONFIG.viewX, CONFIG.viewY);
    scale(CONFIG.viewZoom);
    for (const e of ents) {
      // A food patch is mostly its plants: light those too.
      if (e.spawnedPlants) for (const pl of e.spawnedPlants) if (pl.alive) this._renderLifted(pl, 'render');
      this._renderLifted(e, typeof e[method] === 'function' ? method : 'render');
    }
    drawingContext.restore();
    pop();
  }

  // Tutorial spotlight, drawn between a tip's dimming overlay and its panel (a tip's
  // renderAboveOverlay hook) in the world pass's clip + view transform: every live moa or
  // bird of `species`, and, with `at` (a world point such as a new egg), the nesting site
  // holding it with its clutch, ringed by a pulsing marker.
  renderSpotlightAboveUI({ species = [], at = null } = {}) {
    const sim = this.simulation;
    if (!sim) return;
    const keys = new Set(species);
    push();
    drawingContext.save();
    drawingContext.beginPath();
    const _clip = this._worldClip();
    drawingContext.rect(_clip.x, _clip.y, _clip.w, _clip.h);
    drawingContext.clip();
    translate(CONFIG.viewX, CONFIG.viewY);
    scale(CONFIG.viewZoom);

    if (at) {
      const site = (sim.nestingSites || []).find(s => s.alive && s.isInRange(at));
      const cx = site ? site.pos.x : at.x, cy = site ? site.pos.y : at.y;
      const r = site ? site.radius : 24;
      if (site) this._renderLifted(site, 'render');
      const eggs = sim.eggs;
      for (let i = 0; i < eggs.length; i++) {
        const e = eggs[i];
        if (!e.alive || e.hatched) continue;
        const dx = e.pos.x - cx, dy = e.pos.y - cy;
        if (dx * dx + dy * dy <= r * r) this._renderLifted(e, 'render');
      }
      const key = species[0];
      const cfg = (typeof MOA_SPECIES !== 'undefined' && MOA_SPECIES[key]) || {};
      const col = cfg.highlightColor || [255, 235, 120];
      const pulse = 0.5 + 0.5 * Math.sin(frameCount * 0.08);
      const px = 1 / CONFIG.viewZoom;   // one screen pixel, in world units
      push();
      translate(cx, this._groundPaintY(cx, cy));
      noFill();
      stroke(col[0], col[1], col[2], 170 + 85 * pulse);
      strokeWeight(3 * px);
      drawingContext.setLineDash([10 * px, 7 * px]);
      const d = r * 2.1 * (1 + 0.06 * pulse);
      ellipse(0, 0, d, d * 0.62);
      drawingContext.setLineDash([]);
      pop();
    }

    const moas = sim.moas;
    for (let i = 0; i < moas.length; i++) {
      const m = moas[i];
      if (m.alive && keys.has(m.speciesKey)) this._renderLifted(m, 'render');
    }
    for (const k of keys) {
      const list = sim.otherEntities && sim.otherEntities[k];
      if (!list) continue;
      for (let i = 0; i < list.length; i++) if (list[i].alive) this._renderLifted(list[i], 'render');
    }
    const eagles = sim.eagles;
    for (let i = 0; i < eagles.length; i++) {
      const e = eagles[i];
      if (e.alive !== false && keys.has(e.speciesKey)) this._renderLifted(e, 'render');
    }

    drawingContext.restore();
    pop();
  }

  // Re-draws the pulsing red low-population rings in world space, above the
  // tutorial overlay (same clip + view transform as the main game-area pass).
  renderVulnerableRingsAboveUI() {
    push();
    drawingContext.save();
    drawingContext.beginPath();
    const _clip = this._worldClip();
    drawingContext.rect(_clip.x, _clip.y, _clip.w, _clip.h);
    drawingContext.clip();
    translate(CONFIG.viewX, CONFIG.viewY);
    scale(CONFIG.viewZoom);

    const moas = this.simulation.moas;
    for (let i = 0; i < moas.length; i++) {
      const m = moas[i];
      if (!m.alive || !m._vhl) continue;
      // Refresh the flag here: moa updates don't run while the tip has the
      // game paused, so a moa spawned just before the tip (e.g. the bush moa
      // founders) would otherwise still have its spawn-time value (false).
      m._highlightActive =
        this.simulation.getCachedSpeciesCount(m.speciesKey) < m._vhl.until;
      m.renderLowPopRing();
    }

    drawingContext.restore();
    pop();
  }

  // Re-draws hunting eagles' sprites in world space, above the tutorial
  // overlay, with a pulsing white flash (same clip + view transform as the
  // main game-area pass). Used by tips flagged spotlightHuntingEagle.
  renderHuntingEagleAboveUI() {
    push();
    drawingContext.save();
    drawingContext.beginPath();
    const _clip = this._worldClip();
    drawingContext.rect(_clip.x, _clip.y, _clip.w, _clip.h);
    drawingContext.clip();
    translate(CONFIG.viewX, CONFIG.viewY);
    scale(CONFIG.viewZoom);

    const eagles = this.simulation.eagles;
    for (let i = 0; i < eagles.length; i++) {
      const e = eagles[i];
      if (e.alive !== false && e.hunting) this._renderLifted(e, 'renderSpotlight');
    }

    drawingContext.restore();
    pop();
  }

  // The Pouākai's talking portrait: its head, cropped close from the first flight frame
  // (where it points up) and turned a quarter-turn anticlockwise. Baked once the frame loads
  // (until then the whole frame stands in).
  _eagleHeadSprite() {
    if (this._eagleHead) return this._eagleHead;
    const src = EntitySprites.getEagleSprite(0, 'patrol');
    if (!src) return null;
    const atlas = !!src.__atlas;   // a sprite-atlas frame: crop from its page
    const img = atlas ? src.__page : src;
    if (!img || !img.width) return src;
    const k = (atlas ? src.sw : src.width) / 480;   // the crop is authored on the 480px frame
    const ox = atlas ? src.sx : 0, oy = atlas ? src.sy : 0;
    const s = Math.round(EAGLE_HEAD_CROP.s * k);
    const g = createGraphics(s, s);
    g.pixelDensity(1);
    g.imageMode(CENTER);
    g.translate(s / 2, s / 2);
    g.rotate(-HALF_PI);
    g.image(img, 0, 0, s, s, ox + EAGLE_HEAD_CROP.x * k, oy + EAGLE_HEAD_CROP.y * k, s, s);
    // Feather the neck (the crop's cut edge, now on the right) out to nothing.
    const c = g.drawingContext;
    c.setTransform(1, 0, 0, 1, 0, 0);
    const fade = c.createLinearGradient(c.canvas.width * 0.68, 0, c.canvas.width, 0);
    fade.addColorStop(0, 'rgba(0, 0, 0, 1)');
    fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = fade;
    c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    c.globalCompositeOperation = 'source-over';
    this._eagleHead = g;
    return g;
  }

  _getGuideSprite(spriteKey){
    const spriteMap = {
      'mantis_talk': tutorialMantisSprite,
      'kea': EntitySprites.getKeaSprite(),   // Free Play's kea-voiced tips
      // Module 0's speakers: the moa family and the Pouākai
      'upland_moa': EntitySprites.moaVariants?.upland?.walk?.[0],
      'haasts_eagle': this._eagleHeadSprite(),
      // The Pouākai on the hunt: the "stop it!" prompts (a module's banners)
      'haasts_eagle_hunt': EntitySprites.isValid(EntitySprites.eagle.hunt)
        ? EntitySprites.eagle.hunt : EntitySprites.getEagleSprite(0, 'hunting'),
      // A voice not yet seen (2f's "???", the kākāpō in the dark): two eyes in the dark.
      'shadow': this._shadowSprite()
      //add others here
    };
    return spriteMap[spriteKey] || tutorialMantisSprite;
  }

  // PLACEHOLDER ART: a dark round shape with two glinting eyes, for a speaker not yet seen.
  _shadowSprite() {
    if (this._shadowImg) return this._shadowImg;
    try {
      const g = createGraphics(128, 128);
      g.noStroke();
      g.fill(18, 22, 20, 235); g.ellipse(64, 70, 110, 96);
      g.fill(34, 44, 36, 255); g.ellipse(64, 64, 84, 70);
      g.fill(236, 214, 120); g.ellipse(48, 60, 13, 9); g.ellipse(80, 60, 13, 9);
      g.fill(20, 16, 10); g.ellipse(49, 60, 4, 7); g.ellipse(81, 60, 4, 7);
      this._shadowImg = g;
    } catch (e) { this._shadowImg = null; }
    return this._shadowImg;
  }

  // "Goals completed: X / Y" for the end screen. Total spans every phase's
  // objectives (for phased levels) or the classic goal list; completed is the
  // cumulative count tracked as objectives are met.
  _goalsTally() {
    if (this._goalsTotal == null) {
      this._goalsTotal = this.phases
        ? this.phases.reduce((n, ph) => n + ((ph.goals && ph.goals.length) || 0), 0)
        : (this.goals ? this.goals.length : 0);
    }
    return `Goals completed: ${this._goalsCompleted || 0} / ${this._goalsTotal}`;
  }

  // Unified overlay renderer for the paused / won / lost screens.
  // A module's win card: "Next up", the next module's focus item (its level's menu.focusItem,
  // e.g. { placeable: 'patotara', name: 'Pātōtara' }): the item's picture and its common name,
  // in a block 190 tall from `top`.
  _renderNextUp(item, cx, top) {
    this._renderItemsBlock("NEXT UP:", [item], cx, top);
  }

  // A heading over one or more items side by side: each its picture and its name (`name`, or
  // the placeable's own), in a block 190 tall from `top`. (Next up; a journey's "You've unlocked".)
  _renderItemsBlock(heading, items, cx, top) {
    noStroke();
    textAlign(CENTER, CENTER);
    if (typeof FreckleFace !== 'undefined') textFont(FreckleFace);
    fill(255, 222, 140);
    textSize(26);
    text(heading, cx, top + 14);
    const n = items.length, step = n > 1 ? 170 : 0;
    const d = n > 1 ? 100 : 120, nameSize = n > 1 ? 22 : 32;
    items.forEach((item, i) => {
      const def = (typeof PLACEABLES !== 'undefined' && PLACEABLES[item.placeable]) || null;
      const x = cx + (i - (n - 1) / 2) * step;
      fill(255, 255, 255, 24);
      ellipse(x, top + 88, d, d);
      if (def && this.ui) this.ui.renderPlaceableIcon(def, x, top + 88, d * 0.83, d * 0.53);
      fill(220, 250, 225);
      textSize(nameSize);
      text(item.name || (def && def.name) || '', x, top + 166);
    });
  }

  // The gap between an overlay card's top and the tops of its title's letters, drawn centred
  // `off` below the top at `size` in FreckleFace (p5 sets a centred line's baseline half an
  // ascent below its y). Measured once per title.
  _overlayTitleGap(title, size, off) {
    const cache = this._titleGaps || (this._titleGaps = new Map());
    const key = `${title}|${size}|${off}`;
    if (cache.has(key)) return cache.get(key);
    let gap = off - size * 0.36;   // (until the font has loaded)
    if (typeof FreckleFace !== 'undefined' && FreckleFace && FreckleFace.textBounds && FreckleFace.font) {
      push();
      textFont(FreckleFace);
      textSize(size);
      textAlign(LEFT, BASELINE);
      const tb = FreckleFace.textBounds(String(title), 0, 0, size);
      gap = off + textAscent() / 2 + tb.y;   // tb.y: the letters' top, from the baseline (< 0)
      pop();
      cache.set(key, gap);
    }
    return gap;
  }

  _renderOverlay(r, g, b, a, opts) {
    const cw = CONFIG.fullscreen ? CONFIG.canvasWidth : CONFIG.gameAreaWidth;
    const ch = CONFIG.fullscreen ? CONFIG.canvasHeight : CONFIG.gameAreaHeight;
    const cy = CONFIG.fullscreen ? 0 : CONFIG.gameAreaY;
    const centerX = cw * 0.5;
    const centerY = ch * 0.5;
    
    // Tinted background
    fill(r, g, b, a);
    noStroke();
    rect(0, cy, cw, ch);
    
    // Buttons: accept a `buttons` array (stacked), or a single `button` for back-compat.
    const buttons = opts.buttons || (opts.button ? [opts.button] : []);
    // opts.art: { h, draw(centerX, top) }, a picture between the lines and the buttons.
    const art = opts.art || null;
    // Box: as tall as its contents, framed evenly: the gap from the box's top to the title's
    // letters is left again under the last button (or line, or picture).
    const titleSize = 42, titleOff = 40;            // the title's centre, below the box top
    const topGap = this._overlayTitleGap(opts.title, titleSize, titleOff);
    const bh = 46, gap = 10;                        // the stacked buttons
    // A button may carry a `caption`: a line of its own just above it (a journey's way on).
    const capSize = 16, capH = 30;
    const btnSpan = (btn, i) => (btn.caption ? capH + (i ? 8 : 0) : 0) + bh;
    // Widths: the buttons as wide as their longest label (at least 220), the box as wide as
    // its widest line, caption or button (at least 400), within the screen.
    push();
    textSize(18);
    const bw = Math.min(cw - 64, Math.max(220, ...buttons.map(btn => textWidth(btn.label) + 40)));
    textSize(capSize);
    let widest = Math.max(bw + 60, (art && art.w) || 0, ...buttons.map(btn => btn.caption ? textWidth(btn.caption) + 48 : 0));
    for (const line of opts.lines) { textSize(line.size); widest = Math.max(widest, textWidth(line.text) + 48); }
    pop();
    const boxW = Math.min(cw - 24, Math.max(400, widest));
    let contentH = titleOff + 50;                   // where the first line's centre sits
    let lastBottom = titleOff;
    for (const line of opts.lines) { lastBottom = contentH + line.size / 2; contentH += line.size + 10; }
    if (art) { contentH += art.h; lastBottom = contentH; }
    if (buttons.length) lastBottom = contentH + 12 + buttons.reduce((s, btn, i) => s + btnSpan(btn, i), 0) + (buttons.length - 1) * gap;
    const boxH = Math.round(lastBottom + topGap);
    
    push();
    translate(0, cy);
    fill(...opts.boxColor);
    stroke(...opts.strokeColor);
    strokeWeight(opts.strokeColor ? 3 : 2);
    rect(centerX - boxW / 2, centerY - boxH / 2, boxW, boxH, 15);
    
    noStroke();
    textAlign(CENTER, CENTER);
    
    // Title
    fill(...opts.titleColor);
    textSize(titleSize);
    push();
    textFont(FreckleFace);
    const titleY = centerY - boxH / 2 + titleOff;
    text(opts.title, centerX, titleY);
    pop();
    
    // Lines
    let lineY = titleY + 50;
    for (const line of opts.lines) {
      fill(...line.color);
      textSize(line.size);
      text(line.text, centerX, lineY);
      lineY += line.size + 10;
    }
    if (art) {
      push();
      art.draw(centerX, lineY);
      pop();
      lineY += art.h;
    }

    // Clickable buttons (e.g. pause-screen "End Run" / "Exit to Menu"), stacked. Bounds are
    // stored in canvas space (accounting for the translate) on this._overlayBtns, and
    // hit-tested in handleClick.
    if (buttons.length) {
      const bx = centerX - bw / 2;
      const rects = [];
      let by = lineY + 12;
      buttons.forEach((btn, i) => {
        if (btn.caption) {
          if (i) by += 8;
          noStroke();
          fill(255, 236, 180);
          textSize(capSize);
          text(btn.caption, centerX, by + capH / 2 - 3);
          by += capH;
        }
        const hovBtn = mouseX > bx && mouseX < bx + bw &&
                       mouseY > (cy + by) && mouseY < (cy + by + bh);
        fill(hovBtn ? [70, 110, 85] : [45, 75, 55]);
        stroke(120, 180, 140);
        strokeWeight(2);
        rect(bx, by, bw, bh, 10);
        noStroke();
        fill(210, 240, 220);
        textSize(18);
        text(btn.label, centerX, by + bh / 2);
        rects.push({ x: bx, y: cy + by, w: bw, h: bh, action: btn.action, label: btn.label });
        by += bh + gap;
      });
      this._overlayBtns = rects;
    }

    pop();
  }

  // The level splash's launch panel, centred under the flavour text: the level's high scores on
  // the left (the best runs with their seeds; a row plays its seed again) over its tally, and on
  // the right the Start button, the level's rule sets if it has them (L.ruleSets: Endless
  // Simulation's), the "Random seed on restart" switch, "Play a seed…" (for a seed from
  // somewhere else: a friend's save, a bug report) and Back. `top` is where the panel would like
  // to start; it moves up if it would run into the footer. Sets _menuBtnBounds, _backBtnBounds
  // and _splashScoreBtns (handled in handleClick's MENU branch).
  _renderSplashLaunch(centerX, top, cw, ch) {
    const L = this.currentLevel;
    this._splashScoreBtns = [];
    const st = L ? PROGRESS.stats[L.id] : null;
    const endless = SAVEGAME.isEndless(L);
    const over = (bx, by, bw, bh) => mouseX > bx && mouseX < bx + bw && mouseY > by && mouseY < by + bh;
    const gold = [255, 236, 160], muted = [130, 152, 136];
    // A level's rule sets (Endless Simulation: levels/level_endless_simulation.js). Choosing one
    // builds the level again with it, and it is kept for the next visit. While the choice is
    // hidden (RS.picker false) no pills are drawn, and the table holds only runs under the rules
    // in force.
    const RS = L && L.ruleSets, sets = RS && RS.picker ? RS.list() : null;
    const list = L ? SAVEGAME.scores(L.id).filter(e => !RS || RS.picker || e.rules === L.rules).slice(0, 5) : [];
    // (menu.descInScores: the level's words sit in the left column, and a button there swaps
    // them for the high scores; back to the words each time the splash opens on another level.)
    const menu = (L && L.menu) || {};
    const desc = !!menu.descInScores;
    if (this._splashScoresFor !== (L && L.id)) { this._splashScoresFor = L && L.id; this._splashScoresOpen = false; }
    const showDesc = desc && !this._splashScoresOpen;
    const pill = (label, px, py, pw, ph, action) => {
      const hv = over(px, py, pw, ph);
      fill(hv ? [46, 80, 58] : [30, 44, 36]);
      stroke(hv ? [200, 240, 210] : CACHED_COLORS.btnStroke); strokeWeight(1.5);
      rect(px, py, pw, ph, ph / 2);
      noStroke(); fill(hv ? [200, 240, 210] : CACHED_COLORS.menuText);
      textAlign(CENTER, CENTER); smallTextSize(10);
      text(label, px + pw / 2, py + ph / 2);
      this._splashScoreBtns.push({ x: px, y: py, w: pw, h: ph, action });
    };
    const useRules = (key) => { if (!RS || key === L.rules) return; RS.choose(key); this.loadLevel(L.id); };
    const setName = (key) => { const r = sets && sets.find(x => x.key === key); return r ? r.name : ''; };

    // Size: the scores column is as tall as its rows (at least three, so an empty table still
    // reads as a table); the launch column is fixed.
    const pad = 22, rowH = 30, headH = 34, tallyH = 26;
    const rows = Math.max(3, list.length);
    const leftH = pad + headH + 8 + rows * rowH + tallyH + pad - 6;
    // (With rule sets to show, the launch column draws its rows a little tighter to keep its height.)
    // (And the start zoom's slider, on a level that has one: START_ZOOM.)
    const zoomed = START_ZOOM.applies(L);
    const tight = !!sets || zoomed;
    const startW = 220, startH = tight ? 56 : 60, toggleH = tight ? 28 : 32, backW = 120, backH = tight ? 32 : 38, seedH = tight ? 26 : 30;
    const gapStart = tight ? 10 : 12, gapToggle = tight ? 8 : 10, gapSeed = tight ? 10 : 14;
    // (More than four rule sets: two rows of them, the earlier sets on top.)
    const segH = 26, segRows = sets && sets.length > 4 ? 2 : 1, segGap = 6;
    const rulesH = sets ? segRows * segH + (segRows - 1) * segGap + 20 : 0, zoomH = zoomed ? 46 : 0;
    // (With the slider, "Play a seed..." and Back share the last row.)
    const rightH = pad + startH + gapStart + rulesH + zoomH + toggleH + gapToggle + (zoomed ? 0 : seedH + gapSeed) + backH + pad;
    const W = Math.min(820, cw - 80), H = Math.max(leftH, rightH);
    const x = Math.round(centerX - W / 2);
    const y = Math.round(Math.min(top, ch - 64 - H));
    const rightW = 260, divX = x + W - rightW;
    const lx = x + pad, lw = divX - pad - lx;

    push();
    // The panel: a faint well with a hairline in the buttons' green, and a rule between columns.
    noStroke();
    fill(0, 0, 0, 70);
    rect(x, y, W, H, 14);
    noFill();
    stroke(CACHED_COLORS.btnStroke[0], CACHED_COLORS.btnStroke[1], CACHED_COLORS.btnStroke[2], 70);
    strokeWeight(1.5);
    rect(x, y, W, H, 14);
    stroke(CACHED_COLORS.btnStroke[0], CACHED_COLORS.btnStroke[1], CACHED_COLORS.btnStroke[2], 45);
    strokeWeight(1);
    line(divX, y + 18, divX, y + H - 18);

    // ---- High scores (or the level's words, menu.descInScores) ----------------------------
    let yy = y + pad;
    noStroke();
    textAlign(LEFT, CENTER);
    push(); textFont(FreckleFace); textSize(24);
    fill(CACHED_COLORS.menuTitle);
    text(showDesc ? (menu.areaSubtitle || menu.areaLabel || menu.title || '') : "High scores", lx, yy + headH / 2);
    pop();
    textAlign(RIGHT, CENTER);
    fill(muted); smallTextSize(11);
    if (desc && !showDesc) {
      const bw = 92, bh = 22;
      pill("◂ ABOUT", lx + lw - bw, yy + (headH - bh) / 2 + 1, bw, bh, () => { touchSound('page'); this._splashScoresOpen = false; });
      textAlign(RIGHT, CENTER); fill(muted); smallTextSize(11);
      text(endless ? "every run counts" : "wins only", lx + lw - bw - 12, yy + headH / 2 + 2);
    } else if (!showDesc) text(endless ? "every run counts" : "wins only", lx + lw, yy + headH / 2 + 2);
    yy += headH;
    stroke(CACHED_COLORS.btnStroke[0], CACHED_COLORS.btnStroke[1], CACHED_COLORS.btnStroke[2], 60);
    strokeWeight(1);
    line(lx, yy + 2, lx + lw, yy + 2);
    noStroke();
    yy += 8;

    // The level's words: its flavour lines, a blank one a small gap.
    if (showDesc) {
      let ty = yy + 4;
      textAlign(LEFT, TOP);
      fill(CACHED_COLORS.menuText); textSize(16);
      for (const lineText of (menu.flavorText || [])) {
        if (!lineText) { ty += 10; continue; }
        text(lineText, lx, ty);
        ty += 24;
      }
    }
    // Columns: rank, score, years (endless), seed, and the replay chip at the right.
    const cRank = lx + 4, cScore = lx + 34, cYears = lx + 150, cSeed = lx + (endless ? 210 : 160);
    if (showDesc) { /* (the words stand where the table would) */ }
    else if (!list.length) {
      textAlign(CENTER, CENTER);
      fill(CACHED_COLORS.menuText); smallTextSize(13);
      text("No runs yet.", lx + lw / 2, yy + rows * rowH / 2 - 12);
      fill(muted); smallTextSize(11);
     
    }
    if (!showDesc) list.forEach((e, i) => {
      const ry = yy + i * rowH, cy = ry + rowH / 2;
      // The whole row plays its seed again; it lights under the pointer.
      const hv = over(lx - 8, ry, lw + 16, rowH);
      if (hv) { fill(255, 255, 255, 16); rect(lx - 8, ry + 1, lw + 16, rowH - 2, 8); }
      else if (i % 2 === 0) { fill(255, 255, 255, 5); rect(lx - 8, ry + 1, lw + 16, rowH - 2, 8); }
      textAlign(LEFT, CENTER);
      push(); textFont(FreckleFace); textSize(18);
      fill(i === 0 ? gold : CACHED_COLORS.menuSubtitle);
      text(`${i + 1}`, cRank, cy - 2);
      pop();
      fill(i === 0 ? gold : [214, 230, 216]); textSize(16);
      text(`${e.score} pts`, cScore, cy);
      if (endless) { fill(CACHED_COLORS.menuText); smallTextSize(12); text(`${e.years || 0} yr`, cYears, cy); }
      fill(muted); smallTextSize(11);
      text(`seed ${START_ZOOM.code(e.seed, e.zoom)}${e.rules && sets ? ' · ' + setName(e.rules) : ''}`, cSeed, cy);
      const pw = 70, ph = 20, px = lx + lw - pw, py = cy - ph / 2;
      fill(hv ? [76, 150, 96] : [40, 70, 50]);
      rect(px, py, pw, ph, ph / 2);
      fill(hv ? 255 : [190, 220, 198]); textAlign(CENTER, CENTER); smallTextSize(10);
      text("▶ REPLAY", px + pw / 2, cy);
      // (A run under other rules is played again under its own.)
      this._splashScoreBtns.push({ x: lx - 8, y: ry, w: lw + 16, h: rowH,
        action: () => { touchSound('confirm'); if (e.rules) useRules(e.rules); this._replaySeed = e.seed;
                        this._replayZoom = zoomed ? (e.zoom != null ? e.zoom : START_ZOOM.DEFAULT) : null; this._startLoading(); } });
    });
    yy += rows * rowH;
    // The level's tally.
    textAlign(LEFT, CENTER);
    fill(muted); smallTextSize(10);
    const mins = Math.round(((st && st.seconds) || 0) / 60);
    text(st ? `${st.attempts} attempt${st.attempts === 1 ? '' : 's'} · ${st.won || 0} won · ${st.lost || 0} lost${st.ended ? ` · ${st.ended} ended` : ''} · ${mins} min played`
            : "Not played yet.", lx, yy + tallyH / 2 + 2);
    // The words' way to the high scores, at the tally's right.
    if (showDesc) {
      const best = list[0], label = best ? `HIGH SCORES ▸` : "HIGH SCORES ▸";
      smallTextSize(10);
      const bw = Math.max(120, textWidth(label) + 28), bh = 24;
      pill(label, lx + lw - bw, yy + (tallyH - bh) / 2 + 2, bw, bh,
        () => { touchSound('page'); this._splashScoresOpen = true; });
    }

    // ---- Launch ------------------------------------------------------------------------
    const rcx = divX + rightW / 2;
    let ry = y + (H - rightH) / 2 + pad;
    // Start
    const btnX = rcx - startW / 2, btnY = ry;
    const hover = over(btnX, btnY, startW, startH);
    fill(0, 0, 0, 30);
    rect(btnX + 3, btnY + 3, startW, startH, 12);
    fill(hover ? CACHED_COLORS.btnHover : CACHED_COLORS.btnNormal);
    stroke(CACHED_COLORS.btnStroke);
    strokeWeight(2);
    rect(btnX, btnY, startW, startH, 12);
    noStroke();
    fill(255);
    textAlign(CENTER, CENTER);
    push(); textFont(FreckleFace); textSize(28);
    text("Start Level", rcx, btnY + startH * 0.5);
    pop();
    ry += startH + gapStart;
    // The rule sets: a pill for each, the one in force lit, and under them a line on what it is.
    // More than four go in two rows, the earlier sets on top (each is built on the one before).
    if (sets) {
      const segAll = rightW - 24, sx0 = rcx - segAll / 2, r = segH / 2;
      const perRow = Math.ceil(sets.length / segRows);
      // (s.tag: a shorter name for the pill, where four or more share a row. Each pill is as wide
      // as its name asks, out of the row's width, so a long one isn't squeezed small.)
      smallTextSize(10);
      const labels = sets.map(s => (perRow > 3 && s.tag || s.name).toUpperCase());
      const asks = labels.map(l => textWidth(l) + 12);
      for (let row = 0; row < segRows; row++) {
        const from = row * perRow, to = Math.min(sets.length, from + perRow), y = ry + row * (segH + segGap);
        const askAll = asks.slice(from, to).reduce((a, b) => a + b, 0);
        let bx = sx0;
        for (let i = from; i < to; i++) {
          const s = sets[i], segW = segAll * asks[i] / askAll, on = s.key === L.rules, hv = !on && over(bx, y, segW, segH);
          const first = i === from, last = i === to - 1;
          fill(on ? [62, 128, 82] : hv ? [46, 80, 58] : [30, 44, 36]);
          stroke(on || hv ? [200, 240, 210] : CACHED_COLORS.btnStroke); strokeWeight(on ? 2 : 1.5);
          rect(bx + 1, y, segW - 2, segH, first ? r : 4, last ? r : 4, last ? r : 4, first ? r : 4);
          noStroke(); fill(on ? 255 : hv ? [200, 240, 210] : CACHED_COLORS.menuText);
          textAlign(CENTER, CENTER); smallTextSize(10);
          const label = labels[i], room = segW - 8;
          if (textWidth(label) > room) textSize(textSize() * room / textWidth(label));
          text(label, bx + segW / 2, y + segH / 2);
          if (!on) this._splashScoreBtns.push({ x: bx, y, w: segW, h: segH, action: () => { touchSound('tick'); useRules(s.key); } });
          bx += segW;
        }
      }
      const cur = sets.find(s => s.key === L.rules);
      fill(muted); smallTextSize(10); textAlign(CENTER, CENTER);
      text(cur ? cur.short : '', rcx, ry + segRows * segH + (segRows - 1) * segGap + 8);
      ry += rulesH;
    }
    // The start zoom: a notched track from wide to close, the notch in force lit. A press on the
    // track takes the nearest notch, and holding it drags (let go: kept for the next run).
    if (zoomed) {
      const N = START_ZOOM.NOTCHES.length, tw = rightW - 56, tx0 = rcx - tw / 2, ty = ry + 24;
      const step = tw / (N - 1), at = (mx) => Math.max(0, Math.min(N - 1, Math.round((mx - tx0) / step)));
      if (this._zoomDrag) {
        if (mouseIsPressed) START_ZOOM.choose(at(mouseX));
        else this._zoomDrag = false;
      }
      const cur = START_ZOOM.index(), hv = over(tx0 - 14, ry, tw + 28, zoomH - 4) || this._zoomDrag;
      textAlign(LEFT, CENTER); smallTextSize(10); fill(hv ? [200, 240, 210] : CACHED_COLORS.menuText);
      text('START ZOOM', tx0 - 8, ry + 7);
      textAlign(RIGHT, CENTER); fill(muted);
      text(cur === START_ZOOM.DEFAULT ? 'as built' : `${cur < START_ZOOM.DEFAULT ? 'wider' : 'closer'} · z${cur + 1}`, tx0 + tw + 8, ry + 7);
      stroke(hv ? [120, 170, 135] : [70, 96, 80]); strokeWeight(3);
      line(tx0, ty, tx0 + tw, ty);
      noStroke();
      for (let i = 0; i < N; i++) {
        const nx = tx0 + i * step;
        fill(i === START_ZOOM.DEFAULT ? [150, 190, 160] : [90, 116, 98]);
        rect(nx - 1.5, ty - (i === START_ZOOM.DEFAULT ? 8 : 6), 3, i === START_ZOOM.DEFAULT ? 16 : 12, 1.5);
      }
      fill(62, 128, 82); stroke(200, 240, 210); strokeWeight(2);
      circle(tx0 + cur * step, ty, 16);
      noStroke(); fill(muted); smallTextSize(8);
      textAlign(LEFT, CENTER); text('WIDE', tx0 - 8, ty + 15);
      textAlign(RIGHT, CENTER); text('CLOSE', tx0 + tw + 8, ty + 15);
      this._splashScoreBtns.push({ x: tx0 - 14, y: ry, w: tw + 28, h: zoomH - 4,
        action: () => { const i = at(mouseX); if (i !== START_ZOOM.index()) touchSound('tick'); START_ZOOM.choose(i); this._zoomDrag = true; } });
      ry += zoomH;
    }
    // Random seed on restart: a pill with an on/off switch, as Settings' Performance mode.
    const on = !!CONFIG.randomSeedOnRestart;
    const tgW = rightW - 24, tgX = rcx - tgW / 2, tgY = ry, tgHv = over(tgX, tgY, tgW, toggleH);
    fill(on ? [38, 68, 48] : [30, 44, 36]);
    stroke(tgHv ? [200, 240, 210] : CACHED_COLORS.btnStroke);
    strokeWeight(tgHv ? 2 : 1.5);
    rect(tgX, tgY, tgW, toggleH, toggleH / 2);
    noStroke();
    const swW = 36, swH = 20, swX = tgX + tgW - swW - 7, swY = tgY + (toggleH - swH) / 2;
    // (The label shrinks to fit beside the switch, as the text-size bump can widen it.)
    const tgLabel = "NEW SEED ON RESTART", tgRoom = swX - 8 - (tgX + 12);
    smallTextSize(11);
    if (textWidth(tgLabel) > tgRoom) textSize(textSize() * tgRoom / textWidth(tgLabel));
    fill(on ? [200, 240, 210] : CACHED_COLORS.menuText);
    textAlign(LEFT, CENTER);
    text(tgLabel, tgX + 12, tgY + toggleH / 2);
    fill(on ? [90, 170, 110] : [58, 70, 63]);
    rect(swX, swY, swW, swH, swH / 2);
    fill(235, 245, 238);
    ellipse(on ? swX + swW - swH / 2 : swX + swH / 2, swY + swH / 2, swH - 6, swH - 6);
    this._splashScoreBtns.push({ x: tgX, y: tgY, w: tgW, h: toggleH,
      action: () => { touchSound('tick'); setRandomSeedOnRestart(!CONFIG.randomSeedOnRestart); } });
    ry += toggleH + gapToggle;
    // Play a seed... (beside Back, when the slider is up)
    const rowW = rightW - 24, bkW = zoomed ? 96 : backW;
    const sw = zoomed ? rowW - bkW - 10 : 150, sh = zoomed ? backH : seedH;
    const sx = zoomed ? rcx - rowW / 2 : rcx - sw / 2, sy = ry, shv = over(sx, sy, sw, sh);
    fill(shv ? [46, 80, 58] : [30, 44, 36]);
    stroke(shv ? [200, 240, 210] : CACHED_COLORS.btnStroke); strokeWeight(1.5);
    rect(sx, sy, sw, sh, sh / 2);
    noStroke();
    fill(shv ? [200, 240, 210] : CACHED_COLORS.menuText); textAlign(CENTER, CENTER); smallTextSize(11);
    text("PLAY A SEED…", sx + sw / 2, sy + sh / 2);
    this._splashScoreBtns.push({ x: sx, y: sy, w: sw, h: sh, action: () => this._askForSeed() });
    if (!zoomed) ry += seedH + gapSeed;
    // Back
    const backX = zoomed ? rcx + rowW / 2 - bkW : rcx - backW / 2, backY = ry;
    const backHover = over(backX, backY, bkW, backH);
    fill(backHover ? [60, 60, 70] : [40, 40, 50]);
    stroke(80, 80, 90);
    strokeWeight(1);
    rect(backX, backY, bkW, backH, 8);
    noStroke();
    fill(160, 170, 160);
    textSize(14);
    text("← Back", backX + bkW / 2, backY + backH * 0.5);
    pop();

    this._menuBtnBounds = { x: btnX, y: btnY, w: startW, h: startH };
    this._backBtnBounds = { x: backX, y: backY, w: bkW, h: backH };
  }

  // "Play a seed…": the browser's prompt for a whole number, then straight into the level on it
  // (so the splash never holds a seed back for a later Start).
  // A seed's code carries its start zoom where the level has one (START_ZOOM): "4821-z6".
  _askForSeed() {
    const L = this.currentLevel, zoomed = START_ZOOM.applies(L);
    let ans = null;
    try { ans = window.prompt(zoomed ? "Enter a seed to play (with its zoom, if it has one: 4821-z6)" : "Enter seed to play", ''); }
    catch (e) { ans = null; }
    if (ans == null) return;
    const p = START_ZOOM.parse(ans);
    if (!p) return;
    touchSound('confirm');
    this._replaySeed = Math.floor(Math.abs(p.seed));
    this._replayZoom = zoomed ? p.zoom : null;
    this._startLoading();
  }

  // Render settings on the gamemode-select screen: the terrain-resolution slider, the graphics
  // level (and its look) and the save's buttons. Sets
  // _detailSliderBounds (handled in handleClick's LEVEL_SELECT branch). Returns bottom Y.
  _renderRenderSettings(cx, topY, w) {
    const opts = TERRAIN_DETAIL_OPTIONS;
    const sliderX = cx - w / 2, sliderW = w, sliderY = topY;
    const trackPad = 16, trackY = sliderY + 22;
    const stepW = (sliderW - trackPad * 2) / (opts.length - 1);
    this._detailSliderBounds = { x: sliderX, y: sliderY, w: sliderW, h: trackY + 12 - sliderY, trackPad, stepW };
    let selIdx = opts.findIndex(o => o.pixelScale === 1 && o.detail === 2);
    for (let i = 0; i < opts.length; i++) {
      if (CONFIG.pixelScale === opts[i].pixelScale && CONFIG.terrainDetail === opts[i].detail) selIdx = i;
    }
    // Being dragged: the handle follows the pointer along the track, and the stop it would
    // snap to lights up (it snaps there on release; see _endDetailSliderDrag).
    let dragT = null;
    if (this._detailSliderDrag) {
      if (!mouseIsPressed) this._endDetailSliderDrag(mouseX / spriteSS());   // let go unseen
      else {
        dragT = Math.max(0, Math.min(opts.length - 1, (mouseX / spriteSS() - (sliderX + trackPad)) / stepW));
        selIdx = Math.round(dragT);
      }
    }
    push();
    textAlign(CENTER, CENTER);
    fill(CACHED_COLORS.menuText); noStroke(); smallTextSize(12);
    text("[TERRAIN RESOLUTION]", cx, sliderY + 4);
    stroke(CACHED_COLORS.btnStroke); strokeWeight(3);
    line(sliderX + trackPad, trackY, sliderX + sliderW - trackPad, trackY);
    for (let i = 0; i < opts.length; i++) {
      const tx = sliderX + trackPad + i * stepW;
      stroke(CACHED_COLORS.btnStroke); strokeWeight(2); line(tx, trackY - 5, tx, trackY + 5);
      noStroke(); fill(i === selIdx ? [200, 240, 210] : CACHED_COLORS.menuText); smallTextSize(12);
      text(opts[i].label, tx, trackY + 18);
    }
    const hx = sliderX + trackPad + (dragT != null ? dragT : selIdx) * stepW;
    const hd = dragT != null ? 20 : 16;
    fill(CACHED_COLORS.btnNormal); stroke(200, 240, 210); strokeWeight(2); ellipse(hx, trackY, hd, hd); noStroke();

    // (The 3D view's angle and hill height sliders, VIEW_ANGLE, are no longer here: the pause
    // card's Graphics Settings keeps them.)
    const anglesEnd = trackY + 40;

    // The Classic-2D / Enhanced-3D graphics toggle was removed: GL is the sole path, renders
    // at native 1080p, and the 2D renderer survives only as an automatic fallback when WebGL
    // is unavailable (setRenderGL). `?render=2d` still forces it for debugging.
    this._glToggleBounds = null;

    // Graphics (setGraphics): Low, Medium, High, one tap each; at High a second row picks its look,
    // Seasons or Tuhi (G in play). High is greyed where it can't run (no WebGL2). Sets
    // _graphicsBounds and _styleBounds for _handleRenderSettingsClick.
    const rowW = Math.max(w, 300), rowX = cx - rowW / 2;
    const cur = CONFIG.graphics || 'medium';
    let rowEnd = this._drawSegRow('GRAPHICS', rowX, anglesEnd + 6, rowW,
      GRAPHICS_LEVELS.map(l => ({ id: l.id, name: l.name, sel: l.id === cur, off: l.id === 'high' && !graphicsHighOK() })),
      (b) => { this._graphicsBounds = b; });
    this._styleBounds = null;
    if (this._styleRowShown()) {
      rowEnd = this._drawSegRow('STYLE', rowX, rowEnd + 10, rowW,
        HIGH_STYLES.map(id => ({ id, name: GLStyle.byId(id).name, sel: GLStyle.current.id === id })),
        (b) => { this._styleBounds = b; });
    }
    const tgX = rowX, tgW = rowW, tgY = rowEnd - 40, tgH = 40;

    // The save as one file (mauri_save.js): Export, Import, and Undo import once an import has
    // replaced a save. A line under them says what happened. Sets _saveBtnBounds.
    const sbY = tgY + tgH + 16, sbH = 38, sbGap = 10;
    const saveBtns = [
      { label: "EXPORT SAVE", act: 'export' },
      { label: "IMPORT SAVE", act: 'import' },
      ...(this._saveUndoable ? [{ label: "UNDO IMPORT", act: 'undo' }] : [])
    ];
    const sbW = (tgW - sbGap * (saveBtns.length - 1)) / saveBtns.length;
    this._saveBtnBounds = [];
    textAlign(CENTER, CENTER);
    saveBtns.forEach((b, i) => {
      const bx = tgX + i * (sbW + sbGap);
      const sbHover = mouseX > bx && mouseX < bx + sbW && mouseY > sbY && mouseY < sbY + sbH;
      fill(sbHover ? [46, 80, 58] : [30, 44, 36]);
      stroke(sbHover ? [200, 240, 210] : CACHED_COLORS.btnStroke);
      strokeWeight(sbHover ? 2 : 1.5);
      rect(bx, sbY, sbW, sbH, sbH / 2);
      noStroke();
      fill(sbHover ? [200, 240, 210] : CACHED_COLORS.menuText);
      smallTextSize(saveBtns.length > 2 ? 10 : 12);
      text(b.label, bx + sbW / 2, sbY + sbH / 2);
      this._saveBtnBounds.push({ x: bx, y: sbY, w: sbW, h: sbH, act: b.act });
    });
    const msg = this._saveMsg;
    fill(msg && msg.error ? [240, 170, 150] : CACHED_COLORS.menuHint);
    smallTextSize(11);
    textAlign(CENTER, TOP);
    text(msg ? msg.text : "Heads up; this downloads a .JSON file",
         cx - 240, sbY + sbH + 8, 480, 40);
    pop();
    return sbY + sbH + 48;
  }

  // A pill of choices (Settings' Graphics and Style rows): a label, then one segment each.
  // `items`: [{ id, name, sel, off }]; `keep` receives the segments' bounds. Returns its bottom.
  _drawSegRow(label, x, y, w, items, keep) {
    const h = 40, segX = x + 92, segW = (w - 92 - 6) / items.length, segH = h - 10, segY = y + 5;
    fill(30, 44, 36); stroke(CACHED_COLORS.btnStroke); strokeWeight(1.5);
    rect(x, y, w, h, h / 2);
    noStroke(); fill(CACHED_COLORS.menuText); smallTextSize(12); textAlign(LEFT, CENTER);
    text(label, x + 20, y + h / 2);
    const bounds = [];
    textAlign(CENTER, CENTER);
    items.forEach((it, i) => {
      const sx = segX + i * segW;
      const hov = !it.off && mouseX > sx && mouseX < sx + segW && mouseY > segY && mouseY < segY + segH;
      fill(it.sel ? [90, 170, 110] : hov ? [46, 80, 58] : [38, 54, 45]);
      rect(sx + 2, segY, segW - 4, segH, segH / 2);
      fill(it.off ? [96, 104, 100] : it.sel ? [235, 245, 238] : CACHED_COLORS.menuText); smallTextSize(11);
      text(it.name.toUpperCase(), sx + segW / 2, segY + segH / 2);
      if (!it.off) bounds.push({ x: sx, y: segY, w: segW, h: segH, id: it.id });
    });
    keep(bounds);
    return y + h;
  }

  // Settings' Style row: at High, where the looks can run.
  _styleRowShown() { return CONFIG.graphics === 'high' && graphicsHighOK(); }

  // G in play: High's look, Seasons or Tuhi, turned to the other one.
  _toggleHighStyle() {
    if (!graphicsHighOK()) { this.addNotification('Graphics: High needs WebGL2.', 'info'); return; }
    if (CONFIG.graphics !== 'high') { this.addNotification('Looks need Graphics: High.', 'info'); return; }
    const next = GLStyle.current.id === 'topo' ? 'seasons' : 'topo';
    const st = GLStyle.set(next, true);
    touchSound('tick');
    this.addNotification(`Look: ${st.name}`, 'info');
  }

  // Settings' save buttons (mauri_save.js). An import opens the browser's file picker, so this
  // runs inside the click.
  _saveAction(act) {
    const say = (text, error) => { this._saveMsg = { text, error: !!error }; };
    try {
      if (act === 'export') say(`Saved to your downloads: ${SAVEGAME.exportToFile()}.`);
      else if (act === 'undo') {
        say(`Put your earlier save back: ${SAVEGAME.undo()}.`);
        this._saveUndoable = false;
        this._journeySel = null;
      } else if (act === 'import') {
        SAVEGAME.pickAndImport((err, line) => {
          if (err) { say(err.message || String(err), true); return; }
          say(`Imported: ${line}. Undo import puts your earlier save back.`);
          this._saveUndoable = true;
          this._journeySel = null;
        });
      }
    } catch (e) { say(e.message || String(e), true); }
  }

  // A module's card on the level select: a square, in the challenge cards' style, with its
  // number (∞ for the free play after the modules) over the tool it teaches and its name.
  // Pushes its bounds onto _levelCardBounds, so a click loads it.
  _renderModuleCard(level, x, y, s, opts = {}) {
    const unlocked = PROGRESS.isUnlocked(level.id);
    const completed = opts.completed != null ? opts.completed : PROGRESS.isCompleted(level.id);
    const hover = unlocked && mouseX > x && mouseX < x + s && mouseY > y && mouseY < y + s;
    push();
    textAlign(CENTER, CENTER);
    this._cardFrame(x, y, s, s, unlocked, hover, completed);
    // The module's sprite on a disc (green once completed): the tool it teaches (its
    // menu.focusItem), or an egg for the free play.
    const bx = x + s / 2, by = y + s * 0.33, br = s * 0.46;
    noStroke();
    fill(completed ? [80, 180, 100] : (unlocked ? [55, 90, 65] : [45, 45, 50]));
    ellipse(bx, by, br, br);
    const ui = this.ui || GameUI.prototype;   // (the icon painters keep no state of their own)
    const iconA = unlocked ? 255 : 90;
    const item = level.menu && level.menu.focusItem;
    const def = item && typeof PLACEABLES !== 'undefined' ? PLACEABLES[item.placeable] : null;
    push();
    if (level.freePlay) ui._drawToolIcon('egg', bx, by + s * 0.01, s * 0.34, iconA);
    else if (def) ui.renderPlaceableIcon(def, bx, by, s * 0.36, s * 0.2, iconA);
    else {
      fill(unlocked ? [225, 245, 230] : [90, 90, 95]);
      textFont(FreckleFace); textSize(s * 0.15);
      text(String(level.moduleIndex ?? ''), bx, by + 1);
    }
    pop();
    fill(unlocked ? [200, 240, 210] : [80, 80, 85]);
    push(); textFont(FreckleFace); textSize(s * 0.11);
    text(opts.label || (level.menu && level.menu.moduleLabel) || level.name, bx, y + s * 0.66);
    pop();
    fill(unlocked ? [140, 180, 150] : [60, 60, 65]);
    smallTextSize(13);
    // (A long name is drawn smaller, to stay inside the card.)
    const _nm = level.name, _nw = textWidth(_nm);   // (a locked card says so by its grey)
    if (_nw > s * 0.9) textSize((13 + SMALL_TEXT_BUMP) * s * 0.9 / _nw);
    text(_nm, bx, y + s * 0.82);
    pop();
    this._levelCardBounds.push({ x, y, w: s, h: s, levelId: level.id, unlocked, module: true, chapters: !!level.chapters });
  }

  // A level card's body: a rounded, bevelled panel (lit top-left rim, shaded bottom-right) in
  // the menu's greens; brighter on hover, thicker-edged once completed, grey while locked.
  // `greenWhenDone`: a completed card is filled bright green (the journey's tiles, which show
  // they are won that way rather than with a mark).
  _cardFrame(x, y, w, h, unlocked, hover, completed, greenWhenDone = false) {
    if (greenWhenDone && completed && unlocked) {
      if (hover) { fill(74, 172, 92, 245); stroke(186, 246, 186); }
      else { fill(58, 150, 76, 245); stroke(138, 222, 146); }
    }
    else if (!unlocked) { fill(30, 30, 35, 200); stroke(50, 50, 55); }
    else if (hover) { fill(40, 65, 45, 240); stroke(100, 160, 110); }
    else { fill(30, 50, 35, 240); stroke(70, 110, 80); }
    strokeWeight(completed ? 3 : 2);
    rect(x, y, w, h, 12);
    // The bevel: a lit rim along the top and left, a shadow along the bottom and right.
    noFill();
    strokeWeight(2);
    stroke(255, 255, 255, unlocked ? 26 : 10);
    line(x + 12, y + 4, x + w - 12, y + 4);
    line(x + 4, y + 12, x + 4, y + h - 12);
    stroke(0, 0, 0, 60);
    line(x + 12, y + h - 4, x + w - 12, y + h - 4);
    line(x + w - 4, y + 12, x + w - 4, y + h - 12);
    noStroke();
  }

  // The level select: the title and three boxes that open in place, one at a time (_menuOpen):
  // "Learn About Te Taiao!" (the modules), "Try a challenge!" (the prototype levels) and
  // "Settings" (terrain resolution, performance mode). Each box's contents slide open under it.
  renderLevelSelect() {
    const cw = CONFIG.canvasWidth;
    const ch = CONFIG.canvasHeight;
    const centerX = cw * 0.5;

    MenuStyle.drawBackground(cw, ch);

    textAlign(CENTER, CENTER);
    noStroke();
    textSize(52);
    push(); textFont(FreckleFace);
    fill(0, 0, 0, 150);
    text("Avian Age", centerX + 2, 104);
    fill(CACHED_COLORS.menuTitle);
    text("Avian Age", centerX, 100);
    pop();

    // (devOnly levels, such as the chapters prototype, are listed only in debug mode.)
    const allLevels = LEVEL_REGISTRY.getAll().filter(l => !l.devOnly || CONFIG.debugMode);
    const bySection = {};
    for (const l of allLevels) (bySection[levelSection(l)] || (bySection[levelSection(l)] = [])).push(l);
    this._levelCardBounds = [];
    this._menuHeaderBounds = [];
    // (Settings' controls only take clicks while showing; see _renderRenderSettings.)
    this._detailSliderBounds = this._graphicsBounds = this._styleBounds = this._saveBtnBounds = null;
    VIEW_ANGLE.clear();

    // Each section: a stone slab (its header) standing `depth` px up off the ground at most,
    // over a recessed tray its contents slide open in.
    const fullW = Math.min(1000, cw - 120), headH = 72, gap = 18;
    const depth = 9, trayInset = 14;
    // The boxes stand in a column on the left and the right holds a square panel
    // (journeySplit): the map of the upper South Island while the journey is open, else the
    // unlocks box (_renderUnlocksBox). On a canvas too narrow for that (portrait) the boxes are
    // centred and the map goes under the journey's modules instead, inside its tray.
    const jGap = 28, jLeftW = Math.min(660, fullW);
    const jMapW = Math.min(640, cw - 120 - jLeftW - jGap);
    const journeySplit = typeof CAMPAIGN !== 'undefined' && jMapW >= 440;
    const jAnim = this._menuAnim && this._menuAnim.journey;
    const jk = journeySplit && jAnim ? Math.max(0, Math.min(1, jAnim.open.x)) : 0;
    const jX0 = centerX - (jLeftW + jGap + jMapW) / 2;
    const boxW = journeySplit ? jLeftW : fullW;
    const boxX = Math.round(journeySplit ? jX0 : centerX - fullW / 2);
    const boxMid = boxX + boxW / 2;
    const slabBake = boxW;
    const mx = mouseX / spriteSS(), my = mouseY / spriteSS();
    // The column scrolls (wheel, or a finger drag; see mouseWheel/touchMoved) when its open
    // boxes run past the bottom of the screen. _menuScrollTarget is where it is headed;
    // _menuScroll eases after it. Both are clamped to last frame's overflow.
    const colTop = 180, clipTop = 140, clipBot = ch - 62;
    const maxScroll = this._menuMaxScroll || 0;
    this._menuScrollTarget = Math.max(0, Math.min(maxScroll, this._menuScrollTarget || 0));
    this._menuScroll = (this._menuScroll || 0) + (this._menuScrollTarget - (this._menuScroll || 0)) * 0.3;
    if (Math.abs(this._menuScroll - this._menuScrollTarget) < 0.5) this._menuScroll = this._menuScrollTarget;
    const scroll = this._menuScroll;
    // (Clicks in the column above or below its visible window are ignored; see handleClick.)
    this._menuColClip = { x: boxX - 12, w: boxW + 24, y: clipTop, h: clipBot - clipTop };
    // The sections, from MENU_SECTIONS, each as tall as its rows of cards.
    const sections = [];
    const innerW = boxW - 40;
    const cardS = 200, cardGap = 32, perRow = Math.max(1, Math.floor((innerW + cardGap) / (cardS + cardGap)));
    this._journeyBtnBounds = [];
    this._journeyHover = null;
    for (const sec of MENU_SECTIONS) {
      if (sec.hidden) continue;
      if (sec.style === 'journey') {   // the sequence of tiles and their map (mauri_campaign.js)
        if (typeof CAMPAIGN === 'undefined') continue;
        const modW = Math.min(612, boxW - 48), modH = this._journeyModulesH();
        if (journeySplit) {
          sections.push({ key: sec.key, label: sec.label, bodyH: modH + 24,
            draw: (top) => this._renderJourneyModules(boxMid - modW / 2, top + 14, modW, mx, my) });
        } else {
          const pw = Math.min(640, fullW - 60);
          sections.push({ key: sec.key, label: sec.label, bodyH: modH + 24 + this._journeyPanelH(pw) + 30,
            draw: (top) => {
              this._renderJourneyModules(centerX - modW / 2, top + 14, modW, mx, my);
              this._renderJourneyPanel(centerX - pw / 2, top + 14 + modH + 24, pw, 1, true, mx, my);
            } });
        }
        continue;
      }
      if (sec.style === 'versions') {
        const level = LEVEL_REGISTRY.get(sec.level);
        if (!level || !level.ruleSets) continue;
        const n = level.ruleSets.list().length;
        sections.push({ key: sec.key, label: sec.label, bodyH: 36 + n * VERSION_ROW.h + (n - 1) * VERSION_ROW.gap,
          draw: (top) => this._renderVersionRows(level, boxMid - innerW / 2, top + 20, innerW) });
        continue;
      }
      const list = bySection[sec.key];
      if (!list || !list.length) continue;
      if (sec.style === 'cards') {
        const rows = this._challengeLayout(list.length, innerW).rows;
        sections.push({ key: sec.key, label: sec.label, bodyH: 50 + rows * 200 + (rows - 1) * 32,
          draw: (top) => this._renderChallengeCards(list, boxMid, top + 25, innerW) });
      } else {
        const entries = this._moduleEntries(list), withSketches = sec.style === 'sketches';
        const rows = Math.ceil(entries.length / perRow), rowH = cardS + cardGap + (withSketches ? 44 : 0);
        sections.push({ key: sec.key, label: sec.label, bodyH: rows * rowH + 18,
          draw: (top) => this._renderModuleCards(entries, boxMid, top + 25, innerW, withSketches) });
      }
    }
    sections.push({ key: 'settings', label: "Settings", bodyH: 242 + (this._styleRowShown() ? 50 : 0),
      draw: (top) => this._renderRenderSettings(boxMid, top + 28, 300) });
    // Per-section springs: `open` (0 shut … 1 open, with a little overshoot as the tray lands)
    // and `lift` (the slab's height off the ground: up under the pointer, flat while pressed,
    // sitting low while its section is open).
    const anim = this._menuAnim || (this._menuAnim = {});
    const spring = (st, want, pull, damp) => {
      st.v = (st.v + (want - st.x) * pull) * damp;
      st.x += st.v;
      if (Math.abs(want - st.x) < 0.002 && Math.abs(st.v) < 0.002) { st.x = want; st.v = 0; }
      return st.x;
    };
    let y = colTop - scroll;
    push();
    drawingContext.save();
    drawingContext.beginPath();
    drawingContext.rect(this._menuColClip.x, clipTop, this._menuColClip.w, clipBot - clipTop);
    drawingContext.clip();
    for (const s of sections) {
      const a = anim[s.key] || (anim[s.key] = { open: { x: 0, v: 0 }, lift: { x: depth * 0.6, v: 0 } });
      const isOpen = this._menuOpen === s.key;
      const k = Math.max(0, spring(a.open, isOpen ? 1 : 0, 0.16, 0.62));
      const bodyH = s.bodyH * k;
      const hover = mx > boxX && mx < boxX + boxW && my > y && my < y + headH + depth;
      const pressed = hover && mouseIsPressed;
      const wantLift = pressed ? 1 : (hover ? depth : (isOpen ? depth * 0.35 : depth * 0.6));
      const lift = Math.max(0, Math.min(depth + 2, spring(a.lift, wantLift, 0.3, 0.55)));

      // The tray, under the slab's lower half, reaching down as the section opens.
      const trayTop = y + headH * 0.5, trayH = headH * 0.5 + depth + bodyH + (k > 0.01 ? 12 : 0);
      if (k > 0.01) MenuStyle.drawTray(boxX + trayInset, trayTop, boxW - trayInset * 2, trayH, 14);

      // The slab and its label, painted on the stone (a dark under-stroke so it sits in it).
      const faceY = MenuStyle.drawSlab(s.key, boxX, y, boxW, headH, lift, depth, boxW === slabBake ? undefined : slabBake);
      push();
      textAlign(CENTER, CENTER);
      textFont(FreckleFace); textSize(30);
      fill(20, 26, 20, 170);
      text(s.label, boxMid + 1, faceY + headH / 2 + 2);
      fill(hover || isOpen ? [250, 244, 222] : [232, 226, 204]);
      text(s.label, boxMid, faceY + headH / 2);
      // An open/closed chevron at the right, cut into the stone.
      translate(boxX + boxW - 44, faceY + headH / 2);
      rotate(Math.min(1, k) * Math.PI);
      noFill(); strokeWeight(4);
      stroke(240, 236, 216, 70); line(-9, -3, 0, 6); line(0, 6, 9, -3);
      stroke(26, 32, 26, 220); strokeWeight(3); line(-9, -4, 0, 5); line(0, 5, 9, -4);
      pop();
      this._menuHeaderBounds.push({ x: boxX, y, w: boxW, h: headH + depth, key: s.key });

      // The contents, revealed as the tray opens (clipped to it; clickable once fully open).
      const bodyTop = y + headH + depth;
      if (k > 0.01) {
        push();
        drawingContext.save();
        drawingContext.beginPath();
        drawingContext.rect(boxX + trayInset, bodyTop, boxW - trayInset * 2, bodyH + 12);
        drawingContext.clip();
        const cards = this._levelCardBounds.length;
        s.draw(bodyTop);
        drawingContext.restore();
        pop();
        if (k < 0.98) {   // still sliding: nothing in it takes a click yet
          this._levelCardBounds.length = cards;
          if (s.key === 'journey') this._journeyBtnBounds = [];
          if (s.key === 'settings') { this._detailSliderBounds = this._graphicsBounds = this._styleBounds = this._saveBtnBounds = null; VIEW_ANGLE.clear(); }
        }
      }
      y += headH + depth + bodyH + gap;
    }
    drawingContext.restore();
    pop();
    // How far the column overflows its window, for next frame's clamp; and a thin bar at its
    // right edge while it does.
    const contentBottom = y + scroll - gap + 12;
    this._menuMaxScroll = Math.max(0, contentBottom - clipBot);
    if (this._menuMaxScroll > 0) {
      const trackH = clipBot - colTop, viewH = clipBot - colTop;
      const barH = Math.max(40, trackH * viewH / (viewH + this._menuMaxScroll));
      const barY = colTop + (trackH - barH) * (scroll / this._menuMaxScroll);
      push(); noStroke();
      fill(255, 255, 255, 22); rect(boxX + boxW + 6, colTop, 5, trackH, 3);
      fill(232, 226, 204, 120); rect(boxX + boxW + 6, barY, 5, barH, 3);
      pop();
    }

    // The right-hand panel, in its fixed place beside the boxes: the journey's map fades in as
    // the journey opens (taking clicks once fully there), and the unlocks box fades out.
    if (journeySplit && jk < 0.99) this._renderUnlocksBox(jX0 + jLeftW + jGap, 190, jMapW, 1 - jk);
    if (journeySplit && jk > 0.01) {
      const live = jk >= 0.98;
      const nb = this._journeyBtnBounds.length, nc = this._levelCardBounds.length;
      this._renderJourneyPanel(jX0 + jLeftW + jGap, 190, jMapW, jk, live, mx, my);
      if (!live) { this._journeyBtnBounds.length = nb; this._levelCardBounds.length = nc; }
    }

    fill(CACHED_COLORS.menuFooter);
    smallTextSize(11);
    textAlign(CENTER, CENTER);
    text(`Version: ${CONFIG.version}`, centerX, ch - 40);
  }

  // ---- The unlocks box (DEBUG PLACEHOLDER) -------------------------------------------------
  // The square beside the boxes while the journey's map is shut: a grid of every tool the
  // completed levels used (their chapters' `tools` and menu.focusItem). A stand-in for the
  // encyclopedia that will live here later; it takes no clicks.
  _unlockedItems() {
    const seen = new Set(), out = [];
    const add = (id) => { if (id && !seen.has(id)) { seen.add(id); out.push(id); } };
    for (const l of LEVEL_REGISTRY.getAll()) {
      if (!PROGRESS.isCompleted(l.id)) continue;
      if (l.menu && l.menu.focusItem) add(l.menu.focusItem.placeable);
      for (const t of [].concat(l.tools || [])) add(t);
      for (const ch of (Array.isArray(l.chapters) ? l.chapters : [])) for (const t of (ch.tools || [])) add(t);
    }
    return out;
  }

  _renderUnlocksBox(x, y, s, alpha) {
    const a = Math.max(0, Math.min(1, alpha));
    const items = this._unlockedItems();
    push();
    drawingContext.globalAlpha = a;
    MenuStyle.drawTray(x, y, s, s, 14);
    noStroke();
    textAlign(LEFT, CENTER);
    push(); textFont(FreckleFace); textSize(26);
    fill(232, 226, 204);
    text("Unlocked", x + 24, y + 34);
    pop();
    fill(200, 120, 90);
    smallTextSize(11);
    textAlign(RIGHT, CENTER);
    text("DEBUG", x + s - 24, y + 34);
    const pad = 24, top = y + 66, cell = 104, gap = 12;
    const cols = Math.max(1, Math.floor((s - pad * 2 + gap) / (cell + gap)));
    const gx = x + (s - (cols * cell + (cols - 1) * gap)) / 2;
    if (!items.length) {
      fill(CACHED_COLORS.menuHint);
      smallTextSize(14);
      textAlign(CENTER, CENTER);
      text("Complete a level to unlock its items.", x + s / 2, y + s / 2);
    }
    const ui = this.ui || GameUI.prototype;
    items.forEach((id, i) => {
      const cx = gx + (i % cols) * (cell + gap), cy = top + Math.floor(i / cols) * (cell + gap);
      if (cy + cell > y + s - pad) return;   // (a full box just stops; the encyclopedia will page)
      this._cardFrame(cx, cy, cell, cell, true, false, false);
      const def = typeof PLACEABLES !== 'undefined' ? PLACEABLES[id] : null;
      push();
      if (def) ui.renderPlaceableIcon(def, cx + cell / 2, cy + cell * 0.42, cell * 0.42, cell * 0.26, 255 * a);
      pop();
      fill(200, 240, 210);
      smallTextSize(12);
      textAlign(CENTER, CENTER);
      // (A long name is drawn smaller, to stay inside its cell.)
      const nm = def && def.name ? def.name : id, nw = textWidth(nm);
      if (nw > cell - 12) textSize((12 + SMALL_TEXT_BUMP) * (cell - 12) / nw);
      text(nm, cx + cell / 2, cy + cell * 0.82);
    });
    pop();
  }

  // ---- The journey on the level select ----------------------------------------------------
  // Two parts. _renderJourneyModules: the tiles as a sequence in four groups (1 2 2f, 3 4 4f,
  // 5 6 6f, 7 7f; CAMPAIGN.GROUPS), 2×2, with lines showing that 2f opens both 3 and 5 and
  // that 7 needs both 4f and 6f. _renderJourneyPanel: the upper South Island with a marker on
  // the tile's place in it, and under it the tile's name, the family as the record stands,
  // and the Start button at the bottom right. A click on a tile chooses it (the marker glides
  // there; pointing at one previews it); Start plays the chosen tile.
  // PLACEHOLDER ART: plain cells, and a small map graphic drawn large.

  _journeyModulesH() { return 2 * 110 + 30 + 16; }
  _journeyPanelH(w) { return Math.round(w * CAMPAIGN.MAP.h / CAMPAIGN.MAP.w) + 196; }

  // The tile the panel is about: the one chosen by a click, else the journey's next tile.
  _journeyTile() {
    if (!this._journeySel || !CAMPAIGN.TILES[this._journeySel]) return CAMPAIGN.nextTile();
    return this._journeySel;
  }

  _renderJourneyModules(x0, y0, w, mx, my) {
    const C = CAMPAIGN, card = 72, pad = 10, colGap = 20, rowGap = 30, rowH = 110, labelH = 28;
    const colW = (w - colGap) / 2, pitch = (colW - 2 * pad - card) / 2;
    const sel = this._journeyTile();
    const pos = {};
    push();
    // The groups: a tinted frame each. (No names on them and no arrows between the tiles.)
    C.GROUPS.forEach((g, gi) => {
      const gx = x0 + (gi % 2) * (colW + colGap), gy = y0 + Math.floor(gi / 2) * (rowH + rowGap);
      const col = C.pathColor(g.path);
      fill(col[0], col[1], col[2], 16); stroke(col[0], col[1], col[2], 70); strokeWeight(1.5);
      rect(gx, gy, colW, rowH, 10);
      noStroke();
      // (A `wide` tile, 7, is a long button across its group's row: CAMPAIGN.TILES.)
      g.tiles.forEach((id, i) => { if (id) pos[id] = { x: gx + pad + i * pitch, y: gy + labelH, path: g.path, w: C.tile(id).wide ? colW - 2 * pad : card }; });
    });
    // The tiles.
    textAlign(CENTER, CENTER);
    for (const id in pos) {
      const p = pos[id], t = C.tile(id), def = t.level ? LEVEL_REGISTRY.get(t.level) : null;
      const open = !!def && C.isOpen(id), done = C.isWon(id), chosen = id === sel;
      const closed = C.isClosed(id);   // past this release's end (CAMPAIGN.LAST_PLAYABLE): red
      const tw = p.w;
      const hover = mx > p.x && mx < p.x + tw && my > p.y && my < p.y + card;
      if (hover) this._journeyHover = id;
      this._cardFrame(p.x, p.y, tw, card, open, hover || chosen, done, true);
      if (closed) {
        fill(118, 30, 34, hover || chosen ? 215 : 190); stroke(196, 74, 74, 220); strokeWeight(2);
        rect(p.x, p.y, tw, card, 12);
        noStroke();
      }
      if (chosen) {
        noFill(); stroke(250, 244, 222, 230); strokeWeight(2.5);
        rect(p.x - 4, p.y - 4, tw + 8, card + 8, 15);
        noStroke();
      }
      fill(closed ? [236, 170, 166] : open ? [226, 246, 228] : [104, 106, 112]);
      // (A wide tile shows its title, as big as fits, where a tile shows its label.)
      push(); textFont(FreckleFace);
      if (t.wide) { textSize(28); if (textWidth(t.title) > tw - 24) textSize(28 * (tw - 24) / textWidth(t.title)); text(t.title, p.x + tw / 2, p.y + card / 2); }
      else { textSize(28); text(t.label, p.x + card / 2, p.y + 29); }
      pop();
      smallTextSize(9);
      if (closed) { fill(236, 170, 166); text('coming soon', p.x + tw / 2, p.y + 56); }
      else if (!def) { fill(96, 98, 104); text('to come', p.x + tw / 2, p.y + 56); }
      this._journeyBtnBounds.push({ x: p.x, y: p.y, w: tw, h: card, action: () => { this._journeySel = id; } });
    }
    pop();
  }

  // The journey's map, rasterised once at the size it is drawn on the screen (its layout size
  // times the canvas's scale), and again only when that size changes. Null until it loads.
  _journeyMapRaster(w, h) {
    const svg = journeyMapSvg;
    if (!svg || !svg.complete || !svg.naturalWidth) return null;
    const s = Math.abs(drawingContext.getTransform().a) || 1;
    const pw = Math.max(1, Math.round(w * s)), ph = Math.max(1, Math.round(h * s));
    const c = this._journeyMapCanvas;
    if (c && c.width === pw && c.height === ph) return c;
    const out = c || (this._journeyMapCanvas = document.createElement('canvas'));
    out.width = pw; out.height = ph;
    out.getContext('2d').drawImage(svg, 0, 0, pw, ph);
    return out;
  }

  _renderJourneyPanel(x, y, w, alpha, live, mx, my) {
    const C = CAMPAIGN, M = C.MAP, mh = Math.round(w * M.h / M.w), H = this._journeyPanelH(w);
    const ctx = drawingContext;
    const sel = this._journeyTile(), shown = this._journeyHover || sel;
    push();
    ctx.save();
    ctx.globalAlpha *= alpha;
    MenuStyle.drawTray(x - 12, y - 12, w + 24, H + 24, 18);

    // The map, with every tile's place marked faintly on it.
    ctx.save();
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, mh, 10); else ctx.rect(x, y, w, mh);
    ctx.clip();
    const mapRaster = this._journeyMapRaster(w, mh);
    if (mapRaster) ctx.drawImage(mapRaster, x, y, w, mh);
    else { noStroke(); fill(40, 60, 50); rect(x, y, w, mh); }
    const cs = M.pitch / M.w * w;
    rectMode(CENTER);
    for (const cell of C.CELLS) {
      const cx = x + (M.x0 + cell.col * M.pitch) / M.w * w, cy = y + (M.y0 + cell.row * M.pitch) / M.h * mh;
      const done = cell.tiles.some(id => C.isWon(id));
      stroke(20, 26, 20, 150); strokeWeight(1.5);
      fill(done ? [120, 220, 140, 90] : [255, 255, 255, 34]);
      rect(cx, cy, cs - 3, cs - 3, 4);
    }
    // The marker: it glides to the chosen tile's place (a click moves it, not a hover), and a
    // rounded square the same shape as it (its corners grow with it) spreads from it.
    const want = C.place(sel), mk = this._journeyMarker || (this._journeyMarker = Object.assign({}, want));
    for (const k of ['u', 'v', 's']) mk[k] += (want[k] - mk[k]) * 0.2;
    const px = x + mk.u * w, py = y + mk.v * mh, ps = mk.s * w + 4;
    const beat = (millis() % 1600) / 1600, grow = 1.3 + beat * 2.2;
    noFill();
    stroke(255, 246, 200, 190 * (1 - beat)); strokeWeight(3);
    rect(px, py, ps * grow, ps * grow, 6 * grow);
    stroke(18, 24, 18, 230); strokeWeight(6); rect(px, py, ps, ps, 6);
    stroke(255, 246, 200); strokeWeight(3); rect(px, py, ps, ps, 6);
    // Its label, on a pill above it.
    const selT = C.tile(sel), tl = selT.wide ? selT.title : selT.label;
    push(); textFont(FreckleFace); textSize(17); const tlW = Math.max(40, textWidth(tl) + 22); pop();
    noStroke(); fill(18, 26, 20, 225);
    rect(px, py - ps / 2 - 20, tlW, 26, 13);
    triangle(px - 6, py - ps / 2 - 8, px + 6, py - ps / 2 - 8, px, py - ps / 2 - 1);
    fill(255, 246, 200); textAlign(CENTER, CENTER);
    push(); textFont(FreckleFace); textSize(17); text(tl, px, py - ps / 2 - 20); pop();
    rectMode(CORNER);
    ctx.restore();
    noFill(); stroke(0, 0, 0, 150); strokeWeight(2); rect(x, y, w, mh, 10); noStroke();

    // Under the map: the shown tile, and the family as the record stands.
    const t = C.tile(shown), def = t.level ? LEVEL_REGISTRY.get(t.level) : null;
    const open = !!def && C.isOpen(shown);
    const iy = y + mh + 14;
    textAlign(LEFT, TOP);
    fill(240, 234, 210);
    push(); textFont(FreckleFace); textSize(25); text(t.wide ? t.title : `${t.label} · ${t.title}`, x + 4, iy); pop();
    let words = C.BLURBS[shown] || '';
    if (C.isClosed(shown)) words += ' Coming in a later update.';
    else if (!def) words += ' Still to come.';
    else if (!open) words += ` Locked: win ${t.needs.filter(n => !C.isWon(n)).map(n => C.tile(n).label).join(' and ')} first.`;
    // Debug only (D): the best run's score and seed, and the record's read-out (who walks, who
    // was lost where, the learner's unaided answers). The record keeps all of it either way
    // (CAMPAIGN.record, SAVEGAME scores; Settings' Export Save writes it out).
    const dbg = !!CONFIG.debugMode;
    const tBest = dbg && def ? SAVEGAME.best(def.id) : null;
    if (tBest) words += ` Best ${tBest.score} pts, seed ${tBest.seed}.`;
    fill(196, 212, 196); smallTextSize(12);
    text(words, x + 4, iy + 36, w - 8, 40);
    if (dbg) {
      fill(140, 164, 146); smallTextSize(9);
      text(C.familyLines().join('  '), x + 4, iy + 80, w - 8, 34);
    }

    // The bottom row: two small buttons at the left, Start at the bottom right.
    const over = (bx, by, bw, bh) => mx > bx && mx < bx + bw && my > by && my < by + bh;
    const small = (label, bx, bw, action) => {
      const bh = 32, by = y + H - bh - 4, hover = live && over(bx, by, bw, bh);
      this._cardFrame(bx, by, bw, bh, true, hover, false);
      fill(200, 232, 206); textAlign(CENTER, CENTER);
      push(); textFont(FreckleFace); textSize(14); text(label, bx + bw / 2, by + bh / 2 + 1); pop();
      this._journeyBtnBounds.push({ x: bx, y: by, w: bw, h: bh, action });
    };
    const st = C.tile(sel), sdef = st.level ? LEVEL_REGISTRY.get(st.level) : null;
    const sOpen = !!sdef && C.isOpen(sel);
    // The chosen tile's best run, to play again on its seed (mauri_save.js). "Open every tile"
    // is debug only (D).
    // (A tile with a rule set: the best run under it, not under a version chosen on the Endless tab.)
    const sBest = !sOpen ? null : st.rules ? SAVEGAME.scores(sdef.id).find(e => e.rules === st.rules) || null : SAVEGAME.best(sdef.id);
    const sw = Math.min(170, (w - 200) / 2 - 6);
    let sx = x + 4;
    if (dbg) { small(C.record.openAll ? "Every tile is open" : "Open every tile", sx, sw, () => C.toggleOpenAll()); sx += sw + 10; }
    if (sBest) small("Best seed", sx, sw, () => {
      C.useTileRules(sel);
      if (sBest.rules && sdef.ruleSets && typeof ENDLESS_SIM_RULES !== 'undefined' && ENDLESS_SIM_RULES[sBest.rules]) sdef.ruleSets.use(sBest.rules);   // (its best run's own rules)
      this.loadLevel(sdef.id);
      this._journeySel = null;
      this._replaySeed = sBest.seed;
      this._replayZoom = sBest.zoom != null ? sBest.zoom : START_ZOOM.DEFAULT;
      this._startLoading();
    });
    const bw = 180, bh = 54, bx = x + w - bw - 4, by = y + H - bh - 4;
    const hover = live && sOpen && over(bx, by, bw, bh), sClosed = C.isClosed(sel);
    stroke(sOpen ? (hover ? [220, 250, 226] : [130, 200, 146]) : sClosed ? [150, 64, 64] : [60, 62, 66]); strokeWeight(2.5);
    fill(sOpen ? (hover ? [76, 150, 96] : [56, 122, 76]) : sClosed ? [86, 28, 32] : [38, 40, 44]);
    rect(bx, by, bw, bh, 14);
    stroke(255, 255, 255, sOpen ? 50 : 14); strokeWeight(2); line(bx + 14, by + 5, bx + bw - 14, by + 5);
    noStroke(); fill(sOpen ? [250, 246, 226] : sClosed ? [226, 160, 156] : [110, 112, 118]); textAlign(CENTER, CENTER);
    push(); textFont(FreckleFace); textSize(23);
    const stName = st.wide ? '' : ` ${st.label}`;
    text(sClosed ? "Coming soon" : !sdef ? "To come" : !sOpen ? `${st.wide ? 'It' : st.label} is locked` : C.isWon(sel) ? `Replay${stName}` : `Start${stName}`, bx + bw / 2, by + bh / 2 + 1);
    pop();
    // (A tile with a rule set, 7's Endless Simulation, puts it in force and goes to the level's splash.)
    if (sdef) this._levelCardBounds.push({ x: bx, y: by, w: bw, h: bh, levelId: sdef.id, unlocked: sOpen, module: !st.rules, chapters: !st.rules,
                                           before: st.rules ? () => C.useTileRules(sel) : null });
    ctx.restore();
    pop();
  }

  // The levels of a modules section as card entries: a level on its own, or a family of
  // sketches ({ family, sketches, face }: the face is the family's default sketch, else its
  // first), in the order they were registered.
  _moduleEntries(list) {
    const out = [], seen = {};
    for (const l of list) {
      const fam = l.sketch && l.sketch.of;
      if (!fam) { out.push({ level: l }); continue; }
      if (!seen[fam]) {
        const info = LEVEL_REGISTRY.getFamily ? LEVEL_REGISTRY.getFamily(fam) : null;
        seen[fam] = { family: fam, info, sketches: [], face: null };
        out.push(seen[fam]);
      }
      seen[fam].sketches.push(l);
      const info = seen[fam].info;
      if (!seen[fam].face || (info && info.defaultSketch === l.id)) seen[fam].face = l;
    }
    return out;
  }

  // The modules, as square cards in a centred row (wrapping if the screen is narrow). An entry
  // that is a family of sketches shows its face and, with withSketches, a button per sketch.
  _renderModuleCards(entries, centerX, top, maxW, withSketches = false) {
    const s = 200, gap = 32, rowH = s + gap + (withSketches ? 44 : 0);
    const perRow = Math.max(1, Math.min(entries.length, Math.floor((maxW + gap) / (s + gap))));
    entries.forEach((entry, i) => {
      const row = Math.floor(i / perRow), col = i % perRow;
      const n = Math.min(perRow, entries.length - row * perRow);
      const x = centerX - (n * s + (n - 1) * gap) / 2 + col * (s + gap);
      const y = top + row * rowH;
      const face = entry.level || entry.face;
      const completed = entry.sketches ? entry.sketches.some(l => PROGRESS.isCompleted(l.id)) : undefined;
      this._renderModuleCard(face, x, y, s, { completed, label: entry.info && entry.info.label });
      if (withSketches && entry.sketches && entry.sketches.length) this._renderSketchButtons(entry.sketches, x, y + s + 8, s);
    });
  }

  // The sketches of one module as small buttons under its card, labelled by sketch.label: the
  // same lesson at different settings (guided, open...). A click starts that sketch.
  _renderSketchButtons(sketches, x, y, w) {
    const n = sketches.length, gap = 6, bw = Math.min(96, (w - gap * (n - 1)) / n), bh = 32;
    const x0 = x + (w - (n * bw + (n - 1) * gap)) / 2;
    push();
    textAlign(CENTER, CENTER);
    sketches.forEach((l, i) => {
      const bx = x0 + i * (bw + gap);
      const unlocked = PROGRESS.isUnlocked(l.id), completed = PROGRESS.isCompleted(l.id);
      const hover = unlocked && mouseX > bx && mouseX < bx + bw && mouseY > y && mouseY < y + bh;
      this._cardFrame(bx, y, bw, bh, unlocked, hover, completed);
      fill(unlocked ? [210, 240, 215] : [90, 90, 95]);
      textFont(FreckleFace); textSize(15);
      text((l.sketch && l.sketch.label) || l.name, bx + bw / 2, y + bh / 2 + 1);
      this._levelCardBounds.push({ x: bx, y, w: bw, h: bh, levelId: l.id, unlocked, module: true, chapters: !!l.chapters });
    });
    pop();
  }

  // How the prototype levels' cards sit in `availableW`: as many to a row as fit at their
  // narrowest (200), each row's cards as wide as fits up to 320.
  _challengeLayout(n, availableW) {
    const maxCardW = 320, minCardW = 200, gap = 32;
    const perRow = Math.max(1, Math.min(n, Math.floor((availableW + gap) / (minCardW + gap))));
    const cardW = Math.min(maxCardW, Math.max(minCardW, (availableW - (perRow - 1) * gap) / perRow));
    return { perRow, cardW, gap, rows: Math.max(1, Math.ceil(n / perRow)) };
  }

  // The versions of a level (its rule sets, L.ruleSets), a row each, the newest on top: its name, what
  // it is, and its best run. A click puts it in force and opens the level's splash, which shows the
  // versions too while the level was opened from here (ruleSets.picker).
  _renderVersionRows(level, x, top, w) {
    const RS = level.ruleSets, sets = RS.list(), H = VERSION_ROW.h, kept = RS.kept();
    const mx = mouseX / spriteSS(), my = mouseY / spriteSS();
    push();
    sets.slice().reverse().forEach((s, i) => {
      const y = top + i * (H + VERSION_ROW.gap), cy = y + H / 2, no = sets.length - i;
      const hover = mx > x && mx < x + w && my > y && my < y + H;
      this._cardFrame(x, y, w, H, true, hover, false);
      const best = SAVEGAME.scores(level.id).find(e => e.rules === s.key);
      textAlign(CENTER, CENTER);
      push(); textFont(FreckleFace);
      fill(120, 160, 130); textSize(22); text(`${no}`, x + 30, cy);
      textAlign(LEFT, CENTER);
      fill(hover ? [232, 250, 236] : [200, 240, 210]); textSize(22);
      text(s.name, x + 58, cy - 11);
      pop();
      textAlign(LEFT, CENTER);
      fill(130, 168, 140); smallTextSize(11);
      text(s.short, x + 58, cy + 15);
      textAlign(RIGHT, CENTER);
      if (best) {
        fill(214, 226, 200); smallTextSize(11);
        text(`${best.score} pts${best.years ? ` · ${best.years} yr` : ''}`, x + w - 20, cy - 9);
      }
      const note = s.key === kept ? 'last chosen' : no === sets.length ? 'newest' : '';
      if (note) { fill(150, 176, 150); smallTextSize(9); text(note, x + w - 20, best ? cy + 13 : cy); }
      this._levelCardBounds.push({ x, y, w, h: H, levelId: level.id, unlocked: true,
                                   before: () => { RS.picker = true; RS.choose(s.key); } });
    });
    pop();
  }

  // The prototype levels' cards, in centred rows sized to fit.
  _renderChallengeCards(levels, centerX, cardY0, availableW) {
    const cardH = 200;
    const { perRow, cardW, gap: cardSpacing } = this._challengeLayout(levels.length, availableW);
    push();
    textAlign(CENTER, CENTER);
    for (let i = 0; i < levels.length; i++) {
      const level = levels[i];
      const row = Math.floor(i / perRow), col = i % perRow;
      const n = Math.min(perRow, levels.length - row * perRow);
      const x = centerX - (n * cardW + (n - 1) * cardSpacing) / 2 + col * (cardW + cardSpacing);
      const cardY = cardY0 + row * (cardH + cardSpacing);
      const unlocked = PROGRESS.isUnlocked(level.id);
      const completed = PROGRESS.isCompleted(level.id);
      const hover = unlocked && mouseX > x && mouseX < x + cardW
                             && mouseY > cardY && mouseY < cardY + cardH;

      this._cardFrame(x, cardY, cardW, cardH, unlocked, hover, completed);

      // Completion badge
      if (completed) {
        fill(80, 180, 100);
        noStroke();
        ellipse(x + cardW - 20, cardY + 20, 24, 24);
        fill(255);
        textSize(14);
        text("✓", x + cardW - 20, cardY + 20);
      }

      // Level name
      fill(unlocked ? [200, 240, 210] : [80, 80, 85]);
      textSize(22);
      push(); textFont(FreckleFace);
      text(level.name, x + cardW / 2, cardY + 40);
      pop();

      // Region
      fill(unlocked ? [140, 180, 150] : [60, 60, 65]);
      textSize(14);
      text(level.menu?.areaLabel || '', x + cardW / 2, cardY + 70);

      // Description preview
      fill(unlocked ? [120, 160, 130] : [50, 50, 55]);
      smallTextSize(12);
      const desc = (level.menu?.flavorText || []).slice(0, 2);
      for (let j = 0; j < desc.length; j++) {
        text(desc[j], x + cardW / 2, cardY + 100 + j * 18);
      }

      // Best score, and the seed it was played on (mauri_save.js)
      const best = SAVEGAME.best(level.id);
      if (best || PROGRESS.bestScores[level.id]) {
        fill(180, 200, 180);
        smallTextSize(12);
        text(`Best: ${best ? best.score : PROGRESS.bestScores[level.id]} pts${best && best.years ? ` · ${best.years} yr` : ''}`,
             x + cardW / 2, cardY + cardH - (best ? 36 : 20));
        if (best) {
          fill(150, 170, 150);
          smallTextSize(10);
          text(`seed ${START_ZOOM.code(best.seed, best.zoom)}`, x + cardW / 2, cardY + cardH - 18);
        }
      }

      this._levelCardBounds.push({
        x, y: cardY, w: cardW, h: cardH,
        levelId: level.id, unlocked
      });
    }
    pop();
  }

  renderLoading() {
    const cw = CONFIG.canvasWidth;
    const ch = CONFIG.canvasHeight;
    const centerX = cw * 0.5;
    const centerY = ch * 0.5;

    fill(CACHED_COLORS.menuBg);
    noStroke();
    rect(0, 0, cw, ch);

    textAlign(CENTER, CENTER);

    const barW = Math.min(420, cw * 0.6);
    const barH = 12;
    const barX = centerX - barW / 2;
    const barY = centerY + 14;
    const r = barH / 2;

    // The vine: a branch as wide as the bar, growing along just above it, on a loop. The title
    // and subtitle stand above it.
    const vf = loadingVineFrames[0];
    const vineH = (vf && vf.width > 0) ? barW * vf.height / vf.width : barW * 0.26;
    const vineY = barY - 6 - vineH;
    const vi = Math.floor((millis() - (this._loadingT0 || 0)) / 1000 * LOADING_VINE.fps) % LOADING_VINE.frames;
    const vine = loadingVineFrames[vi];
    if (vine && vine.width > 0) { imageMode(CORNER); image(vine, barX, vineY, barW, vineH); }

    fill(CACHED_COLORS.menuTitle);
    textSize(42);
    push(); textFont(FreckleFace);
    text(this.currentLevel?.name || "Loading", centerX, vineY - 64);
    pop();

    fill(CACHED_COLORS.menuSubtitle);
    textSize(18);
    text("Preparing the ecosystem", centerX, vineY - 18);

    // Progress bar. The eased "shown" fill chases the target so the per-chunk
    // notches read as one smooth sweep rather than stepping. (Guarded so a stray
    // pre-plan frame still draws an empty bar.)
    const target = this._loadingProgress || 0;
    if (this._loadingShownProgress == null) this._loadingShownProgress = 0;
    this._loadingShownProgress += (target - this._loadingShownProgress) * 0.35;
    const shown = this._loadingShownProgress;

    // Track
    noStroke();
    fill(255, 255, 255, 30);
    rect(barX, barY, barW, barH, r);
    // Fill
    fill(CACHED_COLORS.menuTitle);
    const fw = Math.max(barH, barW * Math.max(0, Math.min(1, shown)));
    rect(barX, barY, fw, barH, r);
    // Thin border
    noFill();
    stroke(255, 255, 255, 40);
    strokeWeight(1);
    rect(barX, barY, barW, barH, r);
    noStroke();

    // Sub-caption: what is being generated right now (smaller, below the bar).
    fill(CACHED_COLORS.menuSubtitle);
    textSize(13);
    text((this._loadingLabel || '') + '…', centerX, barY + barH + 22);

    // A standing note under it, on the endless levels (where a run's stats can be exported).
    if (this.currentLevel && this.currentLevel.endless) {
      fill(BIG_WORDS_COL.thriving);
      textSize(15);
      text("Export your stats to help future development <3", centerX, barY + barH + 54);
    }
  }

    renderMenu() {
    const cw = CONFIG.canvasWidth;
    const ch = CONFIG.canvasHeight;
    const centerX = cw * 0.5;
    const centerY = ch * 0.5;
    const menu = this.currentLevel.menu;

    // Render illustration layers (or plain background if no art).
    this.menuArt.render(cw, ch);
    // ...and the main menu's live stones over it, at half strength.
    MenuStyle.drawStones(cw, ch, 0.5);

    textAlign(CENTER, CENTER);

    // Title (from level def)
    fill(CACHED_COLORS.menuTitle);
    textSize(64);
    push(); textFont(FreckleFace);
    text(menu.title || "Avian Age", centerX, centerY - 300);
    pop();

    fill(CACHED_COLORS.menuSubtitle);
    textSize(20);
    text(menu.subtitle || "A New Zealand Ecosystem Strategy Game",
         centerX, centerY - 240);

    // Plants (from level def), arranged in two vertical columns, one each side of the
    // featured species, so their descriptions stack instead of colliding horizontally.
    const displayPlants = menu.displayPlants || [];
    const plantY = centerY - 80;
    const spriteSize = 64;

    const midpoint = Math.ceil(displayPlants.length / 2);
    const leftPlants = displayPlants.slice(0, midpoint - 1);
    const rightPlants = displayPlants.slice(midpoint);

    // Vertical spacing per plant; shrinks so taller columns still fit the band.
    const maxCol = Math.max(leftPlants.length, rightPlants.length, 1);
    const rowSpacing = Math.min(150, 360 / Math.max(1, maxCol - 1));
    const colCenterY = centerY - 40;
    const leftColX = cw * 0.16;
    const rightColX = cw * 0.84;

    const placeColumn = (plants, colX) => {
      const firstY = colCenterY - (plants.length - 1) * rowSpacing / 2;
      for (let i = 0; i < plants.length; i++) {
        this._renderMenuPlant(colX, firstY + i * rowSpacing, plants[i], spriteSize);
      }
    };
    placeColumn(leftPlants, leftColX);
    placeColumn(rightPlants, rightColX);

    // Featured species (from level def). Either ONE object (classic levels), an ARRAY to
    // promote several side by side (Free Play features the kea, kākā and kākāpō), or ROWS of
    // them (menu.featuredRows: Endless Simulation's moa and Pouākai over the forest birds).
    const featured = menu.featuredSpecies;
    const featuredRows = menu.featuredRows;
    const rowPitch = 168, rowsTop = centerY - 150;
    if (featuredRows) {
      featuredRows.forEach((row, r) => this._renderFeaturedRow(row, centerX, rowsTop + r * rowPitch, cw, 96));
    } else if (Array.isArray(featured)) {
      this._renderFeaturedRow(featured, centerX, plantY, cw, 120);
    } else if (featured) {
      push();
      imageMode(CENTER);
      translate(centerX, plantY);
      scale(featured.spriteScale || 2);
      const sprite = this._getMenuSprite(featured.spriteKey);
      if (featured.tint) tint(featured.tint[0], featured.tint[1], featured.tint[2]);
      if (sprite) image(sprite, 0, 0);
      pop();

      fill(CACHED_COLORS.menuSubtitle);
      textSize(16);
      textStyle(BOLD);
      text(featured.displayName, centerX, plantY + 80);
      textStyle(NORMAL);
      fill(CACHED_COLORS.menuText);
      textSize(14);
      text(featured.localName || '', centerX, plantY + 98);
    }

    // Flavor text (from level def), unless the launch panel shows it (menu.descInScores).
    fill(CACHED_COLORS.menuText);
    textSize(16);
    const flavorLines = menu.descInScores ? [] : [
      menu.areaLabel || '',
      menu.areaSubtitle || '',
      ' ',
      ...(menu.flavorText || [])
    ];

    const instructionsY = centerY + 60;
    for (let i = 0; i < flavorLines.length; i++) {
      text(flavorLines[i], centerX, instructionsY + i * 22);
    }

    // The launch panel under the flavour text (or the portraits): high scores, Start, seeds and Back.
    const flavourEnd = instructionsY + (flavorLines.length - 1) * 22 + 11;
    const launchTop = menu.descInScores
      ? (featuredRows ? rowsTop + (featuredRows.length - 1) * rowPitch + 122 : centerY + 130)
      : Math.max(flavourEnd + 26, centerY + 210);
    this._renderSplashLaunch(centerX, launchTop, cw, ch);

    // Debug-only: benchmark runs (start the level tutorial-free and log populations +
    // placements to a CSV every 10s and on win/loss), in the top-right corner.
    this._benchBtnBounds = this._bench5BtnBounds = null;
    if (CONFIG.debugMode) {
      const bw = 210, bh = 44;
      const bx = cw - bw - 30;
      const by = 30;
      const bHover = mouseX > bx && mouseX < bx + bw && mouseY > by && mouseY < by + bh;

      fill(bHover ? 70 : 50, bHover ? 60 : 45, bHover ? 95 : 70);
      stroke(120, 110, 160);
      strokeWeight(1);
      rect(bx, by, bw, bh, 8);

      fill(205, 195, 235);
      noStroke();
      textSize(15);
      text("📊 Benchmark Run", bx + bw / 2, by + bh / 2);
      fill(140, 132, 172);
      smallTextSize(10);
      text("no tutorial · 10s samples · CSV", bx + bw / 2, by + bh + 12);

      this._benchBtnBounds = { x: bx, y: by, w: bw, h: bh };

      // ×5 batch: five unattended runs back-to-back
      const b5y = by + bh + 26;
      const b5h = 34;
      const b5Hover = mouseX > bx && mouseX < bx + bw && mouseY > b5y && mouseY < b5y + b5h;
      fill(b5Hover ? 70 : 50, b5Hover ? 60 : 45, b5Hover ? 95 : 70);
      stroke(120, 110, 160);
      strokeWeight(1);
      rect(bx, b5y, bw, b5h, 8);
      fill(205, 195, 235);
      noStroke();
      textSize(14);
      text("📊 Benchmark ×5", bx + bw / 2, b5y + b5h / 2);
      this._bench5BtnBounds = { x: bx, y: b5y, w: bw, h: b5h };
    }

    fill(CACHED_COLORS.menuFooter);
    smallTextSize(11);
    text(`Version: ${CONFIG.version}`, centerX, ch - 40);
  }
  
  // A row of featured species on a level's splash, centred on (centerX, y): each bird drawn at
  // `targetH` tall (or its own spriteScale), with its name and Latin name under it.
  _renderFeaturedRow(list, centerX, y, cw, targetH) {
    const n = list.length;
    const spacing = Math.min(180, (cw * 0.42) / n);  // horizontal gap between sprites
    const firstX = centerX - spacing * (n - 1) / 2;
    const nameY = y + targetH / 2 + 20;
    textAlign(CENTER, CENTER);
    for (let i = 0; i < n; i++) {
      const f = list[i];
      const fx = firstX + i * spacing;
      const sprite = this._getMenuSprite(f.spriteKey);
      if (sprite && sprite.width) {
        const s = f.spriteScale != null ? f.spriteScale : targetH / sprite.height;
        push();
        imageMode(CENTER);
        if (f.tint) tint(f.tint[0], f.tint[1], f.tint[2]);
        image(sprite, fx, y, sprite.width * s, sprite.height * s);
        pop();
      }
      fill(CACHED_COLORS.menuSubtitle);
      textSize(16);
      textStyle(BOLD);
      text(f.displayName, fx, nameY);
      textStyle(NORMAL);
      fill(CACHED_COLORS.menuText);
      textSize(12);
      text(f.localName || '', fx, nameY + 18);
    }
  }

  _getMenuSprite(spriteKey) {
    // Flighted-bird sprites (kea/kākā/kākāpō/kōkako) resolve to their own art, or null while
    // still loading; return that as-is so the caller draws nothing rather than a stand-in moa.
    const birds = {
      'kea':    EntitySprites.getKeaSprite?.(),
      'kaka':   EntitySprites.getKakaSprite?.(),
      'kakapo': EntitySprites.getKakapoSprite?.(),
      'kokako': EntitySprites.getKokakoSprite?.()
    };
    if (spriteKey in birds) return birds[spriteKey];
    // The Pouākai: its head, as it speaks in the story's banners (null while loading).
    if (spriteKey === 'pouakai') return this._eagleHeadSprite();
    const map = {
      'moa_idle': splashScreenMoa,
      'LB_moa_walk_01': EntitySprites.moaVariants?.bush?.walk?.[0],
      'upland_walk_01': EntitySprites.moaVariants?.upland?.walk?.[0],
      // Add more as you create them
    };
    return map[spriteKey] || splashScreenMoa;
  }

  _renderMenuPlant(x, y, plantKey, size) {
    const plantDef = PLANT_TYPES[plantKey];
    const sprite = plantSprites[plantKey]?.mature;
    
    push();
    
    if (sprite) {
      imageMode(CENTER);
      image(sprite, x, y, size, size);
    } else if (plantKey === 'kawakawa') {
      this._renderMenuKawakawa(x, y, size);
    } else {
      const c = color(plantDef.color);
      const displaySize = size * 0.7;
      noStroke();
      fill(red(c), green(c), blue(c), 220);
      ellipse(x, y, displaySize, displaySize * 0.9);
      fill(red(c) + 40, green(c) + 40, blue(c) + 30, 150);
      ellipse(x - displaySize * 0.15, y - displaySize * 0.15, displaySize * 0.4, displaySize * 0.35);
    }
    
    // Label
    fill(CACHED_COLORS.menuSubtitle);
    textSize(16);
    textStyle(BOLD);
    textAlign(CENTER, CENTER);
    text(plantDef.name, x, y + size * 0.8);
    textStyle(NORMAL);
    fill(CACHED_COLORS.menuText);
    smallTextSize(12);
    
    this._renderWrappedText(plantDef.description || "", x, y + size * 0.8 + 16, 140);
    pop();
  }

  // Word-wrap helper for plant descriptions.
  _renderWrappedText(desc, x, y, maxWidth) {
    if (textWidth(desc) <= maxWidth) {
      text(desc, x, y);
      return;
    }
    const words = desc.split(' ');
    let line1 = '', line2 = '', onLine1 = true;
    
    for (const word of words) {
      if (onLine1) {
        const test = line1 + (line1 ? ' ' : '') + word;
        if (textWidth(test) > maxWidth) {
          onLine1 = false;
          line2 = word;
        } else {
          line1 = test;
        }
      } else {
        line2 += (line2 ? ' ' : '') + word;
      }
    }
    text(line1, x, y);
    text(line2, x, y + 14);
  }

  _renderMenuKawakawa(x, y, size) {
    const leafSize = size * 0.25;
    const stemLen = size * 0.15;
    
    push();
    translate(x, y);
    
    for (let i = 0; i < 5; i++) {
      push();
      rotate(i * TWO_PI / 5 + 0.2);
      
      stroke(75, 110, 50);
      strokeWeight(2);
      line(0, 0, stemLen + leafSize * 0.5, 0);
      
      translate(stemLen + leafSize * 0.8, 0);
      rotate(HALF_PI);
      
      fill(85, 155, 55);
      stroke(60, 120, 45);
      strokeWeight(1);
      
      const lw = leafSize * 0.5;
      const lh = leafSize * 0.6;
      beginShape();
      vertex(0, -lh * 0.5);
      bezierVertex(-lw * 0.3, -lh * 0.5, -lw * 0.5, -lh * 0.2, -lw * 0.5, 0);
      bezierVertex(-lw * 0.5, lh * 0.3, -lw * 0.2, lh * 0.4, 0, lh * 0.5);
      bezierVertex(lw * 0.2, lh * 0.4, lw * 0.5, lh * 0.3, lw * 0.5, 0);
      bezierVertex(lw * 0.5, -lh * 0.2, lw * 0.3, -lh * 0.5, 0, -lh * 0.5);
      endShape(CLOSE);
      pop();
    }
    
    fill(90, 75, 55);
    noStroke();
    ellipse(0, 0, size * 0.1, size * 0.1);
    pop();
  }
  
  // The storm in hand, for its render: _held (pressed and held, or being moved) lights it up,
  // and _dragPos draws a storm being moved under the pointer. Called each frame before the
  // simulation draws; the last frame's storm is cleared first.
  _markHeldStorm() {
    const prev = this._heldStorm;
    if (prev) { prev._held = false; prev._dragPos = null; }
    this._heldStorm = null;
    const live = this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED;
    const mv = this.movingPlaceable, hc = this._holdCandidate;
    const p = !live ? null : (mv && mv.alive) ? mv : (hc && hc.p.alive ? hc.p : null);
    if (!p || p.type !== 'Storm') return;
    p._held = true;
    this._heldStorm = p;
    if (p === mv && this.isInGameArea(mouseX, mouseY) && !this._pointerOverChrome(mouseX, mouseY)) {
      const w = this._pointerWorld(mouseX, mouseY);
      if (w.x >= 0 && w.y >= 0 && w.x <= this.terrain.mapWidth && w.y <= this.terrain.mapHeight) p._dragPos = w;
    }
  }

  // The taps counted toward sprouting a plant (_sproutTap): a pip for each of SPROUT_TAPS over
  // it, filled in berry orange (pātōtara) or flower yellow (wharariki) as the taps land, fading
  // as the moment for the next one runs out.
  renderSproutTaps() {
    const T = this._sproutTaps;
    const age = T ? millis() - T.last : Infinity;
    if (!T || !T.p.alive || !T.p.unsprouted || age > SPROUT_TAP_GAP_MS) { this._sproutTaps = null; return; }
    const a = Math.min(1, (SPROUT_TAP_GAP_MS - age) / 200);
    const k = Math.pow(Math.max(1, this.camera ? this.camera.zoom : 1), -0.5);
    const col = T.p.type === 'wharariki' ? [250, 222, 96] : [255, 165, 70];
    const x = T.p.pos.x, y = this._groundPaintY(T.p.pos.x, T.p.pos.y) - (T.p.spawnedPlants ? 30 : 22);
    const gap = 7 * k, r = 5 * k;
    push();
    strokeWeight(1.2 * k);
    for (let i = 0; i < SPROUT_TAPS; i++) {
      const px = x + (i - (SPROUT_TAPS - 1) / 2) * gap;
      stroke(16, 22, 28, 200 * a);
      if (i < T.n) fill(col[0], col[1], col[2], 255 * a); else fill(255, 255, 255, 70 * a);
      ellipse(px, y, r, r);
    }
    pop();
  }

  // Visuals for the touch-and-hold move: a filling progress ring while the
  // press is held, then a dashed marker on the lifted item plus a validity
  // ghost that follows the cursor until the drop click. (A storm itself follows the cursor;
  // see _markHeldStorm.)
  renderMovePreview() {
    const hc = this._holdCandidate;
    if (hc && hc.p.alive) {
      // (On a patch waiting to be sprouted the ring waits a moment, so the quick taps that
      // sprout it don't each flash one: _sproutTap.)
      if (this._sproutPress && hc.heldFrames < 15) return;
      const prog = constrain(hc.heldFrames / 60, 0, 1), d = 34;
      push();
      translate(hc.p.pos.x, this._groundPaintY(hc.p.pos.x, hc.p.pos.y));
      noFill();
      stroke(255, 255, 255, 90);
      strokeWeight(3);
      ellipse(0, 0, d, d);
      stroke(180, 240, 200, 230);
      arc(0, 0, d, d, -HALF_PI, -HALF_PI + prog * TWO_PI);
      pop();
      return;
    }

    const p = this.movingPlaceable;
    if (!p || !p.alive) return;
    const def = (this.activePlaceables && this.activePlaceables[p.type]) || p.def;

    // Dashed ring on the item being moved
    push();
    translate(p.pos.x, this._groundPaintY(p.pos.x, p.pos.y));
    noFill();
    stroke(255, 255, 255, 120 + sin(frameCount * 0.15) * 60);
    strokeWeight(2);
    drawingContext.setLineDash([6, 6]);
    ellipse(0, 0, 40, 40);
    drawingContext.setLineDash([]);
    pop();

    // Where it can go, outlined; then the cursor ghost with validity tint.
    this._renderPlaceableArea(p.type, p);
    if (!this.isInGameArea(mouseX, mouseY)) return;
    const { x: tx, y: ty } = this._pointerWorld(mouseX, mouseY);
    // (Off the map, in the land the low 3D view shows past its edges, the ghost still shows,
    // red: it used to vanish there.)
    const onMap = this.terrain.isInBounds(tx, ty);
    // (Berries being moved: the nests they would aim the kea at, as when placing them.)
    if (onMap && (p.type === 'keaLure' || p.type === 'patotara')) this._renderBerryRaidPreview(tx, ty, p.type);

    const { ok, spacing } = this._placeCheck(def, p.type, tx, ty, p);

    // A storm draws itself under the cursor; its ring shows whether it can be set down here.
    if (p.type === 'Storm') {
      push();
      translate(tx, this._groundPaintY(tx, ty));
      noFill();
      stroke(ok ? CACHED_COLORS.placementValid : CACHED_COLORS.placementInvalidStrong);
      strokeWeight(2);
      ellipse(0, 0, p.radius * 2, p.radius * 2);
      pop();
      if (onMap) this._renderStormCoverPreview(tx, ty, p.radius, p, ok);
      return;
    }
    this._drawPlaceGhost(tx, ty, def, ok, false);
    this._drawPlaceBlocker(tx, ty, spacing);
  }

  // The Storms mode, with no storm in hand: every storm ringed, the one under the pointer
  // brighter (a press lifts it); else, while one can still be called this year, the call's ring
  // and the cover it would give.
  renderStormModePreview() {
    const sim = this.simulation;
    if (!sim || !this.terrain) return;
    const over = this.isInGameArea(mouseX, mouseY) && !this._pointerOverChrome(mouseX, mouseY);
    const at = over ? this._pointerWorld(mouseX, mouseY) : null;
    const hot = at ? sim.stormAt(at.x, at.y, 6, 1) : null;
    push();
    noFill();
    drawingContext.setLineDash([7, 6]);
    for (const p of sim.placeables) {
      if (!p.alive || p.type !== 'Storm') continue;
      stroke(255, 255, 255, p === hot ? 230 : 120 + sin(frameCount * 0.08) * 40);
      strokeWeight(p === hot ? 2.5 : 1.5);
      ellipse(p.pos.x, this._groundPaintY(p.pos.x, p.pos.y), p.radius * 2, p.radius * 2);
    }
    drawingContext.setLineDash([]);
    pop();
    if (!at || hot || STORM_SKY.callsLeft(this) <= 0) return;
    const def = this._stormDef(), R = (def && def.radius) || 64;
    const ok = this.terrain.isInBounds(at.x, at.y) && this.terrain.canPlace(at.x, at.y);
    push();
    translate(at.x, this._groundPaintY(at.x, at.y));
    noFill();
    stroke(ok ? CACHED_COLORS.placementValid : CACHED_COLORS.placementInvalidStrong);
    strokeWeight(2);
    ellipse(0, 0, R * 2, R * 2);
    pop();
    if (ok) this._renderStormCoverPreview(at.x, at.y, R, null, ok);
  }

  // The Storm's def: the year's tool; else, where the sky keeps the storms and it is not on the
  // toolbar, the level's (STORM_SKY); else the base one.
  _stormDef() {
    const a = this.activePlaceables && this.activePlaceables.Storm;
    if (a) return a;
    const lvl = typeof STORM_SKY !== 'undefined' && STORM_SKY.on() && this.currentLevel && this.currentLevel._resolvedPlaceables;
    return (lvl && lvl.Storm) || PLACEABLES.Storm;
  }

  renderPlacementPreview() {
    // Global one-shot interactables (Mast Year) place nothing on the map; no ghost.
    const type = this.selectedPlaceable;
    const def = (this.activePlaceables && this.activePlaceables[type]) || PLACEABLES[type];
    if (!def || def.global) return;
    // Where it can go, outlined (shown with the pointer on the panel too, to plan by); and in gold,
    // where the next ice will leave what it grows (mechanics.niches.forecast).
    this._renderPlaceableArea(type);
    const niches = typeof NICHES !== 'undefined' && NICHES.on();
    if (niches) NICHES.renderForecast(this, type, def);
    if (!this.isInGameArea(mouseX, mouseY)) return;
    
    const { x: tx, y: ty } = this._pointerWorld(mouseX, mouseY);
    // (Off the map, in the land the low 3D view shows past its edges, the ghost still shows,
    // red: it used to vanish there.)
    const onMap = this.terrain.isInBounds(tx, ty);
    const { ok: canPlace, spacing: spacingCheck } = this._placeCheck(def, type, tx, ty);
    const grove = niches ? NICHES.grove(this.simulation, type, def) : null;   // (as far as the birds here can spread it)
    this._drawPlaceGhost(tx, ty, grove ? Object.assign({}, def, { radius: grove.radius }) : def, canPlace, !def.ignoresSpacing);

    // Berry Cache: show what this placement will AFFECT: its coverage ring (lay it over the
    // target moa nest), the wide invisible-in-play kea draw reach, and every moa nest + kea
    // the cache will touch, highlighted. Helps aim the cache at a real nest.
    if (onMap) {
      if (type === 'keaLure') this._renderKeaLurePreview(tx, ty, def);
      if (type === 'keaLure' || type === 'patotara') this._renderBerryRaidPreview(tx, ty, type);
      if (type === 'Storm' && def.blocksEagleVision) this._renderStormCoverPreview(tx, ty, def.radius, null, canPlace);
    }
    this._drawPlaceBlocker(tx, ty, spacingCheck);
    if (niches && onMap && canPlace) NICHES.renderOutlook(this, type, def, tx, ty);
  }

  // Whether `def` (of `type`) could go at (x, y) as tryPlace and tryDropMove judge it, not
  // counting the cost or a cooldown: on the map, on ground that takes it, in its biome, near
  // forest if it needs that, and clear of other items (`exclude`: one being moved). Also
  // returns the spacing check, for the line to whatever is in the way.
  _placeCheck(def, type, x, y, exclude = null) {
    const spacing = this.canPlaceWithSpacing(x, y, type, exclude);
    let ok = spacing.allowed && this.terrain.canPlace(x, y);
    if (ok && def.allowedBiomes) ok = def.allowedBiomes.includes(this.terrain.getBiomeAt(x, y).key);
    if (ok) ok = this._nearForestOk(def, x, y);
    return { ok, spacing };
  }

  // The ghost under the pointer: the item's reach, its spacing (dashed), and the item itself.
  // A spot it can't go wore a faint 1 px red ring, easy to lose against the land; it is drawn
  // as strongly as a good spot now, and crossed out (2026-12-15).
  _drawPlaceGhost(tx, ty, def, ok, spacingRing) {
    push();
    translate(tx, this._groundPaintY(tx, ty));
    noFill();
    stroke(ok ? CACHED_COLORS.placementValid : CACHED_COLORS.placementInvalidStrong);
    strokeWeight(ok ? 1 : 2);
    ellipse(0, 0, def.radius * 2, def.radius * 2);
    if (spacingRing) {
      stroke(ok ? CACHED_COLORS.spacingValid : CACHED_COLORS.spacingInvalid);
      strokeWeight(1);
      drawingContext.setLineDash([4, 4]);
      ellipse(0, 0, (def.minSpacing || 40) * 2, (def.minSpacing || 40) * 2);
      drawingContext.setLineDash([]);
    }
    const col = def._parsedColor;
    if (col) fill(red(col), green(col), blue(col), ok ? 150 : 80);
    else fill(150, 200, 160, ok ? 150 : 80);
    stroke(ok ? CACHED_COLORS.placementValidStrong : CACHED_COLORS.placementInvalidStrong);
    strokeWeight(2);
    ellipse(0, 0, 18, 18);
    if (!ok) {
      stroke(255, 235, 235, 235);
      strokeWeight(2);
      line(-4.5, -4.5, 4.5, 4.5);
      line(-4.5, 4.5, 4.5, -4.5);
    }
    pop();
  }

  // A dashed line from the ghost to the item too close to it, and a ring round that item, both
  // on the ground (the line used to run to its flat-map spot in 3D).
  _drawPlaceBlocker(tx, ty, spacing) {
    const b = spacing && !spacing.allowed && spacing.blocker;
    if (!b) return;
    const by = this._groundPaintY(b.pos.x, b.pos.y);
    push();
    stroke(CACHED_COLORS.blockerLine);
    strokeWeight(1);
    drawingContext.setLineDash([3, 3]);
    line(tx, this._groundPaintY(tx, ty), b.pos.x, by);
    drawingContext.setLineDash([]);
    noFill();
    stroke(CACHED_COLORS.blockerHighlight);
    strokeWeight(2);
    ellipse(b.pos.x, by, b.radius * 2 + 10, b.radius * 2 + 10);
    pop();
  }

  // ---- Where the item in hand can go: a green outline (2026-12-15) ------------------------
  // The user found it unclear where an item could be set down. The ground is sampled on a grid
  // every PLACE_AREA_STEP px by _placeCheck's rules (the forest reach and the spacing round each
  // item stamped as discs, not asked point by point) and traced with marching squares. The grid
  // runs half a step past the map on every side, so the map's own edge closes the outline. It
  // is built again when the item, the land, the items on it or the forest change, and every two
  // seconds besides (for the snow line).
  _placeableArea(type, exclude = null) {
    const def = (this.activePlaceables && this.activePlaceables[type]) || PLACEABLES[type];
    const T = this.terrain, sim = this.simulation;
    if (!def || def.global || !T || !sim) return null;
    const S = PLACE_AREA_STEP, W = T.mapWidth, H = T.mapHeight;
    let n = 0, sig = 0, trees = 0;
    for (const p of sim.placeables) if (p.alive && p !== exclude) { n++; sig += p.pos.x * 1.37 + p.pos.y; }
    const forest = !!(def.requiresNearForest && typeof FOREST_TREES !== 'undefined');
    if (forest) for (const pl of sim.plants) if (pl.alive && FOREST_TREES.has(pl.type)) trees++;
    const key = `${type}|${W}x${H}|${T._activeOriginX},${T._activeOriginY}|${n}|${sig | 0}|${trees}`;
    const A = this._placeArea;
    if (A && A.key === key && A.hm === T.heightMap && A.bm === T.biomeIndexMap && frameCount - A.at < 120) return A;

    const cols = Math.ceil(W / S) + 2, rows = Math.ceil(H / S) + 2, N = cols * rows;
    const at = i => (i - 0.5) * S;   // grid point i's x (or y): half a step off the map at each end
    const ok = new Uint8Array(N), from = `${T._activeOriginX},${T._activeOriginY}`;
    // What the land itself allows: the biome of each point an item can go on, else null. The same for
    // every item, and slow to ask, so it is kept until the land changes (not where snow comes and goes).
    let L = this._areaLand;
    if (!L || L.hm !== T.heightMap || L.bm !== T.biomeIndexMap || L.from !== from || L.on.length !== N || T._snowBiome) {
      L = this._areaLand = { hm: T.heightMap, bm: T.biomeIndexMap, from, on: new Array(N).fill(null) };
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const x = at(c), y = at(r);
        if (T.canPlace(x, y)) L.on[r * cols + c] = T.getBiomeAt(x, y).key;   // (off the map: no)
      }
    }
    for (let i = 0; i < N; i++) if (L.on[i] !== null && (!def.allowedBiomes || def.allowedBiomes.includes(L.on[i]))) ok[i] = 1;
    // Calls fn(i) for each grid point within R of (x0, y0) (strictly, as the spacing rule is).
    const disc = (x0, y0, R, fn) => {
      const c0 = Math.max(0, Math.ceil((x0 - R) / S + 0.5)), c1 = Math.min(cols - 1, Math.floor((x0 + R) / S + 0.5));
      const r0 = Math.max(0, Math.ceil((y0 - R) / S + 0.5)), r1 = Math.min(rows - 1, Math.floor((y0 + R) / S + 0.5));
      const R2 = R * R;
      for (let r = r0; r <= r1; r++) {
        const dy = at(r) - y0;
        for (let c = c0; c <= c1; c++) { const dx = at(c) - x0; if (dx * dx + dy * dy < R2) fn(r * cols + c); }
      }
    };
    if (forest && sim.isForestPatch) {   // (_nearForestOk: enough live forest trees within reach)
      const R = def.nearForestRadius ?? 140, need = def.nearForestMinTrees ?? 1, count = new Uint16Array(N);
      for (const pl of sim.plants) if (pl.alive && FOREST_TREES.has(pl.type)) disc(pl.pos.x, pl.pos.y, R + 0.01, i => { count[i]++; });
      for (let i = 0; i < N; i++) if (count[i] < need) ok[i] = 0;
    }
    if (!def.ignoresSpacing) {   // (canPlaceWithSpacing)
      const mine = def.minSpacing || 40;
      for (const p of sim.placeables) {
        if (!p.alive || p === exclude) continue;
        const od = PLACEABLES[p.type];
        if (!od || od.ignoresSpacing) continue;
        disc(p.pos.x, p.pos.y, (mine + (od.minSpacing || 40)) * 0.5, i => { ok[i] = 0; });
      }
    }
    // (Worked out afresh, and the same ground: the outline it has still stands, with its picture.)
    if (A && A.hm === T.heightMap && A.from === from && A.cols === cols && A.rows === rows && A.ok.every((v, i) => v === ok[i])) {
      return Object.assign(A, { key, bm: T.biomeIndexMap, at: frameCount });
    }
    return (this._placeArea = Object.assign({ key, from, hm: T.heightMap, bm: T.biomeIndexMap, at: frameCount, ok, cols, rows },
                                            this._traceGround(ok, cols, rows, S)));
  }

  // The edge of the marked ground: `ok`, a grid of cols x rows points S apart that begins half a step off
  // the map. Returns { seg, band }: the outline's segments, and the strip along its inner side.
  _traceGround(ok, cols, rows, S) {
    const at = i => (i - 0.5) * S;
    // Marching squares: each cell's corners (top-left 8, top-right 4, bottom-right 2,
    // bottom-left 1) pick which of its sides' midpoints (0 top, 1 right, 2 bottom, 3 left) to join.
    // Each segment also gets a strip PLACE_AREA_BAND px wide on its inner side (towards the
    // nearest corner that is in), so the outline says which side the item can go.
    const seg = [], band = [], B = PLACE_AREA_BAND;
    const corner = [[0, 0, 8], [1, 0, 4], [1, 1, 2], [0, 1, 1]];   // (dx, dy in steps, mask bit)
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const i = r * cols + c;
        const m = ok[i] * 8 + ok[i + 1] * 4 + ok[i + cols + 1] * 2 + ok[i + cols];
        if (m === 0 || m === 15) continue;
        const x = at(c), y = at(r), h = S * 0.5;
        const pts = [[x + h, y], [x + S, y + h], [x + h, y + S], [x, y + h]];
        for (const [a, b] of PLACE_AREA_CASES[m]) {
          let ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1];
          const mx = (ax + bx) / 2, my = (ay + by) / 2;
          let best = Infinity, ix = 0, iy = 0;
          for (const [dx, dy, bit] of corner) {
            if (!(m & bit)) continue;
            const qx = x + dx * S, qy = y + dy * S, d = (qx - mx) ** 2 + (qy - my) ** 2;
            if (d < best) { best = d; ix = qx; iy = qy; }
          }
          let nx = -(by - ay), ny = bx - ax;
          const len = Math.hypot(nx, ny) || 1;
          if (nx * (ix - mx) + ny * (iy - my) < 0) { nx = -nx; ny = -ny; }
          nx *= B / len; ny *= B / len;
          // (All strips wound the same way, so that one fill can't cancel where two overlap.)
          if ((bx - ax) * ny - (by - ay) * nx < 0) { const tx = ax, ty = ay; ax = bx; ay = by; bx = tx; by = ty; }
          seg.push(ax, ay, bx, by);
          band.push(bx + nx, by + ny, ax + nx, ay + ny);
        }
      }
    }
    return { seg: new Float32Array(seg), band: new Float32Array(band), py: null, pkey: null };
  }

  _renderPlaceableArea(type, exclude = null) { this._drawGroundOutline(this._placeableArea(type, exclude), '125, 255, 135', 0.2); }

  // An outline of _traceGround's, in `rgb`, on the ground.
  _drawGroundOutline(A, rgb, fillAlpha) {
    if (!A || !A.seg.length) return;
    const seg = A.seg, band = A.band, nPts = seg.length / 2;
    // The outline's points stood on the ground (in 3D), kept until the view or the land moves.
    const relief = !!(CONFIG.view3D && typeof Projection !== 'undefined' && Projection.relief);
    const pkey = relief ? `${Projection.K}|${Projection.LIFT}|${Projection.BASE}|${this.terrain._morph ? frameCount : 0}` : 'flat';
    if (A.pkey !== pkey || !A.py) {
      A.py = new Float32Array(nPts);
      A.bpy = new Float32Array(nPts);
      for (let i = 0; i < nPts; i++) {
        A.py[i] = this._groundPaintY(seg[2 * i], seg[2 * i + 1]);
        A.bpy[i] = this._groundPaintY(band[2 * i], band[2 * i + 1]);
      }
      A.pkey = pkey;
    }
    const k = Math.pow(Math.max(1, this.camera ? this.camera.zoom : 1), -0.75), ctx = drawingContext;
    const pulse = 0.86 + 0.14 * Math.sin(frameCount * 0.06), L = this._outlinePicture(A, rgb, fillAlpha, k);
    if (!L) { this._strokeGroundOutline(ctx, A, rgb, fillAlpha, k, pulse, true); return; }
    ctx.save();
    ctx.globalAlpha *= pulse;
    ctx.drawImage(L.cv, 0, 0, L.pw, L.ph, L.x, L.y, L.w, L.h);
    ctx.restore();
  }

  // The outline as a picture, painted once and shown each frame. Its hundreds of short strokes cost the
  // GPU some 9 ms a frame painted afresh (measured at 1728x1080; MISTAKES.md), and Refugia shows two. It is painted again
  // when the ground, the view angle or the zoom has changed and come to rest, or the view has moved past its
  // edge. Null while they are changing (the caller strokes the bare line, a third of the cost).
  _outlinePicture(A, rgb, fillAlpha, k) {
    const ctx = drawingContext, T = ctx.getTransform(), all = this._outlines || (this._outlines = {});
    const L = all[rgb] || (all[rgb] = { cv: null, A: null });
    const still = L.lastKey === A.pkey && L.lastScale === T.a;
    L.lastKey = A.pkey; L.lastScale = T.a;
    if (T.b || T.c || !(T.a > 0) || !(T.d > 0)) return null;
    if (!A.box || A.box.pkey !== A.pkey) {
      const b = A.box = { pkey: A.pkey, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const [xy, y] of [[A.seg, A.py], [A.band, A.bpy]]) for (let i = 0; i < y.length; i++) {
        const x = xy[2 * i];
        if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y[i] < b.y0) b.y0 = y[i]; if (y[i] > b.y1) b.y1 = y[i];
      }
      b.x0 -= 4; b.y0 -= 4; b.x1 += 4; b.y1 += 4;   // (the line's own width)
    }
    // What is in view of it, and that with a quarter more on every side.
    const B = A.box, w = ctx.canvas.width / T.a, h = ctx.canvas.height / T.d, vx = -T.e / T.a, vy = -T.f / T.d;
    const part = (m) => ({ x0: Math.max(B.x0, vx - w * m), y0: Math.max(B.y0, vy - h * m), x1: Math.min(B.x1, vx + w * (1 + m)), y1: Math.min(B.y1, vy + h * (1 + m)) });
    const see = part(0);
    if (see.x1 <= see.x0 || see.y1 <= see.y0) return null;
    const good = L.A === A && L.pkey === A.pkey && see.x0 >= L.x - 0.01 && see.y0 >= L.y - 0.01 && see.x1 <= L.x + L.w + 0.01 && see.y1 <= L.y + L.h + 0.01;
    if (good && (L.scale === T.a || !still)) return L;   // (stretched a little while the zoom moves)
    if (!still) return null;
    const p = part(0.25), pw = p.x1 - p.x0, ph = p.y1 - p.y0;
    const f = Math.min(1, Math.sqrt(OUTLINE_MAX_PX / (pw * T.a * ph * T.d)));
    const cv = L.cv || (L.cv = document.createElement('canvas'));
    cv.width = Math.max(1, Math.ceil(pw * T.a * f)); cv.height = Math.max(1, Math.ceil(ph * T.d * f));   // (this clears it)
    const g = cv.getContext('2d'), sx = cv.width / pw, sy = cv.height / ph;
    g.setTransform(sx, 0, 0, sy, -p.x0 * sx, -p.y0 * sy);
    this._strokeGroundOutline(g, A, rgb, fillAlpha, k, 1);
    return Object.assign(L, { A, pkey: A.pkey, scale: T.a, x: p.x0, y: p.y0, w: pw, h: ph, pw: cv.width, ph: cv.height });
  }

  // (`bare`: the coloured line alone, without its dark edge and the strip inside it.)
  _strokeGroundOutline(ctx, A, rgb, fillAlpha, k, pulse, bare = false) {
    const seg = A.seg, band = A.band, nPts = seg.length / 2, py = A.py, bpy = A.bpy;
    ctx.save();
    ctx.setLineDash([]);
    // The strip on the inner side: a faint green, one fill (overlaps don't darken).
    ctx.beginPath();
    for (let i = 0; i < nPts && !bare; i += 2) {
      ctx.moveTo(seg[2 * i], py[i]); ctx.lineTo(seg[2 * i + 2], py[i + 1]);
      ctx.lineTo(band[2 * i], bpy[i]); ctx.lineTo(band[2 * i + 2], bpy[i + 1]); ctx.closePath();
    }
    ctx.fillStyle = `rgba(${rgb}, ${fillAlpha})`;
    if (!bare) ctx.fill('nonzero');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < nPts; i += 2) { ctx.moveTo(seg[2 * i], py[i]); ctx.lineTo(seg[2 * i + 2], py[i + 1]); }
    ctx.strokeStyle = 'rgba(6, 26, 10, 0.5)';   // a dark edge under it, to read on pale ground
    ctx.lineWidth = 3.6 * k;
    if (!bare) ctx.stroke();
    ctx.strokeStyle = `rgba(${rgb}, ${(0.95 * pulse).toFixed(3)})`;
    ctx.lineWidth = 1.6 * k;
    ctx.stroke();
    ctx.restore();
  }
  
  // Berry Cache placement overlay (see renderPlacementPreview). Drawn in the world/game
  // transform. Marks: the COVERAGE ring at the cursor (the effective area to cover the target
  // moa nest with), a faint dashed ring for the wide kea DRAW reach (invisible in normal
  // play), each moa nesting site the coverage will hold (green = clutched & raidable, amber =
  // empty), and each kea inside the draw reach that this cache will pull.
  _renderKeaLurePreview(tx, ty, def) {
    const sim = this.simulation; if (!sim) return;
    const cover = def.coverRadius || def.radius || 70;
    const attract = def.keaAttractRadius || 520;
    const dc = drawingContext;

    // Wide draw reach: dashed + faint (a placement guide only).
    push();
    translate(tx, this._groundPaintY(tx, ty));
    noFill();
    dc.setLineDash([6, 9]);
    stroke(176, 132, 214, 70); strokeWeight(1);
    ellipse(0, 0, attract * 2, attract * 2);
    dc.setLineDash([]);
    // Coverage ring: the effective area to lay over the nest.
    stroke(196, 156, 228, 210); strokeWeight(1.5);
    ellipse(0, 0, cover * 2, cover * 2);
    pop();

    // Moa nesting sites the coverage ring will hold.
    const coverSq = cover * cover;
    const sites = sim.nestingSites || [];
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      if (!s.alive) continue;
      const dx = s.pos.x - tx, dy = s.pos.y - ty;
      const inside = dx * dx + dy * dy <= coverSq;
      if (!inside) continue;
      const clutch = (s.eggCount || 0) > 0;
      push();
      translate(s.pos.x, this._groundPaintY(s.pos.x, s.pos.y));
      noFill();
      if (clutch) stroke(96, 232, 128, 235); else stroke(232, 202, 112, 220);
      strokeWeight(2.5);
      const r = s.radius;
      ellipse(0, 0, r * 1.9, r * 1.2);
      pop();
    }

    // Kea inside the draw reach that this cache will pull.
    const kea = sim.otherEntities && sim.otherEntities.kea;
    if (kea) {
      const attractSq = attract * attract;
      for (let i = 0; i < kea.length; i++) {
        const k = kea[i];
        if (!k.alive) continue;
        const dx = k.pos.x - tx, dy = k.pos.y - ty;
        if (dx * dx + dy * dy > attractSq) continue;
        push();
        translate(k.pos.x, this._groundPaintY(k.pos.x, k.pos.y));
        noFill();
        stroke(206, 240, 130, 220); strokeWeight(1.5);
        ellipse(0, -(k._altitude || 0), 15, 15);
        pop();
      }
    }
  }

  // Berries in hand (pātōtara where its berries draw kea, or a Berry Cache), being placed or
  // moved, on a level whose kea raid at the odds: a faint ring for how far from the berries the
  // kea go for a nest (keaBerryRaidReach), and on each moa nest inside it the raid's odds as they
  // stand: the moa guarding it against the kea the berries would draw (Kea._berryRaidEgg). So
  // the player sees whose nest the berries aim the kea at: a rival herd's, to move it on, or
  // their own, to guard.
  _renderBerryRaidPreview(tx, ty, type) {
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) || null;
    const sim = this.simulation;
    if (!M || M.keaRaidsEggs !== 'odds' || !sim || typeof keaBerryRaidReach !== 'function') return;
    const lureDef = (this.activePlaceables && this.activePlaceables.keaLure) || PLACEABLES.keaLure || {};
    const drawR = type === 'keaLure' ? (lureDef.keaAttractRadius || 520) : (M.keaBerryLureRadius || 0);
    const reach = keaBerryRaidReach();
    if (!drawR || !reach) return;
    let keaN = 0;
    for (const k of (sim.otherEntities && sim.otherEntities.kea) || []) {
      if (k.alive && (k.pos.x - tx) ** 2 + (k.pos.y - ty) ** 2 <= drawR * drawR) keaN++;
    }
    const moaR = (M.keaRaid && M.keaRaid.moaRadius) ?? 90, px = 1 / CONFIG.viewZoom;
    push();
    translate(tx, this._groundPaintY(tx, ty));
    noFill();
    drawingContext.setLineDash([5 * px, 7 * px]);
    stroke(255, 196, 120, 120); strokeWeight(1.5 * px);
    ellipse(0, 0, reach * 2, reach * 2);
    drawingContext.setLineDash([]);
    pop();
    const done = new Set();
    for (const egg of sim.eggs) {
      if (!egg.alive || egg.hatched || (egg.offspringType && egg.offspringType !== 'moa')) continue;
      if ((egg.pos.x - tx) ** 2 + (egg.pos.y - ty) ** 2 > reach * reach) continue;
      const site = (sim.nestingSites || []).find(s => s.alive !== false && s.isInRange && s.isInRange(egg.pos)) || null;
      if (done.has(site || egg)) continue;
      done.add(site || egg);
      const at = site ? site.pos : egg.pos;
      this._drawRaidOdds(at, moaR, sim.raidSuccessChance(site, egg.pos, egg.parentSpecies, keaN), keaN, sim.moaNear(at, moaR, egg.parentSpecies),
                         egg.parentSpecies || 'upland_moa', 0.6);
    }
  }

  // A storm in hand (to call, or being moved), where it would be set down at (tx, ty) with
  // radius R: what it will do there. Only where the Storm is cover (blocksEagleVision). Where it
  // can't be set down (ok false) it shows nothing: the ring's colour says so.
  //   - The moa it would hide: its sprite outlined green (EntitySprites.mark). Nothing else is
  //     outlined and nothing is written: the green says who is protected.
  //   - The walk of each bird on its way somewhere (a story's walk, a seasonal migration): dots
  //     to where it is going, bright where the storm would cover them, pale under other cover,
  //     amber in the open.
  // The walks are shown for the family (the cast) and the focus species wherever they are.
  _renderStormCoverPreview(tx, ty, R, held, ok = true) {
    const def = this._stormDef();
    const sim = this.simulation;
    if (!def || !def.blocksEagleVision || !sim) return;
    const runner = this.chapters || null;
    const R2 = R * R;
    const inNew = (x, y) => (x - tx) * (x - tx) + (y - ty) * (y - ty) < R2;
    const others = sim.placeables.filter(q => q.alive && q !== held && q.def && q.def.blocksEagleVision && !(q.def.eagleSpotFrac > 0));
    const inOther = (x, y) => { for (const q of others) { const dx = q.pos.x - x, dy = q.pos.y - y; if (dx * dx + dy * dy < q.radiusSq) return true; } return false; };
    const hunted = new Set();
    for (const e of (sim.eagles || [])) if (e.alive && e.hunting && e.target && e.target.alive) hunted.add(e.target);
    // (One screen pixel, in world units: rings and words keep their size at any zoom.)
    const u = pixelDensity() / Math.max(0.05, Math.abs(drawingContext.getTransform().a));
    const gy = (x, y) => this._groundPaintY(x, y);
    if (!ok) return; // (the ring's colour already says it can't go here)

    const cast = runner ? Object.values(runner.castEnts || {}).filter(e => e && e.alive && e.pos) : [];
    const watch = new Set(cast);
    // (An Endless level has no chapters: its year's focus species stand in for the chapter's.)
    const isFocus = (key) => runner ? runner.isFocus(key) : (this.freeplayFocus || []).includes(key);
    for (const m of sim.moas) {
      if (!m.alive) continue;
      if (hunted.has(m) || inNew(m.pos.x, m.pos.y) || isFocus(m.speciesKey)) watch.add(m);
    }
    const title = (m) => (runner && m.castName && runner.castDefs[m.castName]) ? runner.castDefs[m.castName].title : null;

    // Each moa the storm would hide is marked by its sprite's outline (EntitySprites.mark, drawn
    // by Moa.render and, under a storm's clouds, Moa.renderOverStorm).
    push();
    noFill();
    for (const m of watch) if (inNew(m.pos.x, m.pos.y)) EntitySprites.mark(m, Game.COVER_OUTLINE, 0.95);

    // The walks: one route per destination, from the middle of those walking to it. Each is the
    // route predicted with the storm set down here (_predictWalk: the storms' pull bends it);
    // the route as things stand is drawn faintly beside it where the two part.
    const cfg = typeof stormAttractCfg === 'function' ? stormAttractCfg() : null;
    const groups = new Map();
    for (const m of watch) {
      if (!title(m) && !isFocus(m.speciesKey)) continue;
      const d = m.walkDestination ? m.walkDestination() : (m._boundFor || (m.isMigrating ? m.migrationTarget : null));
      if (!d) continue;
      const key = `${Math.round(d.x / 40)},${Math.round(d.y / 40)}`;
      if (!groups.has(key)) groups.set(key, { d, ms: [], cfg: cfg && cfg.species.includes(m.speciesKey) ? cfg : null });
      groups.get(key).ms.push(m);
    }
    // The storm in hand where it would be set down (a new one: a stand-in for the prediction).
    const here = held || { alive: true, type: 'Storm', pos: { x: tx, y: ty }, radius: R };
    const nowList = sim.placeables, afterList = held ? sim.placeables : sim.placeables.concat([here]);
    let walkN = 0, walkNew = 0, bent = false;
    noStroke();
    for (const { d, ms, cfg: gc } of groups.values()) {
      let sx = 0, sy = 0;
      for (const m of ms) { sx += m.pos.x; sy += m.pos.y; }
      sx /= ms.length; sy /= ms.length;
      if (Math.hypot(d.x - sx, d.y - sy) < 30) continue;
      if (held) held._previewPos = { x: tx, y: ty };
      const after = this._predictWalk(sx, sy, d, afterList, gc);
      if (held) held._previewPos = null;
      const before = gc ? this._predictWalk(sx, sy, d, nowList, gc, held ? null : here) : after;
      // The route as it is now, faint, where it differs from the new one.
      let apart = 0;
      for (let i = 0; i < before.length; i++) {
        const q = after[Math.min(i, after.length - 1)];
        apart = Math.max(apart, Math.hypot(before[i].x - q.x, before[i].y - q.y));
      }
      if (apart > 10) {
        bent = true;
        fill(200, 200, 200, 90);
        const every = Math.max(1, Math.round(9 * u / 5));
        for (let i = 0; i < before.length; i += every) ellipse(before[i].x, gy(before[i].x, before[i].y), 2.2 * u, 2.2 * u);
      }
      const every = Math.max(1, Math.round(9 * u / 5));
      for (let i = every; i < after.length; i += every) {
        const { x, y } = after[i];
        const a = inNew(x, y), b = !a && inOther(x, y);
        walkN++;
        if (a) walkNew++;
        if (a) fill(235, 246, 255, 240);
        else if (b) fill(190, 210, 235, 130);
        else fill(255, 196, 110, 150);
        const s = (a ? 4.4 : 3.2) * u;
        ellipse(x, gy(x, y), s, s);
      }
      // Where they are going.
      noFill();
      stroke(255, 236, 190, 200);
      strokeWeight(1.6 * u);
      ellipse(d.x, gy(d.x, d.y), 12 * u, 8 * u);
      noStroke();
    }
    pop();
  }

  // The route a bird at (sx, sy) would walk to dest among these storms: points every 5 px.
  // Its heading eases toward the destination, bent by the storm that draws it most
  // (Moa.stormPullAt, with cfg; no cfg: a straight walk). `skip`: a storm to leave out. An
  // approximation of the steering (no terrain, no food, no eagle), for the preview only.
  _predictWalk(sx, sy, dest, placeables, cfg, skip = null) {
    const pts = [{ x: sx, y: sy }];
    let x = sx, y = sy, hx = dest.x - sx, hy = dest.y - sy;
    const h0 = Math.hypot(hx, hy) || 1;
    hx /= h0; hy /= h0;
    const step = 5, maxSteps = Math.min(600, Math.ceil(h0 * 2.5 / step));
    for (let i = 0; i < maxSteps; i++) {
      const dx = dest.x - x, dy = dest.y - y, d = Math.hypot(dx, dy);
      if (d < 16) break;
      let ux = dx / d, uy = dy / d;
      // (The bird's own rule: Moa.stormBentTarget.)
      const pull = cfg && d >= cfg.lookahead * 1.2 ? Moa.stormPullAt(x, y, dest, placeables, cfg, skip) : null;
      if (pull) ({ x: ux, y: uy } = Moa.bentHeading(x, y, dest, pull, cfg));
      hx += (ux - hx) * 0.2; hy += (uy - hy) * 0.2;
      const hn = Math.hypot(hx, hy) || 1;
      x += hx / hn * step; y += hy / hn * step;
      pts.push({ x, y });
    }
    return pts;
  }

  // Shared click handling for the level-select render settings (terrain-resolution slider,
  // performance mode). The graphics-mode toggle was removed; GL is the sole path (see
  // _renderRenderSettings).
  _handleRenderSettingsClick(mx, my) {
    if (VIEW_ANGLE.press(mx, my)) return true;
    for (const b of (this._graphicsBounds || [])) {
      if (mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h) { setGraphics(b.id, true); touchSound('tick'); return true; }
    }
    for (const b of (this._styleBounds || [])) {
      if (mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h) { GLStyle.set(b.id, true); touchSound('tick'); return true; }
    }
    // A save button takes the press and acts on its release (handleRelease): the file picker and
    // the download need a user gesture, and on a touch screen the press is a touchstart, which
    // browsers don't count as one (the touchend is).
    for (const b of (this._saveBtnBounds || [])) {
      if (mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h) { this._savePress = b.act; return true; }
    }
    if (this._detailSliderBounds) {
      const s = this._detailSliderBounds;
      if (mx > s.x && mx < s.x + s.w && my > s.y && my < s.y + s.h) {
        // The press takes hold of the handle; it follows the pointer until let go.
        this._detailSliderDrag = true;
        touchSound('tick');
        return true;
      }
    }
    return false;
  }

  // The terrain-resolution handle is let go at canvas x `mx`: snap to the nearest stop.
  _endDetailSliderDrag(mx) {
    this._detailSliderDrag = false;
    const s = this._detailSliderBounds;
    if (!s) return;
    const t = (mx - (s.x + s.trackPad)) / s.stepW;
    const idx = Math.max(0, Math.min(TERRAIN_DETAIL_OPTIONS.length - 1, Math.round(t)));
    CONFIG.pixelScale = TERRAIN_DETAIL_OPTIONS[idx].pixelScale;
    CONFIG.terrainDetail = TERRAIN_DETAIL_OPTIONS[idx].detail;
    touchSound('tick');   // the handle settling into its stop
  }

  // An overlay card's button (pause, win, loss): leaving is a step back, an export a plain
  // press, anything else begins something. (Resume sounds as the pause lifting: togglePause.)
  _overlayBtnSound(btn) {
    const label = btn.label || '';
    if (/resume/i.test(label)) return;
    touchSound(/menu|end run/i.test(label) ? 'back' : /export/i.test(label) ? 'press' : 'confirm');
  }

  handleClick(mx, my) {
    // Level select screen
    if (this.state === GAME_STATE.LEVEL_SELECT) {
      // The column scrolls inside a window: what has scrolled out of it takes no clicks.
      const cc = this._menuColClip;
      if (cc && mx > cc.x && mx < cc.x + cc.w && (my < cc.y || my > cc.y + cc.h)) return;
      if (this._levelCardBounds) {
        for (const card of this._levelCardBounds) {
          const onCard = mx > card.x && mx < card.x + card.w && my > card.y && my < card.y + card.h;
          if (onCard && !card.unlocked) { touchSound('refuse'); return; }   // a locked level: a dull knock
          if (card.unlocked &&
              mx > card.x && mx < card.x + card.w &&
              my > card.y && my < card.y + card.h) {
            touchSound('confirm');
            if (card.before) card.before();
            this.loadLevel(card.levelId);
            this._journeySel = null;   // (back on the menu, the journey offers its next tile)
            // A module level starts straight away (its story opens it); a card goes to the
            // level splash first.
            // (A chapters level keeps the splash in debug mode, for its benchmark buttons.)
            if (card.module && !(card.chapters && CONFIG.debugMode)) this._startLoading();
            else this.state = GAME_STATE.MENU;  // Go to level splash
            return;
          }
        }
      }
      if (this._handleRenderSettingsClick(mx, my)) return;
      for (const b of (this._journeyBtnBounds || [])) {
        if (mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h) { touchSound('press'); b.action(); return; }
      }
      // A box's header opens it (closing the one that was open), or closes it if it's open.
      for (const h of (this._menuHeaderBounds || [])) {
        if (mx > h.x && mx < h.x + h.w && my > h.y && my < h.y + h.h) {
          touchSound(this._menuOpen === h.key ? 'back' : 'press');
          this._menuOpen = this._menuOpen === h.key ? null : h.key;
          return;
        }
      }
      return;
    }
    
    // Level splash menu
    if (this.state === GAME_STATE.MENU) {
      if (CONFIG.debugMode && this._benchBtnBounds) {
        const btn = this._benchBtnBounds;
        if (mx > btn.x && mx < btn.x + btn.w &&
            my > btn.y && my < btn.y + btn.h) {
          BENCHMARK.arm();
          touchSound('confirm');
          this._startLoading();  // Start playing with the benchmark recording
          return;
        }
      }
      if (CONFIG.debugMode && this._bench5BtnBounds) {
        const btn = this._bench5BtnBounds;
        if (mx > btn.x && mx < btn.x + btn.w &&
            my > btn.y && my < btn.y + btn.h) {
          BENCHMARK.armBatch(5);   // five unattended runs, one CSV each
          touchSound('confirm');
          this._startLoading();
          return;
        }
      }
      for (const b of (this._splashScoreBtns || [])) {
        if (mx > b.x && mx < b.x + b.w && my > b.y && my < b.y + b.h) { b.action(); return; }
      }
      if (this._menuBtnBounds) {
        const btn = this._menuBtnBounds;
        if (mx > btn.x && mx < btn.x + btn.w &&
            my > btn.y && my < btn.y + btn.h) {
          touchSound('confirm');
          this._startLoading();  // Start playing
          return;
        }
      }
      if (this._backBtnBounds) {
        const btn = this._backBtnBounds;
        if (mx > btn.x && mx < btn.x + btn.w &&
            my > btn.y && my < btn.y + btn.h) {
          touchSound('back');
          this._replaySeed = null;
          this.state = GAME_STATE.LEVEL_SELECT;
          return;
        }
      }
      return;
    }

    if (VIEW_ANGLE.press(mx, my)) return;

    // Pause / game-over overlay buttons (e.g. "End Run", "Exit to Menu") take precedence.
    if (this._overlayBtns) {
      for (const btn of this._overlayBtns) {
        if (mx > btn.x && mx < btn.x + btn.w && my > btn.y && my < btn.y + btn.h) {
          this._overlayBtnSound(btn);
          btn.action();
          return;
        }
      }
    }

    // The pause card is up over a tip: nothing behind it takes the click.
    if (this._pauseCardUp() && this._tipOnScreen()) return;

    if (this.tutorial && this.tutorial.active && this.tutorial.handleClick(mx, my)) return;

    if (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED) {
      // Lens legend takes clicks first, so toggling a lens never also places an item.
      if (typeof Lens !== 'undefined' && Lens.handleClick(mx, my)) return;
      if (this.ui.handleClick(mx, my)) return;
      // A raid counting down: a tap on a side's picture gives it mana (mauri_raid.js).
      if (this.state === GAME_STATE.PLAYING && typeof RAIDS !== 'undefined' && RAIDS.click(this, mx, my)) return;
      // Tap a moa egg (when not placing) to send a hungry kea to eat it.
      if (!this.selectedPlaceable && !this.movingPlaceable && !this.stormModeOn() && !this.followModeOn() &&
          this.isInGameArea(mx, my) && this._tryDirectKeaToEgg(mx, my)) return;
    }

    if (this.state !== GAME_STATE.PLAYING && this.state !== GAME_STATE.PAUSED) return;
    if (this.module && this.module.inputLocked()) return;   // a module's outro is hands-off
    if (this.chapters && this.chapters.moment) return;      // (a chapter's moment, too)

    if (this.isInGameArea(mx, my)) {
      const { x: tx, y: ty } = this._pointerWorld(mx, my);

      if (this.movingPlaceable) { this.tryDropMove(tx, ty); return; }
      const sim = this.simulation;
      // The Storms mode: a press on a storm lifts it, and a tap on open land calls the year's storm.
      // The Follow mode: a tap picks out an animal, and nothing else does (no plant is shaken,
      // sprouted or lifted). A tool in hand goes first in either. (_stormModePress, _tapAt)
      if (!this.selectedPlaceable && this.stormModeOn()) { this._stormModePress(mx, my, tx, ty); return; }
      if (!this.selectedPlaceable && this.followModeOn()) {
        if (this.userCameraOn()) this._panCand = { x0: mx, y0: my, lx: mx, ly: my, tx, ty, active: false, held: false, plantTap: false, follow: true };
        return;
      }
      // An unsprouted pātōtara or wharariki under the press (a patch, else a wild plant): a
      // quick tap on it counts toward sprouting it (see _sproutTap).
      const sproutAt = this._sproutTargetAt(tx, ty);
      const sproutPatch = sproutAt && sproutAt.spawnedPlants ? sproutAt : null;
      if (this.selectedPlaceable) {
        // Pressing on an unsprouted patch with its own tool in hand (just after planting it, say)
        // puts the tool down and counts as the first tap on it: no second one could be planted on
        // top of it anyway. (Held, it is lifted to move, as with no tool in hand.) Another tool
        // (a storm over the moa feeding there) is placed as usual.
        if (!sproutPatch || sproutPatch.type !== this.selectedPlaceable) { this.tryPlace(tx, ty); return; }
        this.selectedPlaceable = null;
        this._armSproutTap(sproutPatch, mx, my, tx, ty);
        this._holdCandidate = { p: sproutPatch, heldFrames: 0, startMX: mx, startMY: my };
        return;
      }

      // A userCamera level: this press may turn into a drag (a pan, when zoomed in) or stay a
      // tap (on an animal: select it; else on a plant: rustle it). Which is decided on release
      // (handleRelease, _tapAt), so a drag that starts on a plant doesn't lure the moa.
      const pc = this.userCameraOn()
        ? (this._panCand = { x0: mx, y0: my, lx: mx, ly: my, tx, ty, active: false, held: false, plantTap: false })
        : null;

      // eagleTelegraph (a chapter level's rule): a tap on an eagle says how it's doing for a few
      // seconds (HaastsEagle.describe, drawn by _renderInspect), so the player can read whether
      // a hunt is coming. (On a userCamera level the tap selects it instead, with the same words.)
      if (!pc && typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.eagleTelegraph && sim && sim.eagleGrid) {
        const e = sim.eagleGrid.getClosest(tx, ty, 26, (b) => b.alive);
        if (e) { this._inspect = { e, until: millis() + 3500 }; touchSound('animal'); return; }
      }

      // Nothing selected: pressing near a placed item's center arms a touch-and-hold;
      // held ~1s it becomes a move (see updateHoldToMove).
      // A storm is wide and has no solid centre, so it can be taken anywhere in its inner half.
      // An unsprouted patch arms both: held, it moves; tapped quickly three times, it sprouts
      // (a wild unsprouted plant can only be sprouted). See _sproutTap.
      const wild = sproutAt && !sproutPatch ? sproutAt : null;
      // (Where the sky keeps the storms, they are moved in the Storms mode only: STORM_SKY.)
      const skyStorms = typeof STORM_SKY !== 'undefined' && STORM_SKY.on();
      const held = sproutPatch || (!wild && sim &&
        (sim.getClosestPlaceable(tx, ty, 26, (pl) => pl.alive && !pl.scenery && !(skyStorms && pl.type === 'Storm')) ||
         (!skyStorms && sim.stormAt(tx, ty, 0, 0.5))));
      if (sproutAt) this._armSproutTap(sproutAt, mx, my, tx, ty);
      if (held) this._holdCandidate = { p: held, heldFrames: 0, startMX: mx, startMY: my };
      // A tap on a plant rustles it (as well as arming a move above), unless it's one being
      // sprouted (its taps shake it themselves), or the press is on a storm (taking it up, or
      // anywhere under its clouds) or just after placing or setting something down (a quick
      // second tap meant for the tool).
      const justPlaced = millis() - (this._lastPlacedMs || -1e9) < 500;
      // (lureUnderStorm, a chapter level's rule: a tap under the clouds still rustles a plant,
      // unless it's the press that takes the storm itself up.)
      const underStorm = !!(sim && sim.stormAt(tx, ty)) &&
        !(typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.lureUnderStorm);
      if (!sproutAt && !justPlaced && !(held && held.type === 'Storm') &&
          !underStorm) { if (pc) pc.plantTap = true; else this._tapPlant(tx, ty); }
    }
  }

  // The plant drawn under world point (tx, ty), if any: hit-tested against each plant's drawn
  // body (a portrait tree stands up from its base point, so anywhere from base to crown counts),
  // the nearest winning. (A direct search, not the plant grid: that's only built once the game
  // has run, and the opening prompt pauses it before then.)
  _plantAt(tx, ty) {
    const sim = this.simulation;
    if (!sim) return null;
    const plants = sim.plants;
    let best = null, bestD = Infinity;
    for (let i = 0; i < plants.length; i++) {
      const p = plants[i];
      if (!p.alive || Math.abs(p.pos.x - tx) > 48 || Math.abs(p.pos.y - ty) > 48) continue;
      const size = p.size * p.growth * (p.dormant ? 0.5 : 1);
      const portrait = p.usesPortraitSprite && PORTRAIT_PLANT_SPRITES && PORTRAIT_PLANT_SPRITES[p.type];
      const cy = portrait ? Math.min(p.pos.y, Math.max(p.pos.y - size * 1.2, ty)) : p.pos.y;
      const d = Math.hypot(p.pos.x - tx, cy - ty);
      if (d < Math.max(8, size * 0.5) && d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  // eagleTelegraph: the words over a tapped eagle while they last (see handleClick).
  _renderInspect() {
    const ins = this._inspect;
    if (!ins) return;
    if (!ins.e.alive || millis() > ins.until) { this._inspect = null; return; }
    const words = ins.e.describe ? ins.e.describe(this) : '';
    if (!words) return;
    push();
    const x = ins.e.pos.x, y = ins.e.pos.y - 24;
    textAlign(CENTER, BOTTOM);
    textSize(8);
    const w = textWidth(words) + 10;
    noStroke();
    fill(16, 22, 28, 210);
    rect(x - w / 2, y - 12, w, 14, 3);
    fill(240, 236, 216);
    text(words, x, y - 1);
    pop();
  }

  // A tap on a plant: it rustles and shakes, and for a few seconds draws the hungry
  // plant-eaters near it (Plant.shake, Simulation.lurePlant).
  _tapPlant(tx, ty) {
    const p = this._plantAt(tx, ty);
    if (!p) return;
    // A pātōtara brought into fruit stands bare through the winter: tapped then, it shakes with a
    // frosty outline (no berries to grow now), as an unsprouted one does (_sproutTap).
    const season = this.seasonManager ? this.seasonManager.currentKey : 'summer';
    if (p.type === 'patotara' && p.sprouted && Plant.sproutsByHand('patotara') && !Plant.canSproutIn('patotara', season)) p.frostShake();
    else p.shake();
    if (audioManager && audioManager.playPlantRustle) audioManager.playPlantRustle();
    this.simulation.lurePlant(p);
    if (this.tutorial) this.tutorial.fireEvent(TUTORIAL_EVENTS.PLANT_TAPPED, { plant: p, type: p.type });
  }
  
  handleKey(key) {
    // The player's camera (userCamera levels): + and - step the zoom, 0 shows the whole land.
    if (this.userCameraOn()) {
      if (key === '+' || key === '=') { this.zoomStep(1); return; }
      if (key === '-' || key === '_') { this.zoomStep(-1); return; }
      if (key === '0') { if (this._zoomGoal() > 1.01) touchSound('tick'); this._huntCam = null; this.cameraTo({ zoom: 1 }, 30); return; }
    }

    // The 3D view's angle: A for its sliders, [ and ] to step it.
    if ((this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED) && VIEW_ANGLE.key(this, key)) return;

    // The pause card is up: Esc / Space / P / Enter close it (back to play, or to the tip that
    // paused the game) rather than reaching the tip or the world behind it.
    if (this._pauseCardUp() &&
        (key === 'Escape' || key === ' ' || key === 'p' || key === 'P' || key === 'Enter')) {
      this.togglePause();
      return;
    }
    // A tip has the game paused: Esc opens the pause card over it (resume / restart / exit).
    if (key === 'Escape' && this.state === GAME_STATE.PAUSED && this.tutorial &&
        this.tutorial._pausedByTutorial && !this.selectedPlaceable && !this.movingPlaceable) {
      this.togglePause();
      return;
    }

    // A box-style tutorial tip (not a banner, which closes itself) is advanced with Space or
    // Enter, like its Next button, rather than Space pausing/unpausing the sim behind it.
    const tut = this.tutorial;
    if ((key === ' ' || key === 'Enter') && tut && tut.active && tut.currentTip &&
        !tut.currentTip.banner) {
      touchSound('tick');
      tut.dismissCurrentTip();
      return;
    }

      if (key === 'r' || key === 'R') {
      if (this.state === GAME_STATE.WON || this.state === GAME_STATE.LOST) {
        touchSound('back');
        this._returnToMenuFromEnd();
      } else {
        if (this.currentLevel) touchSound('confirm');
        this._restartLevel();
      }
      return;
    }

    // The second screen: the whole land as a working drawing, in a tab of its own.
    if ((key === 'q' || key === 'Q') && (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED)) {
      SECOND_SCREEN.open();
      return;
    }

    if (key === 'd' || key === 'D') { CONFIG.debugMode = !CONFIG.debugMode; return; }

    // Debug: J toggles a chapter level's inspector (see ChapterRunner.renderInspector).
    if ((key === 'j' || key === 'J') && CONFIG.debugMode && this.chapters) {
      this.addNotification(this.chapters.toggleInspector() ? 'Chapter inspector ON' : 'Chapter inspector OFF', 'info');
      return;
    }

    // Free Play: export this run's season-by-season stats (.txt + .json). Works during
    // play, while paused, and on the game-over screen.
    if ((key === 'x' || key === 'X') && this.currentLevel && this.currentLevel.endless) {
      touchSound('press');
      this.exportFreeplayStats();
      return;
    }

    // Debug lenses: L toggles the overlay + its clickable legend (see mauri_lens.js).
    if (key === 'l' || key === 'L') {
      if (typeof Lens !== 'undefined') {
        const on = Lens.toggleMaster();
        touchSound('tick');
        this.addNotification(on ? 'Lens overlay ON' : 'Lens overlay OFF', 'info');
      }
      return;
    }

    if ((key === 'f' || key === 'F') &&
        (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED)) {
      this.toggleFullscreen();
      return;
    }

    if ((key === 'v' || key === 'V') &&
        (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED)) {
      this.toggleView3D();
      return;
    }

    // At Graphics: High, G turns the 3D land's look between Seasons and Tuhi (mauri_glstyles.js).
    if ((key === 'g' || key === 'G') && typeof GLStyle !== 'undefined' &&
        (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED)) {
      this._toggleHighStyle();
      return;
    }

    if (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.PAUSED) {
      const palette = this.activePlaceables || PLACEABLES;
      const paletteKeys = Object.keys(palette);
      const digit = (key >= '1' && key <= '9') ? parseInt(key, 10) - 1 : -1;
      if (digit >= 0 && digit < paletteKeys.length) {
        this.selectPlaceable(paletteKeys[digit]);
      } else switch (key) {
        case 'p': case 'P': case ' ':
          this.togglePause();
          break;
        case 'Escape':
          // Esc clears an in-progress move/placement if there is one; otherwise it
          // pauses (or unpauses) the game.
          if (this.movingPlaceable || this.selectedPlaceable) {
            if (this.selectedPlaceable) touchSound('back');   // the tool put away
            this.cancelMove();
            this.cancelPlacement();
          } else if (this.stormMode) {
            this.toggleStormMode(false);   // (then the Storms mode)
          } else {
            this.togglePause();
          }
          break;
        case 'h': case 'H':
          CONFIG.showHungerBars = !CONFIG.showHungerBars; touchSound('tick'); break;
      }
    }
    
    if ((key === 't' || key === 'T') && this.state === GAME_STATE.PLAYING) {
      if (this.tutorial && !this.tutorial.active) { touchSound('tick'); this.tutorial.toggle(); }
    }

    if (key === 'm' || key === 'M') {
      if (audioManager) { this.addNotification(audioManager.toggleMusic() ? 'Music enabled' : 'Music disabled', 'info'); touchSound('tick'); }
    }
    if (key === 'n' || key === 'N') {
      if (audioManager) { this.addNotification(audioManager.toggleAudio() ? 'Audio enabled' : 'Audio muted', 'info'); touchSound('tick'); }
    }
  }

  handleVisibilityChange(isVisible) {
    if (!audioManager) return;
    if (isVisible) {
      audioManager.unmute();
      if (this.state === GAME_STATE.PLAYING) audioManager.resumeBackground();
    } else {
      audioManager.mute();
    }
  }
}



// ============================================
// MAIN SKETCH
// ============================================
let game;

let _needsInitialResize = true;
// The p5 main canvas element, stored so scaleCanvasToFit can style THIS one.
let _mainCanvasEl = null;

function setup() {
  if (!audioManager) audioManager = initAudioManager();

  CONFIG.recalculateLayout(windowWidth, windowHeight);
  applySpriteSupersampleFromURL();   // sets CONFIG.spriteSupersample before the canvas is made

  pixelDensity(1); // must run BEFORE scaleCanvasToFit: it resets the canvas's inline CSS size.
                   // pixelDensity stays 1; we supersample manually (backing = logical × SS)
                   // so the terrain can opt out via the screen-size offscreen layer.
  const _ss = spriteSS();
  let cnv = createCanvas(Math.round(CONFIG.canvasWidth * _ss), Math.round(CONFIG.canvasHeight * _ss));
  _mainCanvasEl = (cnv && cnv.elt) ? cnv.elt : document.querySelector('canvas');
  cnv.style('display', 'block');
  document.body.style.margin = '0';
  document.body.style.overflow = 'hidden';
  document.body.style.background = '#19231e';

  scaleCanvasToFit();
  frameRate(60);
  textFont('OpenDyslexic');
  // Start the UI font's CSS face loading now, so the first frames that draw text have it.
  if (typeof document !== 'undefined' && document.fonts) document.fonts.load('16px OpenDyslexic').catch(() => {});
  // FreckleFace is drawn with the browser's text engine once its @font-face has loaded.
  useBrowserTextForFont(FreckleFace, 'FreckleFace-Regular');

  initCachedColors();
  initPlaceableColors();
  initPlantSprites(plantSprites);
  initPortraitPlantSprites(portraitPlantSprites);
  initializeRegistry();

  // WebGL renderer (GL_PORT.md §12): the whole GPU path (entity batch + GPU terrain/water &
  // ecology lighting). Bring the GL context up FIRST so the atlas build below can see whether
  // it's WebGL2 and alpha-bleed its pages for mipmapping. If GL is unavailable this falls back
  // to the 2D path.
  setRenderGL(resolveUseGLPreference(), false);
  // The 3D land's look (?style= or the saved choice; Classic without WebGL2). mauri_glstyles.js
  if (typeof GLStyle !== 'undefined') GLStyle.load();
  // Graphics (performance mode and the look) from the saved choice / URL / device (no write: an
  // untouched choice keeps following the device default).
  setGraphics(resolveGraphicsPreference(), false);
  VIEW_ANGLE.load();
  setRandomSeedOnRestart(resolveRestartSeedPreference(), false);

  // WebGL port (GL_PORT.md), Phase 1: consolidate every loaded sprite PNG into
  // shared GPU atlas pages now that preload() has resolved them all and the plant
  // sprite globals are wired. Transparent to the render code (mauri_spriteatlas.js);
  // a no-op if the module is absent or nothing is packable. On WebGL2 it also alpha-bleeds
  // each page so the mip chain built in GLBatch doesn't fringe downscaled sprites.
  if (typeof SpriteAtlas !== 'undefined') SpriteAtlas.build();

  PROGRESS.init();

  game = new Game();
  game.autoStartFromURL();
  SECOND_SCREEN.init();
  VIEW_ANGLE.listenSideButtons();

  document.addEventListener('visibilitychange', () => {
    if (game) game.handleVisibilityChange(!document.hidden);
  });
}

function windowResized() {
  // Hidden/collapsed (0×0) frame: keep the current layout; the resize on reveal redoes it.
  if (!(windowWidth > 0 && windowHeight > 0)) return;

  // Recalculate layout for actual window dimensions
  CONFIG.recalculateLayout(windowWidth, windowHeight);

  // Resize the p5 canvas to the new computed dimensions (backing = logical × SS). Round the
  // backing ONCE and share it with the GL canvas so a fractional SS (dynamic resolution) can
  // never leave the two layers a sub-pixel apart: GLBatch.W must equal the GL canvas's real
  // pixel width for the terrain's clip-space projection to line up.
  const _ss = spriteSS();
  const _bw = Math.round(CONFIG.canvasWidth * _ss);
  const _bh = Math.round(CONFIG.canvasHeight * _ss);
  resizeCanvas(_bw, _bh);

  // Apply CSS scaling to fill the window (uses the LOGICAL size, so the on-screen
  // footprint is unchanged; the extra backing pixels are the crispness)
  scaleCanvasToFit();

  // Keep the WebGL entity canvas matched to the backing resolution (GL_PORT.md).
  if (typeof GLBatch !== 'undefined' && GLBatch.enabled) {
    GLBatch.resize(_bw, _bh);
  }

  // Update UI panel positions if game is running
  if (game && game.ui) {
    game.ui.recalculate();
    game._updateViewTransform();
    game._resizeTerrainLayer();   // the screen-size terrain buffer follows the logical size
  }
}

function scaleCanvasToFit() {
  const cnv = _mainCanvasEl || document.querySelector('canvas');
  if (!cnv || !cnv.style) return;

  // CSS size uses the LOGICAL dimensions, so the on-screen footprint is unchanged
  // however large the backing canvas is (backing = logical × SS); the extra backing
  // pixels are what give the sprites their crispness.
  const cw = CONFIG.canvasWidth;
  const ch = CONFIG.canvasHeight;

  // Because we resize the canvas to match the window's aspect ratio,
  // the scale factor should be very close to uniform.
  // We use min() as a safety net against rounding.
  const scale = Math.min(windowWidth / cw, windowHeight / ch);

  cnv.style.width = (cw * scale) + 'px';
  cnv.style.height = (ch * scale) + 'px';
  cnv.style.position = 'absolute';
  cnv.style.left = ((windowWidth - cw * scale) / 2) + 'px';
  cnv.style.top = ((windowHeight - ch * scale) / 2) + 'px';

  // Match the stacked WebGL/terrain layers to the main canvas's on-screen box.
  if (typeof GLBatch !== 'undefined' && GLBatch.domStack) GLBatch.layout();
}

// Backing-canvas supersample factor, clamped. 1 = logical 1080; 2 = 2× sprites/HUD. The one
// place SS is read, so the clamp lives here. Sprites + HUD are ALWAYS drawn at this ceiling,
// never scaled by dynamic resolution, so the cast stays crisp. Load is shed from the terrain
// buffer instead (see updateDynamicResolution / CONFIG.terrainMaxSS).
function spriteSS() {
  return Math.max(1, Math.min(3,
    Math.round((typeof CONFIG !== 'undefined' && CONFIG.spriteSupersample) || 1)));
}

// Alias kept for callers that want the authored ceiling explicitly.
function spriteSSCeiling() { return spriteSS(); }

// Dynamic resolution controller: called once per frame from draw() when
// CONFIG.dynamicResolution is on. Steers the TERRAIN buffer's scale (CONFIG.terrainMaxSS)
// toward the load (down fast when the frame time is bad, up gently with headroom) while the
// sprites/HUD keep their full supersample. The terrain FBO reallocates to the new scale next
// frame (no canvas resize), and a cooldown + wide dead-band (13.5–20ms) stop it oscillating.
// perfFrameMs includes the GPU/composite time the CPU timers miss, so it's the signal to use.
function updateDynamicResolution() {
  if (!game) return;                                         // not in a live frame yet
  const now = (typeof millis === 'function') ? millis() : Date.now();
  if (now < dynResCooldownUntil) return;

  const cur = (typeof CONFIG !== 'undefined' && CONFIG.terrainMaxSS != null) ? CONFIG.terrainMaxSS : 1;
  const ceil = dynResTerrainMax();
  let target = cur;
  if (cur > ceil) {
    target = ceil;                                           // performance mode lowered the ceiling
  } else if (perfFrameMs > DYNRES_DOWN_MS && cur > DYNRES_TERRAIN_MIN) {
    target = Math.max(DYNRES_TERRAIN_MIN, cur - 0.25);       // shrink the terrain buffer
  } else if (perfFrameMs < DYNRES_UP_MS && cur < ceil) {
    target = Math.min(ceil, cur + 0.25);                     // grow it back
  }

  if (target !== cur) {
    CONFIG.terrainMaxSS = target;   // GLTerrain._prepareFBO resizes the buffer next frame
    dynResCooldownUntil = now + DYNRES_COOLDOWN;
    // Nudge the EMA so the change isn't immediately re-judged before it takes effect.
    perfFrameMs = (DYNRES_UP_MS + DYNRES_DOWN_MS) * 0.5;
    perfWorstMs = perfFrameMs;
  }
}

// ?sprites=1|2|3 startup override. Must run BEFORE createCanvas, since it sets the
// backing resolution.
function applySpriteSupersampleFromURL() {
  if (typeof window === 'undefined' || !window.location) return;
  const q = new URLSearchParams(window.location.search).get('sprites');
  if (q == null) return;
  const n = parseInt(q, 10);
  if (n >= 1 && n <= 3) {
    CONFIG.spriteSupersample = n;
    console.log(`[Render] sprite supersample ${n}× from URL`);
  }
}

// ---- WebGL renderer switch --------------------------------------------------------
// GL_PORT.md §12. One switch drives the whole GPU path (entity batch + GPU terrain/water &
// ecology lighting). GL is the out-of-box default; a ?render=2d dev override still wins.
const GL_DEFAULT_ON = true;
const GL_PREF_KEY = 'mauri_useGL';

function resolveUseGLPreference() {
  // GL is the sole renderer now (the graphics toggle was removed), so it's always on except
  // a `?render=2d` dev override and the automatic fallback if the context can't be created
  // (setRenderGL). The old localStorage menu choice is deliberately IGNORED, so a stale '0'
  // can't trap a session in the retired 2D path.
  try {
    const q = (typeof window !== 'undefined' && window.location)
      ? new URLSearchParams(window.location.search).get('render') : null;
    if (q === '2d' || q === 'canvas' || q === 'off') return false;
  } catch (_) {}
  return GL_DEFAULT_ON;
}

// Apply the renderer choice live. Lazily creates + mounts the GL context the first time
// it's turned on (so a Classic-2D session never spins one up), then just flips the
// enable flags. GPU terrain rides the same switch. `persist` writes the menu choice.
// Sets CONFIG.useGL to the ACHIEVED state (stays false if WebGL is unavailable).
function setRenderGL(on, persist = true) {
  on = !!on;
  if (persist) { try { localStorage.setItem(GL_PREF_KEY, on ? '1' : '0'); } catch (_) {} }
  if (typeof GLBatch === 'undefined') { CONFIG.useGL = false; return false; }

  if (on) {
    if (!GLBatch.gl) {
      // First enable this session: create the context at the backing resolution + mount.
      GLBatch.requested = true;
      const ss = (typeof spriteSS === 'function') ? spriteSS() : 1;
      if (!GLBatch.init(CONFIG.canvasWidth * ss, CONFIG.canvasHeight * ss)) { CONFIG.useGL = false; return false; }
      GLBatch.mount(_mainCanvasEl || document.querySelector('canvas'));
    } else {
      GLBatch.enabled = true; GLBatch.domStack = true;
    }
    if (typeof GLTerrain !== 'undefined') { GLTerrain.requested = true; GLTerrain.enabled = GLBatch.enabled; }
  } else {
    GLBatch.enabled = false; GLBatch.domStack = false;
    if (typeof GLTerrain !== 'undefined') GLTerrain.enabled = false;
  }
  CONFIG.useGL = !!(GLBatch.enabled);

  // The plan-oblique 3D view is a GL-only feature: the CPU relief bake is no longer maintained
  // (it renders flat and drops the billboarded cast), so Classic 2D is LOCKED to the top-down
  // view. Bind the view to the renderer here (Enhanced → 3D, Classic → 2D top-down), so
  // flipping the renderer also flips the view. _configureProjection mirrors this onto
  // Projection.relief.
  CONFIG.view3D = CONFIG.useGL;
  if (typeof game !== 'undefined' && game && game.terrain && game._configureProjection) {
    game._configureProjection();
  }
  return CONFIG.useGL;
}

function initializeRegistry() {
  REGISTRY.registerAnimalType('moa', {}, Moa);
  REGISTRY.registerAnimalType('eagle', {}, HaastsEagle);

  // Flighted birds: each its own base type + list (Simulation.otherEntities[key]), seeded
  // per level via initialEntityCounts and bred emergently, the way the moa are seeded (see
  // mauri_kereru.js / mauri_kokako.js). kea / kākā / kākāpō extend the same Kereru base.
  if (typeof Kereru !== 'undefined') {
    REGISTRY.registerAnimalType('kereru', {}, Kereru);
    REGISTRY.registerSpecies('kereru', 'kereru', KERERU_SPECIES);
  }
  if (typeof Kokako !== 'undefined') {
    REGISTRY.registerAnimalType('kokako', {}, Kokako);
    REGISTRY.registerSpecies('kokako', 'kokako', KOKAKO_SPECIES);
  }
  if (typeof Kea !== 'undefined') {
    REGISTRY.registerAnimalType('kea', {}, Kea);
    REGISTRY.registerSpecies('kea', 'kea', KEA_SPECIES);
  }
  if (typeof Kaka !== 'undefined') {
    REGISTRY.registerAnimalType('kaka', {}, Kaka);
    REGISTRY.registerSpecies('kaka', 'kaka', KAKA_SPECIES);
  }
  if (typeof Kakapo !== 'undefined') {
    REGISTRY.registerAnimalType('kakapo', {}, Kakapo);
    REGISTRY.registerSpecies('kakapo', 'kakapo', KAKAPO_SPECIES);
  }

  for (const [key, config] of Object.entries(MOA_SPECIES)) REGISTRY.registerSpecies(key, 'moa', config);
  for (const [key, config] of Object.entries(EAGLE_SPECIES)) REGISTRY.registerSpecies(key, 'eagle', config);
  for (const [key, config] of Object.entries(PLANT_TYPES)) REGISTRY.registerPlant(key, config);
  for (const [key, config] of Object.entries(PLACEABLES)) REGISTRY.registerPlaceable(key, config);
  for (const [key, config] of Object.entries(BIOMES)) REGISTRY.registerBiome(key, config);
  
  const issues = REGISTRY.validate();
  if (issues.length > 0) console.warn('Registry validation found issues:', issues);
  if (CONFIG.debugMode) console.log('Registry initialized:', REGISTRY.getSummary());
}

function draw() {
  // (This tab is hidden, and the second screen is keeping the game going: mauri_secondscreen.js.)
  if (SECOND_SCREEN.driving) { SECOND_SCREEN.step(game); return; }

  // On first frame, re-check dimensions in case setup() got stale values
  if (_needsInitialResize) {
    _needsInitialResize = false;
    // Short-edge model: compare BOTH dimensions (portrait varies height, landscape varies width).
    const expected = CONFIG.expectedCanvas(windowWidth, windowHeight);
    if (expected.width !== CONFIG.canvasWidth || expected.height !== CONFIG.canvasHeight) {
      windowResized(); // forces recalculate + resizeCanvas
    } else {
      scaleCanvasToFit(); // dimensions fine, but CSS scaling may have been reset
    }
  }

  const currentTime = millis();
  const rawFrameMs = currentTime - lastFrameTime;   // true frame time, pre-clamp
  deltaTime = constrain(rawFrameMs, 1, 100);
  lastFrameTime = currentTime;
  deltaMultiplier = deltaTime / TARGET_FRAME_TIME;

  updateFPS();

  // Honest frame-cost EMAs (skip the first frame's bogus huge delta). perfFrameMs
  // is the real cost; perfUpdate/RenderMs are filled from last frame's CPU spans
  // below, so `hidden = frame − update − render` is the GPU/composite time the
  // debug Update/Render numbers can't see. Dynamic resolution reads perfFrameMs.
  if (rawFrameMs > 0 && rawFrameMs < 1000) {
    perfFrameMs += (rawFrameMs - perfFrameMs) * PERF_EMA;
    perfWorstMs = Math.max(rawFrameMs, perfWorstMs * PERF_WORST_DECAY);
  }
  if (typeof CONFIG !== 'undefined' && CONFIG.dynamicResolution) updateDynamicResolution();

  if (typeof BENCHMARK !== 'undefined') BENCHMARK.tick();

  // mouseX/mouseY are in BACKING pixels (logical × SS); all hit-testing/hover is in
  // 1080-space, so convert to logical for the whole frame and restore after. p5 only
  // refreshes these on movement, so dividing in place would compound on a still frame.
  const _ss = spriteSS();
  const _mbx = mouseX, _mby = mouseY;
  if (_ss !== 1) { mouseX = _mbx / _ss; mouseY = _mby / _ss; }

  const _dbg = CONFIG.debugMode;
  const t0 = _dbg ? performance.now() : 0;
  game.update(deltaMultiplier);
  // Fast-forward: advance the sim a second time this frame (2× progression). A second normal
  // step keeps each tick the usual size — steadier for the stochastic behaviours than one
  // double-length step. Only while actually playing, so it never fights pause, and not while the
  // view is crossing to the next year's quadrant: that keeps its own pace.
  if (game.fastForward && game.state === GAME_STATE.PLAYING && !game.viewMoving()) game.update(deltaMultiplier);
  const t1 = _dbg ? performance.now() : 0;

  // Split-resolution: a single scale(SS) lets every drawer keep authoring in 1080-space
  // and land on the high-res backing (sprites + HUD gain the resolution). The terrain
  // opts out inside Game.render() (composited at screen res and blitted up as one quad).
  // background() in render() ignores the transform, so it still clears the whole canvas.
  push();
  if (_ss !== 1) scale(_ss);
  game.render();
  const t2 = _dbg ? performance.now() : 0;

  // (The old Free Play climate gauge was removed; the season/year ring now carries the year
  // and season, and the mast is signalled by the mast-goal panel and the onset notification.)

  // Debug lenses: screen-space legend (clickable) + per-lens readouts, over the HUD.
  if (typeof Lens !== 'undefined' && game) Lens.renderScreen(game);
  // A chapter level's inspector (debug mode, J), beside the lens legend.
  if (game && game.chapters) game.chapters.renderInspector();

  if (_dbg) {
    // Feed the CPU-span EMAs so "Hidden" (the GPU/composite time the Update/Render
    // numbers can't see) reads stably: Hidden = real frame − update − render.
    perfUpdateMs += ((t1 - t0) - perfUpdateMs) * PERF_EMA;
    perfRenderMs += ((t2 - t1) - perfRenderMs) * PERF_EMA;
    const hidden = Math.max(0, perfFrameMs - perfUpdateMs - perfRenderMs);
    fill(255);
    smallTextSize(10);
    text(`Update: ${(t1-t0).toFixed(1)}ms  (CPU sim)`, 85, 38);
    text(`Render: ${(t2-t1).toFixed(1)}ms  (CPU submit)`, 85, 52);
    // The honest frame cost + the hidden GPU/composite share. If Frame ≫ Update+
    // Render, you are GPU/fill-rate bound (try ?sprites=1 or dynamic resolution).
    fill(perfFrameMs <= 18 ? 255 : (perfFrameMs <= 26 ? [255, 220, 120] : [255, 130, 130]));
    text(`Frame:  ${perfFrameMs.toFixed(1)}ms  (${(1000/perfFrameMs).toFixed(0)}fps)`, 85, 66);
    text(`Hidden: ${hidden.toFixed(1)}ms  (GPU+composite)`, 85, 80);
    text(`Worst:  ${perfWorstMs.toFixed(1)}ms`, 85, 94);
    fill(255);
    text(`Sprites @${_ss}×  Terrain @${(CONFIG.terrainMaxSS ?? 1).toFixed(2)}×`, 85, 112);
    text(`Canvas: ${CONFIG.canvasWidth}×${CONFIG.canvasHeight}   v${CONFIG.version}`, 85, 126);
    // Audio health: source-node count (climbs → the late-session drop-out) + context state.
    // Watch this over a long free-play run; nodes should hover low and ctx stay 'running'.
    if (audioManager && audioManager.getDiagnostics) {
      const ad = audioManager.getDiagnostics();
      const audioBad = ad.nodes > 40 || ad.ctxState !== 'running';
      fill(audioBad ? [255, 130, 130] : 255);
      text(`Audio:  ${ad.nodes} nodes  ${ad.ctxState}  (v${ad.voices}/f${ad.fading})`, 85, 140);
    }
    renderFPSCounter();
  }
  pop();

  if (_ss !== 1) { mouseX = _mbx; mouseY = _mby; }
}

function updateFPS() {
  fpsHistory.push(1000 / deltaTime);
  if (fpsHistory.length > FPS_HISTORY_SIZE) fpsHistory.shift();
  
  let sum = 0;
  for (let i = 0; i < fpsHistory.length; i++) sum += fpsHistory[i];
  currentFPS = sum / fpsHistory.length;
}

function renderFPSCounter() {
  push();
  fill(0, 0, 0, 150);
  noStroke();
  rect(5, 5, 70, 20, 4);
  
  fill(currentFPS >= 55 ? [100, 255, 100] : (currentFPS >= 30 ? [255, 255, 100] : [255, 100, 100]));
  smallTextSize(12);
  textAlign(LEFT, CENTER);
  textFont('monospace');
  text(`FPS: ${currentFPS.toFixed(1)}`, 10, 15);
  pop();
}

// Touch input (iPad / touchscreens). Without a touchStarted(), p5 only sees a tap through the
// browser's EMULATED mousedown, which iOS fires late (after touchend) and often swallows
// (double-tap-zoom detection, hover emulation): the "have to tap twice" bug. Handle the touch
// directly and preventDefault it so no emulated mouse events follow. The press lands on
// touchstart so touch-and-hold-to-move still sees mouseIsPressed for the whole hold.
let _lastTouchMs = -Infinity;
function touchStarted(e) {
  // Only taps on the game's canvases; leave any other page element's touches alone.
  if (!e || !e.target || e.target.tagName !== 'CANVAS') return;
  _lastTouchMs = performance.now();
  // Extra fingers don't click (p5 tracks touches[0] as the pointer).
  if (!(e.touches && e.touches.length > 1)) _handlePress();
  return false;
}
function touchEnded(e) {
  // p5 sets an internal `touchstart` flag after touchStarted() that only a later mousedown
  // clears, so on a hybrid touch + mouse device every real click after a tap would be dropped.
  if (typeof p5 !== 'undefined' && p5.instance) p5.instance.touchstart = false;
  // touchend (not touchstart) is what iOS counts as a user gesture for audio, so unlock here.
  if (audioManager && audioManager.unlockFromGesture) audioManager.unlockFromGesture();
  if (e && e.target && e.target.tagName === 'CANVAS') {
    // The last finger up ends the press: a drag from the toolbar drops where it lifted (p5
    // leaves mouseX/mouseY at the last touchmove).
    if (!(e.touches && e.touches.length)) { _lastTouchMs = performance.now(); _handleRelease(); }
    return false;
  }
}
// A finger dragging on the canvas (a tool on its way to the map) must not scroll or bounce the
// page. p5 also routes mouse drags here, harmlessly.
function touchMoved(e) {
  // On the level select a finger drag scrolls the column of boxes.
  if (game && game.state === GAME_STATE.LEVEL_SELECT && e && e.touches && e.touches.length === 1) {
    game._menuScrollTarget = (game._menuScrollTarget || 0) - (mouseY - pmouseY) / spriteSS();
  }
  if (e && e.target && e.target.tagName === 'CANVAS') return false;
}

function mousePressed() {
  // A browser that still emulates a mousedown after a handled tap would double-fire it.
  if (performance.now() - _lastTouchMs < 800) return;
  // p5 also keeps a `touchend` flag that swallows every mouseup until a mousedown clears it;
  // clear it for this real press so its release still reaches mouseReleased (hybrid devices).
  if (typeof p5 !== 'undefined' && p5.instance) p5.instance.touchend = false;
  // A mouse press is a user gesture too: let the streamed audio (music, species voices) start
  // on browsers that want one per element (Safari), as touchEnded does for touch.
  if (audioManager && audioManager.unlockFromGesture) audioManager.unlockFromGesture();
  _handlePress();
}
function mouseReleased() {
  if (performance.now() - _lastTouchMs < 800) return;   // a tap's emulated mouseup
  _handleRelease();
}
function _handleRelease() {
  const s = spriteSS();
  if (game) game.handleRelease(mouseX / s, mouseY / s);
}
function _handlePress() {
  // mouseX/mouseY are in BACKING pixels (logical × SS); hit-testing is in 1080-space.
  const s = spriteSS();
  const mx = mouseX / s, my = mouseY / s;
  // A new press: forget any drag whose release never arrived (let go outside the window).
  if (game) { game._toolDrag = null; game._moveDrag = null; game._savePress = null; }
  // The field guide is a page beside the species list, not a modal; its clicks route through
  // GameUI (handleSidebarClick / handleFullscreenClick), so it no longer intercepts clicks
  // here. Non-modal Nest Raid panel: consume only clicks that land ON the panel; anything
  // else falls through to the game so the play area stays interactive.
  if (game && game._raidPanelOpen && game._raidPanelClick(mx, my)) return;
  game.handleClick(mx, my);
}
function keyPressed() {
  // Gamewide field guide: E toggles it; while open it consumes only Esc and lets gameplay
  // keys through (the sim keeps running behind it).
  if (game && game.encyclopedia && game.encyclopedia.handleGlobalKey(key, game)) return;
  game.handleKey(key);
}
function mouseWheel(e) {
  const s = spriteSS();
  // Scroll the field guide's page only when the pointer is actually over it.
  if (game && game.encyclopedia && game.encyclopedia.open &&
      game.encyclopedia.pointerOverPanel(mouseX / s, mouseY / s)) {
    game.encyclopedia.handleWheel(e.delta);
    return false;
  }
  // The level select's column of boxes scrolls (clamped in renderLevelSelect).
  if (game && game.state === GAME_STATE.LEVEL_SELECT) {
    game._menuScrollTarget = (game._menuScrollTarget || 0) + e.delta;
    return false;
  }
  // The player's camera: the wheel zooms about the pointer (userCamera levels).
  if (game && game.zoomWheel && game.zoomWheel(e.delta, mouseX / s, mouseY / s)) return false;
}