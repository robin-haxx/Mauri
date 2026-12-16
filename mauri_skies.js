// ============================================================================
// THE SKY'S STORMS (Endless Simulation: mechanics.skyStorms)
//
// The storm is not a tool here. The sky keeps a storm over the quadrant in view, the next
// gathering as the last clears, on high ground well in from the edges of the land; and each
// year the player may call one more. Storms are called and moved in the Storms mode, from the
// STORMS circle right of the toolbar (Game.stormMode, GameUI.renderModeButtons): a press on
// a storm lifts it (moving it costs its moveCost, and it gains half again the time it had
// left), and a tap on open land calls the year's storm. A storm of the sky's is `natural`.
//
//   natural  [shortest, longest]: how many seconds a storm of the sky's lasts
//   radius   its size (a called storm is the level's Storm, sized and timed by its def)
//   margin   how far in from the edges of the land it gathers, as a share of the land's width
//            and height
//   tries    spots looked at for each storm: the highest of them wins
//   early    seconds before the last one clears that the next gathers, so the sky is never bare
//   perYear  storms the player may call each year (one not called is not kept for the next)
// ============================================================================
const STORM_SKY = {
  DEFAULTS: { natural: [45, 75], radius: 64, margin: 0.1, tries: 16, early: 4, perYear: 1 },

  on() { return !!(typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS && LEVEL_MECHANICS.skyStorms); },
  cfg() { return this.on() ? Object.assign({}, this.DEFAULTS, LEVEL_MECHANICS.skyStorms) : null; },

  // Every frame the game runs (Game.update). Only over the quadrant in view, and not while the
  // view moves on at the turn of the year: the walk in brings a storm of its own (QUADRANTS.arrive).
  tick(game) {
    if (!this.on()) return;
    const sim = game.simulation;
    if (!sim || !game.terrain || game._yearTransition) return;
    if (typeof QUADRANTS !== 'undefined' && QUADRANTS.on() && (QUADRANTS.here < 0 || QUADRANTS._in)) return;
    const c = this.cfg(), soon = c.early * 60;
    for (const p of sim.placeables) if (p.alive && p.natural && (!p.fading || p.life > soon)) return;
    this.gather(game, c);
  },

  // A storm of the sky's, on the highest of the spots tried (null if none would take it).
  gather(game, c = this.cfg()) {
    const at = this.spot(game, c);
    if (!at) return null;
    const s = game.simulation.addStandingStorm(at.x, at.y, c.radius);
    s.fadeOver(c.natural[0] + random() * (c.natural[1] - c.natural[0]));
    s.natural = true;
    return s;
  },

  // Where the next one gathers: `tries` spots inside the land's margin that a storm may be set
  // on, the highest that is clear of the storms already up (else any of them).
  spot(game, c = this.cfg()) {
    const t = game.terrain, sim = game.simulation;
    const W = t.mapWidth, H = t.mapHeight, mx = W * c.margin, my = H * c.margin;
    const up = sim.placeables.filter(p => p.alive && p.type === 'Storm');
    let best = null, top = -Infinity, crowded = null;
    for (let i = 0; i < c.tries; i++) {
      const x = mx + random() * (W - 2 * mx), y = my + random() * (H - 2 * my);
      if (!t.canPlace(x, y)) continue;
      if (up.some(p => Math.hypot(p.pos.x - x, p.pos.y - y) < (p.radius || c.radius) + c.radius * 0.5)) { crowded = crowded || { x, y }; continue; }
      const e = t.getElevationAt(x, y);
      if (e > top) { top = e; best = { x, y }; }
    }
    return best || crowded;
  },

  // How many storms the player may still call this year.
  callsLeft(game) {
    const c = this.cfg();
    if (!c) return 0;
    const u = game._stormCalls;
    return Math.max(0, c.perYear - (u && u.year === game.cycle ? u.used : 0));
  },

  // The player calls a storm at world (x, y): free, but only `perYear` a year. Returns it, or
  // null (and says why) when it can't be called.
  call(game, x, y) {
    if (game._yearTransition) return null;   // (the view is moving on: the place being left is cleared of storms)
    if (this.callsLeft(game) <= 0) {
      game._refuse("No storm left to call this year.", 'info');
      return null;
    }
    if (!game.terrain.canPlace(x, y)) { game._refuse("Cannot place here!"); return null; }
    const sim = game.simulation, p = sim.addPlaceable(x, y, 'Storm');
    if (!p) return null;
    let u = game._stormCalls;
    if (!u || u.year !== game.cycle) u = game._stormCalls = { year: game.cycle, used: 0 };
    u.used++;
    sim.stats.stormsCalled = (sim.stats.stormsCalled || 0) + 1;
    if (typeof BENCHMARK !== 'undefined') BENCHMARK.recordPlacement('Storm');
    game._recordPlaceableUse('Storm');
    game._lastPlacedMs = millis();
    const left = this.callsLeft(game);
    game.addNotification(left ? `A storm gathers (${left} more to call this year)` : "A storm gathers.", 'info');
    if (game.tutorial) game.tutorial.fireEvent(TUTORIAL_EVENTS.PLACEMENT, { type: 'Storm' });
    if (typeof audioManager !== 'undefined' && audioManager) audioManager.playSetDown(p.def);
    return p;
  }
};
