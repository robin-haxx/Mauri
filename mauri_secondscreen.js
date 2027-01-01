// ============================================================================
// THE SECOND SCREEN: the game's half
// ============================================================================
// What this is. second_screen.html, open in another tab or window (Q in play), shows the whole land
// at once as a working drawing: on an Endless Simulation all four quadrants with every animal,
// plant, nest and egg in them, the ones out of view included; on any other level its one window.
// This file tells that page what is happening. The page (second_screen.html) does all the drawing.
//
// How. The two talk over a BroadcastChannel. The page asks (SCREEN.tick) some twenty times a second
// while it is being looked at, and the game answers each with a snapshot: animals every time, plants
// and tallies about once a second, the ground itself once for each land. With no page open nothing
// asks, and this costs nothing.
//
// It only looks: nothing here changes the simulation or draws on its random numbers. The page can
// ask for what the player's own keys do (pause, fast-forward, the 3D view's angle), and, when the
// game's tab is hidden behind it, its asking is what keeps the game going: a browser doesn't draw a
// hidden tab, so each tick runs the steps that have come due, undrawn (drive).
//
// Called from: Game.handleKey (open), setup (init), draw (driving).
// ============================================================================

const SECOND_SCREEN = {
  CHANNEL: 'mauri_second_screen',
  PLANTS_EVERY: 900,     // ms between lists of plants and tallies
  DRIVE_MAX: 8,          // the most steps one tick runs for a hidden game (a slow page: it slows down)

  ch: null,
  id: Math.random().toString(36).slice(2),   // (which game this is, when two are open)
  driving: false,        // a hidden game is being stepped: draw() updates and paints nothing

  init() {
    if (this.ch || typeof BroadcastChannel === 'undefined') return;
    this.ch = new BroadcastChannel(this.CHANNEL);
    this.ch.onmessage = (e) => this._hear(e.data || {});
  },

  open() {
    this.init();
    touchSound('press');
    // (The Claude app's browser pane loads a new window over the page that asked, which would lose the run.)
    if (/ (Claude|Electron)\//.test(navigator.userAgent)) {
      this._say('To see the second screen, open second_screen.html from this address in another tab');
      return;
    }
    const w = this.ch && window.open('second_screen.html#' + this.id, 'mauri_second_screen');
    if (!w) this._say(this.ch ? 'The browser blocked the second screen: allow pop-ups here, then press Q' : 'This browser can\'t open a second screen');
  },

  // A line over the game for a few seconds, when the page couldn't be opened (Game.render).
  _line: null,
  _say(text) { this._line = { text, until: performance.now() + 6000 }; },
  renderLine() {
    const l = this._line, left = l ? l.until - performance.now() : 0;
    if (left <= 0) { this._line = null; return; }
    push();
    textAlign(CENTER, CENTER); textSize(22);
    const w = textWidth(l.text) + 48, x = (CONFIG.canvasWidth - w) / 2, y = CONFIG.canvasHeight - 240;
    drawingContext.globalAlpha = Math.min(1, left / 500);
    fill(22, 32, 27, 232); stroke(CACHED_COLORS.btnStroke); strokeWeight(1.5);
    rect(x, y, w, 52, 14);
    noStroke(); fill(CACHED_COLORS.menuText);
    text(l.text, x + w / 2, y + 26);
    pop();
  },

  _hear(m) {
    if (!game || (m.to && m.to !== this.id)) return;
    if (m.cmd === 'hello') { this.ch.postMessage({ cmd: 'here', from: this.id, title: game.currentLevel ? game.currentLevel.name : '' }); return; }
    if (m.cmd !== 'tick' && !m.to) return;
    switch (m.cmd) {
      case 'tick':
        if (document.hidden) this._drive();
        else this._drove = 0;
        this._tell(m);
        break;
      case 'pause': if (game.state === GAME_STATE.PLAYING || game.state === GAME_STATE.PAUSED) game.togglePause(); break;
      case 'fast': game.fastForward = !game.fastForward; break;
      case 'angle': VIEW_ANGLE.set(m.tilt, m.relief, { save: !!m.done }); break;
    }
  },

  // The game's tab is hidden: run the steps due since the last tick, at the usual size of step.
  _drive() {
    const now = performance.now(), was = this._drove || now;
    const due = Math.min(this.DRIVE_MAX, Math.floor((now - was) / TARGET_FRAME_TIME));
    if (this._drove && !due) return;
    this._drove = due >= this.DRIVE_MAX ? now : was + due * TARGET_FRAME_TIME;
    if (game.state !== GAME_STATE.PLAYING) return;
    this.driving = true;
    try { for (let i = 0; i < due; i++) redraw(); } finally { this.driving = false; }
  },

  // One step of a hidden game, from draw(), in place of all that draw() does.
  step(g) {
    g.update(1);
    if (g.fastForward && g.state === GAME_STATE.PLAYING && !g.viewMoving()) g.update(1);
    LAND_PREP.update(g);
  },

  // ---- What it tells -----------------------------------------------------------------------------------
  _ids: new WeakMap(), _last: 0,
  _idOf(e) { let i = this._ids.get(e); if (!i) this._ids.set(e, i = ++this._last); return i; },

  _tell(m) {
    const g = game, t = g.terrain, now = performance.now();
    const playing = t && t.heightMap && g.simulation && g.currentLevel &&
      ![GAME_STATE.LEVEL_SELECT, GAME_STATE.MENU, GAME_STATE.LOADING].includes(g.state);
    if (!playing) { this.ch.postMessage({ cmd: 'idle', from: this.id }); return; }
    if (!t._glBuildId || m.land !== this._landKey(t)) this.ch.postMessage(this._land(g, t));
    const full = m.full || now - (this._fullAt || 0) > this.PLANTS_EVERY;
    if (full) this._fullAt = now;
    this.ch.postMessage(this._frame(g, t, full));
  },

  _landKey(t) { return [this.id, GLTerrain._keyOf(t)].join('#'); },

  _land(g, t) {
    const n = t.gridCols * t.gridRows, h = new Uint8Array(n);
    for (let i = 0; i < n; i++) h[i] = Math.max(0, Math.min(255, t.heightMap[i] * 255));
    const key = this._landKey(t);
    return { cmd: 'land', from: this.id, key, cols: t.gridCols, rows: t.gridRows, scale: t.scale, W: t._pitchX, H: t._pitchY, areas: [t.worldGridCols, t.worldGridRows],
      h, b: new Uint8Array(t.biomeIndexMap), snow: Object.assign({}, t.seasonSnowLines),
      biomes: t.biomeArray.map(b => ({ key: b.key, name: b.name, colors: b.colors, min: b.minElevation, max: b.maxElevation })) };
  },

  // The places to show: each quadrant that lives on, or the one window there is.
  _places(g, t) {
    if (typeof QUADRANTS !== 'undefined' && QUADRANTS.on() && QUADRANTS.list) {
      return QUADRANTS.list.map(q => ({ q, i: q.i, col: q.col, row: q.row, s: q.i === QUADRANTS.here ? g.simulation : q.state, here: q.i === QUADRANTS.here, next: q.col === t.activeCol && q.row === t.activeRow }));
    }
    return [{ q: null, i: 0, col: t.activeCol, row: t.activeRow, s: g.simulation, here: true, next: true }];
  },

  // What an animal is at: the words for these are the page's.
  _doing(e) {
    if (e.hunting || (e.state && (e.state === 'hunting' || e.state === 'raiding'))) return 1;
    if (e._leaving) return 2;
    if (e._follow) return 3;
    if (e._boundFor) return 4;
    if (e.isFeeding) return 5;
    if (e.isPregnant) return 6;
    if (e.state === 'resting') return 7;
    return 0;
  },

  _frame(g, t, full) {
    const sm = g.seasonManager, O = YEAR_VIEW.off, P = Projection, V = SCENERY.V, kinds = this._kinds || (this._kinds = []);
    const kind = (key, group) => {
      let i = kinds.findIndex(k => k.key === key);
      if (i < 0) {
        const c = (typeof MOA_SPECIES !== 'undefined' && MOA_SPECIES[key]) || {};
        i = kinds.push({ key, group, name: key === 'eagle' ? 'Pouākai' : g._freeplaySpeciesName(key) || c.displayName || key }) - 1;
      }
      return i;
    };
    const places = this._places(g, t).map(p => {
      const s = p.s, a = [], out = { i: p.i, col: p.col, row: p.row, name: p.q ? QUADRANTS.placeName(p.i) : null, here: p.here, next: p.next, animals: null };
      if (!s || !s.moas) return Object.assign(out, { animals: new Float32Array(0), nests: [], items: [], eggs: [] });
      const add = (e, group, key) => {
        if (!e.alive) return;
        const small = e.isJuvenile ? (e.isJuvenile() ? 2 : e.ageStage === 'adolescent' ? 1 : 0) : 0;
        a.push(this._idOf(e), kind(key, group), e.pos.x, e.pos.y, Math.atan2(e.vel ? e.vel.y : 0, e.vel ? e.vel.x : 1), small,
          (e.hunger || 0) / (e.maxHunger || 100), this._doing(e), e.isFemale === true ? 1 : e.isFemale === false ? 2 : 0,
          e.target && e.target.alive && e.hunting ? this._idOf(e.target) : 0);
      };
      for (const m of s.moas) add(m, 'moa', m.speciesKey);
      for (const k in s.otherEntities) for (const b of s.otherEntities[k]) add(b, 'bird', k);
      for (const e of s.eagles) add(e, 'eagle', 'eagle');
      out.animals = new Float32Array(a);
      out.nests = s.nestingSites.filter(n => n.alive).map(n => ({ x: n.pos.x, y: n.pos.y, r: n.radius, kind: n.forSpecies ? kind(n.forSpecies, 'moa') : -1, mine: !!n.playerMade,
        hens: p.q ? QUADRANTS._hensAt(s, n).length : 0 }));
      out.items = s.placeables.filter(q => q.alive).map(q => ({ x: q.pos.x, y: q.pos.y, r: q.radius, type: q.type, glade: !!q.scenery, name: q.scenery ? 'Glade' : (q.def && q.def.name) || q.type }));
      out.eggs = s.eggs.filter(e => e.alive && !e.hatched).map(e => ({ x: e.pos.x, y: e.pos.y, of: e.speciesKey || e.offspringType || '' }));
      if (full) {
        const pl = [];
        for (const q of s.plants) if (q.alive || q.dormant) pl.push(q.pos.x, q.pos.y, this._plantKind(q.type), q.dormant ? 0 : Math.round(100 * Math.min(1, q.growth == null ? 1 : q.growth)));
        out.plants = new Float32Array(pl);
        out.stats = p.q ? { in: p.q.in, out: p.q.out, phase: p.q.phase, log: p.q.log || [], hist: p.q.hist || [], raids: (p.q.raids || []).length } : { log: g.notifications.map(n => ({ text: n.text })), hist: [] };
      }
      return out;
    });
    const year = Math.floor(g.playTime / (4 * CONFIG.seasonDuration)) + 1;
    // The land on screen in the game, in world units (what is under the middle of its sides).
    let view = null;
    if (V) { const M = SCENERY.MARGIN; view = { x0: V.x0 + M, x1: V.x1 - M, y0: t.scrollY, y1: t.scrollY + t.viewH }; if (g._zoomGoal && g._zoomGoal() > 1.01) { view.y0 = Math.max(view.y0, V.y0); view.y1 = Math.min(view.y1, V.y1); } }
    const out = {
      cmd: 'frame', from: this.id, full, land: this._landKey(t), places, view, plantKinds: this._plantKinds, kinds,
      game: {
        level: g.currentLevel.name, state: g.state, year, season: sm.currentKey, progress: sm.progress, next: sm.nextKey, blend: sm.transitionProgress,
        fast: !!g.fastForward, hidden: document.hidden, seed: g.runSeed, moving: g.viewMoving(), off: { x: O.x, y: O.y },
        tilt: VIEW_ANGLE.tilt, relief: VIEW_ANGLE.relief, relief3D: !!P.relief,
        tiltRange: [P.TILT_MIN, P.TILT_MAX], reliefRange: [P.RELIEF_MIN, P.RELIEF_MAX],
        focus: g.freeplayFocus || [], mauri: g.mauri ? Math.floor(g.mauri.mauri) : 0,
        goals: (g.goals || []).map(q => ({ name: q.name, done: !!q.achieved })), landReady: LAND_PREP.job ? !!LAND_PREP.job.done : null
      }
    };
    return out;
  },

  _plantKinds: [],
  _plantKind(type) {
    let i = this._plantKinds.findIndex(k => k.key === type);
    if (i < 0) i = this._plantKinds.push({ key: type, tree: FOREST_TREES.has(type) }) - 1;
    return i;
  }
};
