// ============================================
// LEVEL COUNTDOWN PIE - tunables
// A small pie right of the TIME panel: a full disc eaten away clockwise from 12
// o'clock as the level runs, empty at the end. Shows proportion remaining only.
// ============================================
const LEVEL_CLOCK = {
  enabled: true,        // false = no dial drawn, and no layout space reserved
  size: 70,             // outer diameter (px); also the width it claims in the top bar
  gap: 10,              // spacing between the TIME panel and the dial

  // Levels declare their length as `timeLimit` in frames. Last-resort fallback in seconds;
  // leave null so an unresolved level draws no pie.
  fallbackSeconds: null,

  // Urgency thresholds, as a FRACTION of the level still remaining
  warnAt: 0.25,         // amber at or below this (last 60s of a 4:00 level)
  dangerAt: 0.10,       // red + pulsing at or below this (last 24s of 4:00)
  pulseHz: 2.0,         // pulse speed (cycles/sec) inside the danger band

  // Colours [r, g, b]
  calmColor: [140, 220, 170],
  warnColor: [235, 190, 90],
  dangerColor: [235, 100, 90],
  spentColor: [28, 42, 34, 200],   // the disc left behind as the wedge retreats
  faceStroke: [70, 110, 80],       // outer ring

  // Show the remaining mm:ss in the middle of the dial once inside warnAt
  showNumbersWhenLow: true
};

// ============================================
// HUD ELEMENT CACHE
// The HUD is drawn from scratch every frame through p5's 2D calls, and every rounded rect,
// arc, stroke and vector icon in it is its own canvas draw. Integrated GPUs (Chrome draws
// canvas 2D on the GPU) and tablets (Safari draws it on the CPU) pay for each of them every
// frame: the toolbar, species rows and dials cost ~10 ms of a ~30 ms early Free Play frame on
// an Iris Xe. They change only now and then, so each is drawn once into its own offscreen
// canvas and blitted, and redrawn only when its signature (a string of everything that
// changes how it looks) changes. ?hudcache=0 draws everything live, for comparisons.
// ============================================
// The toolbar's morph (UI._morphToolbar): the time constant of its easing, in ms (about 95% of
// the way in three of these), and the size a button grows in from or shrinks away to.
const UI_MORPH_MS = 120;
const UI_MORPH_SMALL = 0.55;

// How far an easing with time constant `ms` goes this frame (0..1), whatever the frame rate.
function hudEase(ms) { return 1 - Math.exp(-Math.min(200, deltaTime || 16) / ms); }

// What a tip can point at that is in the part of the right-hand column that slides away
// (GameUI._renderColumn). The goals stay.
const COLUMN_TARGETS = new Set(['focusSpecies', 'offFocusSpecies', 'populationPanel', 'sidebar']);
// How much of a docked population row, from its left, is its picture (GameUI.handleSidebarClick).
const ROW_PICTURE_W = 34;

const HudCache = {
  enabled: !(typeof location !== 'undefined' && /[?&]hudcache=0(&|$)/.test(location.search)),
  _entries: new Map(),
  // Bumped whenever the page finishes loading a font: a canvas that draws text in a face that
  // isn't loaded yet gets a fallback font, which a cached element would otherwise keep.
  _fontGen: 0,
  _fontWatch: false,

  // Draw an element through the cache. (x, y, w, h) must bound everything drawFn paints, in
  // canvas (1080-space) coordinates; sig must change whenever the element's look does.
  draw(key, x, y, w, h, sig, drawFn) {
    if (!this.enabled || typeof createGraphics !== 'function') { drawFn(); return; }
    if (!this._fontWatch && typeof document !== 'undefined' && document.fonts) {
      this._fontWatch = true;
      document.fonts.addEventListener('loadingdone', () => { this._fontGen++; });
    }
    const ss = (typeof spriteSS === 'function') ? spriteSS() : 1;
    const bx = Math.floor(x), by = Math.floor(y);
    const bw = Math.max(1, Math.ceil(x + w) - bx), bh = Math.max(1, Math.ceil(y + h) - by);
    const fullSig = `${sig}#${bx},${by},${bw},${bh}@${ss}f${this._fontGen}`;
    let e = this._entries.get(key);
    if (!e || e.sig !== fullSig) {
      const pw = bw * ss, ph = bh * ss;
      if (!e || e.g.width !== pw || e.g.height !== ph) {
        if (e) freeGraphics(e.g);
        const g = createGraphics(pw, ph);
        g.pixelDensity(1);
        e = { g, sig: null };
        this._entries.set(key, e);
      }
      e.g.clear();
      // Same backing scale and pixel grid as the main canvas, so the blit lands 1:1.
      drawIntoGraphics(e.g, () => {
        push();
        scale(ss);
        translate(-bx, -by);
        drawFn();
        pop();
      });
      e.sig = fullSig;
    }
    push();
    imageMode(CORNER);
    noTint();
    image(e.g, bx, by, bw, bh);
    pop();
  },

  // Free every cached element (a new level builds a new HUD).
  clear() {
    for (const e of this._entries.values()) freeGraphics(e.g);
    this._entries.clear();
  }
};

// Run fn with p5's global drawing calls aimed at the p5.Graphics g rather than the main canvas
// (the HUD draws through the globals). The main renderer's current style is copied across
// first, so whatever an element inherits (font, fill, alignment, modes) draws the same as live.
const _HUD_STYLE_KEYS = ['_doStroke', '_strokeSet', '_doFill', '_fillSet', '_tint', '_imageMode',
  '_rectMode', '_ellipseMode', '_textFont', '_textLeading', '_leadingSet', '_textSize',
  '_textAlign', '_textBaseline', '_textStyle', '_textWrap', '_cachedFillStyle', '_cachedStrokeStyle'];

function drawIntoGraphics(g, fn) {
  const inst = p5.instance;
  const main = inst._renderer, gr = g._renderer;
  for (const k of _HUD_STYLE_KEYS) gr[k] = main[k];
  const mc = main.drawingContext, gc = gr.drawingContext;
  gc.fillStyle = mc.fillStyle; gc.strokeStyle = mc.strokeStyle; gc.lineWidth = mc.lineWidth;
  gc.lineCap = mc.lineCap; gc.lineJoin = mc.lineJoin; gc.font = mc.font;
  gc.textAlign = mc.textAlign; gc.textBaseline = mc.textBaseline;
  const prevWinRenderer = window._renderer, prevWinCtx = window.drawingContext, prevCtx = inst.drawingContext;
  inst._renderer = gr; window._renderer = gr;
  inst.drawingContext = gc; window.drawingContext = gc;
  try {
    fn();
  } finally {
    inst._renderer = main; window._renderer = prevWinRenderer;
    inst.drawingContext = prevCtx; window.drawingContext = prevWinCtx;
  }
}

// ============================================
// GAME UI CLASS - Responsive layout support
// ============================================
class GameUI {
  constructor(config, terrain, simulation, mauri, game, seasonManager) {
    this.config = config;
    this.terrain = terrain;
    this.simulation = simulation;
    this.mauri = mauri;
    this.game = game;
    this.seasonManager = seasonManager;

    // Message feed for sidebar
    this.messageFeed = [];
    this.maxMessages = 15;

    // Hover state
    this.hoveredTool = null;

    // Default colors in case CACHED_COLORS aren't set
    this._defaultPanelBg = [25, 35, 30, 240];
    this._defaultPanelBorder = [60, 90, 70];
    this._defaultPanelHeader = [45, 75, 55];

    // Build all layout positions from current CONFIG
    this.recalculate();
  }

  /**
   * Recalculate all panel bounds and layout positions from current CONFIG.
   * Call this after CONFIG.recalculateLayout() runs, or whenever the
   * canvas/game area dimensions change.
   */
  recalculate() {
    const config = this.config;

    // Panel bounds
    this.topBar = {
      x: 0,
      y: 0,
      width: config.canvasWidth,
      height: config.topBarHeight
    };

    this.bottomBar = {
      x: 0,
      y: config.gameAreaY + config.gameAreaHeight,
      width: config.gameAreaWidth,
      height: config.bottomBarHeight
    };

    this.sidebar = {
      x: config.rightSidebarX,
      y: 0,
      width: config.rightSidebarWidth,
      height: config.canvasHeight
    };

    // Toolbar Y position within bottom bar
    this.toolbarY = this.bottomBar.y + 20;

    // Recalculate all element positions
    this._calculateLayoutPositions();
  }

  _calculateLayoutPositions() {
    const gameAreaWidth = this.config.gameAreaWidth;
    const gameAreaCenter = gameAreaWidth / 2;

    // Top bar element sizes
    const mauriWidth = 180;
    const seasonWidth = 280;
    const timerWidth = 120;
    const elementSpacing = 30;

    // The TIME panel and the countdown dial travel together as one block, so
    // the centring maths below only ever sees a single (wider) timer element.
    const clockGap = LEVEL_CLOCK.enabled ? LEVEL_CLOCK.gap : 0;
    const clockWidth = LEVEL_CLOCK.enabled ? LEVEL_CLOCK.size : 0;
    const timerBlockWidth = timerWidth + clockGap + clockWidth;

    // Total width of top bar elements
    const topBarElementsWidth = mauriWidth + seasonWidth + timerBlockWidth + (elementSpacing * 2);

    // If game area is too narrow, compress spacing
    let adjustedSpacing = elementSpacing;
    if (topBarElementsWidth > gameAreaWidth - 120) {
      // Leave room for pause button; compress element spacing
      const available = gameAreaWidth - 120 - mauriWidth - seasonWidth - timerBlockWidth;
      adjustedSpacing = Math.max(10, available / 2);
    }

    const adjustedTotalWidth = mauriWidth + seasonWidth + timerBlockWidth + (adjustedSpacing * 2);
    const topBarStartX = (gameAreaWidth - adjustedTotalWidth) / 2;

    // Store calculated positions for top bar
    this.layout = {
      // Top bar elements (centered in game area)
      mauriX: topBarStartX,
      seasonX: topBarStartX + mauriWidth + adjustedSpacing,
      timerX: topBarStartX + mauriWidth + seasonWidth + (adjustedSpacing * 2),
      clockX: topBarStartX + mauriWidth + seasonWidth + (adjustedSpacing * 2) +
              timerWidth + clockGap,

      // Control-button size; the four buttons are positioned below as a 2×2 top-left square.
      pauseBtnX: 14,
      pauseBtnY: 20,
      pauseBtnSize: 70,

      // Migration hint (centered, proportional to game area)
      migrationHintWidth: Math.min(1000, gameAreaWidth - 100),
      migrationHintX: (gameAreaWidth - Math.min(1000, gameAreaWidth - 100)) / 2,

      // Bottom bar toolbar. Count the level's active palette, not the global PLACEABLES
      // catalog (which holds tools from other levels, so its length would misplace the row).
      toolbarBtnSize: 84,
      toolbarSpacing: 100,
      toolbarGroupGap: 16,   // extra space between fauna groups
      toolbarBtnCount: Object.keys((this.game && this.game.activePlaceables) || PLACEABLES).length,

      // Sidebar content padding and panel width
      sidebarPadding: 15,
      sidebarPanelWidth: this.sidebar.width - 30
    };

    // Top-right dials: the season/year RING, and (endless only) the ecosystem dial (avg pop /
    // balance) to its right. They line up against the right edge of the game area, so they sit
    // next to the goals and populations in the sidebar.
    const _endlessHud = !!(this.game && this.game.currentLevel && this.game.currentLevel.endless);
    this.layout.ringR = 78;
    this.layout.popDialR = 56;
    const _dialRight = gameAreaWidth - 24;   // right edge of the rightmost dial
    this.layout.popDialCX = _dialRight - this.layout.popDialR;
    this.layout.ringCX = _endlessHud
      ? this.layout.popDialCX - this.layout.popDialR - 26 - this.layout.ringR
      : _dialRight - this.layout.ringR;
    this.layout.ringCY = 20 + this.layout.ringR;
    this.layout.popDialCY = this.layout.ringCY;

    // The Mauri dial sits just left of the toolbar buttons (mauri pays for the tools), and
    // the two are centred together as one group. Its x is set once the row is sized, below.
    this.layout.mauriRingR = 56;
    const _ringSpan = this.layout.mauriRingR * 2 + 24;   // the dial plus its gap to the row

    // If sidebar is narrower, shrink toolbar buttons slightly to fit
    // (toolbar is in the game area, not sidebar, but this keeps proportions)
    if (gameAreaWidth < 1200) {
      this.layout.toolbarBtnSize = 76;
      this.layout.toolbarSpacing = 88;
      this.layout.toolbarGroupGap = 14;
    }

    // A long palette (Free Play years) on a narrow game area: shrink the row uniformly
    // until it fits, rather than running off the edge.
    let _slots = this._toolbarSlotOffsets();
    const _rowWidth = (s) => s.length ? s[s.length - 1] + this.layout.toolbarBtnSize : 0;
    // Room for the row: the game area, less margins and the Mauri dial beside it.
    const _rowMinX = 20 + _ringSpan;
    // (The STORMS circle, on levels that have one, sits just right of the row: _stormsCircle.)
    const _stormSpan = () => this._hasStormsButton() ? this.layout.toolbarBtnSize + 24 : 0;
    const _rowMax = gameAreaWidth - 20 - _rowMinX - _stormSpan();
    if (_rowWidth(_slots) > _rowMax) {
      const k = _rowMax / _rowWidth(_slots);
      this.layout.toolbarBtnSize = Math.floor(this.layout.toolbarBtnSize * k);
      this.layout.toolbarSpacing = Math.floor(this.layout.toolbarSpacing * k);
      this.layout.toolbarGroupGap = Math.floor(this.layout.toolbarGroupGap * k);
      _slots = this._toolbarSlotOffsets();
    }

    // Toolbar start: the dial + row group centred in the game area.
    const toolbarTotalWidth = _rowWidth(_slots);
    this.layout.toolbarStartX = Math.max(_rowMinX, (gameAreaWidth - _ringSpan - toolbarTotalWidth - _stormSpan()) / 2 + _ringSpan);

    // Selected tool info panel, right of the docked row. When the centred row leaves no
    // room for it, slide the row left (as far as the margin allows) so the two don't overlap.
    this.layout.selectedToolW = 300;
    const _infoGap = 32;
    const _overflow = this.layout.toolbarStartX + toolbarTotalWidth + _stormSpan() + _infoGap +
                      this.layout.selectedToolW - (gameAreaWidth - 20);
    if (_overflow > 0) {
      this.layout.toolbarStartX = Math.max(_rowMinX, this.layout.toolbarStartX - _overflow);
    }
    this.layout.selectedToolX = this.layout.toolbarStartX + toolbarTotalWidth + _stormSpan() + _infoGap;
    // The Mauri dial, level with the buttons just left of the row.
    this.layout.mauriRingCX = this.layout.toolbarStartX - 24 - this.layout.mauriRingR;
    this.layout.mauriRingCY = this.toolbarY + this.layout.toolbarBtnSize / 2;

    // Event log and species panel heights scale with sidebar width
    // Wider sidebar = can show more; narrower = show less
    const sidebarScale = this.sidebar.width / 560; // 560 is the 16:9 baseline
    // Panel heights grow with the small-text bump so their content keeps fitting:
    // one lineHeight per log message, two per stat row.
    this.layout.eventLogHeight = Math.round(280 * sidebarScale) + SMALL_TEXT_BUMP * 7;
    this.layout.speciesPanelHeight = Math.round(240 * sidebarScale) + SMALL_TEXT_BUMP * 10;
    this.layout.eventLogMaxMessages = sidebarScale >= 1 ? 7 : 5;

    this.layout.toolbarTotalWidth = toolbarTotalWidth;

    // Control buttons in the top-LEFT corner: fullscreen in the corner itself, pause +
    // fast-forward (paired playback controls) in a row under it. The docked top bar and the
    // fullscreen overlay use the SAME places, so the controls never move between views.
    const _btnBs = this.layout.pauseBtnSize, _btnGap = 10, _btnOX = 14, _btnOY = 20;
    this.layout.fsBtnX    = _btnOX;                    this.layout.fsBtnY    = _btnOY;
    this.layout.pauseBtnX = _btnOX;                    this.layout.pauseBtnY = _btnOY + _btnBs + _btnGap;
    this.layout.ffBtnX    = _btnOX + _btnBs + _btnGap; this.layout.ffBtnY    = _btnOY + _btnBs + _btnGap;
    // The zoom pair (levels with the player's camera) sits under those, over the top-left
    // corner of the land, in the same spot docked or fullscreen: "-" then "+".
    this.layout.zoomOutX = _btnOX; this.layout.zoomInX = _btnOX + _btnBs + _btnGap;
    this.layout.zoomY = _btnOY + (_btnBs + _btnGap) * 2;

    // Fullscreen overlay HUD layout: the top-bar essentials, fullscreen/pause buttons and
    // goals panel sit exactly where they do in the docked full UI, so nothing jumps when
    // toggling fullscreen (which only changes the view transform). The species list sits
    // below the goals panel (_renderColumn); the placeables toolbar runs along the bottom.
    const contentY = 20; // matches renderTopBar's docked contentY
    this.layout.fs = {
      stripY: contentY,
      btnY: this.layout.pauseBtnY,
      btnSize: this.layout.pauseBtnSize,
      // Top-bar elements at their docked positions (centred in the game area).
      mauriX: this.layout.mauriX,
      seasonX: this.layout.seasonX,
      timerX: this.layout.timerX,
      clockX: this.layout.clockX,
      ringCX: this.layout.ringCX,
      ringCY: this.layout.ringCY,
      ringR: this.layout.ringR,
      mauriRingCX: this.layout.mauriRingCX,
      mauriRingCY: this.layout.mauriRingCY,
      mauriRingR: this.layout.mauriRingR,
      popDialCX: this.layout.popDialCX,
      popDialCY: this.layout.popDialCY,
      popDialR: this.layout.popDialR,
      fsBtnX: this.layout.fsBtnX,
      pauseBtnX: this.layout.pauseBtnX,
      // Goals in the same spot as the docked sidebar's goals panel (top of the
      // right sidebar column).
      goalsX: this.config.rightSidebarX + this.layout.sidebarPadding,
      goalsY: this.layout.sidebarPadding,
      toolbarStartX: (this.config.canvasWidth - toolbarTotalWidth) / 2,
      toolbarY: this.config.canvasHeight - this.layout.toolbarBtnSize - 35
    };

    const fs = this.layout.fs;
    const bs = fs.btnSize;

    // Fullscreen: the Mauri dial just left of the toolbar row, the pair centred together;
    // the season / avg-pop dials lined up just left of the goals panel.
    fs.toolbarStartX = Math.max(20 + _ringSpan, (this.config.canvasWidth - _ringSpan - toolbarTotalWidth - _stormSpan()) / 2 + _ringSpan);
    fs.mauriRingCX = fs.toolbarStartX - 24 - fs.mauriRingR;
    fs.mauriRingCY = fs.toolbarY + this.layout.toolbarBtnSize / 2;
    const _fsDialRight = fs.goalsX - 12 - 16;   // the goals panel's backing reaches 12px left of goalsX
    fs.popDialCX = _fsDialRight - fs.popDialR;
    fs.ringCX = _endlessHud ? fs.popDialCX - fs.popDialR - 26 - fs.ringR : _fsDialRight - fs.ringR;

    // Buttons: in the SAME places as the docked top bar's.
    fs.fsBtnX    = this.layout.fsBtnX;    fs.fsBtnY    = this.layout.fsBtnY;
    fs.pauseBtnX = this.layout.pauseBtnX; fs.pauseBtnY = this.layout.pauseBtnY;
    fs.ffBtnX    = this.layout.ffBtnX;    fs.ffBtnY    = this.layout.ffBtnY;
    const sqRight  = fs.ffBtnX + bs;      // right edge of the buttons
    const sqBottom = fs.ffBtnY + bs;      // ...and their bottom edge

    // Portrait: the dial cluster + goals panel fill most of the narrow width, so the circular
    // readouts (with the mast bar under them) are recentred in the canvas, clamped to clear the
    // buttons (left) and the goals panel (right). Landscape leaves the dials game-area-
    // centred (ample room).
    if (this.config.portrait) {
      // The dial cluster sits against the goals panel, but never over the buttons.
      const pad = 14;
      const cLeft0 = fs.ringCX - fs.ringR;
      const cRight0 = _endlessHud ? (fs.popDialCX + fs.popDialR) : (fs.ringCX + fs.ringR);
      const half = (cRight0 - cLeft0) / 2;
      const minC = sqRight + pad + half;
      const maxC = fs.goalsX - pad - half;
      const center = Math.max(minC, maxC);
      const shift = Math.round(center - (cLeft0 + cRight0) / 2);
      fs.ringCX += shift;
      if (_endlessHud) fs.popDialCX += shift;
    }

    // HUD click-swallow rects: the buttons' two rows + the dial/mast strip, so taps on chrome
    // don't drop items on the map beneath.
    const cLeft = fs.ringCX - fs.ringR;
    const cRight = _endlessHud ? (fs.popDialCX + fs.popDialR) : (fs.ringCX + fs.ringR);
    const dialsBottom = Math.max(fs.ringCY + fs.ringR, _endlessHud ? (fs.popDialCY + fs.popDialR) : 0);
    const mr = fs.mauriRingR;
    fs.hudSwallow = [
      { x: 0, y: fs.stripY, w: fs.fsBtnX + bs + 6, h: bs + 6 },
      { x: 0, y: fs.pauseBtnY - 4, w: sqRight + 6, h: (sqBottom - fs.pauseBtnY) + 10 },
      { x: cLeft - 6, y: fs.stripY, w: (cRight - cLeft) + 12, h: (dialsBottom + 74) - fs.stripY },
      { x: fs.mauriRingCX - mr - 6, y: fs.mauriRingCY - mr - 6, w: mr * 2 + 12, h: mr * 2 + 12 }
    ];
    fs.mauriX = 0;   // vestigial after the relayout; kept defined for any old readers
  }

  // Height of the goals panel. Module levels show one goal at a time in a larger panel
  // (see renderGoalsPanel); other levels list them all.
  goalsPanelHeight() {
    return this._singleGoalMode() ? 84 : 30 + this.game.goals.length * 26;
  }

  _singleGoalMode() { return !!this.game.module; }

  // Safe color getters
  _getPanelBg() {
    return CACHED_COLORS.panelBg || this._defaultPanelBg;
  }

  _getPanelBorder() {
    return CACHED_COLORS.panelBorder || this._defaultPanelBorder;
  }

  _getPanelHeader() {
    return CACHED_COLORS.panelHeader || this._defaultPanelHeader;
  }

  addMessage(text, type = 'info') {
    this.messageFeed.unshift({
      text: text,
      type: type,
      time: this.game.playTime,
      alpha: 255
    });

    if (this.messageFeed.length > this.maxMessages) {
      this.messageFeed.pop();
    }
  }

  // ==========================================
  // INPUT HANDLING
  // ==========================================

  handleClick(mx, my) {
    // The zoom pair and the following chip sit in the same spot docked or fullscreen.
    if (this.handleZoomClick(mx, my)) return true;
    // ...as do the Storms and Follow buttons, at the bottom left of the land.
    if (this.handleModeClick(mx, my)) return true;
    // So do the panels over the land: the mast bar and who goes on next summer.
    if (this._overHudExtra(mx, my)) return true;

    // Fullscreen overlay HUD gets its own hit-testing
    if (this.config.fullscreen) {
      return this.handleFullscreenClick(mx, my);
    }

    // Check fullscreen / pause / fast-forward button clicks first (top bar area)
    if (my >= this.topBar.y && my < this.topBar.y + this.topBar.height) {
      if (this.handlePauseButtonClick(mx, my)) return true;
      if (this.handleFullscreenButtonClick(mx, my)) return true;
      if (this.handleFastForwardButtonClick(mx, my)) return true;
    }

    // The field guide's page, when open, takes clicks that land on it.
    if (this.game.encyclopedia && this.game.encyclopedia.pointerOverPanel(mx, my)) {
      return this.game.encyclopedia.handleClick(mx, my);
    }

    // Check bottom toolbar clicks
    if (my >= this.bottomBar.y && my < this.bottomBar.y + this.bottomBar.height) {
      return this.handleToolbarClick(mx, my);
    }

    // Check sidebar clicks
    if (mx >= this.sidebar.x) {
      return this.handleSidebarClick(mx, my);
    }

    return false;
  }

  _inRect(mx, my, x, y, w, h) {
    return mx > x && mx < x + w && my > y && my < y + h;
  }

  _overHudExtra(mx, my) {
    for (const r of this._hudExtra || []) if (this._inRect(mx, my, r.x, r.y, r.w, r.h)) return true;
    return false;
  }

  // ==========================================
  // MAST YEAR: a bar centred above the Mauri dial and the tools, on a backing in the dial's colours
  // ==========================================
  renderMastBar() {
    const L = this.layout, full = this.config.fullscreen, fs = L.fs;
    const ringCX = this._morphValue(full ? 'ringX:fs' : 'ringX:dock', full ? fs.mauriRingCX : L.mauriRingCX), ringCY = full ? fs.mauriRingCY : L.mauriRingCY, r = L.mauriRingR;
    const rowX = this._morphValue(full ? 'rowX:fs' : 'rowX:dock', full ? fs.toolbarStartX : L.toolbarStartX), rowY = full ? fs.toolbarY : this.toolbarY;
    const left = ringCX - r, right = rowX + L.toolbarTotalWidth;
    let top = Math.min(ringCY - r, rowY);
    if (!full && this.bottomBar) top = Math.min(top, this.bottomBar.y);
    const w = Math.round(Math.max(300, Math.min(460, (right - left) * 0.5))), h = 56;
    const x = Math.round((left + right) / 2 - w / 2), y = Math.round(top - 12 - h);
    this.game._renderMastGoalPanel(x, y, w, h);
    this._hudExtra.push({ x, y, w, h });
  }

  // ==========================================
  // MIGRATING NEXT SUMMER (Endless Simulation): the moa who will go on with the view at the turn
  // of the year, in the style of the "following" chip. Before they set off, who would go if the
  // year ended now, dimmer. Returns the y below it (or `none` when there is nothing to show).
  // ==========================================
  renderMigrationPanel(x, y, w, none) {
    const M = (typeof QUADRANTS !== 'undefined' && QUADRANTS.migrants) ? QUADRANTS.migrants() : null;
    if (!M) return none;
    const bump = typeof SMALL_TEXT_BUMP !== 'undefined' ? SMALL_TEXT_BUMP : 0;   // (added to text sizes)
    const rowH = 18 + bump * 2, headH = 28 + bump * 2;
    const fit = (s, room) => { if (textWidth(s) <= room) return s; while (s.length > 8 && textWidth(s + '…') > room) s = s.slice(0, -1); return s.trimEnd() + '…'; };
    const rows = M.list.length ? M.list : [null];
    // (followers.breedersStay: who stays, and, while the muster waits on this spring's eggs, when the rest go.)
    const foot = M.waiting ? 'The rest set off as the eggs hatch' : (M.stay && !M.list.some(o => o.set) ? 'Pairs that mate in spring stay' : '');
    const h = headH + rows.length * rowH + (foot ? rowH : 0) + 8;
    push();
    fill(35, 55, 40, 225); stroke(120, 150, 110); strokeWeight(1);
    rect(x, y, w, h, 10);
    noStroke();
    textAlign(LEFT, CENTER);
    fill(255, 240, 170);
    smallTextSize(13);
    const set = M.list.some(o => o.set);
    text(fit(`Migrating next summer${set ? '' : ' (so far)'}`, w - 24), x + 12, y + headH / 2 + 1);
    smallTextSize(11);
    let ry = y + headH;
    for (const o of rows) {
      let line, c;
      if (!o) { line = 'No moa can be spared to go on with you yet'; c = [170, 185, 170]; }
      else {
        const m = o.m, d = [].concat(m.describe ? m.describe(this.game) : [])[0] || 'Moa';
        const y0 = m._calYears ? m._calYears() : null;
        line = `${String(d).split('  ')[0]}${String(d).includes('  ') ? ' (' + String(d).split('  ')[1] + ')' : ''}, ${m.isFemale ? 'female' : 'male'}` +
               (y0 != null ? `, ${Math.floor(y0)} yr` : '') + (o.kids ? ` + ${o.kids} chick${o.kids === 1 ? '' : 's'}` : '') +
               (o.set ? '  ' : '');
        c = o.set ? [235, 245, 225] : [175, 195, 175];
        // A dot for one at the edge already, a ring for one who would go.
        if (o.set) { fill(255, 240, 170); circle(x + 17, ry + rowH / 2, 8); }
        else { noFill(); stroke(175, 195, 175); strokeWeight(1.5); circle(x + 17, ry + rowH / 2, 7); noStroke(); }
      }
      fill(c[0], c[1], c[2]);
      text(fit(line, w - 40), x + 28, ry + rowH / 2);
      ry += rowH;
    }
    if (foot) { fill(150, 175, 155); text(fit(foot, w - 40), x + 28, ry + rowH / 2); ry += rowH; }
    pop();
    this._hudExtra.push({ x, y, w, h });
    return y + h;
  }


  // Whether (mx, my) is over HUD chrome a click would hit (buttons, dials, panels, the
  // toolbar) rather than the map beneath it. No side effects: a tool dragged off the toolbar
  // and released here is not placed (see Game.handleRelease). Mirrors the regions the click
  // handlers above consume. In the docked layout the bars and sidebar lie outside the game
  // area (Game.isInGameArea), so only the field guide counts.
  pointerOverHud(mx, my) {
    const enc = this.game.encyclopedia;
    if (enc && enc.pointerOverPanel(mx, my)) return true;
    if (this._overZoomControls(mx, my)) return true;
    if (this._overModeButtons(mx, my)) return true;
    if (this._overHudExtra(mx, my)) return true;
    if (!this.config.fullscreen) return false;

    const fs = this.layout.fs, bs = fs.btnSize;
    for (const [bx, by] of [[fs.fsBtnX, fs.fsBtnY], [fs.pauseBtnX, fs.pauseBtnY], [fs.ffBtnX, fs.ffBtnY]]) {
      if (this._inRect(mx, my, bx, by, bs, bs)) return true;
    }
    if (this._inRect(mx, my, fs.toolbarStartX, fs.toolbarY,
                     this.layout.toolbarTotalWidth, this.layout.toolbarBtnSize)) return true;
    if (fs.hudSwallow) {
      for (const r of fs.hudSwallow) if (this._inRect(mx, my, r.x, r.y, r.w, r.h)) return true;
    }
    return this._overColumn(mx, my);
  }

  handleFullscreenClick(mx, my) {
    const fs = this.layout.fs;
    const bs = fs.btnSize;

    if (this._inRect(mx, my, fs.fsBtnX, fs.fsBtnY, bs, bs)) {
      this.game.toggleFullscreen();
      return true;
    }
    if (this._inRect(mx, my, fs.pauseBtnX, fs.pauseBtnY, bs, bs)) {
      this._togglePause();
      return true;
    }
    if (this._inRect(mx, my, fs.ffBtnX, fs.ffBtnY, bs, bs)) {
      this.game.fastForward = !this.game.fastForward;
      touchSound(this.game.fastForward ? 'faster' : 'slower');
      return true;
    }

    // The field guide's page, when open, then the rest of the right-hand column.
    if (this.game.encyclopedia && this.game.encyclopedia.pointerOverPanel(mx, my)) {
      return this.game.encyclopedia.handleClick(mx, my);
    }
    if (this._handleColumnClick(mx, my)) return true;

    // Toolbar row
    if (this._inRect(mx, my, fs.toolbarStartX, fs.toolbarY,
                     this.layout.toolbarTotalWidth, this.layout.toolbarBtnSize)) {
      this.handleToolbarClick(mx, my, fs.toolbarStartX, fs.toolbarY);
      return true;
    }

    // Consume clicks landing on the HUD chrome so they don't
    // fall through and place items on the map underneath.
    if (fs.hudSwallow) {
      for (const r of fs.hudSwallow) {
        if (this._inRect(mx, my, r.x, r.y, r.w, r.h)) return true;
      }
    }
    return false;
  }

  // Each toolbar button's x offset from the row's start, in palette order: one spacing
  // step per button plus a group gap wherever the group changes (the level's paletteOrder
  // group when it has one, else the fauna; see arrangePalette).
  _toolbarSlotOffsets() {
    const palette = (this.game && this.game.activePlaceables) || PLACEABLES;
    const out = [];
    let off = 0, prev = null;
    for (const type in palette) {
      const def = palette[type];
      const group = (def.paletteGroup != null) ? def.paletteGroup : (def.fauna || '');
      if (out.length && group !== prev) off += this.layout.toolbarGroupGap;
      out.push(off);
      off += this.layout.toolbarSpacing;
      prev = group;
    }
    return out;
  }

  handleToolbarClick(mx, my, startX = this.layout.toolbarStartX, toolbarY = this.toolbarY) {
    const btnY = toolbarY;
    const btnSize = this.layout.toolbarBtnSize;
    const slots = this._toolbarSlotOffsets();

    const palette = this.game.activePlaceables || PLACEABLES;
    let i = 0;
    for (let type in palette) {
      let x = startX + slots[i];
      if (mx > x && mx < x + btnSize && my > btnY && my < btnY + btnSize) {
        this.game.selectPlaceable(type);
        // The press may turn into a drag onto the map (see Game.handleRelease).
        if (this.game.selectedPlaceable === type) this.game.beginToolDrag(type, mx, my);
        return true;
      }
      i++;
    }

    return false;
  }

  handleSidebarClick(mx, my) {
    // Population rows (the Pouākai's too), as in the fullscreen list: the picture lights the kind
    // up on the land, the rest of the row opens its page of the field guide.
    const rows = [...(this._speciesRowBounds || []), ...(this._eagleRowBounds ? [this._eagleRowBounds] : [])];
    const b = rows.find(b => this._inRect(mx, my, b.x, b.y, b.w, b.h));
    if (b) {
      if (mx < b.x + ROW_PICTURE_W) this.toggleHighlight(b.key);
      else this.openGuidePage(b.key);
      return true;
    }
    const m = this._guideLinkBounds;
    if (m && this._inRect(mx, my, m.x, m.y, m.w, m.h)) { this.openGuidePage(null); return true; }
    return false;
  }

  _togglePause() {
    this.game.togglePause();
  }

  handlePauseButtonClick(mx, my) {
    const x = this.layout.pauseBtnX;
    const y = this.layout.pauseBtnY;
    const size = this.layout.pauseBtnSize;

    if (mx > x && mx < x + size && my > y && my < y + size) {
      this._togglePause();
      return true;
    }
    return false;
  }

  handleFullscreenButtonClick(mx, my) {
    const x = this.layout.fsBtnX;
    const y = this.layout.fsBtnY;
    const size = this.layout.pauseBtnSize;

    if (mx > x && mx < x + size && my > y && my < y + size) {
      this.game.toggleFullscreen();
      return true;
    }
    return false;
  }

  handleFastForwardButtonClick(mx, my) {
    const x = this.layout.ffBtnX;
    const y = this.layout.ffBtnY;
    const size = this.layout.pauseBtnSize;

    if (mx > x && mx < x + size && my > y && my < y + size) {
      this.game.fastForward = !this.game.fastForward;
      touchSound(this.game.fastForward ? 'faster' : 'slower');
      return true;
    }
    return false;
  }

  // ==========================================
  // PANEL RENDERING
  // ==========================================

  renderPanels() {
    // Top bar background
    this.renderPanelBackground(
      this.topBar.x, this.topBar.y,
      this.topBar.width, this.topBar.height,
      'top'
    );

    // Bottom bar background
    this.renderPanelBackground(
      this.bottomBar.x, this.bottomBar.y,
      this.bottomBar.width, this.bottomBar.height,
      'bottom'
    );

    // Right sidebar background
    this.renderPanelBackground(
      this.sidebar.x, this.sidebar.y,
      this.sidebar.width, this.sidebar.height,
      'sidebar'
    );

    // Game area border
    noFill();
    stroke(60, 90, 70);
    strokeWeight(2);
    rect(
      CONFIG.gameAreaX - 1,
      CONFIG.gameAreaY - 1,
      CONFIG.gameAreaWidth + 2,
      CONFIG.gameAreaHeight + 2
    );
  }

  renderPanelBackground(x, y, w, h, type) {
    // Main panel background
    noStroke();
    const bg = this._getPanelBg();
    fill(bg[0], bg[1], bg[2], bg[3] || 255);
    rect(x, y, w, h);

    // Subtle top highlight
    fill(255, 255, 255, 3);
    rect(x, y, w, 2);

    // Border
    const border = this._getPanelBorder();
    stroke(border[0], border[1], border[2]);
    strokeWeight(1);
    noFill();

    if (type === 'top') {
      line(x, y + h, x + w, y + h);
    } else if (type === 'bottom') {
      line(x, y, x + w, y);
    } else if (type === 'sidebar') {
      line(x, y, x, y + h);
    }
  }

  // ==========================================
  // MAIN RENDER
  // ==========================================

  render() {
    this._hudExtra = [];   // (panels over the land that eat clicks: renderMastBar, renderMigrationPanel)

    // Top bar content
    this.renderTopBar();

    // Bottom bar content
    this.renderBottomBar();

    // Sidebar content
    this.renderSidebar();

    // The player's camera controls, over the corner of the land
    this.renderZoomControls();
    // The Storms and Follow buttons, over the bottom-left corner of the land
    this.renderModeButtons();

    // The field guide's page, over the land beside the sidebar
    const enc = this.game.encyclopedia;
    if (enc && enc.shown) {
      const top = this.config.gameAreaY + 14, right = this.sidebar.x - 14;
      enc.render(this, { right, y: top, w: Math.min(540, right - 20), maxH: this.config.gameAreaY + this.config.gameAreaHeight - 14 - top });
    }
  }

  // ==========================================
  // THE PLAYER'S CAMERA: the zoom pair and the "following" chip (levels with userCamera)
  // ==========================================
  _zoomControlsShown() {
    const g = this.game;
    return !!(g && g.currentLevel && g.currentLevel.userCamera && !g.module &&
              (g.state === GAME_STATE.PLAYING || g.state === GAME_STATE.PAUSED));
  }

  renderZoomControls() {
    this._followChipBounds = null;
    if (!this._zoomControlsShown()) return;
    const g = this.game, size = this.layout.pauseBtnSize, y = this.layout.zoomY;
    const goal = g._zoomGoal ? g._zoomGoal() : 1;
    const top = USER_ZOOMS[USER_ZOOMS.length - 1];
    push();
    for (const [x, sign, dead] of [[this.layout.zoomOutX, -1, goal <= 1.01], [this.layout.zoomInX, 1, goal >= top - 0.01]]) {
      const hov = !dead && mouseX > x && mouseX < x + size && mouseY > y && mouseY < y + size;
      if (hov) { fill(50, 85, 60); stroke(100, 160, 120); strokeWeight(2); }
      else { fill(35, 55, 40, dead ? 120 : 215); stroke(70, 110, 80, dead ? 120 : 255); strokeWeight(1); }
      rect(x, y, size, size, 10);
      noStroke();
      fill(180, 200, 190, dead ? 90 : 255);
      const cx = x + size / 2, cy = y + size / 2;
      rect(cx - 14, cy - 3, 28, 6, 2);                    // the bar of "-" and "+"
      if (sign > 0) rect(cx - 3, cy - 14, 6, 28, 2);      // ...and the upright of "+"
    }
    // Following: the selected animal's name, and a cross to let it go.
    const e = g._selected;
    if (e && e.alive) {
      const first = [].concat(e.describe ? e.describe(g) : [])[0] || 'an animal';
      const label = `${g._follow ? 'Following' : 'Selected'}: ${String(first).split(' · ')[0]}`;
      textSize(15 * (typeof SMALL_TEXT_BUMP !== 'undefined' ? SMALL_TEXT_BUMP : 1));
      textAlign(LEFT, CENTER);
      const w = textWidth(label) + 52, h = 38, x = this.layout.zoomOutX, cy = y + size + 10;
      const hov = mouseX > x && mouseX < x + w && mouseY > cy && mouseY < cy + h;
      fill(hov ? 50 : 35, hov ? 85 : 55, hov ? 60 : 40, 225); stroke(120, 150, 110); strokeWeight(1);
      rect(x, cy, w, h, 10);
      noStroke(); fill(255, 240, 170);
      text(label, x + 12, cy + h / 2 + 1);
      stroke(220, 220, 205); strokeWeight(2.5);
      const kx = x + w - 20, ky = cy + h / 2;
      line(kx - 6, ky - 6, kx + 6, ky + 6); line(kx - 6, ky + 6, kx + 6, ky - 6);
      this._followChipBounds = { x, y: cy, w, h };
    }
    pop();
  }

  // A click on the zoom pair or the chip (docked and fullscreen alike).
  handleZoomClick(mx, my) {
    if (!this._zoomControlsShown()) return false;
    const g = this.game, size = this.layout.pauseBtnSize, y = this.layout.zoomY;
    if (this._inRect(mx, my, this.layout.zoomOutX, y, size, size)) { g.zoomStep(-1); return true; }
    if (this._inRect(mx, my, this.layout.zoomInX, y, size, size)) { g.zoomStep(1); return true; }
    const b = this._followChipBounds;
    if (b && this._inRect(mx, my, b.x, b.y, b.w, b.h)) { touchSound('release'); g.clearSelection(); return true; }
    return false;
  }

  _overZoomControls(mx, my) {
    if (!this._zoomControlsShown()) return false;
    const size = this.layout.pauseBtnSize, y = this.layout.zoomY, b = this._followChipBounds;
    return this._inRect(mx, my, this.layout.zoomOutX, y, size, size) || this._inRect(mx, my, this.layout.zoomInX, y, size, size) ||
           !!(b && this._inRect(mx, my, b.x, b.y, b.w, b.h));
  }

  // ==========================================
  // THE STORMS AND FOLLOW MODES (levels with mechanics.skyStorms / mechanics.followMode;
  // Game.toggleStormMode, Game.toggleFollowMode). STORMS is a circle just right of the toolbar,
  // docked or fullscreen, as big as a tool button, with a pip for the storms left to call this
  // year. Follow is a square over the bottom-left corner of the land.
  // ==========================================
  _hasStormsButton() {
    const M = typeof LEVEL_MECHANICS !== 'undefined' ? LEVEL_MECHANICS : null;
    return !!(M && M.skyStorms && this.game && !this.game.module);
  }

  // Where the STORMS circle sits: right of the row of tools, level with it (it slides with the
  // row's morph, as the Mauri dial does on the left).
  _stormsCircle() {
    const L = this.layout, full = this.config.fullscreen, fs = L.fs;
    const rowX = this._morphValue(full ? 'rowX:fs' : 'rowX:dock', full ? fs.toolbarStartX : L.toolbarStartX);
    const rowY = full ? fs.toolbarY : this.toolbarY, size = L.toolbarBtnSize, r = size / 2;
    return { cx: rowX + L.toolbarTotalWidth + 24 + r, cy: rowY + size / 2, r };
  }

  _modeButtons() {
    const g = this.game, M = typeof LEVEL_MECHANICS !== 'undefined' ? LEVEL_MECHANICS : null;
    if (!g || !M || g.module || !(g.state === GAME_STATE.PLAYING || g.state === GAME_STATE.PAUSED)) return [];
    const out = [];
    if (M.followMode) {
      const s = this.layout.pauseBtnSize * 2, pad = 14;   // twice a pause button
      let x0, y;
      if (this.config.fullscreen) {
        // Level with the foot of the toolbar; above the Mauri dial if it reaches this far left.
        const fs = this.layout.fs, mr = fs.mauriRingR;
        x0 = pad;
        y = fs.toolbarY + this.layout.toolbarBtnSize - s;
        if (x0 + s + 12 > fs.mauriRingCX - mr) y = fs.mauriRingCY - mr - 16 - s;
      } else {
        x0 = this.config.gameAreaX + pad;
        y = this.config.gameAreaY + this.config.gameAreaHeight - s - pad;
      }
      out.push({ key: 'follow', x: x0, y, w: s, h: s });
    }
    if (M.skyStorms) {
      const c = this._stormsCircle();
      out.push({ key: 'storms', x: c.cx - c.r, y: c.cy - c.r, w: c.r * 2, h: c.r * 2, cx: c.cx, cy: c.cy, r: c.r, circle: true });
    }
    return out;
  }

  _onModeButton(mx, my, b) {
    if (b.circle) return (mx - b.cx) ** 2 + (my - b.cy) ** 2 <= b.r * b.r;
    return this._inRect(mx, my, b.x, b.y, b.w, b.h);
  }

  _overModeButtons(mx, my) {
    return this._modeButtons().some(b => this._onModeButton(mx, my, b));
  }

  handleModeClick(mx, my) {
    const b = this._modeButtons().find(b => this._onModeButton(mx, my, b));
    if (!b) return false;
    if (b.key === 'storms') this.game.toggleStormMode();
    else this.game.toggleFollowMode();
    return true;
  }

  renderModeButtons() {
    const btns = this._modeButtons();
    if (!btns.length) return;
    const g = this.game;
    push();
    for (const b of btns) {
      const on = b.key === 'storms' ? g.stormModeOn() : g.followModeOn();
      const hov = this._onModeButton(mouseX, mouseY, b);
      if (on) { fill(46, 78, 56); stroke(120, 180, 140); strokeWeight(2); }
      else if (hov) { fill(50, 85, 60); stroke(100, 160, 120); strokeWeight(2); }
      else { fill(35, 55, 40, 200); stroke(70, 110, 80); strokeWeight(1); }
      if (b.key === 'storms') {
        if (on) { strokeWeight(3); stroke(200, 240, 210); }
        else if (!hov) { fill(35, 55, 40, 235); stroke(100, 150, 115); strokeWeight(2); }
        circle(b.cx, b.cy, b.r * 2);
        const cy = b.cy - b.r * 0.16;
        if (!this._drawToolIcon('storm', b.cx, cy, b.r * 1.45, on ? 255 : 230)) {
          noStroke(); fill(190, 210, 195); ellipse(b.cx, cy, b.r, b.r * 0.6);
        }
        noStroke();
        fill(on ? [200, 240, 210] : [150, 180, 160]);
        textAlign(CENTER, CENTER); smallTextSize(10);
        text('STORMS', b.cx, b.cy + b.r * 0.6);
        // The pip: storms left to call this year.
        const left = typeof STORM_SKY !== 'undefined' ? STORM_SKY.callsLeft(g) : 0;
        const px = b.cx + b.r * 0.72, py = b.cy - b.r * 0.72;
        stroke(30, 45, 35); strokeWeight(1.5);
        fill(left ? color(255, 225, 120) : color(90, 105, 95));
        circle(px, py, 19);
        noStroke(); fill(left ? 40 : 170); textAlign(CENTER, CENTER); smallTextSize(10);
        text(left, px, py + 1);
      } else {
        const k = b.w / this.layout.pauseBtnSize;   // the drawing scales with the button
        rect(b.x, b.y, b.w, b.h, 10 * k);
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2 - 6 * k;
        // A sight on an animal: a ring, its four ticks, and a dot.
        noFill(); stroke(on ? 200 : 190, on ? 235 : 210, on ? 205 : 195); strokeWeight(2 * k);
        circle(cx, cy, 24 * k);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) line(cx + dx * 8 * k, cy + dy * 8 * k, cx + dx * 16 * k, cy + dy * 16 * k);
        noStroke(); fill(on ? 255 : 220, on ? 240 : 225, on ? 170 : 200); circle(cx, cy, 6 * k);
        fill(on ? [180, 220, 190] : [150, 180, 160]);
        textAlign(CENTER, TOP); smallTextSize(9 * k);
        text('Follow', cx, b.y + b.h - 13 * k);
      }
    }
    pop();
  }

  // ==========================================
  // TOP BAR (180px height) - Centered layout
  // ==========================================

  renderTopBar() {
    const contentY = 20;

    // Unified season/year/time ring (replaces the season panel, TIME panel and
    // level-countdown dial; one element for season progress, the year and the level).
    this.renderSeasonRing(this.layout.ringCX, this.layout.ringCY, this.layout.ringR);

    // Ecosystem dial (endless): avg population + balance + mauri/sec, right of the ring.
    if (this.game.currentLevel && this.game.currentLevel.endless) {
      this.renderPopDial(this.layout.popDialCX, this.layout.popDialCY, this.layout.popDialR);
    }

    // Control buttons in the top-left corner (fullscreen, then pause + fast-forward).
    this.renderFullscreenButton(this.layout.fsBtnX, this.layout.fsBtnY);
    this.renderPauseButton(this.layout.pauseBtnX, this.layout.pauseBtnY);
    this.renderFastForwardButton(this.layout.ffBtnX, this.layout.ffBtnY);

    // (The seasonal message/subtitle info bar was removed; important one-off events go
    // to the event log via notifications instead of a persistent bar.)
  }

  // ==========================================
  // FULLSCREEN OVERLAY HUD
  // Drawn over the maximised play area: the top-bar essentials (no hint row),
  // the right-hand column, and the placeables toolbar. Panels are translucent.
  // ==========================================

  renderFullscreenOverlay() {
    const fs = this.layout.fs;
    this._hudExtra = [];

    this.renderMauriRing(this._morphValue('ringX:fs', fs.mauriRingCX), fs.mauriRingCY, fs.mauriRingR);
    this.renderSeasonRing(fs.ringCX, fs.ringCY, fs.ringR);
    if (this.game.currentLevel && this.game.currentLevel.endless) {
      this.renderPopDial(fs.popDialCX, fs.popDialCY, fs.popDialR);
    }
    this.renderFullscreenButton(fs.fsBtnX, fs.fsBtnY);
    this.renderPauseButton(fs.pauseBtnX, fs.pauseBtnY);
    this.renderFastForwardButton(fs.ffBtnX, fs.ffBtnY);
    this.renderZoomControls();
    this.renderModeButtons();

    // Mast Year: a bar centred above the Mauri dial and the tools (renderMastBar). It replaces
    // the nest-raid panel that year, so the two never both apply.
    if (this.game._mastGoalPanelActive && this.game._mastGoalPanelActive()) {
      this.renderMastBar();
    } else if (this.game._raidPanelActive && this.game._raidPanelActive()) {
      // The Nest Raid panel hangs under the season dial (the time), centred on it.
      const rh = Math.round(this.layout.eventLogHeight / 2), rw = this.layout.sidebarPanelWidth;
      const ry = fs.ringCY + fs.ringR + 16;
      this.game._renderRaidPanel(Math.round(fs.ringCX - rw / 2), ry, rw, rh);
      this.game._hudTopClear = { y: ry + rh, f: frameCount };   // (the big words go below it: Game._renderCatchCaption)
    }

    this._renderColumn();

    this.renderToolbar(fs.toolbarStartX, fs.toolbarY);
    const infoX = this._morphValue('toolInfoX:fs', fs.toolbarStartX + this.layout.toolbarTotalWidth + (this._hasStormsButton() ? this.layout.toolbarBtnSize + 24 : 0) + 32);   // (eased whether shown or not)
    if (this.game.selectedPlaceable) this.renderSelectedToolInfo(infoX, fs.toolbarY);
    this._renderNeedsCard();
  }

  // ==========================================
  // THE RIGHT-HAND COLUMN (fullscreen): the goals, the species list under them, who migrates next,
  // and the field guide's page, which opens to the left of the list. A tab on its left edge slides
  // all but the goals off the screen, so the animals under it can be reached, and back. (`columnShut`.)
  // The guide's page doesn't come back with it.
  // ==========================================
  get columnShut() { return !!(this.config.fullscreen && this._colShut); }

  showColumn(on = true) {
    if (on && this._colShut && this.game.encyclopedia) this.game.encyclopedia.close();
    this._colShut = !on;
  }

  // The left edge of what is showing on the right (canvas px), for something whose top is at `y`.
  columnLeft(y = 0) {
    const fs = this.layout.fs;
    if (this.columnShut) return y < fs.goalsY + this.goalsPanelHeight() + 12 ? fs.goalsX - 12 : this.config.canvasWidth;
    const enc = this.game.encyclopedia, p = enc && enc.shown && enc._panelRect;
    const x = Math.min(fs.goalsX - 12, this._listRect ? this._listRect.x : Infinity);
    return p ? Math.min(x, p.x) : x;
  }

  _renderColumn() {
    const fs = this.layout.fs, colW = this.layout.sidebarPanelWidth, W = this.config.canvasWidth;
    // A tip pointing at something in the column brings it back (once a tip: it can be shut again).
    const tut = this.game.tutorial, tip = tut && tut.active ? tut.currentTip : null;
    if (tip && this._colTip !== tip) {
      this._colTip = tip;
      if ([tip.highlight, tip.highlightAlt].some(h => h && COLUMN_TARGETS.has(h.target))) this.showColumn();
    }
    const to = this._colShut ? 1 : 0;
    const was = this._colT || 0;
    this._colT = Math.abs(to - was) < 0.004 ? to : was + (to - was) * hudEase(75);

    this._fsRows = [];
    this._listRect = null;
    this._tabRect = null;
    const goalsH = this.goalsPanelHeight(), t = this._colT;
    const listW = Math.min(colW, 340), listX = fs.goalsX + colW - listW, listY = fs.goalsY + goalsH + 26;
    let cardX = null, cardY = 0;
    if (t < 1) {
      push();
      translate(t * (W - (this._colLeft || fs.goalsX) + 40), 0);

      // The guide's page first, so it slides out from behind the list. It keeps below the dials (and
      // the raid panel under them), clear of the tools, and on a narrow screen below the buttons.
      const enc = this.game.encyclopedia, st = this.game.state;
      if (enc && enc.open && (st === GAME_STATE.PLAYING || st === GAME_STATE.PAUSED)) {
        const right = listX - 20, w = Math.min(540, right - 20), foot = this._footTop() - 14;
        const b = this._buttonsCorner(), top = Math.max(this._dialsBottom() + 14, right - w - 40 < b.x ? b.y + 12 : 0);
        const p = enc.render(this, { right, y: top, w, maxH: foot - top });
        cardX = p.x; cardY = p.y;
      }

      const y = this._renderSpeciesList(listX, listY, listW);
      this.renderMigrationPanel(listX, y + 12, listW, y);
      pop();
    }

    // The goals, which stay when the rest slides away. The panel's own green is carried 12px past it
    // on every side, so it reads as one panel.
    fill(30, 45, 38, 220);
    noStroke();
    rect(fs.goalsX - 12, fs.goalsY - 12, colW + 24, goalsH + 24, 10);
    this.renderGoalsPanel(fs.goalsX, fs.goalsY);

    // The tab: on the left edge of the list, or of the guide's page.
    const w = 34, h = 92, edge = cardX != null ? cardX : listX - 8;
    this._colLeft = Math.min(edge - w, fs.goalsX - 12);
    const x = lerp(edge - w + 2, W - w, t), y = Math.max(listY + 6, fs.ringCY + fs.ringR + 24, cardX != null ? cardY + 18 : 0);
    this._tabY = this._tabY == null ? y : this._tabY + (y - this._tabY) * hudEase(50);
    this._tabRect = { x, y: this._tabY, w, h };
    this._drawColumnTab(x, this._tabY, w, h);
    if (this.columnShut) { this._fsRows = []; this._listRect = null; }
  }

  // The foot of what hangs from the top of the screen: the dials, and the raid panel under them.
  _dialsBottom() {
    const fs = this.layout.fs, c = this.game._hudTopClear;
    return Math.max(fs.ringCY + fs.ringR, c && frameCount - c.f < 2 ? c.y : 0);
  }

  // The bottom right corner of the buttons at the top left (the zoom pair and the following chip
  // under them where the level has them).
  _buttonsCorner() {
    const L = this.layout, s = L.pauseBtnSize, chip = this._followChipBounds;
    if (!this._zoomControlsShown()) return { x: L.zoomInX + s, y: L.zoomY - 6 };
    return { x: L.zoomInX + s, y: chip ? chip.y + chip.h : L.zoomY + s };
  }

  // The top of what stands at the foot of the screen: the tools and the Mauri dial, and the Mast
  // Year bar over them.
  _footTop() {
    const fs = this.layout.fs, top = Math.min(fs.toolbarY, fs.mauriRingCY - fs.mauriRingR);
    return top - (this.game._mastGoalPanelActive && this.game._mastGoalPanelActive() ? 68 : 0);
  }

  _drawColumnTab(x, y, w, h) {
    const hov = this._inRect(mouseX, mouseY, x - 6, y - 4, w + 12, h + 8);
    fill(hov ? [50, 85, 60] : [30, 45, 38, 235]); stroke(hov ? [120, 180, 140] : [70, 110, 80]); strokeWeight(hov ? 2 : 1.5);
    rect(x, y, w, h, 12, 0, 0, 12);
    const d = this._colShut ? 1 : -1, cx = x + w / 2, cy = y + h / 2;   // (it points the way the column will go)
    noFill(); stroke(hov ? [225, 245, 230] : [180, 210, 190]); strokeWeight(3.5);
    line(cx + 4 * d, cy - 10, cx - 4 * d, cy); line(cx - 4 * d, cy, cx + 4 * d, cy + 10);
    noStroke();
  }

  // The kinds the list shows, in order: this year's focus (or the level's own few), the moa kept on
  // show beside them, the level's other moa, its birds, and the Pouākai. Endless levels list every
  // kind that can come; others leave out one that hasn't been seen yet.
  _speciesKinds() {
    const g = this.game, S = this.simulation.activeSpecies || {}, M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) || {};
    const endless = !!(g.currentLevel && g.currentLevel.endless);
    const yearly = !!(g.freeplayFocus && g.freeplayFocus.length);
    const focus = yearly ? g.freeplayFocus : (M.speciesTiles || M.focalSpecies || S.moa || []);
    // Endless: the zone moa that isn't this year's focus. Losing it isn't losing the run.
    const survival = !endless ? [] : ((g.freeplayOffMoa && g.freeplayOffMoa.length) ? g.freeplayOffMoa : (M.focalSpecies || ['upland_moa', 'little_bush_moa']))
      .filter(k => typeof MOA_SPECIES !== 'undefined' && MOA_SPECIES[k]);
    const seen = this._seenKinds || (this._seenKinds = new Set());
    const out = [], had = new Set();
    const add = (key, always, more) => {
      if (had.has(key)) return;
      const count = this._kindCount(key);
      if (count > 0) seen.add(key);
      if (!always && !seen.has(key)) return;
      had.add(key);
      out.push(Object.assign({ key, count }, more));   // (main: one of the first group; focus: named as this year's)
    };
    for (const k of focus) add(k, true, { main: true, focus: yearly });
    for (const k of survival) add(k, true, { survival: true });
    for (const k of [...(S.moa || []), ...(S.other || [])]) add(k, endless);
    if ((S.eagle || []).length) add('haasts_eagle', endless);
    return out;
  }

  // How many of a kind there are ('haasts_eagle': Pouākai of any age).
  _kindCount(key) {
    if (key === 'haasts_eagle') { let n = 0; for (const e of this.simulation.eagles) if (e.alive !== false) n++; return n; }
    return this.simulation.getCachedSpeciesCount ? this.simulation.getCachedSpeciesCount(key) : 0;
  }

  _kindName(key) {
    const p = typeof guidePageOf === 'function' ? guidePageOf(key) : null;
    if (p) return p.short || p.title;
    const reg = typeof REGISTRY !== 'undefined' && REGISTRY.getSpecies ? REGISTRY.getSpecies(key) : null;
    return (typeof MOA_SPECIES !== 'undefined' && MOA_SPECIES[key] && MOA_SPECIES[key].displayName) || (reg && reg.displayName) || key;
  }

  // The species list: a row for each kind, with its picture, name and number. A press on the picture
  // lights the kind up on the land; on the rest of the row, opens its page of the field guide. The
  // last row opens the guide's index. Returns the y under it.
  _renderSpeciesList(x, y, w) {
    const kinds = this._speciesKinds(), enc = this.game.encyclopedia, gap = 5, moreH = 34;
    const room = this.config.canvasHeight - y - 170;   // (what is left for who migrates next, under it)
    const h = Math.max(34, Math.min(48, Math.floor((room - moreH) / Math.max(1, kinds.length)) - gap));
    const H = kinds.length * (h + gap) + moreH;
    this._listRect = { x: x - 8, y: y - 8, w: w + 16, h: H + 16 };
    noStroke(); fill(25, 35, 30, 205);
    rect(x - 8, y - 8, w + 16, H + 16, 12);

    const open = enc ? enc.page : null, live = !this.columnShut && this._colT < 0.5;
    let ry = y;
    kinds.forEach((k, i) => {
      const b = { key: k.key, x, y: ry, w, h, picW: h + 10, survival: k.survival, main: k.main };
      this._fsRows.push(b);
      const over = live && this._inRect(mouseX, mouseY, x, ry, w, h), onPic = over && mouseX < x + b.picW;
      const lit = this._isLit(k.key), page = !!open && typeof guidePageOf === 'function' && guidePageOf(k.key) === ENCYCLOPEDIA_BY_ID[open];
      const pic = this.speciesPicture(k.key) ? 1 : 0;
      HudCache.draw(`speciesRow${i}`, x - 2, ry - 2, w + 4, h + 4, `${k.key}|${k.count}|${lit ? 1 : 0}${page ? 1 : 0}${over ? 1 : 0}${onPic ? 1 : 0}${k.focus ? 1 : 0}${pic}|${h}|${SMALL_TEXT_BUMP}`,
        () => this._drawSpeciesRow(k, b, { lit, page, over, onPic }));
      ry += h + gap;
    });

    // The guide's other pages.
    const b = { key: null, x, y: ry, w, h: moreH, picW: 0 };
    this._fsRows.push(b);
    const over = live && this._inRect(mouseX, mouseY, x, ry, w, moreH), on = !!enc && enc.shown && enc.viewMode === 'all';
    HudCache.draw('speciesRowMore', x - 2, ry - 2, w + 4, moreH + 4, `${on ? 1 : 0}${over ? 1 : 0}|${SMALL_TEXT_BUMP}`, () => {
      fill(on ? [52, 84, 63] : over ? [42, 66, 51] : [31, 46, 38, 160]); stroke(70, 110, 80); strokeWeight(1);
      rect(x, ry, w, moreH, 8);
      noStroke(); fill(on || over ? [214, 236, 220] : [150, 180, 160]);
      textAlign(CENTER, CENTER); smallTextSize(12);
      text('Field Guide: plants, land, climate', x + w / 2, ry + moreH / 2);
    });
    return ry + moreH + 8;
  }

  _drawSpeciesRow(k, b, { lit, page, over, onPic }) {
    const hc = speciesColour(k.key), { x, y, w, h } = b, gone = !k.count;
    if (lit) { stroke(hc[0], hc[1], hc[2]); strokeWeight(2.5); } else { stroke(70, 110, 80, page || over ? 255 : 120); strokeWeight(1); }
    fill(page ? [52, 84, 63] : over && !onPic ? [42, 66, 51] : [31, 46, 38]);
    rect(x, y, w, h, 8);

    // The picture, on a disc: the switch for lighting the kind up.
    const cx = x + b.picW / 2 + 1, cy = y + h / 2, d = h - 7;
    const f = lit ? 0.42 : gone ? 0.08 : 0.24;
    fill(hc[0] * f + 10, hc[1] * f + 16, hc[2] * f + 12);
    stroke(lit || onPic ? hc : [70, 110, 80]); strokeWeight(onPic ? 2.5 : 1.5);
    circle(cx, cy, d);
    noStroke();
    this.drawSpeciesPicture(k.key, cx, cy, d * 0.84, gone ? 110 : 255);

    // The count, in the kind's colour, then the name in what is left.
    push();
    textFont(FreckleFace); textSize(24); textAlign(RIGHT, CENTER);
    fill(gone ? [110, 134, 119] : hc);
    text(k.count, x + w - 14, cy + 1);
    pop();
    const tx = x + b.picW + 8, tw = w - b.picW - 60;
    const name = this._kindName(k.key), two = k.focus && h >= 40;
    let size = 17;
    textSize(size);
    while (size > 11 && textWidth(name) > tw) textSize(--size);
    textAlign(LEFT, CENTER);
    fill(gone ? [128, 158, 138] : [206, 228, 213]);
    text(name, tx, two ? cy - 7 : cy);
    if (two) { fill(hc[0] * 0.8 + 30, hc[1] * 0.8 + 30, hc[2] * 0.8 + 30); smallTextSize(9); text("this year's focus", tx, cy + 12); }
  }

  // A press at (mx, my) on the column, if it is showing. True if it was for the column.
  _handleColumnClick(mx, my) {
    const b = this._tabRect;
    if (b && this._inRect(mx, my, b.x - 6, b.y - 4, b.w + 12, b.h + 8)) {
      this.showColumn(!!this._colShut);
      touchSound(this._colShut ? 'back' : 'press');
      return true;
    }
    const r = !this.columnShut && (this._fsRows || []).find(r => this._inRect(mx, my, r.x, r.y, r.w, r.h));
    if (r) {
      if (r.key && mx < r.x + r.picW) this.toggleHighlight(r.key);
      else this.openGuidePage(r.key);
      return true;
    }
    return this._overColumn(mx, my);
  }

  // Whether (mx, my) is over the column (the guide's page is Encyclopedia.pointerOverPanel).
  _overColumn(mx, my) {
    const b = this._tabRect;
    if (b && this._inRect(mx, my, b.x - 6, b.y - 4, b.w + 12, b.h + 8)) return true;
    const fs = this.layout.fs, L = this._listRect;
    if (L && !this.columnShut && this._inRect(mx, my, L.x, L.y, L.w, L.h)) return true;
    return this._inRect(mx, my, fs.goalsX, fs.goalsY, this.layout.sidebarPanelWidth, this.goalsPanelHeight());
  }

  // Open the field guide at a kind's page (null: its index), or shut it if that is what it shows.
  openGuidePage(key) {
    const enc = this.game.encyclopedia;
    if (!enc) return;
    const page = key ? guidePageOf(key) : null;
    if (key && !page) return;
    if (enc.shown && (page ? enc.page === page.id : enc.viewMode === 'all')) { enc.toggle(this.game); return; }
    touchSound(enc.shown ? 'page' : 'guideOpen');
    if (page) enc.select(page.id);
    else { enc.viewMode = 'all'; enc.scroll = 0; }
    enc.openGuide(this.game);
  }

  // Whether a kind is lit up on the land, and the switch for it (all ages of Pouākai as one).
  _isLit(key) {
    if (typeof SPECIES_HIGHLIGHT === 'undefined') return false;
    if (key === 'haasts_eagle') return ((this.simulation.activeSpecies && this.simulation.activeSpecies.eagle) || []).some(k => SPECIES_HIGHLIGHT.has(k));
    return SPECIES_HIGHLIGHT.has(key);
  }
  toggleHighlight(key) {
    if (key === 'haasts_eagle') this._toggleEagleHighlight();
    else this._toggleSpeciesHighlight(key);
  }

  // The picture of a kind, or of a plant (`plant`: a PLANT_TYPES key, or one of the alpine plants'),
  // once it has loaded: { img, tint }, or null.
  speciesPicture(key, plant) {
    const ok = (s) => EntitySprites.isValid(s);
    if (plant) {
      const A = EntitySprites.alpine && EntitySprites.alpine[plant];
      const img = A ? A.flower[0] : (typeof plantSprites !== 'undefined' && plantSprites[plant] ? plantSprites[plant].mature : null);
      return ok(img) ? { img } : null;
    }
    if (!key) return null;
    const cfg = typeof MOA_SPECIES !== 'undefined' ? MOA_SPECIES[key] : null;
    if (cfg) {   // (its own art, else the generic moa in its tint)
      const set = (cfg.spriteSet && EntitySprites.moaVariants[cfg.spriteSet]) || EntitySprites.moa;
      const img = ok(set.idle) ? set.idle : EntitySprites.moa.idle;
      return ok(img) ? { img, tint: cfg.spriteSet ? null : cfg.tint } : null;
    }
    const img = key === 'haasts_eagle' ? this.game._eagleHeadSprite() : EntitySprites.flyers && EntitySprites.flyers[key];
    return ok(img) ? { img } : null;
  }

  // Draws it centred on (cx, cy), `s` across at most (a coloured dot until it has loaded).
  drawSpeciesPicture(key, cx, cy, s, alpha = 255, plant) {
    const p = this.speciesPicture(key, plant);
    push();
    if (!p) {
      const c = key ? speciesColour(key) : [120, 170, 130];
      noStroke(); fill(c[0], c[1], c[2], alpha * 0.7);
      circle(cx, cy, s * 0.5);
    } else {
      imageMode(CENTER);
      const k = Math.min(s / p.img.width, s / p.img.height), t = p.tint || [255, 255, 255];
      if (p.tint || alpha < 255) tint(t[0], t[1], t[2], alpha);
      image(p.img, cx, cy, p.img.width * k, p.img.height * k);
    }
    pop();
  }

  // With the pointer on a kind's row (here or in the side panel): what that kind needs to stay in
  // the quadrant in view, and to breed there (NICHES; Endless Simulation's Refugia rules). Not while
  // the field guide's page is up, where it would go.
  _renderNeedsCard() {
    if (typeof NICHES === 'undefined' || !NICHES.on() || this.game.selectedPlaceable) return;
    const enc = this.game.encyclopedia;
    if (enc && enc.shown) return;
    const under = (r) => r.key && this._inRect(mouseX, mouseY, r.x, r.y, r.w, r.h), w = 316;
    if (CONFIG.fullscreen) {
      const r = (this._fsRows || []).find(under);
      if (r) NICHES.renderCard(this, r.key, r.x - 60 - w, Math.max(this._dialsBottom() + 12, Math.min(r.y, this.config.canvasHeight - 380)), w);
    } else {
      const r = (this._speciesRowBounds || []).find(under);
      if (r) NICHES.renderCard(this, r.key, CONFIG.gameAreaWidth - 330, Math.min(r.y, this.config.canvasHeight - 240), w);
    }
  }

  renderMauriCounter(x, y) {
    // Container
    fill(35, 55, 40, 200);
    stroke(70, 110, 80);
    strokeWeight(1);
    rect(x, y, 180, 70, 10);

    // Mauri symbol
    push();
    translate(x + 35, y + 35);
    noFill();
    stroke(100, 200, 130);
    strokeWeight(4);
    arc(0, 0, 28, 28, PI, TWO_PI);
    arc(6, 3, 16, 16, 0, PI);
    pop();

    // Label
    fill(140, 180, 150);
    noStroke();
    smallTextSize(12);
    textAlign(LEFT, TOP);
    text("Mauri", x + 60, y + 12);

    // Value
    fill(120, 255, 150);
    textSize(32);
    push();
    textFont(FreckleFace);
    text(Math.floor(this.mauri.mauri), x + 60, y + 28);
    pop();
  }

  // Mauri counter as a large circular dial beside the season/year ring: a green accent
  // ring, a "MAURI" label, and the value in the centre.
  renderMauriRing(cx, cy, r) {
    const val = Math.floor(this.mauri.mauri);
    const g = this.game;
    // The gain/sec line: Free Play's ecosystem income, or a module director's own steady
    // income (the Free Play years: the families plus every bird in the forest).
    // (...or a small-herd level's trickle: mechanics.ecosystemIncome.)
    const _eco = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS && LEVEL_MECHANICS.ecosystemIncome) || null;
    const modRate = (g && g.module && g.module.mauriPerSec) ? g.module.mauriPerSec()
      : ((_eco && g && g.ecosystemIncomePerSec) ? g.ecosystemIncomePerSec(_eco) : null);
    const showGain = modRate != null || !!(g && g.currentLevel && g.currentLevel.endless && g.ecosystemStats);
    let gainStr = '';
    if (showGain) {
      const mps = modRate != null ? modRate : (g.ecosystemStats().mauriPerSec || 0);
      gainStr = `${mps >= 0 ? '+' : ''}${mps.toFixed(1)}/s`;
    }
    // Cached (HudCache) on the two readouts it shows.
    HudCache.draw('mauriRing', cx - r - 4, cy - r - 4, r * 2 + 8, r * 2 + 8,
                  `${val}|${gainStr}|${r}|${SMALL_TEXT_BUMP}`,
                  () => this._drawMauriRing(cx, cy, r, val, showGain, gainStr));
  }

  _drawMauriRing(cx, cy, r, val, showGain, gainStr) {
    push();
    ellipseMode(CENTER);

    // Backing disc (matches renderSeasonRing's ground so the two read as a pair).
    noStroke();
    fill(22, 32, 27, 215);
    circle(cx, cy, r * 2);

    // Green accent ring.
    noFill();
    stroke(100, 200, 130, 225);
    strokeWeight(r * 0.10);
    circle(cx, cy, r * 2 - r * 0.14);

    // Label.
    noStroke();
    fill(150, 190, 160);
    textAlign(CENTER, CENTER);
    smallTextSize(11);
    text('MAURI', cx, cy - r * 0.44);

    // Value; scaled down for longer numbers so it never spills the disc.
    const str = String(val);
    // Nudge the value up a touch (endless) to make room for the gain/sec line below.
    const valY = showGain ? cy + r * 0.02 : cy + r * 0.12;
    let ts = r * 0.62;
    if (str.length >= 4) ts = r * 0.40;
    else if (str.length === 3) ts = r * 0.52;
    fill(120, 255, 150);
    push();
    textFont(FreckleFace);
    textSize(ts);
    text(str, cx, valY);
    pop();

    // Live mauri gain/sec under the counter (endless economy readout). Shares the
    // passive-income driver with the AVG POP dial (Game.ecosystemStats().mauriPerSec).
    if (showGain) {
      fill(150, 200, 165);
      smallTextSize(12);
      text(gainStr, cx, cy + r * 0.56);
    }

    pop();
  }

  // Ecosystem dial (endless): a ring whose arc fills with BALANCE (how even the
  // populations are, 0→1) and whose colour runs red (uneven) → green (even), like the
  // hunger bar. AVG POP sits big in the centre; below it the EQUALITY COEFFICIENT (the
  // applied balance term); the mauri/sec readout now lives under the MAURI counter.
  renderPopDial(cx, cy, r) {
    const g = this.game;
    if (!g.ecosystemStats) return;
    const s = g.ecosystemStats();
    const bal = Math.max(0, Math.min(1, s.balance || 0));
    const avgPop = Math.round(s.avgPop || 0);
    // Cached (HudCache) on its readouts; balance to 0.001 keeps the arc's end within a pixel.
    HudCache.draw('popDial', cx - r - 4, cy - r - 4, r * 2 + 8, r * 2 + 8,
                  `${avgPop}|${bal.toFixed(3)}|${r}|${SMALL_TEXT_BUMP}`,
                  () => this._drawPopDial(cx, cy, r, bal, avgPop));
  }

  _drawPopDial(cx, cy, r, bal, avgPop) {
    // red (uneven) → green (even).
    const col = [Math.round(lerp(214, 110, bal)), Math.round(lerp(74, 205, bal)), Math.round(lerp(60, 120, bal))];

    push();
    ellipseMode(CENTER);
    noStroke();
    fill(22, 32, 27, 215);
    circle(cx, cy, r * 2);

    // Track + balance arc (12 o'clock, clockwise).
    const RW = r * 0.14, d = (r - RW * 0.7) * 2, TOP = -HALF_PI;
    noFill();
    strokeCap(ROUND);
    stroke(60, 72, 64, 180); strokeWeight(RW);
    circle(cx, cy, d);
    if (bal > 0.001) {
      stroke(col[0], col[1], col[2]); strokeWeight(RW);
      arc(cx, cy, d, d, TOP, TOP + bal * TWO_PI);
    }

    // Centre: label, avg pop (big), and the equality coefficient (the applied balance).
    noStroke();
    textAlign(CENTER, CENTER);
    fill(150, 175, 155); smallTextSize(10);
    text('AVG POP', cx, cy - r * 0.44);
    fill(col[0], col[1], col[2]);
    push(); textFont(FreckleFace); textSize(r * 0.6);
    text(avgPop, cx, cy + r * 0.02); pop();
    fill(col[0], col[1], col[2]); smallTextSize(10);
    text(`eq ${bal.toFixed(2)}`, cx, cy + r * 0.44);
    pop();
  }

  // Unified season / year / time DIAL. One element in place of the old season
  // panel + TIME panel + level-countdown dial:
  //   • outer ring = the four seasons as coloured quadrants (summer top-right,
  //     clockwise); the CURRENT season is full strength, the rest dimmed, and a
  //     bright notch rides the exact point reached in the year (season progress).
  //   • endless levels add an inner ring = the four-year tour (≈ terrain
  //     quadrants); the current year's segment lights up, advancing one per year.
  //   • centre: era (static per level), season name, "YEAR n", and mm:ss.
  // For a single-year timed level the outer sweep IS the level's progress.
  renderSeasonRing(cx, cy, R) {
    const sm = this.seasonManager;
    if (!sm || !sm.current) return;
    const curIdx = sm.currentSeasonIndex | 0;
    const prog = Math.max(0, Math.min(1, sm.progress || 0));
    const g = this.game;
    const level = g.currentLevel || g.level || g.levelConfig || {};
    const cycle = (g.cycle | 0);
    const secs = Math.floor(g.playTime / 60);
    const timeStr = Math.floor(secs / 60) + ':' + (secs % 60).toString().padStart(2, '0');
    const season = sm.current;

    // The dial is cached (HudCache) on its season, year and clock; only the progress notch,
    // which creeps every frame, draws live, on top (nothing else on the dial overlaps it).
    HudCache.draw('seasonRing', cx - R - 4, cy - R - 4, R * 2 + 8, R * 2 + 8,
                  `${level.id}|${curIdx}|${season.name}|${season.color}|${cycle}|${timeStr}|${R}|${SMALL_TEXT_BUMP}`,
                  () => this._drawSeasonRingDial(cx, cy, R, curIdx, cycle, timeStr, level));

    // Progress notch: a bright dot at the current point in the year.
    const RW = R * 0.16;                    // season-ring thickness
    const ringD = (R - RW * 0.5) * 2;       // diameter the arc stroke is centred on
    const pAng = -HALF_PI + ((curIdx + prog) / 4) * TWO_PI;
    push();
    ellipseMode(CENTER);
    noStroke();
    fill(245, 250, 240);
    circle(cx + Math.cos(pAng) * (ringD / 2), cy + Math.sin(pAng) * (ringD / 2), RW * 0.9);
    pop();
  }

  // The season dial minus its progress notch (see renderSeasonRing).
  _drawSeasonRingDial(cx, cy, R, curIdx, cycle, timeStr, level) {
    const sm = this.seasonManager;
    const order = sm.seasonOrder;
    const endless = !!level.endless;

    const RW = R * 0.16;                    // season-ring thickness
    const ringD = (R - RW * 0.5) * 2;       // diameter the arc stroke is centred on
    const gapA = 0.055;                     // gap (rad) between season arcs
    const TOP = -HALF_PI;                   // 12 o'clock; summer starts here (→ top-right)

    push();
    ellipseMode(CENTER);

    // Backing disc so the centre text reads over the busy terrain.
    noStroke();
    fill(22, 32, 27, 205);
    circle(cx, cy, (R - RW) * 2 + 6);

    // Four season arcs. Current season full strength; the others dim.
    strokeCap(ROUND);
    for (let i = 0; i < 4; i++) {
      const col = color(SEASONS[order[i]].color);
      const a0 = TOP + i * HALF_PI + gapA;
      const a1 = TOP + (i + 1) * HALF_PI - gapA;
      noFill();
      stroke(red(col), green(col), blue(col), i === curIdx ? 255 : 90);
      strokeWeight(i === curIdx ? RW * 1.15 : RW);
      arc(cx, cy, ringD, ringD, a0, a1);
    }

    // Endless: inner four-year tour ring, the quadrant of the land the year is in lit, where it
    // lies on the map (row 0 is the top of the land): the terrain's own tour order, so year 1
    // lights the top right and the tour runs round as the land's does.
    if (endless) {
      const iD = (R - RW * 2.1) * 2;
      const T = this.game.terrain, ord = T && T._quadOrder && T._quadOrder.length === 4 ? T._quadOrder : [[1, 0], [0, 0], [0, 1], [1, 1]];
      const q = ord[((cycle % 4) + 4) % 4];
      const tourIdx = q[1] === 0 ? (q[0] === 1 ? 0 : 3) : (q[0] === 1 ? 1 : 2);   // arcs: TR, BR, BL, TL
      strokeWeight(R * 0.09);
      for (let i = 0; i < 4; i++) {
        noFill();
        if (i === tourIdx) stroke(210, 225, 190); else stroke(120, 135, 120, 90);
        arc(cx, cy, iD, iD, TOP + i * HALF_PI + 0.12, TOP + (i + 1) * HALF_PI - 0.12);
      }
    }

    // ---- centre text ---------------------------------------------------------
    const season = sm.current;
    textAlign(CENTER, CENTER);
    noStroke();

    // (A module level shows no name here: the story is enough.)
    let era = level.freeplaySchedule ? 'FREEPLAY'
      : (level.module ? '' : ((level.menu && level.menu.subtitle) ? level.menu.subtitle : ''));
    era = era.replace(/^[~\s]+/, '').toUpperCase();
    if (era) { fill(150, 175, 155); smallTextSize(9); text(era, cx, cy - R * 0.3); }

    const sc = color(season.color);
    fill(red(sc), green(sc), blue(sc));
    push(); textFont(FreckleFace); textSize(21); text(season.name.toUpperCase(), cx, cy - R * 0.13); pop();

    fill(200, 220, 205);
    smallTextSize(11);
    text('YEAR ' + (cycle + 1), cx, cy + R * 0.17);

    fill(205, 240, 215);
    push(); textFont(FreckleFace); textSize(19); text(timeStr, cx, cy + R * 0.45); pop();

    pop();
  }

  renderSeasonPanel(x, y) {
    const season = this.seasonManager.current;
    const progress = this.seasonManager.progress;
    const nextSeason = this.seasonManager.next;

    // Container
    fill(35, 55, 40, 200);
    stroke(70, 110, 80);
    strokeWeight(1);
    rect(x, y, 280, 70, 10);

    // Season icon (large)
    fill(255);
    noStroke();
    textSize(36);
    textAlign(LEFT, CENTER);
    text(season.icon, x + 15, y + 35);

    // Season name
    let seasonCol = color(season.color);
    fill(seasonCol);
    textSize(18);
    textAlign(LEFT, TOP);
    text(season.name, x + 60, y + 10);

    // Progress bar
    const barX = x + 60;
    const barY = y + 38;
    const barW = 200;
    const barH = 10;

    fill(40, 50, 45);
    noStroke();
    rect(barX, barY, barW, barH, 5);

    // Fill with gradient
    let nextCol = color(nextSeason.color);
    let gradientCol = lerpColor(seasonCol, nextCol, progress);
    fill(gradientCol);
    rect(barX, barY, barW * progress, barH, 5);
  }

  renderTimer(x, y) {
    const seconds = Math.floor(this.game.playTime / 60);
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;
    const timeStr = `${minutes}:${secs.toString().padStart(2, '0')}`;

    // Container
    fill(35, 55, 40, 200);
    stroke(70, 110, 80);
    strokeWeight(1);
    rect(x, y, 120, 70, 10);

    // Label
    fill(140, 180, 150);
    noStroke();
    smallTextSize(11);
    textAlign(CENTER, TOP);
    text("TIME", x + 60, y + 10);

    // Time value
    fill(200, 240, 210);
    textSize(28);
    push();
    textFont(FreckleFace);
    textAlign(CENTER, TOP);
    text(timeStr, x + 60, y + 28);
    pop();
  }

  /**
   * Resolve the active level's time limit, in FRAMES (playTime's own unit).
   * Levels declare this as e.g. `timeLimit: 14400` (4 min @ 60fps).
   *
   * The level config may hang off the game object under a few different
   * names depending on how it was loaded, so check the likely ones and fall
   * back to a bare `game.timeLimit` if the game copies it up. Returns null
   * for an untimed level, in which case no pie is drawn.
   */
  _levelTimeLimitFrames() {
    const g = this.game;
    const level = g.level || g.currentLevel || g.levelConfig || g.levelData;

    if (level && level.timeLimit != null) return level.timeLimit;
    if (g.timeLimit != null) return g.timeLimit;
    if (LEVEL_CLOCK.fallbackSeconds != null) return LEVEL_CLOCK.fallbackSeconds * 60;
    return null;
  }

  /**
   * How much of the level is left.
   * Returns { remaining, total, fraction } with times in SECONDS (for the
   * readout) and fraction in 0..1 (1 = level just started, 0 = time up),
   * or null if the level is untimed.
   */
  _levelTimeRemaining() {
    const totalFrames = this._levelTimeLimitFrames();
    if (!totalFrames || totalFrames <= 0) return null;

    const remainingFrames = Math.max(0, totalFrames - this.game.playTime);

    return {
      remaining: remainingFrames / 60,
      total: totalFrames / 60,
      fraction: remainingFrames / totalFrames
    };
  }

  /**
   * Level countdown pie, drawn to the right of the TIME panel.
   * The filled wedge is the proportion of the LEVEL still remaining - it
   * starts as a full disc and is eaten away clockwise from 12 o'clock,
   * reaching nothing exactly as the level ends. It shows no minutes and has
   * no moving hand; the only thing it encodes is "how much level is left".
   *
   * x, y is the top-left of a LEVEL_CLOCK.size square, matching the 70px
   * height of its neighbouring panels.
   */
  renderLevelClock(x, y, size = LEVEL_CLOCK.size) {
    if (!LEVEL_CLOCK.enabled) return;

    const t = this._levelTimeRemaining();
    if (!t) return;   // untimed level - nothing to count down
    const cx = x + size / 2;
    const cy = y + size / 2;
    const r = size / 2 - 4;

    // Urgency colour: calm -> amber -> red as the wedge shrinks
    let col = LEVEL_CLOCK.calmColor;
    if (t.fraction <= LEVEL_CLOCK.dangerAt) col = LEVEL_CLOCK.dangerColor;
    else if (t.fraction <= LEVEL_CLOCK.warnAt) col = LEVEL_CLOCK.warnColor;

    // Pulse the wedge inside the danger band (steady once time is actually up)
    let wedgeAlpha = 255;
    if (t.fraction <= LEVEL_CLOCK.dangerAt && t.remaining > 0) {
      const phase = (this.game.playTime / 60) * TWO_PI * LEVEL_CLOCK.pulseHz;
      wedgeAlpha = 165 + 90 * ((Math.sin(phase) + 1) / 2);
    }

    push();

    // Spent portion: the whole disc, left exposed as the wedge retreats
    noStroke();
    fill(LEVEL_CLOCK.spentColor[0], LEVEL_CLOCK.spentColor[1],
         LEVEL_CLOCK.spentColor[2], LEVEL_CLOCK.spentColor[3]);
    ellipse(cx, cy, r * 2, r * 2);

    // Remaining slice, depleting clockwise from 12 o'clock. Draw a plain disc when nearly
    // full (p5 won't close a full-circle arc cleanly).
    if (t.fraction >= 0.999) {
      fill(col[0], col[1], col[2], wedgeAlpha);
      ellipse(cx, cy, r * 2, r * 2);
    } else if (t.fraction > 0.001) {
      fill(col[0], col[1], col[2], wedgeAlpha);
      arc(cx, cy, r * 2, r * 2, -HALF_PI, -HALF_PI + TWO_PI * t.fraction, PIE);
    }

    // Outer ring, so an empty or nearly-empty pie still reads as a dial
    noFill();
    stroke(LEVEL_CLOCK.faceStroke[0], LEVEL_CLOCK.faceStroke[1],
           LEVEL_CLOCK.faceStroke[2]);
    strokeWeight(1.5);
    ellipse(cx, cy, r * 2, r * 2);

    // Numeric readout once things get tight
    if (LEVEL_CLOCK.showNumbersWhenLow && t.fraction <= LEVEL_CLOCK.warnAt) {
      const m = Math.floor(t.remaining / 60);
      const s = Math.floor(t.remaining % 60);
      const label = `${m}:${s.toString().padStart(2, '0')}`;

      // Knock the centre back so the label stays legible over the wedge
      noStroke();
      fill(20, 32, 26, 215);
      ellipse(cx, cy + 1, 44, 22);

      fill(col[0], col[1], col[2]);
      textAlign(CENTER, CENTER);
      textSize(15);
      push();
      textFont(FreckleFace);
      text(label, cx, cy + 1);
      pop();
    }

    pop();
  }

  renderMigrationHint(x, y) {
    // Container
    fill(30, 45, 35, 180);
    noStroke();
    rect(x, y, this.layout.migrationHintWidth, 50, 8);

    // Get seasonal message
    const message = this.getSeasonalMessage();

    // Icon based on message type
    const icon = message.icon || '📢';
    fill(255);
    textSize(24);
    textAlign(LEFT, CENTER);
    text(icon, x + 15, y + 25);

    // Main message
    fill(message.color[0], message.color[1], message.color[2]);
    textSize(14);
    textAlign(LEFT, CENTER);
    text(message.text, x + 50, y + 18);

    // Secondary hint
    if (message.subtext) {
      fill(120, 150, 140);
      smallTextSize(11);
      text(message.subtext, x + 50, y + 36);
    }
  }

  renderPauseButton(x, y) {
    const size = this.layout.pauseBtnSize;
    const isHovered = mouseX > x && mouseX < x + size &&
                      mouseY > y && mouseY < y + size;
    const isPaused = this.game.state === GAME_STATE.PAUSED;

    // Button background
    if (isHovered) {
      fill(50, 85, 60);
      stroke(100, 160, 120);
      strokeWeight(2);
    } else {
      fill(35, 55, 40, 200);
      stroke(70, 110, 80);
      strokeWeight(1);
    }
    rect(x, y, size, size, 10);

    // Icon
    noStroke();
    const centerX = x + size / 2;
    const centerY = y + size / 2;

    if (isPaused) {
      // Play triangle
      fill(100, 220, 130);
      beginShape();
      vertex(centerX - 8, centerY - 14);
      vertex(centerX - 8, centerY + 14);
      vertex(centerX + 14, centerY);
      endShape(CLOSE);
    } else {
      // Pause bars
      fill(180, 200, 190);
      rect(centerX - 12, centerY - 12, 8, 24, 2);
      rect(centerX + 4, centerY - 12, 8, 24, 2);
    }
  }

  // Fast-forward toggle: a double-chevron. Framed + tinted while 2× speed is active.
  renderFastForwardButton(x, y) {
    const size = this.layout.pauseBtnSize;
    const isHovered = mouseX > x && mouseX < x + size &&
                      mouseY > y && mouseY < y + size;
    const isOn = !!(this.game && this.game.fastForward);

    if (isOn) {
      fill(46, 78, 56);
      stroke(120, 180, 140);
      strokeWeight(2);
    } else if (isHovered) {
      fill(50, 85, 60);
      stroke(100, 160, 120);
      strokeWeight(2);
    } else {
      fill(35, 55, 40, 200);
      stroke(70, 110, 80);
      strokeWeight(1);
    }
    rect(x, y, size, size, 10);

    // Two right-pointing triangles (⏩). Brightens when active.
    noStroke();
    fill(isOn ? [120, 220, 140] : [180, 200, 190]);
    const cx = x + size / 2;
    const cy = y + size / 2;
    const tw = 11, th = 12;   // triangle half-width / half-height
    for (const dx of [-tw, 1]) {
      beginShape();
      vertex(cx + dx, cy - th);
      vertex(cx + dx, cy + th);
      vertex(cx + dx + tw, cy);
      endShape(CLOSE);
    }
  }

  renderFullscreenButton(x, y) {
    const size = this.layout.pauseBtnSize;
    const isHovered = mouseX > x && mouseX < x + size &&
                      mouseY > y && mouseY < y + size;

    // Button background (matches pause button styling)
    if (isHovered) {
      fill(50, 85, 60);
      stroke(100, 160, 120);
      strokeWeight(2);
    } else {
      fill(35, 55, 40, 200);
      stroke(70, 110, 80);
      strokeWeight(1);
    }
    rect(x, y, size, size, 10);

    // Corner-bracket icon: opens outward to enter fullscreen,
    // inward to exit.
    const cx = x + size / 2;
    const cy = y + size / 2;
    const fsOn = this.config.fullscreen;
    const o = fsOn ? 5 : 13;    // bracket corner offset from centre
    const len = 8;              // bracket arm length
    const dir = fsOn ? 1 : -1;  // arms point outward when exiting, inward when entering

    stroke(180, 200, 190);
    strokeWeight(3);
    noFill();
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const px = cx + sx * o;
      const py = cy + sy * o;
      line(px, py, px + sx * dir * len, py);
      line(px, py, px, py + sy * dir * len);
    }
  }

  // ==========================================
  // SEASONAL MESSAGES
  // ==========================================

  getSeasonalMessage() {
    const seasonKey = this.seasonManager.currentKey;
    const nextSeasonKey = this.seasonManager.nextKey;
    const progress = this.seasonManager.progress;

    const aliveMoas = this.simulation.moas.filter(m => m.alive);
    const avgHunger = aliveMoas.length > 0
      ? aliveMoas.reduce((sum, m) => sum + m.hunger, 0) / aliveMoas.length
      : 0;
    const migratingCount = aliveMoas.filter(m => m.isMigrating).length;

    // Urgent warnings take priority
    if (avgHunger > 70 && aliveMoas.length > 0) {
      return {
        icon: '⚠️',
        text: 'Your moa are starving! Place food sources immediately.',
        subtext: 'Kawakawa groves and Harakeke provide quick nutrition.',
        color: [255, 150, 100]
      };
    }

    if (this.simulation.eagles.some(e => e.state === 'hunting' || e.state === 'diving')) {
      return {
        icon: '🦅',
        text: 'A Pouākai is on the hunt!',
        subtext: 'A sudden thunderstorm or heavy fern cover could thwart its pursuit.',
        color: [255, 120, 120]
      };
    }

    // Season transition warnings
    if (progress > 0.75) {
      return this.getSeasonTransitionMessage(nextSeasonKey);
    }

    // Current season messages
    return this.getCurrentSeasonMessage(seasonKey, migratingCount, aliveMoas.length);
  }

  getSeasonTransitionMessage(nextSeasonKey) {
    const messages = {
      'autumn': {
        icon: '🍂',
        text: 'Summer is ending; the mountains will snow over.',
        subtext: 'High elevation plants will become less nutritious; be prepared!',
        color: [255, 200, 130]
      },
      'winter': {
        icon: '❄️',
        text: 'Winter is coming! High ground will become barren.',
        subtext: 'Moa will migrate to the forest. Help them out!',
        color: [180, 200, 255]
      },
      'spring': {
        icon: '🌸',
        text: 'Spring is near; plants will begin to regrow.',
        subtext: 'Good nesting conditions ahead!',
        color: [255, 180, 200]
      },
      'summer': {
        icon: '☀️',
        text: 'It\'s nearly summer; Upland moa will migrate.',
        subtext: 'Moa can forage across all elevations below the snow line!',
        color: [255, 240, 150]
      }
    };

    return messages[nextSeasonKey] || messages['summer'];
  }

  getCurrentSeasonMessage(seasonKey, migratingCount, moaCount) {
    const messages = {
      'summer': {
        icon: '☀️',
        text: 'Summer: Moa can forage freely across all elevations.',
        subtext: migratingCount > 0
          ? `${migratingCount} moa currently moving to new areas.`
          : 'All biomes are productive. Good time to expand territory.',
        color: [255, 230, 150]
      },
      'autumn': {
        icon: '🍂',
        text: 'Autumn: Plants slowing growth. Prepare for winter.',
        subtext: migratingCount > 0
          ? `${migratingCount} moa moving to lower ground.`
          : 'High elevation food becoming scarce.',
        color: [255, 180, 100]
      },
      'winter': {
        icon: '❄️',
        text: 'Winter: High elevations are barren. Stay in lowlands.',
        subtext: migratingCount > 0
          ? `${migratingCount} moa still migrating to safety.`
          : 'Focus on shelters and maintaining food sources.',
        color: [180, 210, 255]
      },
      'spring': {
        icon: '🌸',
        text: 'Spring: Plants regrow, and territory expands uphill.',
        subtext: moaCount < CONFIG.maxMoaPopulation * 0.2
          ? 'Moa are dwindling! encourage breeding with nesting sites.'
          : 'The subalpine region is warm enough for Upland species again.',
        color: [255, 200, 220]
      }
    };

    return messages[seasonKey] || messages['summer'];
  }

  // ==========================================
  // BOTTOM BAR - Centered layout
  // ==========================================

  renderBottomBar() {
    // Mauri dial at the left of the bar, beside the tools it pays for.
    // (Its x, and the selected tool's panel, follow the toolbar's morph: _morphValue.)
    this.renderMauriRing(this._morphValue('ringX:dock', this.layout.mauriRingCX), this.layout.mauriRingCY, this.layout.mauriRingR);
    if (this.game._mastGoalPanelActive && this.game._mastGoalPanelActive()) this.renderMastBar();
    this.renderToolbar();

    const infoX = this._morphValue('toolInfoX:dock', this.layout.selectedToolX);   // (eased whether shown or not)
    if (this.game.selectedPlaceable) this.renderSelectedToolInfo(infoX);
    this._renderNeedsCard();
  }

  // ---- The toolbar's morph: when the tools on offer change (a season's turn, a new year), the
  // buttons that stay slide to their new places, new ones grow in where they belong and those
  // going shrink away where they were, and the Mauri dial slides with the row. Each button eases
  // toward its place (UI_MORPH_MS, the time constant, on real time so it reads the same at any
  // frame rate); the row draws live while anything moves, and from its cache once all is still.
  // Docked and full-screen rows keep their own (`mode`), so switching between them doesn't slide.
  _morphToolbar(mode, startX, slots, palette) {
    const M = this._morph || (this._morph = {}), g = this.game;
    let st = M[mode];
    // (A new level, or the same one started again: the row is simply there.)
    if (st && (st.level !== g.currentLevel || g.playTime < st.at)) st = null;
    const fresh = !st;
    if (!st) st = M[mode] = { items: new Map(), f: -1, level: g.currentLevel, at: 0 };
    st.at = g.playTime || 0;
    const step = st.f === frameCount ? 0 : this._morphStep();
    st.f = frameCount;
    const seen = new Set();
    let i = 0;
    for (const type in palette) {
      const tx = startX + slots[i];
      let it = st.items.get(type);
      if (!it) { it = { x: tx, a: fresh ? 1 : 0, s: fresh ? 1 : UI_MORPH_SMALL }; st.items.set(type, it); }
      Object.assign(it, { def: palette[type], i, tx, ta: 1, ts: 1 });
      seen.add(type);
      i++;
    }
    let moving = false;
    for (const [type, it] of st.items) {
      if (!seen.has(type)) Object.assign(it, { i: -1, ta: 0, ts: UI_MORPH_SMALL });
      it.x += (it.tx - it.x) * step; it.a += (it.ta - it.a) * step; it.s += (it.ts - it.s) * step;
      if (Math.abs(it.tx - it.x) < 0.3) it.x = it.tx;
      if (Math.abs(it.ta - it.a) < 0.01) it.a = it.ta;
      if (Math.abs(it.ts - it.s) < 0.004) it.s = it.ts;
      if (it.i < 0 && it.a <= 0) { st.items.delete(type); continue; }
      if (it.x !== it.tx || it.a !== it.ta || it.s !== it.ts) moving = true;
    }
    st.moving = moving;
    return st;
  }

  // This frame's share of the way to a morph's target (real time: deltaTime, capped so a stall
  // doesn't jump).
  _morphStep() {
    const dt = (typeof deltaTime === 'number' && deltaTime > 0) ? Math.min(100, deltaTime) : 16.7;
    return 1 - Math.exp(-dt / UI_MORPH_MS);
  }

  // A HUD value that follows the toolbar's morph (the Mauri dial's x, the selected tool's panel):
  // it eases to `to` with the buttons, and is there at once the first time it is asked for.
  _morphValue(key, to) {
    const V = this._morphVals || (this._morphVals = {}), v = V[key], g = this.game;
    if (!v || v.level !== g.currentLevel) { V[key] = { v: to, f: frameCount, level: g.currentLevel }; return to; }
    if (v.f !== frameCount) {
      v.v += (to - v.v) * this._morphStep();
      if (Math.abs(to - v.v) < 0.3) v.v = to;
      v.f = frameCount;
    }
    return v.v;
  }

  renderToolbar(startX = this.layout.toolbarStartX, toolbarY = this.toolbarY) {
    const btnY = toolbarY;
    const btnSize = this.layout.toolbarBtnSize;
    const slots = this._toolbarSlotOffsets();
    const palette = this.game.activePlaceables || PLACEABLES;
    // Icon disc scales with the button (tuned at the 84px default); see _drawToolbarRow.
    const k = btnSize / 84;
    const disc = Math.round(48 * k);
    const mode = this.config.fullscreen ? 'fs' : 'dock';
    const morph = this._morphToolbar(mode, startX, slots, palette);
    this._morphValue('rowX:' + mode, startX);   // (the mast bar's: renderMastBar)
    const xOf = (type, x) => { const it = morph.items.get(type); return it ? it.x : x; };

    // The row is cached (HudCache) on each tool's state; the Storm recharge wedge and the
    // hover tooltip change every frame, so they draw live on top of it.
    let sig = `${btnSize}|${SMALL_TEXT_BUMP}|`;
    let hoveredDef = null, hoveredX = 0, stormX = null;
    const unlockGlows = [], recharging = [];
    let i = 0;
    for (const type in palette) {
      const def = palette[type];
      const x = xOf(type, startX + slots[i]);
      const isHovered = mouseX > x && mouseX < x + btnSize && mouseY > btnY && mouseY < btnY + btnSize;
      const cooling = this._toolRecharge(type, def) != null;
      sig += `${type}:${this.game.selectedPlaceable === type ? 1 : 0}` +
             `${this.mauri.canAfford(def.cost) ? 1 : 0}${isHovered ? 1 : 0}${this.game.isToolLocked(type) ? 1 : 0}${cooling ? 1 : 0},`;
      unlockGlows.push({ type, x });
      if (isHovered) { hoveredDef = def; hoveredX = x; }
      if (type === 'Storm') stormX = x;
      if (cooling) recharging.push({ x, f: this._toolRecharge(type, def) });
      i++;
    }
    const rowW = slots.length ? slots[slots.length - 1] + btnSize : 0;
    if (morph.moving) {
      // Mid-morph: each button where it is now, at its size and fade (a leaving one without its number).
      for (const [type, it] of morph.items) {
        push();
        const cx = it.x + btnSize / 2, cy = btnY + btnSize / 2;
        translate(cx, cy); scale(it.s); translate(-cx, -cy);
        if (it.a < 1) drawingContext.globalAlpha *= Math.max(0, it.a);
        this._drawToolButton(type, it.def, it.i, it.x, btnY, btnSize);
        pop();
      }
    } else {
      // Bounds: the buttons' strokes overhang a few px, and the hotkey numbers sit below.
      HudCache.draw('toolbar', startX - 6, btnY - 6, rowW + 12, btnSize + 36, sig,
                    () => this._drawToolbarRow(startX, btnY, btnSize, slots, palette));
    }

    // A tool that has just unlocked glows for a few seconds (Game.unlockTool).
    for (const u of unlockGlows) {
      const t = this.game.toolUnlockAge(u.type);
      if (t == null || t > 240) continue;
      const fade = 1 - t / 240, pulse = 0.5 + 0.5 * Math.sin(t * 0.15);
      push();
      noFill();
      stroke(255, 230, 140, 255 * fade * (0.5 + 0.5 * pulse));
      strokeWeight(3 + 5 * pulse * fade);
      rect(u.x - 4, btnY - 4, btnSize + 8, btnSize + 8, 13);
      pop();
    }

    // Storm recharge: a clock-style wedge over the icon covering the remaining cooldown,
    // its edge advancing clockwise until ready.
    if (stormX !== null && !this.game.isToolLocked('Storm')) {
      const cdRemaining = (this.game._stormCooldownUntil || 0) - this.game.playTime;
      if (cdRemaining > 0) {
        const cdTotal = this.game._stormCooldownDuration || 600;
        const elapsed = constrain(1 - cdRemaining / cdTotal, 0, 1);
        push();
        translate(stormX + btnSize / 2, btnY + btnSize / 2 - 11 * k);
        fill(15, 20, 25, 170);
        noStroke();
        arc(0, 0, disc, disc, -HALF_PI + elapsed * TWO_PI, -HALF_PI + TWO_PI, PIE);
        pop();
      }
    }

    // A one-shot tool recharging (the Rimu Berry Scramble): the same wedge, over its greyed button.
    for (const r of recharging) {
      push();
      translate(r.x + btnSize / 2, btnY + btnSize / 2 - 11 * k);
      fill(15, 20, 25, 170);
      noStroke();
      arc(0, 0, disc, disc, -HALF_PI + r.f * TWO_PI, -HALF_PI + TWO_PI, PIE);
      pop();
    }

    // Tooltip on hover
    if (hoveredDef) this.renderToolTooltip(hoveredX + btnSize / 2, btnY - 10, hoveredDef);
  }

  // A one-shot (global) tool still recharging after use: how far along it is (0 to 1), else null.
  _toolRecharge(type, def) {
    if (!def || !def.global) return null;
    const g = this.game, until = (g._globalCooldownUntil && g._globalCooldownUntil[type]) || 0;
    const left = until - g.playTime;
    if (left <= 0) return null;
    return constrain(1 - left / (def.cooldown || 3600), 0, 1);
  }

  // The toolbar buttons themselves (everything but the Storm wedge and the tooltip), drawn
  // into the HudCache when a tool's state changes.
  _drawToolbarRow(startX, btnY, btnSize, slots, palette) {
    let i = 0;
    for (const type in palette) {
      this._drawToolButton(type, palette[type], i, startX + slots[i], btnY, btnSize);
      i++;
    }
  }

  // One toolbar button at (x, btnY): `i` its place in the row (its hotkey is i + 1; -1, one on its
  // way out of the row, has none).
  _drawToolButton(type, def, i, x, btnY, btnSize) {
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const base = [22, 34, 28], grey = [70, 70, 70];
    // Icon disc, glyphs and labels scale with the button (tuned at the 84px default), so a
    // fit-shrunk row stays in proportion.
    const k = btnSize / 84;
    const disc = Math.round(48 * k);
    const isSelected = this.game.selectedPlaceable === type;
    const locked = this.game.isToolLocked(type);   // greyed until the level unlocks it
    // (A one-shot tool that is recharging is greyed with no frame or ring until it is ready.)
    const recharging = this._toolRecharge(type, def) != null;
    const canAfford = !locked && this.mauri.canAfford(def.cost) && !recharging;
    const isHovered = mouseX > x && mouseX < x + btnSize &&
                      mouseY > btnY && mouseY < btnY + btnSize;

    // Button: framed in the colour of the fauna it's for (SPECIES_UI_COLORS) over a
    // dark wash of it; both strengthen on hover/selection. Unaffordable tools grey out
    // but keep a hint of the frame colour so the grouping still reads. (A level can dress a
    // tool in another colourway, toolColorKey: the Mauri dial's green for a tool that feeds it.)
    const hc = speciesUIColor(toolColorKey(def));
    let bg, edge, weight;
    if (!canAfford) {
      bg = [35, 35, 35]; edge = mix(grey, hc, 0.35); weight = 1.5;
    } else if (isSelected) {
      bg = mix(base, hc, 0.38); edge = hc; weight = 3.5;
    } else if (isHovered) {
      bg = mix(base, hc, 0.26); edge = hc; weight = 2.5;
    } else {
      bg = mix(base, hc, 0.16); edge = mix(base, hc, 0.75); weight = 2;
    }
    fill(bg[0], bg[1], bg[2]);
    if (recharging) noStroke();
    else { stroke(edge[0], edge[1], edge[2]); strokeWeight(weight); }
    rect(x, btnY, btnSize, btnSize, 10);

    // Icon backing disc in the fauna colour, darkened so the sprite/glyph reads on it.
    push();
    translate(x + btnSize / 2, btnY + btnSize / 2 - 11 * k);

    const discCol = canAfford ? mix([0, 0, 0], hc, 0.6) : [60, 60, 60];
    fill(discCol[0], discCol[1], discCol[2]);
    if (canAfford) { stroke(hc[0], hc[1], hc[2]); strokeWeight(1.5); } else noStroke();
    ellipse(0, 0, disc, disc);
    noStroke();

    // Icon (origin is already the centre of the icon circle)
    this.renderPlaceableIcon(def, 0, 0, Math.round(40 * k), Math.round(27 * k),
                             canAfford ? 240 : 100);
    pop();

    // Cost (duration and the rest are in the tooltip and the selected-tool panel)
    noStroke();
    smallTextSize(Math.round(15 * k));
    textAlign(CENTER, BOTTOM);
    const costCol = (locked || recharging) ? [110, 110, 110] : (canAfford ? [180, 255, 190] : [255, 120, 120]);
    fill(costCol[0], costCol[1], costCol[2]);
    text(def.cost, x + btnSize / 2, btnY + btnSize - 5 * k);

    // Hotkey number
    if (i >= 0) {
      fill(120, 150, 130);
      smallTextSize(Math.round(13 * k));
      textAlign(CENTER, TOP);
      text(i + 1, x + btnSize / 2, btnY + btnSize + 4);
    }
  }

  // Draws a placeable's palette icon centred on (cx, cy): a drawn icon when the def names
  // an `iconDraw`, pixel art when it names an `iconSprite`, else the emoji glyph.
  // spriteSize/glyphSize differ (art fills more).
  renderPlaceableIcon(def, cx, cy, spriteSize, glyphSize, alpha = 255) {
    if (def.iconDraw && this._drawToolIcon(def.iconDraw, cx, cy, spriteSize, alpha)) return;
    const sprite = def.iconSprite ? placeableSprites.icons[def.iconSprite] : null;

    if (sprite && sprite.width > 0) {
      push();
      imageMode(CENTER);
      tint(255, alpha);
      image(sprite, cx, cy, spriteSize, spriteSize);
      pop();
      return;
    }

    fill(255, 255, 255, alpha);
    textSize(glyphSize);
    textAlign(CENTER, CENTER);
    text(def.icon, cx, cy);
  }

  // Drawn palette icons (def.iconDraw), centred on (cx, cy) within a box of size s. Returns
  // false when it can't draw (unknown kind, art not loaded) so the caller falls back.
  _drawToolIcon(kind, cx, cy, s, alpha) {
    const a = alpha / 255;
    let drawn = true;
    push();
    translate(cx, cy);
    switch (kind) {
      case 'kawakawa':  this._iconKawakawa(s, a); break;
      case 'egg':       this._iconEgg(s, a); break;
      case 'nest':      this._iconNest(s, a); break;
      case 'waterhole': this._iconWaterhole(s, a); break;
      case 'storm':     drawn = this._iconStorm(s, alpha); break;
      default:          drawn = false;
    }
    pop();
    return drawn;
  }

  // One sprig of the kawakawa's radial tuft: a stem and a single heart-shaped leaf (notch
  // at the stem, tip up), in the plant's own greens and veining.
  _iconKawakawa(s, a) {
    rotate(0.38);
    const lh = s * 0.58, w = s * 0.28;      // leaf height, half-width
    const by = s * 0.06, ty = by - lh;       // leaf base (where the stem joins) and tip
    const n = s * 0.06;                     // depth of the heart's notch

    noFill();
    stroke(128, 160, 78, 255 * a);
    strokeWeight(Math.max(1.5, s * 0.07));
    bezier(-s * 0.1, s * 0.5, -s * 0.06, s * 0.3, 0, by + s * 0.08, 0, by - n);

    fill(85, 155, 55, 255 * a);
    stroke(60, 120, 45, 255 * a);
    strokeWeight(Math.max(1, s * 0.03));
    beginShape();
    vertex(0, by - n);
    bezierVertex(-w * 0.25, by + s * 0.05, -w * 1.05, by + s * 0.04, -w, by - lh * 0.3);
    bezierVertex(-w * 0.95, by - lh * 0.62, -w * 0.4, ty + lh * 0.12, 0, ty);
    bezierVertex(w * 0.4, ty + lh * 0.12, w * 0.95, by - lh * 0.62, w, by - lh * 0.3);
    bezierVertex(w * 1.05, by + s * 0.04, w * 0.25, by + s * 0.05, 0, by - n);
    endShape(CLOSE);

    // Midrib and paired side veins.
    stroke(55, 110, 40, 255 * a);
    strokeWeight(Math.max(0.8, s * 0.025));
    line(0, by - n, 0, ty + lh * 0.1);
    strokeWeight(Math.max(0.6, s * 0.018));
    for (const t of [0.22, 0.45, 0.68]) {
      const y = (by - n) + (ty - (by - n)) * t;
      const dx = w * (0.62 - t * 0.35);
      line(0, y, -dx, y - lh * 0.1);
      line(0, y, dx, y - lh * 0.1);
    }
  }

  // Egg outline centred on the origin, narrow end up.
  _eggShape(w, h) {
    beginShape();
    vertex(0, -h / 2);
    bezierVertex(w * 0.36, -h / 2, w / 2, -h * 0.08, w / 2, h * 0.1);
    bezierVertex(w / 2, h * 0.36, w * 0.28, h / 2, 0, h / 2);
    bezierVertex(-w * 0.28, h / 2, -w / 2, h * 0.36, -w / 2, h * 0.1);
    bezierVertex(-w / 2, -h * 0.08, -w * 0.36, -h / 2, 0, -h / 2);
    endShape(CLOSE);
  }

  // A speckled moa egg in the in-world clutch's warm off-white (EGG_COLORS).
  _drawEgg(w, h, a) {
    fill(245, 238, 220, 255 * a);
    stroke(170, 160, 140, 255 * a);
    strokeWeight(Math.max(1, w * 0.05));
    this._eggShape(w, h);
    noStroke();
    fill(255, 255, 255, 120 * a);
    ellipse(-w * 0.16, -h * 0.14, w * 0.28, h * 0.34);
    fill(165, 150, 120, 180 * a);
    for (const [px, py, d] of [[0.14, 0.04, 0.11], [-0.12, 0.2, 0.08], [0.2, 0.27, 0.09],
                               [-0.02, 0.36, 0.07], [0.07, -0.2, 0.08], [-0.24, 0.02, 0.06]]) {
      ellipse(w * px, h * py, w * d, w * d);
    }
  }

  _iconEgg(s, a) {
    const w = s * 0.6, h = s * 0.78;
    noStroke();
    fill(0, 0, 0, 70 * a);
    ellipse(s * 0.03, h * 0.46, w * 0.95, h * 0.16);   // ground shadow
    this._drawEgg(w, h, a);
  }

  // A twig scrape holding a small clutch, like the in-world nesting site.
  _iconNest(s, a) {
    noStroke();
    fill(78, 64, 42, 255 * a);
    ellipse(0, s * 0.14, s * 0.94, s * 0.5);    // outer rim
    fill(48, 38, 24, 255 * a);
    ellipse(0, s * 0.1, s * 0.66, s * 0.3);     // hollow
    for (const [x, y] of [[-s * 0.15, s * 0.0], [s * 0.13, -s * 0.02], [0, s * 0.06]]) {
      push();
      translate(x, y);
      this._drawEgg(s * 0.26, s * 0.34, a);
      pop();
    }
    // Front lip of twigs over the clutch.
    noFill();
    stroke(118, 94, 60, 255 * a);
    strokeWeight(Math.max(1.5, s * 0.08));
    arc(0, s * 0.14, s * 0.86, s * 0.42, 0.15, PI - 0.15);
    stroke(90, 70, 44, 255 * a);
    strokeWeight(Math.max(1, s * 0.035));
    line(-s * 0.4, s * 0.22, -s * 0.12, s * 0.34);
    line(s * 0.06, s * 0.36, s * 0.38, s * 0.2);
  }

  // A small pool: muddy bank, water, rippling rings and a few reeds.
  _iconWaterhole(s, a) {
    noStroke();
    fill(70, 56, 36, 230 * a);
    ellipse(0, s * 0.14, s * 0.94, s * 0.52);
    fill(48, 112, 150, 255 * a);
    ellipse(0, s * 0.12, s * 0.8, s * 0.4);
    fill(88, 160, 196, 255 * a);
    ellipse(-s * 0.06, s * 0.09, s * 0.5, s * 0.2);
    noFill();
    stroke(200, 235, 248, 210 * a);
    strokeWeight(Math.max(1, s * 0.03));
    ellipse(s * 0.1, s * 0.13, s * 0.3, s * 0.11);
    ellipse(s * 0.1, s * 0.13, s * 0.14, s * 0.05);
    stroke(98, 140, 70, 255 * a);
    strokeWeight(Math.max(1, s * 0.04));
    line(-s * 0.36, s * 0.1, -s * 0.4, -s * 0.3);
    line(-s * 0.3, s * 0.12, -s * 0.26, -s * 0.2);
    line(-s * 0.42, s * 0.13, -s * 0.5, -s * 0.12);
  }

  // The storm's own art: a bolt striking out of a cloud (placeableSprites).
  _iconStorm(s, alpha) {
    const cloud = placeableSprites.cloud2 || placeableSprites.cloud1;
    const bolt = placeableSprites.bolt;
    if (!cloud || !(cloud.width > 0)) return false;
    imageMode(CENTER);
    if (bolt && bolt.width > 0) {
      tint(255, 236, 140, alpha);
      image(bolt, s * 0.06, s * 0.22, s * 0.7, s * 0.7);
    }
    tint(255, alpha);
    image(cloud, 0, -s * 0.12, s * 1.15, s * 1.15);
    noTint();
    return true;
  }

  // Hover card above a toolbar button, centred on x with its bottom edge at y. Kept short: the
  // tool's name and the lead of its description (toolTooltipLead). The cost is on the button and
  // how long it lasts in the selected-tool panel, so neither is repeated. Sized to its text: as
  // wide as the longest line, with a lead past maxW word-wrapped onto extra lines.
  renderToolTooltip(x, y, def) {
    const padX = 14, padY = 12, lineGap = 5, maxW = 360;
    const nameSize = 15, descSize = 12;   // smallTextSize bases

    // Measure every line at the size it's drawn at.
    textAlign(LEFT, TOP);
    smallTextSize(nameSize);
    const nameH = textAscent() + textDescent();
    let contentW = textWidth(def.name);

    smallTextSize(descSize);
    const descH = textAscent() + textDescent();
    const descLines = [];
    let line = '';
    for (const word of toolTooltipLead(def.description).split(' ')) {
      const test = line ? line + ' ' + word : word;
      if (line && textWidth(test) > maxW - padX * 2) { descLines.push(line); line = word; }
      else line = test;
    }
    if (line) descLines.push(line);
    for (const l of descLines) contentW = Math.max(contentW, textWidth(l));

    const tw = Math.ceil(Math.min(maxW, contentW + padX * 2));
    const th = Math.ceil(padY * 2 + nameH +
      (descLines.length ? lineGap + descLines.length * descH : 0));

    const _maxW = CONFIG.fullscreen ? CONFIG.canvasWidth : CONFIG.gameAreaWidth;
    x = constrain(x - tw / 2, 10, _maxW - tw - 10);
    y = y - th - 5;

    // Background, edged in the tool's fauna colour
    const hc = speciesUIColor(toolColorKey(def));
    fill(25, 40, 30, 240);
    stroke(hc[0], hc[1], hc[2]);
    strokeWeight(1.5);
    rect(x, y, tw, th, 8);

    // Name
    noStroke();
    let ty = y + padY;
    fill(200, 240, 210);
    smallTextSize(nameSize);
    text(def.name, x + padX, ty);
    ty += nameH;

    // Description
    if (descLines.length) {
      ty += lineGap;
      fill(165, 195, 175);
      smallTextSize(descSize);
      for (const l of descLines) { text(l, x + padX, ty); ty += descH; }
    }
  }

  // The panel beside the toolbar for the selected tool: name, cost, how long it lasts.
  // (x, y) default to the docked spot; the fullscreen overlay passes its own.
  renderSelectedToolInfo(x = this.layout.selectedToolX, y = this.toolbarY) {
    const def = (this.game.activePlaceables && this.game.activePlaceables[this.game.selectedPlaceable]) || PLACEABLES[this.game.selectedPlaceable];

    // Make sure the panel fits on screen; same height as the toolbar buttons.
    const panelWidth = this.layout.selectedToolW;
    const panelH = this.layout.toolbarBtnSize;
    const maxRight = this.config.fullscreen ? this.config.canvasWidth : this.config.gameAreaWidth;
    const adjustedX = Math.min(x, maxRight - panelWidth - 20);

    // Info panel
    fill(40, 70, 50, 220);
    stroke(90, 140, 110);
    strokeWeight(1);
    rect(adjustedX, y, panelWidth, panelH, 8);

    // Icon, on the same fauna-coloured backing as its toolbar button
    const hc = speciesUIColor(toolColorKey(def));
    const iconCX = adjustedX + 38, iconCY = y + panelH / 2;
    fill(hc[0] * 0.6, hc[1] * 0.6, hc[2] * 0.6);
    stroke(hc[0], hc[1], hc[2]);
    strokeWeight(1.5);
    ellipse(iconCX, iconCY, 48, 48);
    noStroke();
    this.renderPlaceableIcon(def, iconCX, iconCY, 40, 27);

    // Name, cost and instruction, stacked and centred on the panel
    const tx = adjustedX + 74;
    textAlign(LEFT, CENTER);
    fill(200, 240, 210);
    textSize(17);
    text(def.name, tx, iconCY - 22);

    fill(140, 255, 160);
    smallTextSize(13);
    const lasts = def.duration ? `  ·  lasts ${Math.round(def.duration / 60)}s`
      : def.matureAfterYears ? `  ·  matures in ${def.matureAfterYears === 1 ? 'a year' : `${def.matureAfterYears} years`}` : '';
    text(`Cost: ${def.cost} mauri${lasts}`, tx, iconCY);

    fill(140, 170, 150);
    smallTextSize(11);
    text("Click or drag onto the map", tx, iconCY + 20);
  }

  // ==========================================
  // RIGHT SIDEBAR; Responsive width
  // Panel widths and content adapt to this.sidebar.width
  // ==========================================

  renderSidebar() {
    const x = this.sidebar.x;
    const padding = this.layout.sidebarPadding;
    let y = padding;

    // Section 1: Goals (top)
    y = this.renderGoalsPanel(x + padding, y);

    // Who goes on with the view next summer (Endless Simulation).
    y = this.renderMigrationPanel(x + padding, y + 12, this.layout.sidebarPanelWidth, y);

    // Section 1b: Nest Raid; a non-modal panel below goals, present while the tool toggled
    // it open. (In the kākā mast-goal year the Mast Year bar is up instead, over the tools.)
    if (this.game._mastGoalPanelActive && this.game._mastGoalPanelActive()) {
      // (renderBottomBar)
    } else if (this.game._raidPanelActive && this.game._raidPanelActive()) {
      const rh = Math.round(this.layout.eventLogHeight / 2);
      this.game._renderRaidPanel(x + padding, y + 12, this.layout.sidebarPanelWidth, rh);
      y = y + 12 + rh;
    }

    // Section 2: Species Info (population); swapped ABOVE the event log.
    y = this.renderSpeciesInfo(x + padding, y + 12);

    // Section 3: Event Log; swapped BELOW the population panel.
    y = this.renderEventLog(x + padding, y + 12);

    // Section 4: Mini Map
    this.renderMiniMap(x + padding, y + 12);
  }

  renderGoalsPanel(x, y) {
    if (this._singleGoalMode()) return this._renderSingleGoal(x, y);
    const panelWidth = this.layout.sidebarPanelWidth;
    const panelHeight = this.goalsPanelHeight();

    // Panel header
    const header = this._getPanelHeader();
    fill(header[0], header[1], header[2]);
    noStroke();
    rect(x, y, panelWidth, 30, 8, 8, 0, 0);

    fill(180, 220, 190);
    textSize(18);
    textAlign(LEFT, CENTER);
    text("  GOALS", x + 12, y + 17);

    // Completion count
    const completed = this.game.goals.filter(g => g.achieved).length;
    fill(120, 180, 140);
    smallTextSize(10);
    textAlign(RIGHT, CENTER);
    text(`${completed}/${this.game.goals.length}`, x + panelWidth - 10, y + 15);

    // Panel body
    fill(30, 45, 38, 220);
    noStroke();
    rect(x, y + 30, panelWidth, panelHeight - 30, 0, 0, 8, 8);

    // Goals list
    let goalY = y + 42;
    for (const goal of this.game.goals) {
      // Checkbox
      fill(goal.achieved ? 80 : 50, goal.achieved ? 160 : 60, goal.achieved ? 100 : 55);
      stroke(goal.achieved ? 120 : 80, goal.achieved ? 200 : 100, goal.achieved ? 140 : 85);
      strokeWeight(1);
      rect(x + 12, goalY + 3, 14, 14, 3);

      if (goal.achieved) {
        fill(40, 80, 50);
        noStroke();
        textSize(16);
        textAlign(CENTER, CENTER);
        text("✓", x + 19, goalY + 10);
      } else if (goal.failed) {   // (a chapter level's goal that was missed: see ChapterRunner)
        fill(200, 110, 100);
        noStroke();
        textSize(14);
        textAlign(CENTER, CENTER);
        text("✗", x + 19, goalY + 10);
      }

      // Goal text; truncate if panel is narrow
      if (goal.failed) fill(150, 120, 115);
      else fill(goal.achieved ? 120 : 180, goal.achieved ? 150 : 210, goal.achieved ? 130 : 190);
      noStroke();
      textSize(16);
      textAlign(LEFT, CENTER);

      let goalText = goal.name;
      const maxGoalTextW = panelWidth - 80; // room for checkbox + reward
      if (textWidth(goalText) > maxGoalTextW) {
        while (textWidth(goalText + '…') > maxGoalTextW && goalText.length > 5) {
          goalText = goalText.slice(0, -1);
        }
        goalText += '…';
      }
      text(goalText, x + 32, goalY + 10);

      // Reward
      fill(goal.achieved ? 100 : 140, goal.achieved ? 130 : 200, goal.achieved ? 110 : 150);
      smallTextSize(12);
      textAlign(RIGHT, CENTER);
      text(goal.prize || `+${goal.reward}`, x + panelWidth - 12, goalY + 10);   // (prize: a reward that isn't mauri, in words)

      goalY += 24;
    }

    // Record the live rect so the tutorial highlighter tracks this panel wherever
    // it lands (see TutorialUIMapper.getBounds 'goalsPanel'). In fullscreen this is
    // called with the overlay's goals coords, which the mapper ignores in favour of
    // its own fs bounds, so recording here is safe in both modes.
    this._goalsPanelBounds = { x, y, w: panelWidth, h: panelHeight };

    return y + panelHeight;
  }

  // Module levels: one goal at a time. A large "GOAL:" over the current goal; when it's met
  // it ticks, holds a moment, then fades into the next one. Timed in real frames, so it
  // still plays out while a tip has the game paused.
  _renderSingleGoal(x, y) {
    const w = this.layout.sidebarPanelWidth, h = this.goalsPanelHeight();
    const s = this._singleGoalState();
    const goal = s.shown;

    fill(30, 45, 38, 225);
    noStroke();
    rect(x, y, w, h, 8);

    push();
    textFont(FreckleFace);
    fill(180, 225, 190);
    textSize(24);
    textAlign(LEFT, CENTER);
    text('GOAL:', x + 14, y + 22);
    pop();

    if (goal) {
      const a = 255 * s.alpha;
      const done = goal.achieved;
      // Tick box
      fill(done ? 80 : 50, done ? 160 : 60, done ? 100 : 55, a);
      stroke(done ? 120 : 90, done ? 200 : 110, done ? 140 : 95, a);
      strokeWeight(1.5);
      rect(x + 14, y + 44, 22, 22, 4);
      if (done) {
        noStroke();
        fill(30, 70, 40, a);
        textSize(22);
        textAlign(CENTER, CENTER);
        text('✓', x + 25, y + 55);
      }
      // Goal text, shrunk to fit the panel
      noStroke();
      fill(done ? 150 : 220, done ? 200 : 240, done ? 160 : 225, a);
      let ts = 20;
      textSize(ts);
      while (ts > 13 && textWidth(goal.name) > w - 60) textSize(--ts);
      textAlign(LEFT, CENTER);
      text(goal.name, x + 46, y + 55);
    }
    this._goalsPanelBounds = { x, y, w, h };
    return y + h;
  }

  // Which goal the single-goal panel shows, and how faded in it is. The next goal is the one
  // after the last one met (a skipped goal doesn't hold the panel up).
  _singleGoalState() {
    const s = this._sg || (this._sg = { shown: null, alpha: 0, doneAt: -1, inAt: 0 });
    const goals = this.game.goals || [];
    let last = -1;
    for (let i = 0; i < goals.length; i++) if (goals[i].achieved) last = i;
    const target = goals.length ? goals[Math.min(goals.length - 1, last + 1)] : null;
    if (s.shown !== target) {
      if (s.shown && s.shown.achieved && goals.includes(s.shown)) {
        // Just met: hold the tick, then fade it out.
        if (s.doneAt < 0) s.doneAt = frameCount;
        const t = frameCount - s.doneAt;
        if (t < 70) s.alpha = 1;
        else if (t < 90) s.alpha = 1 - (t - 70) / 20;
        else { s.shown = target; s.doneAt = -1; s.inAt = frameCount; }
      } else {
        s.shown = target; s.doneAt = -1; s.inAt = frameCount;
      }
    }
    if (s.shown === target) s.alpha = Math.min(1, (frameCount - s.inAt) / 20);
    return s;
  }

  renderEventLog(x, y) {
    const panelWidth = this.layout.sidebarPanelWidth;
    const panelHeight = this.layout.eventLogHeight;
    const maxMessages = this.layout.eventLogMaxMessages;

    // Panel header
    const header = this._getPanelHeader();
    fill(header[0], header[1], header[2]);
    noStroke();
    rect(x, y, panelWidth, 28, 8, 8, 0, 0);

    fill(180, 220, 190);
    textSize(14);
    textAlign(LEFT, CENTER);
    text("  EVENT LOG", x + 10, y + 14);

    // Message count indicator
    const msgCount = this.game.notifications.length;
    if (msgCount > 0) {
      fill(100, 150, 120);
      smallTextSize(9);
      textAlign(RIGHT, CENTER);
      text(`${msgCount} messages`, x + panelWidth - 10, y + 14);
    }

    // Panel body
    fill(30, 45, 38, 220);
    noStroke();
    rect(x, y + 28, panelWidth, panelHeight - 28, 0, 0, 8, 8);

    // Messages
    let msgY = y + 45;
    const messages = this.game.notifications.slice(0, maxMessages);
    const lineHeight = 34 + SMALL_TEXT_BUMP;

    for (const msg of messages) {
      const alpha = Math.min(255, msg.life * 0.85);

      // Message type indicator
      let tr, tg, tb;
      switch (msg.type) {
        case 'success': tr = 100; tg = 200; tb = 120; break;
        case 'error': tr = 200; tg = 100; tb = 100; break;
        default: tr = 100; tg = 150; tb = 200;
      }

      fill(tr, tg, tb, alpha);
      noStroke();
      ellipse(x + 18, msgY + 8, 8, 8);

      // Message text
      fill(190, 210, 200, alpha);
      smallTextSize(13);
      textAlign(LEFT, TOP);

      // Word wrap for variable-width panel
      const maxW = panelWidth - 50;
      let displayText = msg.text;
      if (textWidth(displayText) > maxW) {
        while (textWidth(displayText + '...') > maxW && displayText.length > 10) {
          displayText = displayText.slice(0, -1);
        }
        displayText += '...';
      }
      text(displayText, x + 32, msgY);

      // Timestamp
      const msgAge = Math.floor((this.game.playTime - msg.time) / 60);
      fill(100, 120, 110, alpha * 0.7);
      smallTextSize(8);
      textAlign(RIGHT, TOP);
      text(msgAge === 0 ? 'now' : `${msgAge}s`, x + panelWidth - 10, msgY + 2);

      msgY += lineHeight;
      if (msgY > y + panelHeight - 25) break;
    }

    // Empty state
    if (messages.length === 0) {
      fill(80, 100, 90);
      smallTextSize(11);
      textAlign(CENTER, CENTER);
      text("No recent events", x + panelWidth / 2, y + panelHeight / 2);
    }

    // Live rect for the tutorial highlighter (see TutorialUIMapper 'eventLog').
    this._eventLogBounds = { x, y, w: panelWidth, h: panelHeight };

    return y + panelHeight;
  }

  renderSpeciesInfo(x, y) {
    const panelWidth = this.layout.sidebarPanelWidth;
    // Panel grows a row taller for each moa species beyond four, so a 5th/6th
    // species row never overflows the box (driven by the level's species list).
    const _nMoaSpecies = ((this.simulation.activeSpecies && this.simulation.activeSpecies.moa) || []).length;
    // Flighted birds present this year join the grid too, so the panel grows to fit them.
    const _birdKeysAll = (this.simulation.activeSpecies && this.simulation.activeSpecies.other) || [];
    let _nPresentBirds = 0;
    for (const k of _birdKeysAll) if (this.simulation.getSpeciesCount(k) > 0) _nPresentBirds++;
    const _speciesRowCount = Math.max(1, Math.ceil((_nMoaSpecies + _nPresentBirds) / 2));
    const panelHeight = this.layout.speciesPanelHeight +
      Math.max(0, _speciesRowCount - 2) * (28 + SMALL_TEXT_BUMP * 2);

    // Panel header
    const header = this._getPanelHeader();
    fill(header[0], header[1], header[2]);
    noStroke();
    rect(x, y, panelWidth, 28, 8, 8, 0, 0);

    fill(180, 220, 190);
    textSize(14);
    textAlign(LEFT, CENTER);
    text("  POPULATION", x + 10, y + 14);

    // The guide's index, at the other end of the header (a species' page opens from its row).
    smallTextSize(11);
    textAlign(RIGHT, CENTER);
    const _gw = textWidth('Field Guide') + 24;
    this._guideLinkBounds = { x: x + panelWidth - _gw, y, w: _gw, h: 28 };
    fill(this._inRect(mouseX, mouseY, x + panelWidth - _gw, y, _gw, 28) ? [225, 245, 230] : [130, 180, 145]);
    text('Field Guide', x + panelWidth - 12, y + 14);

    // Panel body
    fill(30, 45, 38, 220);
    noStroke();
    rect(x, y + 28, panelWidth, panelHeight - 28, 0, 0, 8, 8);

    // Live rect for the tutorial highlighter (see TutorialUIMapper 'populationPanel').
    this._populationPanelBounds = { x, y, w: panelWidth, h: panelHeight };

    const stats = this.getStats();
    const aliveMoas = this.simulation.moas.filter(m => m.alive);

    // Per-species counts; data-driven from the level's OWN species list so no
    // species is ever silently uncounted. (The old hardcoded genus buckets had no
    // slot for stout_legged_moa, so its whole population was invisible while still
    // counting toward the total; the source of the "counts look low" mismatch.)
    const _speciesKeys = (this.simulation.activeSpecies && this.simulation.activeSpecies.moa) || [];
    const _counts = {};
    for (let i = 0; i < _speciesKeys.length; i++) _counts[_speciesKeys[i]] = 0;
    let _otherMoa = 0;
    for (let i = 0; i < aliveMoas.length; i++) {
      const k = aliveMoas[i].speciesKey;
      if (_counts[k] !== undefined) _counts[k]++;
      else _otherMoa++;   // e.g. an off-level species introduced by egg mutation
    }

    // Compact labels + icons (fall back to the species' displayName / tint).
    const _MOA_LABEL = {
      upland_moa: 'Upland', little_bush_moa: 'Bush moa',
      stout_legged_moa: 'Stout-legged', eastern_moa: 'Eastern moa',
      south_island_giant_moa: 'Dinornis', north_island_giant_moa: 'Dinornis',
      heavy_footed_moa: 'Heavy-footed', crested_moa: 'Crested', mantells_moa: "Mantell's"
    };
    const _MOA_ICON = {
      upland_moa: '🏔️', little_bush_moa: '🌲', stout_legged_moa: '🦵',
      eastern_moa: '🌾', south_island_giant_moa: '🦤', north_island_giant_moa: '🦤',
      heavy_footed_moa: '🐾', crested_moa: '🪨', mantells_moa: '🪨'
    };
    const _speciesRows = [];
    for (let i = 0; i < _speciesKeys.length && _speciesRows.length < 6; i++) {
      const key = _speciesKeys[i];
      const data = (typeof MOA_SPECIES !== 'undefined' && MOA_SPECIES[key]) || {};
      _speciesRows.push({
        key,
        icon: _MOA_ICON[key] || '🥝',
        label: _MOA_LABEL[key] || data.displayName || key,
        value: _counts[key],
        color: data.tint || [205, 195, 165],
        highlightColor: data.highlightColor
      });
    }
    if (_otherMoa > 0 && _speciesRows.length < 6) {
      _speciesRows.push({ icon: '❔', label: 'Other moa', value: _otherMoa, color: [150, 150, 150] });
    }

    // Flighted birds present this year, shown alongside the moa (kea/kākā/kākāpō/kōkako/kererū).
    const _BIRD_LABEL = { kea: 'Kea', kaka: 'Kākā', kakapo: 'Kākāpō', kokako: 'Kōkako', kereru: 'Kererū' };
    const _BIRD_ICON = { kea: '🦜', kaka: '🦜', kakapo: '🦜', kokako: '🐦', kereru: '🐦' };
    for (const k of _birdKeysAll) {
      if (_speciesRows.length >= 12) break;
      const c = this.simulation.getSpeciesCount(k);
      if (c <= 0) continue;
      const reg = (typeof REGISTRY !== 'undefined' && REGISTRY.getSpecies) ? REGISTRY.getSpecies(k) : null;
      const cfg = (reg && reg.config) || {};
      _speciesRows.push({
        key: k,
        icon: _BIRD_ICON[k] || '🐦',
        label: _BIRD_LABEL[k] || (reg && reg.displayName) || k,
        value: c,
        color: cfg.highlightColor || [200, 190, 150],
        highlightColor: cfg.highlightColor
      });
    }

    // Population stats; 5 rows × 2 columns, row-major. Row height grows with the text bump.
    let statY = y + 42;
    const rowH = 28 + SMALL_TEXT_BUMP * 2;
    const col1X = x + 15;
    const col2X = x + panelWidth / 2 + 5;

    // Species rows (2 per row), driven by the level's species list. Render enough
    // rows for every species (plus any "Other moa"), matching the reserved height.
    // Each row is clickable: its icon toggles that species' in-world highlight (a border in
    // the species' highlight colour while active), the rest opens its page of the guide.
    const _rows = Math.max(_speciesRowCount, Math.ceil(_speciesRows.length / 2));
    const _rowW = panelWidth / 2 - 14;
    this._speciesRowBounds = [];
    for (let r = 0; r < _rows; r++) {
      const a = _speciesRows[r * 2], b = _speciesRows[r * 2 + 1];
      if (a) this._renderSpeciesRow(col1X, statY, _rowW, a);
      if (b) this._renderSpeciesRow(col2X, statY, _rowW, b);
      statY += rowH;
    }
    this.renderStatItem(col1X, statY, '👣', 'Total moa', `${stats.moas}/${this.config.maxMoaPopulation}`, [180, 210, 150]);
    this._renderEagleRow(col2X, statY, _rowW, stats.eagles);
    statY += rowH;
    this.renderStatItem(col1X, statY, '🥚', 'Eggs', stats.eggs, [245, 240, 220]);
    this.renderStatItem(col2X, statY, '🐣', 'Hatched', stats.births, [255, 230, 180]);
    statY += rowH;
    this.renderStatItem(col1X, statY, '🌿', 'Plants', stats.activePlants, [130, 200, 130]);
    this.renderStatItem(col2X, statY, '❄️', 'Dormant', stats.dormantPlants, [150, 150, 170]);

    statY += rowH + 6;

    // Average Hunger Bar
    if (aliveMoas.length > 0) {
      const avgHunger = aliveMoas.reduce((sum, m) => sum + m.hunger, 0) / aliveMoas.length;
      // Bar shows food security (fullness = how well fed the herd is)
      const avgFed = 100 - avgHunger;

      fill(140, 160, 150);
      smallTextSize(12);
      textAlign(LEFT, TOP);
      text(`Avg fed: ${avgFed.toFixed(0)}%`, col1X, statY);

      // Fed bar (adapts to panel width; sits under the small label)
      const barW = panelWidth - 30;
      const barY = statY + 16 + SMALL_TEXT_BUMP;

      fill(50, 40, 40);
      noStroke();
      rect(col1X, barY, barW, 8, 4);

      // Color based on food security: green when fed, red when low
      let hr = avgFed > 70 ? 100 : (avgFed > 40 ? 200 : 220);
      let hg = avgFed > 70 ? 200 : (avgFed > 40 ? 200 : 100);
      let hb = 100;
      // Under 1/4 fed: pulse the bar red as an extra warning
      if (avgFed < 25) {
        const _pulse = 0.5 + 0.5 * Math.sin(frameCount * 0.12);
        hr = 180 + _pulse * 75;
        hg = 60 + _pulse * 40;
        hb = 60;
      }
      fill(hr, hg, hb);
      rect(col1X, barY, barW * (avgFed / 100), 8, 4);

      // Fed level text
      fill(120, 140, 130);
      smallTextSize(8);
      textAlign(RIGHT, TOP);
      const hungerStatus = avgFed > 70 ? 'Well Fed' : (avgFed > 40 ? 'Hungry' : 'Starving!');
      text(hungerStatus, col1X + barW, statY);
    } else {
      fill(150, 100, 100);
      smallTextSize(11);
      textAlign(CENTER, CENTER);
      text("No moa alive!", x + panelWidth / 2, statY + 10);
    }

    return y + panelHeight;
  }

  // One clickable species population row (handleSidebarClick); while its kind is lit up on the
  // land the row is framed in the species' colour.
  _renderSpeciesRow(x, y, w, row) {
    const rowBoxH = 32 + SMALL_TEXT_BUMP * 2;   // tracks renderStatItem's height
    if (row.key) {
      this._speciesRowBounds.push({ key: row.key, x: x - 8, y: y - 4, w: w, h: rowBoxH });

      if (typeof SPECIES_HIGHLIGHT !== 'undefined' && SPECIES_HIGHLIGHT.has(row.key)) {
        const hc = row.highlightColor || [255, 235, 120];
        noFill();
        stroke(hc[0], hc[1], hc[2], 230);
        strokeWeight(2);
        rect(x - 8, y - 4, w, rowBoxH, 8);
      }
    }
    this.renderStatItem(x, y, row.icon, row.label, row.value, row.color);
  }

  // The clickable "Total eagles" row, the same for the Pouākai (its call plays as it lights up).
  _renderEagleRow(x, y, w, count) {
    const rowBoxH = 32 + SMALL_TEXT_BUMP * 2;   // tracks renderStatItem's height
    this._eagleRowBounds = { key: 'haasts_eagle', x: x - 8, y: y - 4, w: w, h: rowBoxH };

    const keys = (this.simulation.activeSpecies && this.simulation.activeSpecies.eagle) || [];
    const active = typeof SPECIES_HIGHLIGHT !== 'undefined' &&
                   keys.some(k => SPECIES_HIGHLIGHT.has(k));
    if (active) {
      const cfg = (typeof EAGLE_SPECIES !== 'undefined' && EAGLE_SPECIES[keys[0]]) || {};
      const hc = cfg.highlightColor || [255, 145, 90];
      noFill();
      stroke(hc[0], hc[1], hc[2], 230);
      strokeWeight(2);
      rect(x - 8, y - 4, w, rowBoxH, 8);
    }
    this.renderStatItem(x, y, '🦅', 'Total eagles', count, [180, 130, 130]);
  }

  _toggleSpeciesHighlight(key) {
    if (typeof SPECIES_HIGHLIGHT === 'undefined') return;
    if (SPECIES_HIGHLIGHT.has(key)) SPECIES_HIGHLIGHT.delete(key);
    else SPECIES_HIGHLIGHT.add(key);
    touchSound('tick');   // the press itself (a voice track takes a moment to fade in)
    // The species answers when named; its own call on every toggle
    // (dedicated recording if present, else moa/eagle generic).
    if (audioManager) audioManager.playSpeciesCall(key);
  }

  // Toggle the in-world highlight for every active eagle species at once
  // (the sidebar has a single eagle row, not one per eagle species).
  _toggleEagleHighlight() {
    if (typeof SPECIES_HIGHLIGHT === 'undefined') return;
    const keys = (this.simulation.activeSpecies && this.simulation.activeSpecies.eagle) || [];
    if (!keys.length) return;
    const anyActive = keys.some(k => SPECIES_HIGHLIGHT.has(k));
    for (const k of keys) {
      if (anyActive) SPECIES_HIGHLIGHT.delete(k);
      else SPECIES_HIGHLIGHT.add(k);
    }
    touchSound('tick');
    if (audioManager) audioManager.playSpeciesCall(keys[0]);
  }

  renderStatItem(x, y, icon, label, value, col) {
    // Icon
    fill(255);
    noStroke();
    textSize(18);
    textAlign(LEFT, CENTER);
    text(icon, x, y + 10 + SMALL_TEXT_BUMP);

    // Label
    fill(col[0], col[1], col[2]);
    smallTextSize(12);
    textAlign(LEFT, TOP);
    text(label, x + 26, y);

    // Value; sits below the label, so its offset grows with the small-text
    // bump to keep the label from descending into it.
    fill(230, 245, 235);
    textSize(20);
    push();
    textFont(FreckleFace);
    textAlign(LEFT, TOP);
    text(value, x + 26, y + 10 + SMALL_TEXT_BUMP);
    pop();
  }

  renderMiniMap(x, y) {
    // Placeholder for future implementation
  }

  // ==========================================
  // UTILITY METHODS
  // ==========================================

  getStats() {
    const aliveMoas = this.simulation.moas.filter(m => m.alive);
    return {
      moas: aliveMoas.length,
      migrating: aliveMoas.filter(m => m.isMigrating).length,
      eggs: this.simulation.eggs.filter(e => e.alive).length,
      births: this.simulation.stats.births,
      eagles: this.simulation.eagles.length,
      dormantPlants: this.simulation.plants.filter(p => p.dormant).length,
      activePlants: this.simulation.plants.filter(p => p.alive && !p.dormant).length
    };
  }
}