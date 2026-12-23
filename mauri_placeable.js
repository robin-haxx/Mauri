// ============================================
// PLACEABLE SPRITES 
// ============================================
let placeableSprites = {
  cloud1: null,
  cloud2: null,
  bolt: null,
  icons: {},
  loaded: false
};

function loadPlaceableSprites() {
  placeableSprites.cloud1 = loadImage('sprites/cloud1.png');
  placeableSprites.cloud2 = loadImage('sprites/cloud2.png');
  placeableSprites.bolt = loadImage('sprites/bolt.png');

  // Palette icons, keyed by filename. Any placeable whose definition names an
  // `iconSprite` renders pixel art in the toolbar; the emoji glyph stays as the
  // fallback for placeables that have no art yet.
  placeableSprites.icons = {};
  for (const key in PLACEABLES) {
    const file = PLACEABLES[key].iconSprite;
    if (!file || placeableSprites.icons[file]) continue;
    placeableSprites.icons[file] = loadImage(
      `sprites/${file}`,
      () => {},
      () => console.warn(`Could not load placeable icon ${file}`)
    );
  }

  placeableSprites.loaded = true;
}

// ============================================
// PLACEABLE OBJECT CLASS
// ============================================
// The run's world clock (Game.playTime, in frames). Growth that spans years reads this, so it
// keeps counting while a stand is remembered off-screen in another area.
function placeableWorldClock() {
  return (typeof game !== 'undefined' && game && game.playTime) || 0;
}

class PlaceableObject {
  // opts.quiet: no planting rustle (stands replanted at a year's area change).
  constructor(x, y, type, terrain, simulation, seasonManager, opts = {}) {
    this.pos = createVector(x, y);
    this.type = type;
    this.terrain = terrain;
    this.simulation = simulation;
    this.seasonManager = seasonManager;
    // Prefer the level/year-resolved def (merged PLACEABLES[type] + overrides, carrying
    // _parsedColor); then the level's own resolved def (its overrides still apply to an item
    // that isn't on the toolbar right now: a chapter level's storm hides rather than stuns even
    // when the Storm tool is off the palette); and only then the global base.
    const _g = (typeof game !== 'undefined' && game) ? game : null;
    this.def = (_g && _g.activePlaceables && _g.activePlaceables[type]) ||
      (_g && _g.currentLevel && _g.currentLevel._resolvedPlaceables && _g.currentLevel._resolvedPlaceables[type]) ||
      PLACEABLES[type];

    // A stand that matures (matureAfterYears) never wears out, so it has no life to count.
    this.life = this.maxLife = this.def.matureAfterYears ? 1 : this.def.duration;
    this.alive = true;
    this.plantedAt = placeableWorldClock();
    this.matured = false;
    this.radius = this.def.radius;
    this.radiusSq = this.radius * this.radius;
    
    // Seasonal effectiveness
    this.seasonalMultiplier = 1.0;
    this.updateSeasonalBonus();
    
    // Feeding tracking
    this.feedingMoaCount = 0;
    
    // Visual effects
    this.pulsePhase = random(TWO_PI);
    this.feedingParticles = [];
    
    // A pātōtara patch in the modules starts unsprouted, its plants bare, until the player
    // sprouts it by tapping it three times (see sprout, Plant.sproutsByHand); a wharariki patch
    // (mechanics.sproutWharariki) starts young, with nothing to eat, until three taps grow it.
    this.unsprouted = typeof Plant !== 'undefined' && Plant.sproutsByHand(type);

    // Spawn plants if applicable
    this.spawnedPlants = [];
    if (this.def.plantSpawnCount) {
      this.spawnPlantsInRadius();
      if (audioManager && !opts.quiet) audioManager.playPlantRustle();
    }

    // Forest cultivators drop a burst of saplings on placement, so the grove reads at once.
    // (Where the birds carry the seed, forestSeed.birds: as wide and as many as they can spread.)
    this._spreadByBirds();
    if (this.def.growsForest && this.def.growInitial && this.simulation && this.simulation.growForestAt) {
      const first = this._grove ? this._grove.initial : this.def.growInitial;
      for (let i = 0; i < first; i++) {
        this.simulation.growForestAt(this.pos.x, this.pos.y, this.radius, this._grove ? this._grove.cap : this.def.growCap ?? 8, true);
      }
      if (audioManager) audioManager.playPlantRustle();
    }
    
    // Storm-specific
    if (this.type === 'Storm') {
      this._initThunderstorm();
      this._markStormDrop();
    }

    // Shelter-specific: the fern canopy grows in rather than appearing full-size, with
    // slight per-placement variation and each frond staggered behind the last.
    if (this.type === 'shelter') {
      this._fernGrowth = 0;   // 0..1, ticks up in update()
      this._ferns = [
        { x: -14, y: -13, rot: -0.3, s: 32, delay: 0.00 },
        { x:  15, y: -11, rot:  0.4, s: 30, delay: 0.15 },
        { x:   0, y:  17, rot:  0.1, s: 34, delay: 0.30 },
        { x: -13, y:  13, rot: -0.5, s: 28, delay: 0.45 }
      ];
      for (const f of this._ferns) {
        f.x += random(-2, 2);
        f.y += random(-2, 2);
        f.rot += random(-0.1, 0.1);
      }
    }
  }
  
  // ============================================
  // THUNDERSTORM EFFECT
  // ============================================
  
  _initThunderstorm() {
    this.clouds = [];
    // A storm wider than the usual 70 (a standing one; see makeStanding) gets more and bigger
    // clouds, so it reads as one weather system instead of a thin ring of puffs.
    const sizeK = Math.max(1, this.radius / 70);
    const cloudCount = Math.round((4 + Math.floor(random(2))) * sizeK * sizeK);

    for (let i = 0; i < cloudCount; i++) {
      const angle = (i / cloudCount) * TWO_PI + random(-0.3, 0.3);
      const dist = random(this.radius * 0.2, this.radius * 0.7);
      
      this.clouds.push({
        x: cos(angle) * dist,
        y: sin(angle) * dist,
        vx: random(-0.3, 0.3),
        vy: random(-0.2, 0.2),
        spriteType: random() < 0.5 ? 'cloud1' : 'cloud2',
        scale: random(0.5, 0.9) * Math.sqrt(sizeK),
        bobPhase: random(TWO_PI),
        bobSpeed: random(0.02, 0.04),
        alpha: random(180, 255)
      });
    }
    
    this.boltActive = false;
    this.boltTimer = random(40, 80);
    this.boltDuration = 0;
    this.boltX = 0;
    this.boltY = 0;
    this.boltScale = 1;
    this.boltRotation = 0;
  }

  // A storm set down or moved is a "drop": it gets the next number from the running count
  // (PlaceableObject.stormDrops). The kea read it: a storm dropped onto a kea flushes it,
  // but one already standing is no wall to a kea flying through (see Kea._checkStormDrop).
  static stormDrops = 0;
  _markStormDrop() {
    this._dropN = ++PlaceableObject.stormDrops;
  }

  // ---- Standing storms (module levels) -------------------------------------------------
  // A standing storm is weather the level puts down at the start. It stays where it is and
  // does not blow out by itself. The player can still pick it up and move it (press and
  // hold). Later the level can make it wear out with fadeOver(). See ModuleDirector.
  makeStanding(radius) {
    this.standing = true;
    this.fading = false;
    this.radius = radius;
    this.radiusSq = radius * radius;
    this._baseRadius = radius;      // the size its clouds are laid out for (see swellTo)
    this.life = this.maxLife = 1;   // not used until the storm starts fading
    this._initThunderstorm();       // new radius, so new clouds
  }

  // Grow or shrink a standing storm to `radius` over `frames` (a storm gathering, or
  // clearing): its cover and its clouds together. Timed by frameCount, so it plays on while a
  // tip has the game paused.
  swellTo(radius, frames = 60) {
    if (frames <= 1) {   // at once
      this._swell = null;
      this.radius = radius;
      this.radiusSq = radius * radius;
      return;
    }
    this._swell = { from: this.radius, to: radius, start: frameCount, frames };
    this._applySwell();
  }

  _applySwell() {
    const s = this._swell;
    if (!s) return;
    const t = Math.min(1, (frameCount - s.start) / s.frames), e = t * t * (3 - 2 * t);
    this.radius = s.from + (s.to - s.from) * e;
    this.radiusSq = this.radius * this.radius;
    if (t >= 1) this._swell = null;
  }

  // Make a standing storm wear out over `seconds`, then vanish. With refreshOnMove, moving
  // it again tops it back up to full (the winter "keep the storms going" job). Without it,
  // nothing saves the storm (the story clearing a storm on purpose).
  fadeOver(seconds, refreshOnMove = false) {
    this.fading = true;
    this.refreshOnMove = refreshOnMove;
    this.maxLife = this.life = Math.max(1, seconds * 60);
  }

  _updateThunderstorm(dt = 1) {
    const lifeRatio = this.life / this.maxLife;
    const maxDist = (this._baseRadius || this.radius) * 0.8;   // (clouds keep their layout; see swellTo)
    const maxDistSq = maxDist * maxDist;
    
    for (const cloud of this.clouds) {
      cloud.x += cloud.vx * dt;
      cloud.y += cloud.vy * dt;
      cloud.bobPhase += cloud.bobSpeed * dt;
      
      // Soft boundary
      const distSq = cloud.x * cloud.x + cloud.y * cloud.y;
      if (distSq > maxDistSq) {
        const dist = Math.sqrt(distSq);
        const pushBack = (dist - maxDist) * 0.02;
        cloud.vx -= (cloud.x / dist) * pushBack;
        cloud.vy -= (cloud.y / dist) * pushBack;
      }
      
      cloud.vx += random(-0.01, 0.01) * dt;
      cloud.vy += random(-0.01, 0.01) * dt;
      cloud.vx *= 0.99;
      cloud.vy *= 0.99;
      cloud.alpha = 100 + lerp(255, cloud.alpha, lifeRatio);
    }
    
    // Bolt lifecycle
    if (this.boltActive) {
      this.boltDuration -= dt;
      if (this.boltDuration <= 0) {
        this.boltActive = false;
        this.boltTimer = random(50, 100);
      }
    } else {
      this.boltTimer -= dt;
      if (this.boltTimer <= 0) {
        this.boltActive = true;
        this.boltDuration = random(4, 8);
        const angle = random(TWO_PI);
        const dist = random(0, this.radius * 0.5);
        this.boltX = cos(angle) * dist;
        this.boltY = sin(angle) * dist;
        this.boltScale = random(0.6, 1.0);
        this.boltRotation = random(-0.3, 0.3);
      }
    }
  }
  
  _renderThunderstorm(lifeRatio) {
    if (!placeableSprites.loaded) return; // Sprites load in preload; fallback unnecessary

    push();
    imageMode(CENTER);
    // A standing storm grown or shrunk from its laid-out size (swellTo) scales its clouds too.
    if (this._baseRadius && this.radius !== this._baseRadius) scale(this.radius / this._baseRadius);

    for (const cloud of this.clouds) {
      const sprite = placeableSprites[cloud.spriteType];
      if (!sprite) continue;
      
      const size = 64 * cloud.scale;
      tint(255, this._held ? 255 : cloud.alpha * lifeRatio);
      image(sprite, cloud.x, cloud.y + sin(cloud.bobPhase) * 2, size, size);
    }
    
    if (this.boltActive && placeableSprites.bolt) {
      push();
      translate(this.boltX, this.boltY);
      rotate(this.boltRotation);
      
      tint(255, 255, 200, min(255, (this.boltDuration / 8) * 255 + 150));
      image(placeableSprites.bolt, 0, 0, 64 * this.boltScale, 64 * this.boltScale);
      
      // Screen flash on first frame
      if (this.boltDuration > 6) {
        noTint();
        fill(255, 255, 200, 60);
        noStroke();
        ellipse(0, 0, this.radius * 1.5, this.radius * 1.5);
      }
      
      pop();
    }
    
    noTint();
    pop();
  }
  
  // ============================================
  // PLANT SPAWNING
  // ============================================
  
  spawnPlantsInRadius() {
    // The berry species follows the biome under the placeable: def.biomePlantType maps a
    // biome key to a plant, else def.plantType. Resolved once from the centre biome.
    let plantType = this.def.plantType || 'tussock';
    if (this.def.biomePlantType) {
      const baseBiome = this.terrain.getBiomeAt(this.pos.x, this.pos.y);
      if (baseBiome && this.def.biomePlantType[baseBiome.key]) {
        plantType = this.def.biomePlantType[baseBiome.key];
      }
    }

    for (let i = 0; i < this.def.plantSpawnCount; i++) {
      const angle = random(TWO_PI);
      const dist = random(5, this.radius * 0.8);
      const px = this.pos.x + cos(angle) * dist;
      const py = this.pos.y + sin(angle) * dist;
      
      if (this.terrain.isWalkable(px, py)) {
        const biome = this.terrain.getBiomeAt(px, py);
        const plant = new Plant(px, py, plantType, this.terrain, biome.key);
        plant.isSpawned = true;
        plant.parentPlaceable = this;
        // (A patch's plants share its sprouting: bare till it's sprouted, in fruit after.)
        if (plant.unsprouted && !this.unsprouted) plant.sprout();
        plant.favouredSpecies = this.def.favouredSpecies || null;
        plant.growth = 0.8;
        if (this.matured) plant.mature();   // a moved mature stand regrows as mature trees

        this.spawnedPlants.push(plant);
        this.simulation.addPlant(plant);   // syncs plants list, render partition & grid
      }
    }
  }
  
  // ============================================
  // SEASONAL BONUS
  // ============================================
  
  updateSeasonalBonus() {
    if (!this.def.seasonalBonus || !this.seasonManager) return;
    
    const currentSeason = this.seasonManager.currentKey;
    this.seasonalMultiplier = this.def.seasonalBonus[currentSeason] || 1.0;
    
    if (this.seasonManager.transitionProgress > 0) {
      const nextSeason = this.seasonManager.seasonOrder[
        (this.seasonManager.currentSeasonIndex + 1) % 4
      ];
      const nextMultiplier = this.def.seasonalBonus[nextSeason] || 1.0;
      this.seasonalMultiplier = lerp(this.seasonalMultiplier, nextMultiplier, this.seasonManager.transitionProgress);
    }
  }
  
  // ============================================
  // UPDATE
  // ============================================
  
  // Planted food that takes time to grow in (a level's def.growInSec): how far along it is,
  // 0.15 as it goes in to 1 when grown. It feeds and draws moa in proportion, and its plants
  // are held to that size, so planting ahead of the need is what works.
  growFrac() {
    const sec = this.def.growInSec;
    if (!sec) return 1;
    return Math.max(0.15, Math.min(1, (placeableWorldClock() - this.plantedAt) / (sec * 60)));
  }

  update(dt = 1) {
    if (this._swell) this._applySwell();
    if (this.def.growInSec) {
      const g = this.growFrac();
      if (g < 1) for (const p of this.spawnedPlants) if (p.alive && p.growth > g) p.growth = g;
    }
    if (this.standing) {
      // A standing storm only counts down once fadeOver() has been called. Placeables update
      // every other frame (Simulation.updatePlaceables), so step 2x to keep fadeOver in real
      // seconds.
      if (this.fading) {
        this.life -= dt * 2;
        if (this.life <= 0) {
          this._expire();
          return;
        }
      }
    } else if (this.def.matureAfterYears) {
      this.checkMaturity();
    } else {
      this.life -= dt;
      if (this.life <= 0) {
        this._expire();
        return;
      }
    }
    
    this.updateSeasonalBonus();
    this.feedingMoaCount = 0;
    this.updateParticles(dt);
    
    if (this.type === 'Storm' && this.clouds) {
      this._updateThunderstorm(dt);
    }

    // Fern canopy grow-in, paced like a maturing fern. Purely visual; protection is instant.
    if (this.type === 'shelter' && this._fernGrowth < 1) {
      this._fernGrowth = Math.min(1, this._fernGrowth + dt / 240);
    }

    // The Berry Cache cultivates forest: over its life it periodically seeds a rimu/beech
    // tree in its radius, so kea get perch trees downslope. Density-limited in growForestAt.
    if (this.def.growsForest && this.simulation && this.simulation.growForestAt) {
      const every = (this.def.growEverySec ?? 6) * 60;
      this._growTimer = (this._growTimer || 0) + dt;
      if (this._growTimer >= every) {
        this._growTimer = 0;
        this._spreadByBirds();   // (more birds here since: it spreads further)
        // Seed growPerTick trees per tick (default 1) so a cultivator can fill a grove faster.
        const perTick = this.def.growPerTick ?? 1;
        for (let i = 0; i < perTick; i++) {
          this.simulation.growForestAt(this.pos.x, this.pos.y, this.radius, this._grove ? this._grove.cap : this.def.growCap ?? 8, true);
        }
      }
    }
  }

  // A Forest Seed whose spread goes by the seed-carrying birds in its quadrant (NICHES.grove): its
  // reach and its trees, taken again as it grows, and never less than it had. Nothing elsewhere.
  _spreadByBirds() {
    const G = this.def.growsForest && this.simulation && typeof NICHES !== 'undefined' ? NICHES.grove(this.simulation, this.type, this.def) : null;
    if (!G || (this._grove && this._grove.k >= G.k)) return;
    this._grove = G;
    this.radius = G.radius;
    this.radiusSq = this.radius * this.radius;
  }
  
  // ============================================
  // FEEDING
  // ============================================
  
  // placedPlantsSeasonal: a patch that stands bare (unsprouted pātōtara, a wharariki not yet
  // grown, or its plants without winter food) neither feeds nor draws a moa.
  _bare() {
    if (!(typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.placedPlantsSeasonal)) return false;
    if (this.unsprouted && !Plant.leafShare(this.type)) return true;
    const ps = this.spawnedPlants;
    return !!(ps && ps.length && ps.every(p => !p.alive || p.isBare() || p.winterInedible));
  }

  // The share of its food the patch gives now: its HAND_SPROUT leaf share until it is sprouted or
  // grown, else 1 (Plant.bloomShare).
  _bloomShare() {
    if (typeof Plant === 'undefined' || !this.seasonManager) return 1;
    return Plant.bloomShare(this.type, this.unsprouted, this.seasonManager.currentKey);
  }

  feedMoa(moa, dt = 1) {
    if (!this.def.feedingRate) return 0;
    if (this.frostDying) return 0;   // a frost-killed grove no longer feeds (see frostKill)
    if (this.matured) return 0;      // grown out of reach (see mature)
    if (this._bare()) return 0;      // nothing on it this season (see _bare)

    // Species-selective feeders (lancewood, speargrass) nourish only their favoured
    // species; others are scaled by LEVEL_MECHANICS.unfavouredBrowsePenalty (0 = none).
    let sel = 1;
    if (this.def.favouredSpecies && moa.speciesKey !== this.def.favouredSpecies) {
      sel = (typeof LEVEL_MECHANICS !== 'undefined' ? (LEVEL_MECHANICS.unfavouredBrowsePenalty ?? 0.25) : 0.25);
    }
    if (sel <= 0) return 0;   // fully exclusive; no food, and not counted as feeding

    this.feedingMoaCount++;

    if (frameCount % 15 === 0) {
      this.spawnFeedingParticle(moa.pos.x, moa.pos.y);
    }

    return this.def.baseFeedingRate * this.seasonalMultiplier * dt * sel * this.growFrac() * this._bloomShare();
  }
  
  spawnFeedingParticle(x, y) {
    this.feedingParticles.push({
      x: x + random(-5, 5),
      y: y,
      vy: -0.5,
      life: 30,
      maxLife: 30,
      size: random(2, 4)
    });
  }
  
  updateParticles(dt = 1) {
    const particles = this.feedingParticles;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) {
        particles[i] = particles[particles.length - 1];
        particles.pop();
      }
    }
  }
  
  // ============================================
  // ATTRACTION
  // ============================================
  
  getAttractionStrength(moa) {
    if (!this.alive || this.matured || this._bare()) return 0;
    
    let strength = 0;
    
    if (this.def.attractsHungryMoa && moa.hunger > 25) {
      strength = (moa.hunger / 100) * (this.def.attractionStrength || 1.0) * this.seasonalMultiplier;
    }
    
    // attractsReadyMoa uses the pregnancy system (moa.isPregnant)
    if (this.def.attractsReadyMoa && moa.isPregnant && moa.hunger < (moa.config?.layingHungerThreshold || 28)) {
      strength = (this.def.attractionStrength || 1.0) * 1.5 * this.seasonalMultiplier;
    }
    
    if (this.def.attractsMoa) {
      strength = max(strength, (this.def.attractionStrength || 1.0) * 0.5);
    }

    // Species-selective plants mostly draw only the species they favour
    if (this.def.favouredSpecies && moa.speciesKey !== this.def.favouredSpecies) {
      strength *= 0.2;
    }

    return strength * this.growFrac() * this._bloomShare();
  }
  
  isInRange(pos) {
    const dx = this.pos.x - pos.x;
    const dy = this.pos.y - pos.y;
    return dx * dx + dy * dy < this.radiusSq;
  }
  
  // ============================================
  // MOVE / DESTROY
  // ============================================

  // Re-root this placeable at a new position (touch-and-hold move); spawned plants are
  // regrown at the new spot, remaining life unchanged.
  moveTo(x, y) {
    this.pos.set(x, y);
    if (this.type === 'Storm') this._markStormDrop();
    // Moving a fading standing storm tops it back up, when the level allows it (fadeOver).
    if (this.standing && this.fading && this.refreshOnMove) this.life = this.maxLife;
    if (this.def.plantSpawnCount) {
      for (const plant of this.spawnedPlants) plant.alive = false;
      this.spawnedPlants = [];
      this.spawnPlantsInRadius();
    }
    // A transplanted fern canopy re-roots: set the grow-in back partway
    if (this.type === 'shelter' && this._fernGrowth !== undefined) {
      this._fernGrowth = Math.min(this._fernGrowth, 0.5);
    }
  }

  destroy() {
    this.alive = false;
    for (const plant of this.spawnedPlants) plant.alive = false;
  }

  // Worn out (its life ran down): gone, and the tutorial is told (PLACEABLE_EXPIRED), so a
  // chapter level can answer a storm breaking up over the moa it was hiding.
  _expire() {
    // A patch whose plants spread by themselves (mechanics.favouredSpread `keep`: speargrass)
    // leaves them standing, wild, when it wears out.
    const S = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.favouredSpread;
    if (S && S[this.def.plantType] && S[this.def.plantType].keep) {
      const now = placeableWorldClock();
      for (const p of this.spawnedPlants) { p.parentPlaceable = null; p.isSpawned = false; p._bornAt = now; }
      this.spawnedPlants = [];
    }
    this.destroy();
    const g = this.simulation && this.simulation.game;
    if (g && g.tutorial && typeof TUTORIAL_EVENTS !== 'undefined') {
      g.tutorial.fireEvent(TUTORIAL_EVENTS.PLACEABLE_EXPIRED, { placeable: this, type: this.type });
    }
  }

  // An unsprouted pātōtara patch brought into fruit, or a wharariki patch grown (three taps on
  // it; Game._sprout).
  sprout(staged = false) {
    this.unsprouted = false;
    for (const plant of this.spawnedPlants) plant.sprout(staged);
  }

  // Free Play LGM: the first winter frost-kills a kawakawa grove gradually. Its plants
  // wilt and stop feeding at once, and its life is capped to a short wither window. One-shot.
  frostKill() {
    if (this.frostDying) return;
    this.frostDying = true;
    for (const plant of this.spawnedPlants) plant.dormant = true;   // wilted look; consume() yields 0
    const seasonFrames = (typeof CONFIG !== 'undefined' && CONFIG.seasonDuration) ? CONFIG.seasonDuration : 3600;
    const witherFrames = seasonFrames * 0.5;
    if (this.life > witherFrames) this.life = witherFrames;
  }

  // A stand with matureAfterYears grows up once that many years (of world clock) have passed
  // since it was planted. Also run when a remembered stand is replanted, so a stand that grew
  // up while its area was away comes back mature.
  checkMaturity() {
    if (this.matured || !this.def.matureAfterYears) return;
    const seasonFrames = (typeof CONFIG !== 'undefined' && CONFIG.seasonDuration) ? CONFIG.seasonDuration : 3600;
    if (placeableWorldClock() - this.plantedAt >= this.def.matureAfterYears * 4 * seasonFrames) this.mature();
  }

  // Grown up: its plants become mature trees (their adult art, no longer moa food), and the
  // stand stops feeding and drawing moa. It stays standing as scenery. One-way.
  mature() {
    if (this.matured) return;
    this.matured = true;
    for (const plant of this.spawnedPlants) plant.mature();
  }
  
  // ============================================
  // RENDER
  // ============================================
  
  render() {
    if (!this.alive || this.scenery) return;   // (scenery: part of the land, drawn with it: mauri_quadrants.js)
    if (this._swell) this._applySwell();

    push();
    // A storm being moved is drawn under the pointer (_dragPos, set by the game each frame);
    // it still covers its old spot until it is set down.
    const at = this._dragPos || this.pos;
    translate(at.x, at.y);

    const lifeRatio = (this.standing && !this.fading) ? 1 : this.life / this.maxLife;

    if (this.type === 'Storm') {
      this._renderStorm(lifeRatio);
      pop();
      return;
    }

    this._renderStandard(lifeRatio);
    pop();
    
    this.renderParticles();
  }
  
  // Shared life bar.
  _renderLifeBar(lifeRatio, yPos) {
    if (lifeRatio >= 0.5) return;
    fill(50, 50, 50, 150);
    rect(-10, yPos, 20, 3);
    fill(255, 200, 100, 200);
    rect(-10, yPos, 20 * lifeRatio, 3);
  }
  
  // A ring at the object's true effect radius. The line is steady; only a soft outer
  // glow breathes. Drawn with a raw canvas shadow so it renders in both the GL and 2D
  // paths, with the blur scaled by the world→device transform. Performance mode draws the
  // line alone: a canvas shadow blur is a full blur pass per ring (CPU-side in Safari).
  _drawRadiusRing(col, lineAlpha, weight, glowAlpha, lifeRatio, radiusOverride) {
    const R = (radiusOverride != null) ? radiusOverride : this.radius;
    const glow = 0.5 + 0.5 * Math.sin(frameCount * 0.05 + this.pulsePhase);   // 0..1, slow breath
    const dc = (typeof drawingContext !== 'undefined' && !(typeof CONFIG !== 'undefined' && CONFIG.perfMode))
      ? drawingContext : null;
    const sc = (dc && dc.getTransform) ? (dc.getTransform().a || 1) : 1;
    if (dc) {
      dc.shadowBlur = (3 + glow * 5) * sc;
      dc.shadowColor = `rgba(${col[0]|0},${col[1]|0},${col[2]|0},${(glowAlpha * (0.55 + 0.45 * glow) * lifeRatio).toFixed(3)})`;
    }
    noFill();
    stroke(col[0], col[1], col[2], lineAlpha * lifeRatio);
    strokeWeight(weight);
    ellipse(0, 0, R * 2, R * 2);   // FIXED; the real effective radius
    if (dc) { dc.shadowBlur = 0; dc.shadowColor = 'rgba(0,0,0,0)'; }
  }

  _renderStorm(lifeRatio) {
    // Filled storm body (a real disc; captured fine by the GL layer)...
    fill(40, 40, 50, 30 * lifeRatio);
    noStroke();
    ellipse(0, 0, this.radius * 1.8, this.radius * 1.8);
    // ...then the steady, softly-glowing rim at the true radius.
    this._drawRadiusRing([120, 130, 160], 70, 1, 0.5, lifeRatio);
    // Pressed and held, or being moved (_held, set by the game): a bright pulsing rim and a
    // lit body, so it's clear which storm is in hand.
    if (this._held) {
      const k = 0.5 + 0.5 * Math.sin(frameCount * 0.15);
      fill(255, 250, 215, 26 + 22 * k);
      noStroke();
      ellipse(0, 0, this.radius * 1.8, this.radius * 1.8);
      this._drawRadiusRing([255, 245, 190], 170 + 70 * k, 2.5, 0.9, 1);
    }

    this._renderThunderstorm(lifeRatio);
    this._renderLifeBar(lifeRatio, this.radius * 0.6);
  }
  
  _renderStandard(lifeRatio) {
    const isFeeding = this.feedingMoaCount > 0;
    // Plant-spawning placeables are their own visual, so hide the ring unless debug is on.
    const _plantPlaceable = this.type === 'kawakawa' || this.type === 'harakeke' || this.type === 'lancewood' || this.type === 'speargrass';
    const _showRing = !_plantPlaceable || (typeof CONFIG !== 'undefined' && CONFIG.debugMode);

    // Ring color; reused for the icon border so both read as one object.
    // Base is the placeable's own identity color, brightened (its brightest channel
    // scaled up to a fixed target) so it keeps its hue instead of washing out to white:
    // the fern shelter reads clearly green on green terrain. Seasonal state still tints
    // it: green when boosted, warm when suppressed.
    let rc;
    if (this.seasonalMultiplier > 1.2) rc = [100, 255, 150];
    else if (this.seasonalMultiplier < 0.7) rc = [255, 150, 100];
    else {
      const _c = this.def._parsedColor;
      const _r = red(_c), _g = green(_c), _b = blue(_c);
      const _k = 205 / Math.max(_r, _g, _b, 1);
      rc = [Math.min(255, Math.round(_r * _k)), Math.min(255, Math.round(_g * _k)), Math.min(255, Math.round(_b * _k))];
    }

    if (_showRing) {
      // Steady ring at the true effect radius; the glow (not the line) breathes.
      // Berry Cache: the rendered ring is the larger coverage radius (in berry-mauve), not
      // the tight cultivation radius. The wide kea-draw radius stays invisible.
      // A pātōtara patch's ring is fainter (its berries are the visual).
      const _cover = this.def.coverRadius;
      const _k = this.type === 'patotara' ? 0.45 : 1;
      if (_cover) {
        this._drawRadiusRing([176, 132, 214], 110 * _k, 1.4, 0.5 * _k, lifeRatio, _cover);
      } else {
        this._drawRadiusRing(rc, (isFeeding ? 150 : 95) * _k, isFeeding ? 2 : 1.25,
          (isFeeding ? 0.7 : 0.45) * _k, lifeRatio);
      }

      // Inner glow when feeding (a filled disc; fine on the GL layer).
      if (isFeeding) {
        const col = this.def._parsedColor;
        fill(red(col), green(col), blue(col), (sin(frameCount * 0.1) * 0.3 + 0.5) * 80);
        noStroke();
        ellipse(0, 0, this.radius * 1.5, this.radius * 1.5);
      }
    }

    // Types that render their own sprite (spawned plants, or the fern canopy) skip the
    // generic central icon dot+border; otherwise it reads as a second, smaller "range"
    // ring inside the effective-radius ring and muddies where the real range is.
    const hasSpawnedPlants = this.type === 'kawakawa' || this.type === 'harakeke' || this.type === 'lancewood' || this.type === 'speargrass' ||
      this.type === 'patotara' || this.type === 'wharariki';
    const hasOwnVisual = hasSpawnedPlants || this.type === 'shelter';

    if (!hasOwnVisual) {
      // Main icon background
      const col = this.def._parsedColor;
      let bgAlpha = 180 * lifeRatio;
      if (this.seasonalMultiplier > 1.0) bgAlpha = min(220, bgAlpha * this.seasonalMultiplier);
      
      noStroke();
      fill(red(col), green(col), blue(col), bgAlpha);
      ellipse(0, 0, 20, 20);
      
      // Border; a soft, low-opacity line in the ring color rather than a hard white outline.
      stroke(rc[0], rc[1], rc[2], 60 * lifeRatio);
      strokeWeight(2);
      noFill();
      ellipse(0, 0, 20, 20);
    }
    
    // Type-specific rendering
    noStroke();
    this.renderTypeSpecific(lifeRatio);
    
    // Seasonal multiplier indicator (not on a module's standing patches: they're scenery the
    // story points at, not tools being tuned; nor on a matured stand, which no longer feeds)
    // (Nor on a storm: its cover doesn't change with the season, whatever the number says.)
    if (this.seasonalMultiplier !== 1.0 && !this.standing && !this.matured && this.type !== 'Storm') {
      fill(255, 255, 255, 200 * lifeRatio);
      textSize(7);
      textAlign(CENTER, CENTER);
      text(
        this.seasonalMultiplier > 1.0 
          ? `+${((this.seasonalMultiplier - 1) * 100).toFixed(0)}%`
          : `-${((1 - this.seasonalMultiplier) * 100).toFixed(0)}%`,
        0, 14
      );
    }
    
    this._renderLifeBar(lifeRatio, 18);
  }
  
  renderParticles() {
    for (const p of this.feedingParticles) {
      fill(150, 255, 150, (p.life / p.maxLife) * 200);
      noStroke();
      ellipse(p.x, p.y, p.size, p.size);
    }
  }
  
  renderTypeSpecific(lifeRatio) {
    fill(255, 255, 255, 200 * lifeRatio);
    textSize(10);
    textAlign(CENTER, CENTER);
    
    switch(this.type) {
      case 'kawakawa':
        // Spawned plants provide visual detail; no icon overlay needed
        break;
        
      case 'shelter': {
        // Render the fern canopy, each frond easing from sprout to full size on its own schedule.
        const fernSprite = plantSprites.fern?.mature;
        if (fernSprite && this._ferns) {
          imageMode(CENTER);

          const g = this._fernGrowth !== undefined ? this._fernGrowth : 1;
          for (const f of this._ferns) {
            // Per-frond progress: 0 until its stagger delay passes, then 0..1
            const p = constrain((g - f.delay) / (1 - f.delay), 0, 1);
            if (p <= 0) continue;
            const ease = 1 - Math.pow(1 - p, 3);        // easeOutCubic, like a shoot slowing as it matures
            const s = f.s * (0.15 + 0.85 * ease);       // sprout at 15%, grow to full

            push();
            translate(f.x, f.y);
            rotate(f.rot);
            image(fernSprite, 0, 0, s, s);
            pop();
          }

          noTint();
        }
        break;
      }
        
      case 'nest':
        fill(160, 130, 100, 220 * lifeRatio);
        ellipse(0, 0, 12, 8);
        fill(120, 95, 70, 220 * lifeRatio);
        ellipse(0, 0, 8, 5);
        break;
        
      case 'waterhole':
        noFill();
        stroke(150, 200, 230, 150 * lifeRatio);
        strokeWeight(1);
        const ripple = (frameCount * 0.05) % 1;
        ellipse(0, 0, 8 + ripple * 8, 4 + ripple * 4);
        break;
        
      case 'harakeke':
        // Spawned plants provide visual detail; no icon overlay needed
        break;
    }
  }
}