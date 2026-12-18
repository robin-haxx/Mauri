// ============================================================================
// BUTTERFLIES (pēpepe): scenery that flutters round the flowering plants in summer and autumn
//
// Not part of the ecology: nothing eats them, they eat nothing, they are not saved, and they
// draw on Math.random (never p5's seeded random()), so a seeded run plays out the same with or
// without them. They live only about the plants near the view: as many fly as the suitable
// plants in view call for (up to MAX), new ones flying in and the spare ones flying off, and
// one that drifts far out of view is let go.
//
// The art (sprites/Butterfly/) is seen from straight above, head to the right (+x), so it turns
// to its heading as it is; the 3D view tips it by the camera's pitch (Projection.K).
//
//   SEASONS  how many fly in each season, as a share of what the plants call for: [at the
//            season's start, at its end]. None in winter or spring.
//   PLANTS   the plants they come to, and how strongly, by season. Nectar flowers (taramea,
//            inaka, matagouri, horoeka, harakeke and wharariki) and the plants their caterpillars
//            feed on: pōhuehue (the coppers) and tussock (the tussock butterflies; there are so
//            many tussocks that each counts for little).
//   DENSITY  butterflies per unit of plant weight in view
//   MAX      most in the air at once (half that in performance mode)
//   SPAN     wingspan, in world px
// ============================================================================
const BUTTERFLY = {
  SEASONS: { summer: [0.6, 1], autumn: [0.8, 0.15] },
  PLANTS: {
    speargrass:   { summer: 1.0, autumn: 0.4 },   // taramea's flower spikes
    pohuehue:     { summer: 1.0, autumn: 0.8 },   // host of the coppers; small scented flowers
    lancewood:    { summer: 0.5, autumn: 0.9 },   // horoeka flowers late summer into autumn
    dracophyllum: { summer: 0.7, autumn: 0.3 },
    matagouri:    { summer: 0.6 },
    wharariki:    { summer: 0.6 },                // in flower spring and summer (HAND_SPROUT.bloom)
    flax:         { summer: 0.5 },
    patotara:     { summer: 0.25 },
    tussock:      { summer: 0.05, autumn: 0.05 }
  },
  DENSITY: 0.35,
  MAX: 26,
  SPAN: 11,
  // The 24-frame wingbeat as drawn (frames 0..15 of sprites/Butterfly/; the art holds some).
  CYCLE: [0, 1, 2, 3, 4, 5, 5, 6, 6, 7, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15, 1, 0, 0, 0],
  FRAMES: 16,
  SCAN_EVERY: 40,   // frames between looks at the plants in view
  HOP: 110,         // farthest a butterfly goes to its next plant, in world px
  FLAP: 0.575,      // wingbeat frames a game frame in flight (the 24-frame beat in ~42 frames)
  FAN: 0.175,       // the same perched, while it fans its wings
  MOTION: 0.25      // its pace: speed, turning, weave, bob and climb all scale by this
};

const BUTTERFLIES = {
  on(sim) {
    return !(typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS && LEVEL_MECHANICS.butterflies === false) &&
           !!(sim && sim.seasonManager);
  },

  // How many the season calls for, as a share (BUTTERFLY.SEASONS), and its plant weights.
  _season(sim) {
    const sm = sim.seasonManager, key = sm.currentKey, s = BUTTERFLY.SEASONS[key];
    if (!s) return { key, share: 0 };
    const p = Math.max(0, Math.min(1, sm.progress || 0));
    return { key, share: s[0] + (s[1] - s[0]) * p };
  },

  // A plant's draw for them this season (0: none).
  weight(plant, key) {
    const w = BUTTERFLY.PLANTS[plant.type];
    if (!w || !w[key]) return 0;
    if (!plant.alive || plant.dormant || plant.suppressed || plant.growth < 0.5) return 0;
    if (plant.isBare && plant.isBare()) return 0;
    if (plant.unsprouted && Plant.growsByHand && Plant.growsByHand(plant.type)) return 0;   // a young wharariki: no flowers yet
    return w[key];
  },

  // Every frame the simulation runs (Simulation.update).
  update(sim, dt = 1) {
    const list = sim.butterflies || (sim.butterflies = []);
    if (!this.on(sim)) { list.length = 0; return; }
    const st = sim._bfly || (sim._bfly = { scan: 0, spawn: 0, shed: 0, cand: [], total: 0, share: 0, key: null });

    st.scan -= dt;
    if (st.scan <= 0) { st.scan = BUTTERFLY.SCAN_EVERY; this._scan(sim, st); }

    // How many there should be: what the plants in view call for, this far into the season.
    let max = BUTTERFLY.MAX;
    if (typeof CONFIG !== 'undefined' && CONFIG.perfMode) max = Math.ceil(max / 2);
    const want = Math.min(max, Math.round(st.total * BUTTERFLY.DENSITY * st.share));
    let flying = 0;
    for (const b of list) if (!b.leaving) flying++;

    st.spawn -= dt;
    if (flying < want && st.spawn <= 0 && st.cand.length) {
      const home = this._pick(st.cand, st.key);
      if (home) { list.push(new Butterfly(home, sim)); flying++; }
      st.spawn = 6 + Math.random() * 14;
    }
    st.shed -= dt;
    if (flying > want && st.shed <= 0) {
      const live = list.filter(b => !b.leaving);
      if (live.length) live[Math.floor(Math.random() * live.length)].leave();
      st.shed = want ? 30 + Math.random() * 40 : 4 + Math.random() * 10;   // out of season they go sooner
    }

    const L = sim._viewLeft, R = sim._viewRight, T = sim._viewTop, B = sim._viewBottom, far = 320;
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      b.update(dt, st);
      const p = b.pos;
      const out = L != null && (p.x < L - far || p.x > R + far || p.y < T - far || p.y > B + far);
      if (b.gone || out) list.splice(i, 1);
    }
  },

  // The suitable plants in (and just around) the view, and their summed weight.
  _scan(sim, st) {
    const se = this._season(sim);
    st.key = se.key; st.share = se.share;
    st.cand.length = 0; st.total = 0;
    if (!se.share) return;
    const L = sim._viewLeft, R = sim._viewRight, T = sim._viewTop, B = sim._viewBottom;
    const m = 60, have = L != null;
    const plants = sim.plants;
    for (let i = 0, n = plants.length; i < n; i++) {
      const p = plants[i];
      if (!BUTTERFLY.PLANTS[p.type]) continue;
      if (have && (p.pos.x < L - m || p.pos.x > R + m || p.pos.y < T - m || p.pos.y > B + m)) continue;
      const w = this.weight(p, se.key);
      if (w > 0) { st.cand.push(p); st.total += w; }
    }
  },

  // A plant from the list by its weight this season (`key`), or, given a butterfly (`near`),
  // one within its reach other than its own. Weights are looked at afresh: a plant may have
  // gone over since the scan.
  _pick(cand, key, near = null) {
    const reach = BUTTERFLY.HOP * BUTTERFLY.HOP, pool = this._pool || (this._pool = []);
    pool.length = 0;
    let sum = 0;
    for (const p of cand) {
      if (near) {
        if (p === near.home) continue;
        const dx = p.pos.x - near.pos.x, dy = p.pos.y - near.pos.y;
        if (dx * dx + dy * dy > reach) continue;
      }
      const w = this.weight(p, key);
      if (w > 0) { pool.push(p, w); sum += w; }
    }
    let r = Math.random() * sum;
    for (let i = 0; i < pool.length; i += 2) {
      r -= pool[i + 1];
      if (r <= 0) return pool[i];
    }
    return pool.length ? pool[pool.length - 2] : null;
  }
};

class Butterfly {
  constructor(home, sim) {
    this.sim = sim;
    this.home = home;
    this.alive = true;
    this.gone = false;
    this.leaving = false;
    // In from a little way off, already flying.
    const a = Math.random() * Math.PI * 2, d = 25 + Math.random() * 20;
    this.pos = createVector(home.pos.x + Math.cos(a) * d, home.pos.y + Math.sin(a) * d);
    this.heading = a + Math.PI;               // facing the plant
    this.speed = (0.75 + Math.random() * 0.35) * BUTTERFLY.MOTION;
    this.alt = 14 + Math.random() * 10;
    this.alpha = 0;
    this.t = Math.random() * 1000;            // its own clock (wobble, bob)
    this.phase = Math.random() * 6.28;
    this.f = Math.random() * BUTTERFLY.CYCLE.length;
    this.glide = 0;                           // frames left on a wings-open glide
    this.state = 'flit';
    this.timer = 180 + Math.random() * 300;   // till it decides what next
    this._target(true);
  }

  // Where it is making for: a point about its plant's flowers.
  _target(fresh) {
    const h = this.home, r = (h.size || 24) * (0.25 + Math.random() * 0.45), a = Math.random() * Math.PI * 2;
    this.tx = h.pos.x + Math.cos(a) * r;
    this.ty = h.pos.y + Math.sin(a) * r * 0.7;
    this.talt = this._perchAlt() + 3 + Math.random() * 12;
    if (fresh) this.retarget = 40 + Math.random() * 70;
  }

  // How high its plant's flowers stand.
  _perchAlt() {
    const h = this.home, s = (h.size || 24) * (h.growth || 1);
    return (typeof PORTRAIT_PLANTS !== 'undefined' && PORTRAIT_PLANTS.has(h.type)) ? s * 0.85 : s * 0.22;
  }

  leave() {
    if (this.leaving) return;
    this.leaving = true;
    this.state = 'leave';
    this.heading += (Math.random() - 0.5) * 1.2;
  }

  update(dt, st) {
    this.t += dt * BUTTERFLY.MOTION;   // its weave and bob keep its pace
    const fadeIn = !this.leaving;
    this.alpha = fadeIn ? Math.min(1, this.alpha + dt / 40) : this.alpha;

    // Its plant gone over (eaten, dormant, the season turned): on to another, or away.
    if (!this.leaving && this.state !== 'hop' && !BUTTERFLIES.weight(this.home, st.key)) this._move(st, true);

    if (this.state === 'perch') this._perched(dt, st);
    else this._fly(dt, st);

    // Wings: a steady beat in flight with now and then a glide; slow fanning when perched.
    if (this.state === 'perch') {
      this.f = (this.f + dt * (this._fan > 0 ? BUTTERFLY.FAN : 0)) % BUTTERFLY.CYCLE.length;
      if (this._fan > 0) this._fan -= dt;
      else if (Math.random() < 0.006 * dt) this._fan = 24 / BUTTERFLY.FAN;
      else if (this.f > 0.5 && this.f < 23.5) this._fan = 1;   // finish the beat it was in, then rest open
    } else if (this.glide > 0) {
      this.glide -= dt;
      this.f = 0;
    } else {
      const next = this.f + dt * BUTTERFLY.FLAP;
      if (next >= BUTTERFLY.CYCLE.length && Math.random() < 0.18) this.glide = 16 + Math.random() * 32;
      this.f = next % BUTTERFLY.CYCLE.length;
    }
  }

  _fly(dt, st) {
    if (this.leaving) {
      // Off and up, fading.
      this.alt += 0.25 * BUTTERFLY.MOTION * dt;
      this.alpha -= dt / 120;
      if (this.alpha <= 0) { this.gone = true; this.alive = false; }
    } else {
      this.retarget -= dt;
      const dx = this.tx - this.pos.x, dy = this.ty - this.pos.y;
      if (this.retarget <= 0 || dx * dx + dy * dy < 16) this._target(true);
      this.timer -= dt;
      if (this.timer <= 0) this._decide(st);
    }

    // Steer toward the target, weaving: butterflies never fly straight.
    const want = this.leaving ? this.heading : Math.atan2(this.ty - this.pos.y, this.tx - this.pos.x);
    const wob = Math.sin(this.t * 0.11 + this.phase) * 0.9 + Math.sin(this.t * 0.29 + this.phase * 2) * 0.45;
    let d = want + wob - this.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const turn = 0.12 * BUTTERFLY.MOTION;
    this.heading += Math.max(-turn, Math.min(turn, d * turn)) * dt;
    let v = this.speed * (this.state === 'hop' ? 1.35 : 1) * (this.glide > 0 ? 0.8 : 1);
    if (this.state === 'land') {
      const dl = Math.hypot(this.tx - this.pos.x, this.ty - this.pos.y);
      v *= Math.max(0.25, Math.min(1, dl / 18));
      if (dl < 2.5 && Math.abs(this.alt - this.talt) < 1.5) { this.state = 'perch'; this.timer = 120 + Math.random() * 240; this._fan = 0; }
    }
    this.pos.x += Math.cos(this.heading) * v * dt;
    this.pos.y += Math.sin(this.heading) * v * dt;

    // Height: eases to the target's, bobbing with the wingbeat.
    if (!this.leaving) {
      const bob = this.state === 'land' ? 0 : Math.sin(this.t * 0.21 + this.phase) * 2.2;
      this.alt += (this.talt + bob - this.alt) * Math.min(1, 0.06 * BUTTERFLY.MOTION * dt);
    }

    if (this.state === 'hop') {
      const dx = this.home.pos.x - this.pos.x, dy = this.home.pos.y - this.pos.y;
      if (dx * dx + dy * dy < 30 * 30) { this.state = 'flit'; this.timer = 150 + Math.random() * 300; this._target(true); }
    }
  }

  _perched(dt, st) {
    this.alt = this.talt + Math.sin(this.t * 0.05) * 0.3;   // the flower stirs a little
    this.timer -= dt;
    if (this.timer <= 0) {
      this.state = 'flit';
      this.timer = 120 + Math.random() * 240;
      this._target(true);
      this.heading += (Math.random() - 0.5) * 2;
    }
  }

  // Flitting long enough here: settle on a flower, go on to another plant, or keep at it.
  _decide(st) {
    const r = Math.random();
    if (r < 0.4) {
      this.state = 'land';
      const h = this.home, rr = (h.size || 24) * 0.25 * Math.random(), a = Math.random() * Math.PI * 2;
      this.tx = h.pos.x + Math.cos(a) * rr;
      this.ty = h.pos.y + Math.sin(a) * rr * 0.6;
      this.talt = this._perchAlt();
      this.retarget = 600;
      this.timer = 600;
    } else if (r < 0.8) {
      this._move(st, false);
    } else {
      this.timer = 120 + Math.random() * 200;
    }
  }

  // On to another plant near by; if none (or its own went over and none is near), away.
  _move(st, forced) {
    const next = BUTTERFLIES._pick(st.cand, st.key, this);
    if (!next) {
      if (forced) this.leave();
      else this.timer = 120 + Math.random() * 200;
      return;
    }
    this.home = next;
    this.state = 'hop';
    this.tx = next.pos.x; this.ty = next.pos.y;
    this.talt = this._perchAlt() + 10 + Math.random() * 8;
    this.retarget = 900;
  }

  // Drawn about its own ground point (the 3D view lifts that onto the relief: Simulation._drawLifted):
  // a faint shadow on the ground, and the butterfly up at its height, turned to its heading.
  render() {
    const a = this.alpha;
    if (a <= 0.01) return;
    const sprite = EntitySprites.getButterflySprite(BUTTERFLY.CYCLE[Math.floor(this.f) % BUTTERFLY.CYCLE.length]);
    const relief = typeof CONFIG !== 'undefined' && CONFIG.view3D && typeof Projection !== 'undefined' && Projection.relief;
    const K = relief ? (Projection.K || 1) : 1;
    const span = BUTTERFLY.SPAN;
    const dc = drawingContext, ga = dc.globalAlpha;

    push();
    translate(this.pos.x, this.pos.y);
    // Shadow, smaller and fainter the higher it flies.
    const sf = 1 - Math.min(0.6, this.alt / 50);
    noStroke();
    fill(0, 0, 0, 34 * a * sf);
    ellipse(1.5, 1, span * 0.55 * sf, span * 0.32 * sf * K);

    translate(0, -this.alt);
    dc.globalAlpha = ga * a;
    if (sprite) {
      scale(1, K);
      rotate(this.heading);
      imageMode(CENTER);
      image(sprite, 0, 0, span, span);
    } else {
      fill(214, 120, 30);
      ellipse(0, 0, span * 0.8, span * 0.6 * K);
    }
    dc.globalAlpha = ga;
    pop();
  }
}
