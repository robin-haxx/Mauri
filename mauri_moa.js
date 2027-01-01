// ============================================
// MOA CLASS
// ============================================

const MOA_STATE = {
  IDLE: 'idle',
  FORAGING: 'foraging',
  FLEEING: 'fleeing',
  MIGRATING: 'migrating',
  FEEDING: 'feeding',
  SEEKING_MATE: 'seeking_mate',
  MATING: 'mating'
};

// How storms draw moa (Moa.applyStormPull): mechanics.stormAttract, or on a journey level by
// default, for upland moa. null where storms draw nobody. Fields:
//   species     who feels it
//   strength    how far a storm at full weight turns a walk: its heading is the destination's
//               (weight 1) plus the storm's (this x the pull's weight), so the walk wins
//   lookahead   how far ahead a walking bird aims along that heading (world px)
//   reach       how far past a storm's edge it is felt (world px)
//   inner       inside this fraction of its radius there is no pull (a bird passes through)
//   minCos      storms further behind than this (cosine to where it is going) don't draw it
//   hungryMult  the pull on a hungry bird (food comes first)
const STORM_ATTRACT_DEFAULT = { species: ['upland_moa'], strength: 2.0, lookahead: 40, reach: 110, inner: 0.45, minCos: -0.1, hungryMult: 0.3 };
let _stormAttractCache = { mech: null, own: null, journey: null, cfg: null };
function stormAttractCfg() {
  const M = typeof LEVEL_MECHANICS !== 'undefined' ? LEVEL_MECHANICS : null;
  const journey = !!(typeof game !== 'undefined' && game && game.currentLevel && game.currentLevel.journey);
  const own = M && M.stormAttract, c = _stormAttractCache;
  if (c.mech === M && c.own === own && c.journey === journey) return c.cfg;
  c.mech = M; c.own = own; c.journey = journey;
  c.cfg = own === false ? null : (own ? Object.assign({}, STORM_ATTRACT_DEFAULT, own) : (journey ? STORM_ATTRACT_DEFAULT : null));
  return c.cfg;
}

const MOA_AGE = {
  JUVENILE_MAX: 600,
  ADULT_MIN: 900,
  MATING_AGE: 900,
  SIZE_CHICK: 0.45,       // a hatchling of a calendar species (it grows over years: Moa.updateAge)
  SIZE_JUVENILE: 0.6,
  SIZE_ADOLESCENT: 0.9,
  SIZE_ADULT: 1.0
};

// Reused indicator-bar colours (were per-moa, per-frame array literals in renderIndicators —
// _drawBar reads r/g/b synchronously, so shared constants + one scratch are safe).
// The hunger bar's colour tells how ready the bird is to breed: green, through to pink once it is
// ready, mating or carrying an egg (Moa._mateLevel; the kea's bar does the same).
const BAR_COL_UNREADY = [110, 225, 120];
const BAR_COL_READY   = [255, 140, 200];
const _moaHungerBarCol = [0, 0, 0];     // scratch: filled at draw time
const _moaSafetyBarCol = [150, 210, 250]; // scratch: a module family moa's safety bar

class Moa extends Boid {
  static STORM_OUTLINE = [236, 240, 248];   // a plain (unhighlighted) bird's outline under a storm
  get outlinable() { return true; }   // (its sprite takes an outline mark: EntitySprites.mark)

  static DEFAULTS = {
    size: { min: 8, max: 11 },
    baseSpeed: 0.1,
    fleeSpeed: 0.2,
    maxForce: 0.025,
    flockTendency: 0.8,
    flightiness: 0.7,
    eagleResistance: 0,
    foragingBonus: 1.0,
    camouflage: 0,
    maxHunger: 100,
    baseHungerRate: 0.02,
    hungerThreshold: 35,
    criticalHunger: 80,
    eggCooldownTime: 600,
    preferredElevation: { min: 0.35, max: 0.85 },
    matingHungerThreshold: 40,
    matingRange: 15,
    matingDuration: 60,
    pregnancyDuration: 90,
    matingSearchRadius: 100
  };

  constructor(x, y, terrain, config, speciesData = null) {
    super(x, y, terrain);
    this.config = config;
    
    const species = speciesData || (typeof REGISTRY !== 'undefined' && REGISTRY.getSpecies('upland_moa')) || { config: {} };
    const s = { ...Moa.DEFAULTS, ...(species.config || {}) };
    this.speciesConfig = s;
    
    // Store species key for offspring
    this.speciesKey = species.key || null;

    this.isFemale = random() < 0.5;

    // Size & age
    this.baseSize = typeof s.size === 'object' ? random(s.size.min, s.size.max) : (s.size || random(8, 11));
    if (s.sizeBySex) this.baseSize = this.isFemale ? s.sizeBySex.female : s.sizeBySex.male;
    this.size = this.baseSize * MOA_AGE.SIZE_JUVENILE;
    this.age = 0;
    this.ageStage = 'juvenile';
    this.animTime = random(1000);

    
    // Movement
    this.baseSpeed = s.baseSpeed;
    this.fleeSpeed = s.fleeSpeed;
    this.maxSpeed = this.baseSpeed;
    this.maxForce = s.maxForce;
    this.flockTendency = s.flockTendency;
    this.flightiness = s.flightiness;
    
    // Perception
    this.separationDistSq = 2500;
    this.fleeRadius = 85 * this.flightiness;
    this.fleeRadiusSq = this.fleeRadius * this.fleeRadius;
    this.eatRadiusSq = 196;
    
    // Abilities
    this.eagleResistance = s.eagleResistance;
    this.foragingBonus = s.foragingBonus;
    this.camouflage = s.camouflage;
    
    // Home range
    this.homeRange = createVector(x, y);
    this.homeRangeRadius = random(50, 90);
    this.homeRangeRadiusSq = this.homeRangeRadius * this.homeRangeRadius;
    
    // State
    this.alive = true;
    this.currentState = MOA_STATE.IDLE;
    this.panicLevel = 0;
    this.inShelter = false;
    this._favFed = 0;        // food from her kind's favoured plant since her last clutch (mechanics.wellFed)
    
    // Hunger
    this.hunger = random(15, 35);
    this.maxHunger = s.maxHunger;
    this.baseHungerRate = s.baseHungerRate;
    this.hungerRate = this.baseHungerRate;
    this.hungerThreshold = s.hungerThreshold;
    this.criticalHunger = s.criticalHunger;
    
    // Foraging
    this.targetPlant = null;
    this.isFeeding = false;
    this.feedingAt = null;
    
    // Security & reproduction
    this.securityTime = 0;
    this.securityTimeRequired = (s.securityTimeBase || config.securityTimeToLay) + random(s.securityTimeVariation || config.securityTimeVariation);
    this.securityBonus = 1;
    this.eggSpeedBonus = 1;
    
    // Mating
    this.canMate = true;
    this.mateCooldown = 0;
    this.mateCooldownTime = s.eggCooldownTime;

    // Focal (the level's protected founders) vs non-focal (competitors): non-focal moa
    // breed a bit faster and favour their own kind more. No focal list → all focal.
    const _focal = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.focalSpecies) || null;
    this.isFocal = _focal ? _focal.indexOf(this.speciesKey) !== -1 : true;
    this.mateCrossPenalty = this.isFocal ? 40 : 80;
    this.reproCooldownMult = this.isFocal ? 1 : 0.7;

    // When the level forbids speciation, cross-species pairing is forbidden (see findPotentialMate).
    this._noSpeciation = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.noSpeciation) || false;
    // Later maturity: a level may raise the age at which a moa can first breed.
    this._matingAge = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.matingAge) || MOA_AGE.MATING_AGE;
    // Soft carrying-capacity breeding gate, recomputed each tick in behave().
    // 1 = unsuppressed; <1 = probability the moa initiates courtship this tick.
    this._breedDensityFactor = 1;

    // Vulnerable-founder highlight: pulses while the species is at/below its threshold.
    this._vhl = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.vulnerableHighlight &&
                 LEVEL_MECHANICS.vulnerableHighlight[this.speciesKey]) || null;
    this._highlightActive = false;
    this.matingHungerThreshold = s.matingHungerThreshold;
    this.matingRangeSq = s.matingRange * s.matingRange;
    this.matingDuration = s.matingDuration;
    this.pregnancyDuration = s.pregnancyDuration;
    this.matingSearchRadius = s.matingSearchRadius;
    this.matingPartner = null;
    this.matingTimer = 0;
    this.isPregnant = false;
    this.pregnancyTimer = 0;
    this.targetMate = null;
    this.heartTimer = 0;
    
    // Migration
    this.isMigrating = false;
    this.migrationTarget = null;
    this.migrationCooldown = 0;
    this.localFoodScore = 1.0;
    this.foodCheckTimer = 0;
    this._nextForageSearch = 0;       // frameCount gate for retrying a failed plant search
    this._nearFavouredPlant = false;  // near a plant favoured by this species
    this._nearPlacedPlant = false;    // near any player-placed (spawned) plant
    this.preferredElevation = s.preferredElevation;
    
    // Reusable vectors
    this._tempForce = createVector();
    this._returnForce = createVector();
    this._homeForce = createVector();
    this._migrationTargetVec = null;
    
    // Cached per-frame: threatening eagles (avoids double iteration)
    this._threateningEagles = [];
    
    // Season cache
    this._seasonCache = { key: null, hungerMod: 1, migrationStrength: 0, winterness: 0, coldIndex: 0, preferredElevation: { min: 0.25, max: 0.70 } };
  }

  // Called from simulation's updateEggs when hatching new moa
  _cacheSizeMultipliers() {}

  _updateSeasonCache(sm) {
    const c = this._seasonCache;
    c.key = sm.currentKey;
    c.hungerMod = sm.getHungerModifier();
    c.migrationStrength = sm.getMigrationStrength();
    // Smooth 0..1 "winterness": ramps up over late autumn, holds through winter, fades in
    // the thaw. Winter penalties scale by it instead of snapping at the season boundary.
    c.winterness = sm.getWinterness ? sm.getWinterness() : (c.key === 'winter' ? 1 : 0);
    c.coldIndex = sm.coldIndex || 0;   // Free Play deepening-glacial severity (0 otherwise)
    const sp = sm.getPreferredElevation();
    const pp = this.speciesConfig.preferredElevation || sp;
    c.preferredElevation.min = (pp.min + sp.min) * 0.5;
    c.preferredElevation.max = (pp.max + sp.max) * 0.5;
  }

  // ============================================
  // AGE SYSTEM
  // ============================================

  updateAge(dt) {
    this.age += dt;

    // A species with fixed sizes per sex (sizeBySex) takes its size from the bird's sex, read
    // here since a bird's sex can be set after it is made. It needs no dimorphism factor.
    const bySex = this.speciesConfig.sizeBySex;
    if (bySex) this.baseSize = this.isFemale ? bySex.female : bySex.male;
    const maleMult = bySex ? 1 : 0.9;

    // On a breeding calendar a hatchling grows by the year, not the minute: small through its
    // first year (a juvenile), filling out until the year it comes of age.
    const calYears = this._calYears();
    if (calYears != null) {
      const mature = this._calendar().maturityYears || 1;
      const adultSize = this.isFemale ? MOA_AGE.SIZE_ADULT : MOA_AGE.SIZE_ADULT * maleMult;
      this.ageStage = calYears >= mature ? 'adult' : (calYears < 1 ? 'juvenile' : 'adolescent');
      const grown = this.baseSize * (calYears >= mature ? adultSize
        : MOA_AGE.SIZE_CHICK + (adultSize - MOA_AGE.SIZE_CHICK) * Math.max(0, calYears / mature));
      if (Math.abs(this.size - grown) > 0.1) this.size = grown;
      return;
    }

    let sizeMult;
    if (this.age >= MOA_AGE.ADULT_MIN) {
      this.ageStage = 'adult';
      // Adult females ~10% larger than males (sexual dimorphism), unless sizeBySex sets both
      sizeMult = this.isFemale ? MOA_AGE.SIZE_ADULT : MOA_AGE.SIZE_ADULT * maleMult;
    } else if (this.age >= MOA_AGE.JUVENILE_MAX) {
      this.ageStage = 'adolescent';
      const adultSize = this.isFemale ? MOA_AGE.SIZE_ADULT : MOA_AGE.SIZE_ADULT * maleMult;
      sizeMult = lerp(MOA_AGE.SIZE_ADOLESCENT, adultSize, 
        (this.age - MOA_AGE.JUVENILE_MAX) / (MOA_AGE.ADULT_MIN - MOA_AGE.JUVENILE_MAX));
    } else {
      this.ageStage = 'juvenile';
      sizeMult = lerp(MOA_AGE.SIZE_JUVENILE, MOA_AGE.SIZE_ADOLESCENT, this.age / MOA_AGE.JUVENILE_MAX);
    }
    
    const newSize = this.baseSize * sizeMult;
    if (Math.abs(this.size - newSize) > 0.1) this.size = newSize;
  }

  isJuvenile() {
    const y = this._calYears();
    return y != null ? y < 1 : this.age < MOA_AGE.JUVENILE_MAX;
  }

  // How many years old a hatchling of a calendar species is (with the part-year), or null for
  // a founder (no birth on record) and for a species that keeps no calendar on this level.
  _calYears() {
    if (this._bornTurn == null || !this._calendar()) return null;
    const sim = this._sim;
    if (!sim) return 0;
    const sm = sim.seasonManager;
    return Math.max(0, ((sim.seasonTurns || 0) + ((sm && sm.progress) || 0) - this._bornTurn) / 4);
  }

  // The species' breeding calendar, when the level asks for one (seasonalBirdBreeding:
  // 'calendar'; the giant moa has one): the laying season and window, years to come of age,
  // years between clutches. null otherwise.
  _calendar() {
    if (!(typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS && LEVEL_MECHANICS.seasonalBirdBreeding === 'calendar')) return null;
    const cal = (this.speciesConfig && this.speciesConfig.calendar) || null;
    // (A calendar marked optIn applies only where the level asks every moa to keep one.)
    if (cal && cal.optIn && !LEVEL_MECHANICS.moaCalendar) return null;
    return cal;
  }
  _yearNow() { return Math.floor(((this._sim && this._sim.seasonTurns) || 0) / 4); }

  canMateByAge() {
    const cal = this._calendar();
    // On the calendar a chick comes of age by the year (a founder, with no birth year, is grown).
    if (cal) return this._bornYear == null || this._yearNow() - this._bornYear >= (cal.maturityYears || 1);
    return this.age >= this._matingAge;
  }

  // ============================================
  // MATING READINESS
  // ============================================

  isReadyToMate() {
    if (this._noBreed) return false;   // (a story's bird, until its story says: ChapterRunner._markStoryBirds)
    if (this._follow || this._leaving) return false;   // (going on with the view, or off the land: that comes first)
    const ready = this.canMate && this.mateCooldown <= 0 && this.canMateByAge() && 
      !this.isPregnant && !this.matingPartner && 
      this.hunger < this.matingHungerThreshold && 
      this.securityTime >= this.securityTimeRequired * 0.5;
    if (!ready) return false;
    return this._calendarAllows();
  }

  // On the calendar: only in the laying season's window, and not again until her next year.
  // Asked of the bird that courts (isReadyToMate) and of the one courted (canBeMate): without
  // the second, a cock in season could court a hen who had already laid, and she laid again.
  _calendarAllows() {
    const cal = this._calendar();
    if (!cal) return true;
    // (Where hens settle a nest before they breed: mauri_quadrants.js.)
    if (this.isFemale && LEVEL_MECHANICS.livingQuadrants && !(this._homeNest && this._homeNest.alive)) return false;
    const sm = this._sim && this._sim.seasonManager;
    if (!sm) return false;
    const prog = sm.progress ?? 0;
    // (Where the snow lies late, she lays from later in summer into autumn: QUADRANTS.layLate.)
    const late = typeof QUADRANTS !== 'undefined' && cal.lay === 'summer' ? QUADRANTS.layLate(this.speciesKey) : null;
    if (late) return ((sm.currentKey === 'summer' && prog >= late.from) || (sm.currentKey === 'autumn' && prog <= late.into)) && this._clutchDue();
    if (sm.currentKey !== cal.lay) return false;
    if (prog > (cal.layTo ?? 1)) return false;
    // (Where a pair that breeds in spring stays behind, the herd in view may court from the season's
    // first day: QUADRANTS.mateEarly.)
    if (prog < (cal.layFrom ?? 0) && !(typeof QUADRANTS !== 'undefined' && QUADRANTS.mateEarly(this))) return false;
    return this._clutchDue();
  }
  // Whether her next clutch is due this year.
  _clutchDue() {
    if ((this._nextClutchYear ?? -1) <= this._yearNow()) return true;
    // (A hen the player feeds lays this year though she rests from the last, once: mechanics.tendedPair.)
    const T = this.isFemale && this._tended();
    return !!(T && T.rest && this._laidYear !== this._yearNow());
  }

  canBeMate() {
    return this.alive && !this._noBreed && !this._follow && !this._leaving && this.canMate && this.mateCooldown <= 0 && this.canMateByAge() &&
      !this.isPregnant && !this.matingPartner &&
      this.hunger < this.matingHungerThreshold * 1.5 && this._calendarAllows();
  }

  // Soft carrying-capacity taper (opt-in via LEVEL_MECHANICS.breedingSoftCap): 1 at/below
  // the soft cap, falling to breedingSuppressFloor at the carrying cap. A per-tick courtship
  // probability, so the spring boom flattens and breeding rebounds after a crash.
  _computeBreedDensityFactor(simulation) {
    // Free Play eagle-loss boom: with no predator, the dominant species breeds
    // unsuppressed until eagles re-immigrate (see Game._updateEagleBoom).
    if (simulation.boomSpecies && simulation.boomSpecies === this.speciesKey) return 1;
    const M = (typeof LEVEL_MECHANICS !== 'undefined') ? LEVEL_MECHANICS : null;
    const soft = M ? M.breedingSoftCap : undefined;
    if (soft == null) return 1;                       // feature off; no change
    const carry = M.breedingCarryingCap ?? (soft * 3);
    const floor = M.breedingSuppressFloor ?? 0.15;
    const P = simulation.getMoaPopulation();
    if (P <= soft) return 1;
    if (P >= carry) return floor;
    const t = (P - soft) / (carry - soft);            // 0..1 across the band
    return 1 - t * (1 - floor);
  }

  // ============================================
  // MAIN BEHAVIOR
  // ============================================

  behave(simulation, mauri, seasonManager, dt = 1) {
    // Module levels run their moa from a "life" script (MoaLife in mauri_module.js). When one
    // is attached it does everything, and none of the behaviour below runs.
    if (this.lifeScript) { this.lifeScript.behave(simulation, mauri, seasonManager, dt); return; }
    this._sim = simulation;   // (for the calendar's year and season; see _calendar)
    // Carried off by a Pouākai for a story (HaastsEagle.carryOff): it does nothing, and is
    // kept at the eagle's talons until the eagle takes it off the land.
    if (this._carriedBy) {
      this.vel.mult(0);
      this.pos.set(this._carriedBy.pos.x, this._carriedBy.pos.y + 5);
      return;
    }
    // Held to a spot by a story (a chapter's scene: the pair standing at their nest as the
    // Pouākai come, then scattering a few steps): it walks there and stands, and does nothing
    // else of its own (no feeding, no fleeing) until the story lets it go (_stayAt = null).
    if (this._stayAt) {
      const s = this._stayAt, dx = s.x - this.pos.x, dy = s.y - this.pos.y;
      this.animTime += dt;
      this.maxSpeed = this.baseSpeed * (s.speed || 1);
      if (dx * dx + dy * dy > 9) this.applyForce(this.seekPoint(s.x, s.y, 1, 20));
      else this.vel.mult(0.6);
      return;
    }
    if (this._leaving) { this._leaveStep(dt); return; }   // (dispersal: on its way off the land)

    this.updateAge(dt);
    this.animTime += dt;
    this._updateSeasonCache(seasonManager);
    
    const sc = this._seasonCache;
    
    // Hunger (juveniles 30% faster)
    const hungerMod = this.speciesConfig.seasonalModifiers?.[sc.key]?.hungerRate || 1;
    // (juvenileHungerMult, a level knob: how much faster a chick gets hungry; 1.3 unless set.)
    const _juv = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.juvenileHungerMult != null) ? LEVEL_MECHANICS.juvenileHungerMult : 1.3;
    // (hungerRateMult, a level knob: how fast every moa gets hungry, 1 unless set. A small land
    // with few plants starves a family that a big one feeds; the knob keeps the hunger honest
    // without the plants having to be.)
    const _hm = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.hungerRateMult != null) ? LEVEL_MECHANICS.hungerRateMult : 1;
    this.hungerRate = this.baseHungerRate * sc.hungerMod * hungerMod * _hm * (this.isJuvenile() ? _juv : 1);
    this.hunger = Math.min(this.hunger + this.hungerRate * dt, this.maxHunger);

    // Vulnerable-founder highlight flag (drawn in render): active while below threshold.
    if (this._vhl) {
      this._highlightActive = simulation.getCachedSpeciesCount(this.speciesKey) < this._vhl.until;
    }

    // Habitat stress (opt-in): a moa far outside its preferred elevation band burns extra
    // energy, tethering each species to its habitat.
    if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.habitatStress) {
      const niche = this.speciesConfig.preferredElevation;
      if (niche) {
        const elev = this.terrain.getElevationAt(this.pos.x, this.pos.y);
        const margin = LEVEL_MECHANICS.habitatStressMargin ?? 0.10;
        const lo = niche.min - margin, hi = niche.max + margin;
        const err = elev < lo ? lo - elev : (elev > hi ? elev - hi : 0);
        if (err > 0) {
          let penalty = LEVEL_MECHANICS.habitatStressPenalty ?? 0.45;
          // Ramp the cold-season surcharge in smoothly rather than at the winter boundary.
          penalty *= 1 + ((LEVEL_MECHANICS.winterStressMult ?? 1.4) - 1) * sc.winterness;
          this.hunger = Math.min(this.hunger + err * penalty * dt, this.maxHunger);
        }
      }
    }

    // Free Play cold-tolerance axis (opt-in): a deepening glacial taxes low cold-tolerance
    // species far more than the upland moa, so the flock drifts upland-ward as the run cools.
    if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.coldToleranceMatters
        && sc.coldIndex > 0 && sc.winterness > 0) {
      const tol = this.speciesConfig.temperatureTolerance?.cold ?? 0.5;
      const mult = LEVEL_MECHANICS.coldToleranceMattersMult ?? 1;
      const surcharge = this.baseHungerRate * sc.coldIndex * sc.winterness * (1 - tol) * mult;
      if (surcharge > 0) this.hunger = Math.min(this.hunger + surcharge * dt, this.maxHunger);
    }

    // Cooldowns
    if (this.mateCooldown > 0) {
      this.mateCooldown -= dt;
      if (this.mateCooldown <= 0) this.canMate = true;
    }
    if (this.heartTimer > 0) this.heartTimer -= dt;
    
    // Food assessment (throttled)
    this.foodCheckTimer += dt;
    if (this.foodCheckTimer >= 60) {
      this.foodCheckTimer -= 60;
      const plants = simulation.getNearbyPlants(this.pos.x, this.pos.y, 60);
      let edible = 0, nearFav = false, nearPlaced = false, thicket = 0;
      for (let i = 0; i < plants.length; i++) {
        const p = plants[i];
        if (p.alive && p.growth >= 0.5 && p.favouredSpecies === this.speciesKey) thicket++;   // (grown up or not, it hides)
        if (!p.alive || p.matured) continue;   // a mature lancewood is out of reach: not food
        if (p.favouredSpecies === this.speciesKey) nearFav = true;
        if (p.isSpawned) nearPlaced = true;   // player-placed plant nearby
        if (!p.dormant && p.growth > 0.5 && edible < 8) edible++;
      }
      this.localFoodScore = edible * 0.125;
      this._nearFavouredPlant = nearFav;
      this._nearPlacedPlant = nearPlaced;
      // niches.cover (Refugia): the plants of its own kind hide it, the more the better.
      this._nicheSpot = typeof NICHES !== 'undefined' ? NICHES.spot(thicket) : 1;
    }
    
    // Get nearby entities
    const px = this.pos.x, py = this.pos.y;
    // (placeableQueryRadius: a level with wide cover, a storm say, looks a little further.)
    const placeables = simulation.getNearbyPlaceables(px, py,
      Math.max(80, (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.placeableQueryRadius) || 0));
    const eagles = simulation.getNearbyEagles(px, py, this.fleeRadius * 1.5);
    // Widen the neighbour query when the favoured-plant bonus is active, so
    // the doubled mating radius actually has candidates to search over.
    const moas = simulation.getNearbyMoas(px, py, Math.max(100, this.effectiveMatingRadius()));
    
    // Cache threatening eagles once (used by both determineState and executeState)
    this._cacheThreateningEagles(eagles);
    
    this.applyPlaceableEffects(placeables, dt);
    this.preferredElevation = sc.preferredElevation;
    
    // Mating takes priority
    if (this.matingPartner || this.matingTimer > 0) {
      this.executeMating(simulation, mauri, dt);
      return;
    }
    
    if (this.isPregnant) this.executePregnancy(simulation, mauri, placeables, dt);

    // Density-dependent breeding gate (recomputed here so determineState can read it).
    this._breedDensityFactor = this._computeBreedDensityFactor(simulation);

    // Determine and execute state
    if (this._boundFor) this._keepWalking();
    this.currentState = this.determineState(placeables, sc, moas);
    this.executeState(simulation, mauri, sc, moas, placeables, dt);
    this.applyStormPull(simulation);

    // juvenileFollow (a level's rule): a young moa keeps near its mother while she lives, so a
    // family reads as one. It still flees and feeds for itself, and a starving chick goes for
    // food wherever that is.
    const _jf = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.juvenileFollow) || null;
    if (_jf && this.mother && this.mother.alive && this.currentState !== MOA_STATE.FLEEING &&
        !this.isFeeding && this.hunger <= this.criticalHunger) {
      const _y = this._calYears();
      if (_y != null && _y < (_jf.untilYears ?? 2)) {
        const _dx = this.mother.pos.x - this.pos.x, _dy = this.mother.pos.y - this.pos.y;
        const _within = (_jf.within ?? 50) * (this.hunger > this.hungerThreshold ? 2 : 1);
        if (_dx * _dx + _dy * _dy > _within * _within) {
          this.applyForce(this.seek(this.mother.pos, _jf.pull ?? 0.6, 20));
        }
      }
    }
    
    // Common behaviors
    this.applySeparation(moas);
    const avoid = this.avoidUnwalkable();
    avoid.mult(2);
    this.applyForce(avoid);
    this.edges();
    this.updateSecurity(eagles, dt);
    
    if (this.hunger >= this.maxHunger) {
      // A protected (non-focus) species holds at its floor and does not starve out. FOCUS
      // species (the backbone bush/upland moa + the year's goal species) are NOT floored, so
      // they die of hunger — losing a focus species to famine or eagles ends the run.
      if (simulation.isSpeciesProtected && simulation.isSpeciesProtected(this.speciesKey)) {
        this.hunger = this.maxHunger * 0.9;
      } else {
        this.alive = false;
        this.causeOfDeath = 'starved';   // (a chapter level's cast_lost says how: see ChapterRunner._watchCast)
      }
    }
    
    const terrainMult = this.getTerrainSpeedMultiplier();
    // (A moa an eagle has been after a couple of seconds tires: chaseTireMult, mauri_eagle.js.)
    this.maxSpeed *= terrainMult * (typeof chaseTireMult === 'function' ? chaseTireMult(this) : 1);
    if (terrainMult < 0.7) this.vel.mult(0.95);
  }

  // Cache which eagles are threatening (hunting + in flee range)
  _cacheThreateningEagles(eagles) {
    const threats = this._threateningEagles;
    threats.length = 0;
    
    for (let i = 0; i < eagles.length; i++) {
      const e = eagles[i];
      if (!e.isHunting()) continue;
      // coverCalmsMoa (a chapter level's rule): a moa fully under cover knows it can't be seen
      // and holds still for any eagle that isn't already on it, instead of bolting into the open.
      if (this.inShelter && !(this.shelterSpotFrac > 0) && e.target !== this &&
          typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.coverCalmsMoa) continue;
      
      const dx = e.pos.x - this.pos.x, dy = e.pos.y - this.pos.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < this.fleeRadiusSq) {
        threats.push({ eagle: e, distSq: dSq });
      }
    }
  }

  determineState(placeables, seasonCache, moas) {
    // Flee check (uses cached threats)
    if (this._threateningEagles.length > 0) {
      this.targetMate = null;
      return MOA_STATE.FLEEING;
    }
    
    if (this.matingTimer > 0 || this.matingPartner) return MOA_STATE.MATING;
    
    // Respond to courtship (opposite sex only)
    if (this.canBeMate() && !this.targetMate && this.hunger < this.hungerThreshold) {
      for (let i = 0; i < moas.length; i++) {
        if (moas[i] !== this && moas[i].targetMate === this && 
            moas[i].alive && moas[i].isFemale !== this.isFemale) {
          this.targetMate = moas[i];
          return MOA_STATE.SEEKING_MATE;
        }
      }
    }
    
    if (this.targetMate?.alive && this.canBeMate() && this.hunger < this.hungerThreshold) 
      return MOA_STATE.SEEKING_MATE;
    
    if (this.isReadyToMate() && this.hunger < this.hungerThreshold &&
        (this._breedDensityFactor >= 1 || random() < this._breedDensityFactor)) {
      const mate = this.findPotentialMate(moas);
      if (mate) { this.targetMate = mate; return MOA_STATE.SEEKING_MATE; }
    }
    
    this.targetMate = null;
    
    // Actively eating at a placeable: stay on the food (ranks above MIGRATING so a
    // seasonal shift doesn't pull moa off feeders mid-meal).
    if (this.isFeeding) return MOA_STATE.FEEDING;

    // Hunger deadband: start foraging above the threshold but keep foraging until well
    // below it, so a moa doesn't rubber-band in and out on a single bite.
    const _wasForaging = this.currentState === MOA_STATE.FORAGING || this.currentState === MOA_STATE.FEEDING;
    const _forageExit = Math.max(this.hungerThreshold - 10, 5);
    const _hungry = this.hunger > (_wasForaging ? _forageExit : this.hungerThreshold);

    // Food outranks migration when urgent or available: a starving moa always eats first;
    // a merely-hungry one eats first unless local food is scarce (then migrating finds food).
    if (_hungry && (this.hunger > this.criticalHunger || this.localFoodScore >= 0.3)) {
      return MOA_STATE.FORAGING;
    }

    if (this.isMigrating || this.shouldMigrate(seasonCache)) return MOA_STATE.MIGRATING;
    if (_hungry) return MOA_STATE.FORAGING;
    
    for (let i = 0; i < placeables.length; i++) {
      if (placeables[i].alive && placeables[i].getAttractionStrength(this) > 0) return MOA_STATE.FORAGING;
    }
    
    return MOA_STATE.IDLE;
  }

  executeState(simulation, mauri, seasonCache, moas, placeables, dt) {
    this.panicLevel = 0;
    const starving = this.hunger > this.criticalHunger;
    const speedMod = starving ? 0.6 : 1;
    
    switch (this.currentState) {
      case MOA_STATE.FLEEING:
        this.isMigrating = false;
        this.targetPlant = null;
        this.targetMate = null;
        this.maxSpeed = this.fleeSpeed * speedMod;
        // Use cached threatening eagles
        for (let i = 0; i < this._threateningEagles.length; i++) {
          const { eagle, distSq } = this._threateningEagles[i];
          const flee = this.fleeFrom(eagle.pos.x, eagle.pos.y);
          flee.mult(2.5 * this.flightiness);
          this.applyForce(flee);
          this.panicLevel = Math.max(this.panicLevel, 1 - Math.sqrt(distSq) / this.fleeRadius);
        }
        break;
        
      case MOA_STATE.SEEKING_MATE:
        this.maxSpeed = this.baseSpeed * 1.2;
        this.seekMate(moas, dt);
        break;
        
      case MOA_STATE.MIGRATING:
        this.targetMate = null;
        this.maxSpeed = this.baseSpeed * speedMod;
        this.executeMigration(simulation, seasonCache, dt);
        if (this.hunger > this.hungerThreshold) this.forage(simulation, mauri);
        break;
        
      case MOA_STATE.FORAGING:
        this.maxSpeed = this.baseSpeed * speedMod;
        // A placed patch draws a hungry moa, but not to the point of starving beside wild food:
        // a critically hungry moa eats what is in reach first (a slow bird on a steep slope can
        // take longer to reach a patch than it has).
        if (this.hunger > this.criticalHunger) this.forage(simulation, mauri);
        else if (!this.seekAttractions(placeables)) this.forage(simulation, mauri);
        break;
        
      case MOA_STATE.FEEDING:
        this.maxSpeed = this.baseSpeed * 0.7;
        if (this.feedingAt) {
          const dx = this.feedingAt.pos.x - this.pos.x, dy = this.feedingAt.pos.y - this.pos.y;
          const r = this.feedingAt.radius;
          // Graze across the stand rather than sliding to its centre: only steer
          // back when near the outer edge (and gently, with arrival so it eases
          // in instead of oscillating across the middle). Inside that band the
          // moa just wanders/grazes, so a herd spreads over the patch and can
          // still drift on through a corridor of feeders.
          if (dx * dx + dy * dy > r * r * 0.64) {
            this.applyForce(this.seek(this.feedingAt.pos, 0.3, r * 0.8));
          } else {
            const w = this.wander(); w.mult(0.2); this.applyForce(w);
          }
        }
        break;
        
      default: // IDLE
        this.maxSpeed = this.baseSpeed;
        this.targetPlant = null;
        if (!this.seekAttractions(placeables)) {
          const w = this.wander(); w.mult(0.4); this.applyForce(w);
          this.applyForce(this.stayInHomeRange());
        }
    }
  }

  // ============================================
  // TERRAIN-BASED SPEED
  // ============================================

  getTerrainSpeedMultiplier() {
    const velMagSq = this.vel.magSq();
    if (velMagSq < 0.0001) return 1.0;
    
    const velMag = Math.sqrt(velMagSq);
    const lookAhead = 3;
    const dirX = this.vel.x / velMag;
    const dirY = this.vel.y / velMag;
    
    const currentElev = this.terrain.getElevationAt(this.pos.x, this.pos.y);
    const aheadElev = this.terrain.getElevationAt(this.pos.x + dirX * lookAhead, this.pos.y + dirY * lookAhead);
    const slope = (aheadElev - currentElev) / lookAhead;
    
    // Uphill: significant slowdown; Downhill: slight boost
    return slope > 0
      ? Math.max(0.35, 1 - slope * 6)
      : Math.min(1.2, 1 - slope * 2);
  }

  // ============================================
  // MATING
  // ============================================

  // Mating search radius, widened near food. A placed plant expands it 1.5x; a favoured
  // plant, 2x (takes precedence).
  effectiveMatingRadius() {
    let mult = 1;
    if (this._nearPlacedPlant) mult = 1.5;
    if (this._nearFavouredPlant) mult = 2;
    // mateCallRadius (a level's rule, for levels whose moa keep a breeding year): a moa ready to
    // breed calls, and is heard this far off, so a pair can find each other in the few weeks
    // they have. (IMAGINED in part: the long looped windpipes of some moa suggest a far call.)
    const call = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.mateCallRadius) || 0;
    const T = this._tended(), far = T ? (T.reach ?? 1) : 1;   // (fed by the player: mechanics.tendedPair)
    if (call && this.isReadyToMate()) return Math.max(this.matingSearchRadius * mult, call) * far;
    return this.matingSearchRadius * mult * far;
  }

  // Close kin, by the family links a hatchling is given (mother, father).
  _isKin(o) {
    return o === this.mother || o === this.father || o.mother === this || o.father === this ||
      (!!this.mother && this.mother === o.mother);
  }

  findPotentialMate(moas) {
    // Two buckets: any same-species mate beats a cross-species one, so a small founder
    // population pairs within itself instead of hybridising.
    let best = null, bestScore = Infinity;            // same species
    let bestCross = null, bestCrossScore = Infinity;  // other species
    const _mateR = this.effectiveMatingRadius();
    const maxDistSq = _mateR * _mateR;
    const px = this.pos.x, py = this.pos.y;
    // noKinPairing (a level's rule, for levels that keep family links): a moa does not court
    // its mother, father, chick, or a sibling by the same hen. Without it a hen left alone
    // with her grown son breeds with him (found on the journey's tile 4).
    const _noKin = typeof LEVEL_MECHANICS !== 'undefined' && !!LEVEL_MECHANICS.noKinPairing;

    for (let i = 0; i < moas.length; i++) {
      const o = moas[i];
      if (o === this || !o.canBeMate()) continue;
      if (o.isFemale === this.isFemale) continue; // Must be opposite sex
      if (_noKin && this._isKin(o)) continue;
      if (o.matingPartner && o.matingPartner !== this) continue;

      const dx = o.pos.x - px, dy = o.pos.y - py;
      const distSq = dx * dx + dy * dy;
      if (distSq > maxDistSq) continue;
      if (!this._sameLand(o)) continue;

      let score = distSq;
      if (o.targetMate === this) score *= 0.1;
      else if (o.currentState === MOA_STATE.SEEKING_MATE && !o.targetMate) score *= 0.5;
      else if (o.isReadyToMate()) score *= 0.7;
      else if (o.currentState === MOA_STATE.FORAGING) score *= 1.5;

      if (o.speciesKey === this.speciesKey) {
        if (score < bestScore) { bestScore = score; best = o; }
      } else {
        const cs = score * this.mateCrossPenalty; // cross-species is heavily discouraged
        if (cs < bestCrossScore) { bestCrossScore = cs; bestCross = o; }
      }
    }

    if (best) return best;              // prefer own kind whenever one is available
    if (this._noSpeciation) return null; // level forbids hybridising; pause instead
    return bestCross;                   // otherwise cross-species is a last resort
  }

  // Opt-in (mechanics.landRegionMates): whether `o` is on the same land as this moa, not over a
  // ridge of scree, ice or snow it could never cross (TerrainGenerator.landRegions). Always true
  // without the flag. (Kept apart, a species' populations on each stretch of land breed apart:
  // the start of the clades a later module teaches.)
  _sameLand(o) {
    const t = this.terrain;
    if (!(typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.landRegionMates) || !t || !t.regionNear) return true;
    const here = t.regionNear(this.pos, 'now', 1);
    return here < 0 || t.regionNear(o.pos, 'now', 1) === here;
  }

  seekMate(moas, dt) {
    if (!this.targetMate?.alive || !this.targetMate.canBeMate() || !this._sameLand(this.targetMate)) {
      this.targetMate = this.findPotentialMate(moas);
      if (!this.targetMate) { this.currentState = MOA_STATE.IDLE; return; }
    }
    
    const t = this.targetMate;
    const dx = t.pos.x - this.pos.x, dy = t.pos.y - this.pos.y;
    const distSq = dx * dx + dy * dy;
    
    if (distSq < this.matingRangeSq) {
      this.initiateMating(t);
      return;
    }
    
    const dist = Math.sqrt(distSq);
    const predictTime = constrain(dist / max(this.maxSpeed - t.vel.mag() * 0.5, 0.1), 0, 40);
    this._tempForce.set(t.pos.x + t.vel.x * predictTime, t.pos.y + t.vel.y * predictTime);
    this.applyForce(this.seek(this._tempForce, map(dist, 0, this.matingSearchRadius, 1.5, 0.8), 12));
    
    if (distSq < this.matingSearchRadius * this.matingSearchRadius * 0.25) this.heartTimer = 20;
  }

  initiateMating(partner) {
    this._setMatingState(this, partner);
    this._setMatingState(partner, this);
    this.vel.mult(0.2);
    partner.vel.mult(0.2);
    if (audioManager) audioManager.playMateCheep();
  }

  _setMatingState(moa, partner) {
    moa.matingPartner = partner;
    moa.matingTimer = this.matingDuration;
    moa.currentState = MOA_STATE.MATING;
    moa.heartTimer = this.matingDuration;
    moa.targetMate = null;
  }

  executeMating(simulation, mauri, dt) {
    this.matingTimer -= dt;
    this.maxSpeed = this.baseSpeed * 0.15;
    
    if (this.matingPartner?.alive) {
      const dx = this.matingPartner.pos.x - this.pos.x;
      const dy = this.matingPartner.pos.y - this.pos.y;
      const distSq = dx * dx + dy * dy;
      
      if (distSq > this.matingRangeSq * 2) {
        this.applyForce(this.seek(this.matingPartner.pos, 0.5));
      } else if (distSq > 25) {
        this._tempForce.set(dx, dy);
        this._tempForce.setMag(this.maxForce * 0.3);
        this.applyForce(this._tempForce);
      }
      const w = this.wander(); w.mult(0.1); this.applyForce(w);
    } else {
      this.matingTimer = 0;
    }
    
    if (this.matingTimer <= 0) this.completeMating(simulation, mauri);
  }

  completeMating(simulation, mauri) {
    const partner = this.matingPartner;
    
    // The female becomes pregnant
    const female = this.isFemale ? this : partner;
    if (female?.alive) {
      female.isPregnant = true;
      female.pregnancyTimer = female.pregnancyDuration;
      female._lastMate = (female === this) ? partner : this;   // (the egg's father: see layEgg)
    }
    // (The season they mated in, by the turn of the seasons: a pair that bred this spring stays
    // behind when the others go on with the view, QUADRANTS._bred.)
    this._matedTurn = simulation.seasonTurns || 0;
    if (partner) partner._matedTurn = this._matedTurn;

    // Reset both
    this._resetAfterMating(this);
    if (partner?.alive) this._resetAfterMating(partner);
  }

  _resetAfterMating(moa) {
    moa.canMate = false;
    let _cd = moa.mateCooldownTime;
    if (typeof LEVEL_MECHANICS !== 'undefined') {
      // Cold-season breeding slowdown ramps in with winterness instead of snapping
      // on at the winter boundary.
      let _wm = LEVEL_MECHANICS.winterBreedingCooldownMult ?? 1;
      // Free Play: a deepening glacial lengthens the winter breeding slowdown further.
      const _ci = (moa._seasonCache && moa._seasonCache.coldIndex) || 0;
      if (_ci > 0) _wm = 1 + (_wm - 1) * (1 + _ci);
      _cd *= 1 + (_wm - 1) * ((moa._seasonCache && moa._seasonCache.winterness) || 0);
      // Global "more measured" breeding: a flat lengthening of every cooldown.
      _cd *= (LEVEL_MECHANICS.breedingCooldownMult ?? 1);
    }
    _cd *= (moa.reproCooldownMult || 1);   // non-focal competitors breed a little faster
    const _T = moa._tended();               // (fed by the player: mechanics.tendedPair)
    if (_T && _T.cooldown != null) _cd *= _T.cooldown;
    moa.mateCooldown = _cd;
    moa.matingPartner = null;
    moa.matingTimer = 0;
    moa.currentState = MOA_STATE.IDLE;
    moa.hunger += 10;
  }

  executePregnancy(simulation, mauri, placeables, dt) {
    this.pregnancyTimer -= dt;

    for (let i = 0; i < placeables.length; i++) {
      const p = placeables[i];
      if (p.alive && p.type === 'nest' && p.isInRange(this.pos)) {
        this.pregnancyTimer -= dt * 0.5;
        break;
      }
    }

    // A ready-to-lay moa is drawn to its nearest nesting site, so the flock gathers there
    // and eggs cluster. Gentle, so feeding/fleeing still win.
    if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.nestingSites && simulation.getNearestNestingSite) {
      const ns = LEVEL_MECHANICS.nestingSites;
      const site = simulation.getNearestNestingSite(this.pos.x, this.pos.y, ns.drawRadius ?? 520, this.speciesKey, this);
      if (site && !site.isInRange(this.pos)) {
        this.applyForce(this.seekPoint(site.pos.x, site.pos.y, 0.7));
      } else if (site && ns.layBoost) {
        this.pregnancyTimer -= dt * ns.layBoost;   // settled on the nest: lays sooner
      }
    }

    if (this.pregnancyTimer <= 0) this.layEgg(simulation, mauri);
  }

  layEgg(simulation, mauri) {
    let _cap = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.maxPerSpecies) || Infinity;
    // Free Play eagle-loss boom: the dominant species may exceed the usual cap.
    if (simulation.boomSpecies === this.speciesKey && _cap !== Infinity) _cap = Math.ceil(_cap * 1.5);
    if (simulation.getMoaPopulation() >= this.config.maxMoaPopulation ||
        (this.speciesKey && simulation.getSpeciesCount(this.speciesKey) >= _cap)) {
      this.isPregnant = false;
      this.pregnancyTimer = 0;
      return;
    }
    
    // First-egg tutorial beat: only moa eggs count, so eagle eggs don't suppress the tip.
    const aliveMoaEggs = simulation.eggs.filter(
      e => e.alive && !e.hatched && e.offspringType !== 'eagle');

    // Lay at the nearest established nesting site if one is close, so eggs cluster. Else in place.
    let ex = this.pos.x, ey = this.pos.y, nestBonus = 1, founded = null, theirs = false;
    if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.nestingSites && simulation.getNearestNestingSite) {
      const snap = LEVEL_MECHANICS.nestingSites.laySnapRadius ?? 160;
      const site = simulation.getNearestNestingSite(this.pos.x, this.pos.y, snap, this.speciesKey, this);
      if (site) {
        ex = site.pos.x + random(-site.radius * 0.5, site.radius * 0.5);
        ey = site.pos.y + random(-site.radius * 0.4, site.radius * 0.4);
        nestBonus = LEVEL_MECHANICS.nestingSites.eggSpeedBonus ?? 1;   // a nest's clutch hatches sooner
        if (!site.reservedFor) founded = LEVEL_MECHANICS.nestingSites.founded || null;
        theirs = !!site.playerMade;
      }
    }
    const egg = simulation.addEgg(ex, ey);
    egg.atFounded = theirs;                  // (laid at a nest the player founded: a goal can ask for it)
    egg.speedBonus = Math.max(this.eggSpeedBonus, nestBonus);
    if (this.speciesKey) egg.parentSpecies = this.speciesKey;
    egg.mother = this;                       // (the chick's family: Simulation's hatch reads these)
    egg.father = this._lastMate || null;
    // On the calendar, her next clutch is a year or more away.
    const _cal = this._calendar();
    if (_cal) { const ev = _cal.every || [1, 1]; this._nextClutchYear = this._yearNow() + ev[0] + Math.floor(random(ev[1] - ev[0] + 1)); }
    // (A hen the player fed, of a kind down to its last few grown, in view: they are told it worked.)
    if (this._tended() && simulation.game && simulation.game.addNotification && !(typeof QUADRANTS !== 'undefined' && QUADRANTS._in) &&
        simulation.moas.filter(m => m.alive && m.speciesKey === this.speciesKey && m.canMateByAge()).length <= 4) {
      const name = (simulation.game._freeplaySpeciesName && simulation.game._freeplaySpeciesName(this.speciesKey)) || this.speciesKey;
      const n = name.toLowerCase();
      simulation.game.addNotification(`${/^[aeiou]/.test(n) ? 'An' : 'A'} ${n} you fed has laid an egg.`, 'success');
    }
    this._laidYear = this._yearNow();
    // mechanics.wellFed { fed, secondEgg, restYears } (a level's rule): a hen who has had `fed`
    // hunger's worth of her kind's favoured plant (lancewood, speargrass: its plants or a stand of
    // them) since her last clutch lays as well as at a nest the player founded, wherever she lays.
    const WF = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.wellFed;
    if (_cal && WF && this._favFed >= WF.fed) {
      founded = founded ? { secondEgg: Math.max(founded.secondEgg || 0, WF.secondEgg || 0), restYears: Math.min(founded.restYears ?? 9, WF.restYears ?? 9) } : WF;
      this._wellFedClutches = (this._wellFedClutches || 0) + 1;
    }
    this._favFed = 0;
    // nestingSites.founded { secondEgg, restYears } (a level's rule): what a nest the player
    // founded is worth to a hen who keeps the calendar. She may lay a second egg there, and she
    // rests no longer than restYears before her next clutch.
    if (_cal && founded) {
      if (founded.restYears != null) this._nextClutchYear = Math.min(this._nextClutchYear, this._yearNow() + founded.restYears);
      if (founded.secondEgg && random() < founded.secondEgg && simulation.getSpeciesCount(this.speciesKey) + 1 < _cap) {
        const two = simulation.addEgg(ex + random(-8, 8), ey + random(-5, 5));
        two.speedBonus = egg.speedBonus;
        two.atFounded = theirs;
        two.parentSpecies = egg.parentSpecies;
        two.mother = this; two.father = egg.father;
      }
    }

    if (simulation.game?.tutorial) {
      if (aliveMoaEggs.length === 0) simulation.game.tutorial.fireEvent(TUTORIAL_EVENTS.FIRST_EGG, { egg });
      simulation.game.tutorial.fireEvent(TUTORIAL_EVENTS.EGG_LAID, { egg, speciesKey: this.speciesKey });
    }
    
    // Laying earns mauri unless the level opts out (noEggLaidMauri).
    if (!(typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.noEggLaidMauri)) {
      mauri.earn(mauri.onEggLaid, this.pos.x, this.pos.y, 'egg');
    }

    this.isPregnant = false;
    this.pregnancyTimer = 0;
    this.hunger += 15;
    this.homeRange.set(this.pos.x, this.pos.y);
    this.securityTime = 0;
    this.securityTimeRequired = (this.speciesConfig.securityTimeBase || this.config.securityTimeToLay) +
      random(this.speciesConfig.securityTimeVariation || this.config.securityTimeVariation);
  }

  // ============================================
  // MOVEMENT
  // ============================================

  // Run from (tx, ty). By the edge of the land, running straight away would pin the bird
  // against the edge with the eagle closing: the part of its run that goes into the edge is
  // turned along it, the way that is still away from the eagle (toward the land's middle when
  // the eagle is square on, or when that way is a corner), so it slides out along the edge.
  fleeFrom(tx, ty) {
    const f = this._returnForce;
    let dx = this.pos.x - tx, dy = this.pos.y - ty;
    const dSq = dx * dx + dy * dy;

    if (dSq < this.fleeRadiusSq && dSq > 0.0001) {
      const d = Math.sqrt(dSq), urgency = 1 - d / this.fleeRadius;
      dx /= d; dy /= d;
      const px = this.pos.x, py = this.pos.y, W = this.terrain.mapWidth, H = this.terrain.mapHeight;
      // How hard each edge blocks the run, only if the run goes into it: 0 from 60 out, 1 by 25
      // (where Boid.edges pushes it back in hard, and a run still into the edge stalls).
      const block = (gap) => Math.max(0, Math.min(1, (60 - gap) / 35));
      const bx = (dx < 0) ? block(px) : (dx > 0) ? block(W - px) : 0;
      const by = (dy < 0) ? block(py) : (dy > 0) ? block(H - py) : 0;
      // Which way along an edge (+ or -): away from the eagle; with the eagle square on, the way
      // it is already going (so it doesn't dither), else toward the middle; and out of a corner,
      // toward the middle.
      const along = (v, p, size, blocked, moving) => {
        if (blocked) return p < size / 2 ? 1 : -1;
        if (Math.abs(v) > 0.2) return Math.sign(v);
        if (Math.abs(moving) > 0.02) return Math.sign(moving);
        return p < size / 2 ? 1 : -1;
      };
      const ox = dx * (1 - bx) + (by > 0 ? along(dx, px, W, bx > 0, this.vel.x) * Math.abs(dy) * by : 0);
      const oy = dy * (1 - by) + (bx > 0 ? along(dy, py, H, by > 0, this.vel.y) * Math.abs(dx) * bx : 0);
      f.set(ox, oy);
      if (f.magSq() < 1e-6) f.set(px < W / 2 ? 1 : -1, py < H / 2 ? 1 : -1);
      f.setMag(this.maxSpeed * (1 + urgency));
      f.sub(this.vel);
      f.limit(this.maxForce * 2);
    } else {
      f.set(0, 0);
    }
    return f;
  }

  stayInHomeRange() {
    const dx = this.homeRange.x - this.pos.x, dy = this.homeRange.y - this.pos.y;
    const dSq = dx * dx + dy * dy;
    const f = this._homeForce;
    
    if (dSq > this.homeRangeRadiusSq) {
      f.set(dx, dy);
      f.setMag(this.maxForce * 0.12);
      f.mult(1 + (Math.sqrt(dSq) - this.homeRangeRadius) * 0.02);
    } else {
      f.set(0, 0);
    }
    return f;
  }

  applySeparation(moas) {
    const f = this._tempForce;
    f.set(0, 0);
    let count = 0;
    
    const isMating = this.currentState === MOA_STATE.MATING || this.currentState === MOA_STATE.SEEKING_MATE;
    const sepDist = isMating ? this.separationDistSq * 0.15 : this.separationDistSq;
    // (Only where the level keeps families together: mechanics.juvenileFollow.)
    const _family = typeof LEVEL_MECHANICS !== 'undefined' && !!LEVEL_MECHANICS.juvenileFollow;
    
    for (let i = 0; i < moas.length; i++) {
      const o = moas[i];
      if (!o.alive || o === this || o === this.matingPartner || o === this.targetMate || o.targetMate === this) continue;
      if (_family && (o === this.mother || o.mother === this)) continue;   // (a hen and her young stand close)
      
      const dx = this.pos.x - o.pos.x, dy = this.pos.y - o.pos.y;
      const dSq = dx * dx + dy * dy;
      
      if (dSq < sepDist && dSq > 0.0001) {
        f.x += dx / dSq;
        f.y += dy / dSq;
        count++;
      }
    }
    
    if (count > 0) {
      f.mult(1 / count);
      f.setMag(this.maxSpeed);
      f.sub(this.vel);
      f.limit(this.maxForce);
      
      let mult = isMating ? 0.2 : 
        (this.currentState === MOA_STATE.FLEEING ? 0.5 * this.flockTendency : 0.8 * (2 - this.flockTendency));
      // A hungry bird crowds in: the hungrier it is, the nearer it will stand to a neighbour to
      // reach food. At full strength this push is stronger than the pull toward a plant, so a
      // chick would hover at arm's length from a parent feeding on a patch, held off the food
      // by the parent's elbow, and starve there.
      if (!isMating && this.currentState !== MOA_STATE.FLEEING && this.hunger > this.hungerThreshold) {
        const span = Math.max(1, this.criticalHunger - this.hungerThreshold);
        mult *= Math.max(0.3, 1 - 0.7 * (this.hunger - this.hungerThreshold) / span);
      }
      f.mult(mult);
      this.applyForce(f);
    }
  }

  // ============================================
  // FORAGING
  // ============================================

  applyPlaceableEffects(placeables, dt) {
    this.inShelter = false;
    this.shelterSpotFrac = 0;   // 0 = cover hides fully; >0 = an eagle spots it within this × its hunt radius
    this.securityBonus = 1;
    this.eggSpeedBonus = 1;
    this.isFeeding = false;
    this.feedingAt = null;
    let hungerMod = 1, feedTotal = 0;
    // mechanics.groveCover { spot } (a level's rule): a grown stand (lancewood after its first
    // year) is cover as well: a Pouākai sees a moa in it only within `spot` of its hunting reach.
    const grove = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.groveCover;
    // mechanics.forestCover { spot, biomes } (a level's rule): under the forest's canopy a moa is
    // hidden the same way, so a stand of forest is a safe way through.
    const canopy = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.forestCover;
    if (canopy && this.terrain && this.terrain.getBiomeAt) {
      const b = this.terrain.getBiomeAt(this.pos.x, this.pos.y);
      // (Pouākai see further in as the land hardens: QUADRANTS.spotPlus.)
      const plus = typeof QUADRANTS !== 'undefined' ? QUADRANTS.spotPlus() : 0;
      if (b && (canopy.biomes || ['forestRefuge']).includes(b.key)) { this.inShelter = true; this.shelterSpotFrac = Math.min(0.95, (canopy.spot ?? 0.5) + plus); }
    }
    
    if (this._nicheSpot < 1) {   // (among its own kind's plants: NICHES.spot. The better cover wins.)
      this.shelterSpotFrac = this.inShelter ? Math.min(this.shelterSpotFrac, this._nicheSpot) : this._nicheSpot;
      this.inShelter = true;
    }
    
    for (let i = 0; i < placeables.length; i++) {
      const p = placeables[i];
      if (!p.alive || !p.isInRange(this.pos)) continue;
      
      const d = p.def;
      if (grove && p.matured) {
        const spot = grove.spot ?? 0.5;
        this.shelterSpotFrac = this.inShelter ? Math.min(this.shelterSpotFrac, spot) : spot;
        this.inShelter = true;
      }
      if (d.blocksEagleVision) {
        // The best cover wins: a full-hiding shelter (no eagleSpotFrac) beats a partial one.
        const spot = d.eagleSpotFrac || 0;
        this.shelterSpotFrac = this.inShelter ? Math.min(this.shelterSpotFrac, spot) : spot;
        this.inShelter = true;
      }
      if (d.securityBonus) this.securityBonus = Math.max(this.securityBonus, d.securityBonus * p.seasonalMultiplier);
      if (d.eggSpeedBonus) this.eggSpeedBonus = Math.max(this.eggSpeedBonus, d.eggSpeedBonus * p.seasonalMultiplier);
      if (d.hungerSlowdown) hungerMod = Math.min(hungerMod, d.hungerSlowdown);
      if (d.feedingRate) {
        let fed = p.feedMoa(this, dt);
        if (fed > 0) {          // a species-exclusive feeder returns 0 to the wrong moa
          const berries = p.type === 'patotara' && !p.unsprouted && this._berryMeal(null);   // (as _berryMeal)
          if (berries) fed *= berries;
          feedTotal += fed;
          if (d.favouredSpecies === this.speciesKey || berries) this._favFed += Math.min(fed, this.hunger);
          this._noteTended(p);
          // A moa bound for a place (_boundFor: a story's walk, see _keepWalking) that is not
          // hungry takes a mouthful in passing but does not stop. Otherwise a moa standing in a
          // feeder's reach counts as feeding whatever its hunger, so a family at a waterhole
          // never leaves it (which held the journey's first family at the tarn all spring).
          if (this._boundFor && this.hunger < this.hungerThreshold - 10) continue;
          this.isFeeding = true;
          this.feedingAt = p;
        }
      }
    }
    
    this.hungerRate = this.baseHungerRate * hungerMod;
    if (feedTotal > 0) this.hunger = Math.max(0, this.hunger - feedTotal);
  }

  seekAttractions(placeables) {
    // A pull it can't follow (a patch across a rock band, or uphill further than a hungry bird
    // can manage) is given up after a few seconds without getting nearer, and left alone for a
    // while, so the moa eats what's in reach instead of starving on the way (see _attrStall).
    if (frameCount < (this._attrBlockUntil || 0)) return false;
    let best = null, bestScore = 10;
    
    for (let i = 0; i < placeables.length; i++) {
      const p = placeables[i];
      if (!p.alive) continue;
      
      const strength = p.getAttractionStrength(this);
      if (strength <= 0) continue;
      
      const dx = p.pos.x - this.pos.x, dy = p.pos.y - this.pos.y;
      let score = strength * 50 - Math.sqrt(dx * dx + dy * dy) * 0.3;
      if (this.hunger > 30 && p.def.feedingRate) score += this.hunger * 0.3 * p.seasonalMultiplier;
      score *= p.seasonalMultiplier;
      
      if (score > bestScore) { bestScore = score; best = p; }
    }
    
    if (best) {
      const r = best.radius || 15;
      const dx = best.pos.x - this.pos.x, dy = best.pos.y - this.pos.y;
      const distSq = dx * dx + dy * dy;
      if (distSq > r * r) {
        // Is it getting nearer? (Four seconds without progress: give the pull up for ten.)
        const dist = Math.sqrt(distSq);
        if (this._attrTarget !== best) { this._attrTarget = best; this._attrBestDist = dist; this._attrStall = 0; }
        else if (dist < this._attrBestDist - 2) { this._attrBestDist = dist; this._attrStall = 0; }
        else if (++this._attrStall > 240) {
          this._attrBlockUntil = frameCount + 600;
          this._attrTarget = null;
          return false;
        }
        // GUIDE phase: steer toward the patch at cruising speed with no arrival braking,
        // so the moa reaches it carrying momentum instead of rubber-banding onto the centre.
        this.applyForce(this.seek(best.pos, 0.8));
      } else {
        this._attrTarget = null;
        // ACROSS phase: once inside the patch, stop pulling the moa to the centre. Preserve
        // its heading so it grazes across and out the far side, so a line of plants acts as a corridor.
        const vMagSq = this.vel.x * this.vel.x + this.vel.y * this.vel.y;
        if (vMagSq > 0.0001) {
          const s = (this.maxForce * 0.6) / Math.sqrt(vMagSq);
          this._tempForce.set(this.vel.x * s, this.vel.y * s);
          this.applyForce(this._tempForce);
        } else {
          // Stalled inside a patch; nudge it back into motion.
          this.applyForce(this.seek(best.pos, 0.5));
        }
      }
      return true;
    }
    return false;
  }

  forage(simulation, mauri) {
    if (!this.targetPlant?.alive || this.targetPlant.growth < 0.5) {
      // Re-scan for a plant, but back off ~20 frames after an empty scan so a hungry moa
      // with no food in range doesn't repeat the costly grid search every frame.
      if (frameCount >= this._nextForageSearch) {
        this.targetPlant = this.findPlant(simulation);
        this._nextForageSearch = this.targetPlant ? 0 : frameCount + 20;
      }
    }

    if (this.targetPlant) {
      const dx = this.targetPlant.pos.x - this.pos.x, dy = this.targetPlant.pos.y - this.pos.y;
      const dSq = dx * dx + dy * dy;
      
      if (dSq < this.eatRadiusSq) {
        let gain = this.targetPlant.consume();

        // Forest competition (opt-in): a crowded forest yields less per moa, so a glacially-
        // scarce forest is contested.
        if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.forestCompetition
            && FOREST_BIOMES.has(this.targetPlant.biomeKey)) {
          const radius = LEVEL_MECHANICS.forestCompetitionRadius ?? 45;
          // Count competitors without the shared getNearbyMoas() buffer (re-querying it would
          // overwrite behave()'s neighbour list). countNearbyMoas() counts in place.
          const competitors = simulation.countNearbyMoas(
            this.pos.x, this.pos.y, radius, m => m.alive && m !== this);
          const tolerance = LEVEL_MECHANICS.forestCompetitionTolerance ?? 2;
          if (competitors > tolerance) {
            const over = competitors - tolerance;
            let per = LEVEL_MECHANICS.forestCompetitionPenalty ?? 0.18;
            // Cold-season competition ramps in with winterness (smooth, not a cliff).
            per *= 1 + ((LEVEL_MECHANICS.winterCompetitionMult ?? 1.6) - 1) * this._seasonCache.winterness;
            gain *= Math.max(0.25, 1 - over * per);
            // The sign of it (opt-in): a mark over the moa for a few seconds, and an event a
            // lesson can answer. Drawn by Game._renderWorldSigns.
            if (LEVEL_MECHANICS.crowdingSign) simulation.noteShortMeal(this, 'crowded', competitors);
          }
        }

        // A flock feeding overhead leaves less on the forest floor (opt-in:
        // mechanics.flockStripsFloor { species, radius, tolerance, per, min }). Counted where
        // the moa feeds, so it is the flock's presence that costs, and moving either answers it.
        if (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.flockStripsFloor
            && FOREST_BIOMES.has(this.targetPlant.biomeKey)) {
          const FS = LEVEL_MECHANICS.flockStripsFloor;
          const birds = simulation.countFlockNear(this.pos.x, this.pos.y, FS.radius ?? 90, FS.species || ['kaka']);
          const tol = FS.tolerance ?? 1;
          if (birds > tol) {
            gain *= Math.max(FS.min ?? 0.3, 1 - (birds - tol) * (FS.per ?? 0.15));
            simulation.noteShortMeal(this, 'stripped', birds);
          }
        }

        // Diet breadth. A favoured planted resource yields little to species it isn't favoured
        // by (a targeted founder subsidy); non-focal competitors instead win more from wild flora.
        // (Pātōtara berries the player grew, where mechanics.berryPatch.feedsMoa: a rich meal for any
        // moa, and one that counts as her own kind's favoured food toward mechanics.wellFed.)
        const berries = this._berryMeal(this.targetPlant);
        if (berries) {
          gain *= berries;
          this._favFed += gain;
        } else if (this.targetPlant.favouredSpecies) {
          if (this.targetPlant.favouredSpecies !== this.speciesKey) {
            gain *= (typeof LEVEL_MECHANICS !== 'undefined' ? (LEVEL_MECHANICS.unfavouredBrowsePenalty ?? 0.25) : 0.25);
          } else this._favFed += gain;   // browsing its own favoured plant; full gain.
        } else if (!this.isFocal && typeof LEVEL_MECHANICS !== 'undefined') {
          gain *= (LEVEL_MECHANICS.nonFocalGeneralistBonus ?? 1); // wild plant + generalist
        } else if (this.isFocal && typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.focalWildFoodMult != null &&
                   !this.targetPlant.isSpawned && !(Plant.sproutsByHand(this.targetPlant.type) && this.targetPlant.sprouted)) {
          // focalWildFoodMult (a level's rule, after the Stories' free play): wild browse only
          // partly feeds the focal families. What the player grows for them (a patch's plants),
          // and pātōtara or wharariki the player has sprouted, feed in full, so tended food is
          // what carries a family through a winter.
          gain *= LEVEL_MECHANICS.focalWildFoodMult;
        }

        // Out of view on a living land, a meal goes further (livingQuadrants.awayFood).
        if (typeof QUADRANTS !== 'undefined' && QUADRANTS._in) gain *= QUADRANTS.awayFood();
        this.hunger = Math.max(0, this.hunger - gain);
        this._noteTended(this.targetPlant);
        mauri.earnFromEating(mauri.onMoaEat, this.pos.x, this.pos.y);
        this.targetPlant = null;
        this._tgtPlant = null;
        this.vel.mult(0.3);
      } else {
        // Is it getting nearer? A plant it can't reach (across a rock band, or held off by the
        // crowd round a nest) is given up after four seconds without progress and left alone
        // for twenty, so the bird eats something else instead of starving on the way to it.
        if (this._tgtPlant !== this.targetPlant) { this._tgtPlant = this.targetPlant; this._tgtBest = dSq; this._tgtStall = 0; }
        else if (dSq < this._tgtBest - 16) { this._tgtBest = dSq; this._tgtStall = 0; }
        else if (++this._tgtStall > 240) {
          const bad = this._unreachable || (this._unreachable = new Map());
          bad.set(this.targetPlant, frameCount + 1200);
          if (bad.size > 24) { for (const [k, until] of bad) if (until <= frameCount) bad.delete(k); }
          this.targetPlant = null;
          this._tgtPlant = null;
          this._nextForageSearch = 0;
          return;
        }
        this.applyForce(this.seek(this.targetPlant.pos, map(this.hunger, this.hungerThreshold, this.maxHunger, 0.5, 0.9), 10));
      }
    } else {
      const w = this.wander(); w.mult(0.6); this.applyForce(w);
    }
  }

  findPlant(simulation) {
    // Starving moa cast a wider net rather than dying next to just-out-of-range food
    const _range = (this.hunger > this.criticalHunger ? 150 : 100) * this.foragingBonus;
    const plants = simulation.getNearbyPlants(this.pos.x, this.pos.y, _range);
    let best = null, bestScore = Infinity;
    
    for (let i = 0; i < plants.length; i++) {
      const p = plants[i];
      if (!p.alive || p.growth < 0.5) continue;
      // Nothing to eat on it: an unsprouted pātōtara (a bare bush waiting for the player's hand;
      // consume() gives nothing), or a plant eaten down to nothing. Without this a wild moa
      // stands at a bare bush beside its nest and starves. (Wharariki waiting to flower is in
      // leaf, and feeds: Plant.isBare.)
      if (p.isBare() || !(p.nutrition > 0)) continue;
      if (this._unreachable && this._unreachable.get(p) > frameCount) continue;   // (given up on, for now: see forage)
      // Free Play: a winter-inedible plant still stands (frosted) but has no food value;
      // skip it as forage, so the flock must seek the evergreen refuge.
      if (p.winterInedible) continue;
      if (p.matured) continue;   // grown out of reach (mature lancewood)
      if (p.seasonalModifier < 0.3 && this.hunger < 70) continue;
      
      const dx = p.pos.x - this.pos.x, dy = p.pos.y - this.pos.y;
      let score;
      if (this.hunger > this.criticalHunger) {
        // Starving: the nearest plant that is a real meal, not the richest one in range. Weighing
        // distance against nutrition sends a starving bird past the tussock at its feet toward a
        // beech a hundred units off, up a slope, and it dies on the way. A plant with less than
        // fifteen food left on it counts as proportionally further away.
        score = Math.sqrt(dx * dx + dy * dy) / this.foragingBonus / Math.min(1, p.nutrition / 15);
      } else {
        score = Math.sqrt(dx * dx + dy * dy) / this.foragingBonus / p.seasonalModifier / (p.nutrition * 0.033);
      }
      
      const hx = this.homeRange.x - p.pos.x, hy = this.homeRange.y - p.pos.y;
      if (hx * hx + hy * hy < this.homeRangeRadiusSq) score *= 0.7;
      if (p.isSpawned) score *= 0.45;   // pull moa toward player-placed plants a little more
      if (p._lured) score *= PLANT_LURE.pull;   // the player just tapped it (Simulation.lurePlant)
      if (p.favouredSpecies) {
        if (p.favouredSpecies === this.speciesKey) score *= 0.6;  // prefer own resource
        else score *= 4.0;                                        // largely ignore others'
      } else if (this._berryMeal(p)) score *= 0.6;                 // grown berries, as good as her own
      
      if (score < bestScore) { bestScore = score; best = p; }
    }
    return best;
  }

  // Pātōtara berries the player grew (a patch's plant, sprouted), where mechanics.berryPatch.feedsMoa
  // is set: how much more the meal is worth, for a moa of any kind. Else 0. (p null: whether the rule is on.)
  _berryMeal(p) {
    const BP = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.berryPatch;
    if (!BP || !BP.feedsMoa) return 0;
    if (p && !(p.isSpawned && p.type === 'patotara' && !p.unsprouted)) return 0;
    return BP.feedsMoa;
  }

  // mechanics.tendedPair { seasons, reach, rest, settle, cooldown } (a level's rule): a moa that
  // has eaten from a pātōtara or wharariki the player grew (a patch of it, or a plant sprouted by
  // hand) within `seasons` turns of the season is tended. It looks for a mate `reach` times as far;
  // a tended hen lays this year though she laid last year (rest), one without a nest settles one at
  // once (settle: QUADRANTS.settleTended), one with no cock but her kin calls one from next door
  // (call: QUADRANTS.wantMate), and the wait after mating is `cooldown` of its length. So the last
  // pair of a kind can breed, if the player feeds them. (ENDLESS_BENCH.md, section 11.)
  _tended() {
    const T = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.tendedPair;
    if (!T || this._tendedTurn == null) return null;
    const now = (this._sim && this._sim.seasonTurns) || 0;
    return now - this._tendedTurn <= (T.seasons ?? 1) ? T : null;
  }
  // `food`: what it has just eaten from, a plant or a patch (a placeable).
  _noteTended(food) {
    const T = typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.tendedPair;
    if (!T || !food || typeof HAND_SPROUT === 'undefined' || !HAND_SPROUT[food.type] || food.unsprouted) return;
    if (food instanceof Plant && !food.isSpawned && !food.sprouted) return;   // (a wild one no hand has touched)
    this._tendedTurn = (this._sim && this._sim.seasonTurns) || 0;
    if (!this.isFemale || typeof QUADRANTS === 'undefined') return;
    if (T.settle && !(this._homeNest && this._homeNest.alive)) QUADRANTS.settleTended(this);
    if (T.call) QUADRANTS.wantMate(this);
  }

  // ============================================
  // MIGRATION
  // ============================================

  shouldMigrate(sc, simulation) {
    const elev = this.terrain.getElevationAt(this.pos.x, this.pos.y);
    const p = this.preferredElevation;
    const err = elev < p.min ? p.min - elev : (elev > p.max ? elev - p.max : 0);

    // A moa in a disturbed nesting area (kea robbing nests nearby) wants to leave, so the
    // flock vacates the raided forest. moaDisturbanceAvoidance scales it (0 = inert).
    if (simulation && typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS.moaNestDisturbance &&
        simulation.disturbanceAt) {
      const dist = simulation.disturbanceAt(this.pos.x, this.pos.y) *
        (LEVEL_MECHANICS.moaDisturbanceAvoidance ?? 1);
      if (dist > 0.5) return true;
    }

    return err > 0.08 || (this.localFoodScore < 0.3 && this.hunger > 30) || (err > 0.03 && sc.migrationStrength > 0.7);
  }

  executeMigration(simulation, sc, dt) {
    if (this.migrationCooldown > 0) {
      this.migrationCooldown -= dt;
      if (this.migrationTarget) this.moveToMigrationTarget(sc);
      return;
    }

    if (!this.isMigrating && this.shouldMigrate(sc, simulation)) {
      this.migrationTarget = this.findMigrationTarget(simulation);
      this.isMigrating = !!this.migrationTarget;
    }

    if (this.isMigrating && this.migrationTarget) this.moveToMigrationTarget(sc);
  }

  findMigrationTarget(simulation) {
    const target = (this.preferredElevation.min + this.preferredElevation.max) * 0.5;
    const current = this.terrain.getElevationAt(this.pos.x, this.pos.y);
    let bestX = 0, bestY = 0, bestScore = -Infinity, found = false;
    const mapW = this.terrain.mapWidth - 20, mapH = this.terrain.mapHeight - 20;

    // Forest-seeking species (e.g. little bush moa) bias candidate scoring
    // toward dense tree cover (beech/rimu/fern).
    const forestAffinity =
      (simulation && typeof FOREST_TREES !== 'undefined' &&
       this.speciesConfig.forestAffinity) || 0;

    // Steer migration away from disturbed nesting areas (raided forest).
    const dAvoid = (simulation && typeof LEVEL_MECHANICS !== 'undefined' &&
      LEVEL_MECHANICS.moaNestDisturbance && simulation.disturbanceAt)
      ? (LEVEL_MECHANICS.moaDisturbanceAvoidance ?? 1) : 0;

    for (let i = 0; i < 20; i++) {
      const angle = random(TWO_PI), dist = random(50, 150);
      const x = constrain(this.pos.x + cos(angle) * dist, 20, mapW);
      const y = constrain(this.pos.y + sin(angle) * dist, 20, mapH);

      if (!this.terrain.isWalkable(x, y)) continue;

      const elev = this.terrain.getElevationAt(x, y);
      let score = 1 - abs(elev - target) * 5;
      if (elev >= this.preferredElevation.min && elev <= this.preferredElevation.max) score += 0.5;
      if ((current < target && elev > current) || (current > target && elev < current)) score += 0.3;
      if (dAvoid > 0) score -= dAvoid * simulation.disturbanceAt(x, y);

      if (forestAffinity > 0) {
        const plants = simulation.getNearbyPlants(x, y, 60);
        let trees = 0;
        for (let j = 0; j < plants.length && trees < 8; j++) {
          const p = plants[j];
          if (p.alive && FOREST_TREES.has(p.type)) trees++;
        }
        score += (trees / 8) * forestAffinity;  // up to +forestAffinity at full cover
      }

      if (score > bestScore) { bestScore = score; bestX = x; bestY = y; found = true; }
    }
    
    if (found) {
      if (!this._migrationTargetVec) this._migrationTargetVec = createVector(bestX, bestY);
      else this._migrationTargetVec.set(bestX, bestY);
      return this._migrationTargetVec;
    }
    return null;
  }

  moveToMigrationTarget(sc) {
    const dx = this.migrationTarget.x - this.pos.x, dy = this.migrationTarget.y - this.pos.y;
    
    if (dx * dx + dy * dy < 400) {
      this.homeRange.set(this.migrationTarget.x, this.migrationTarget.y);
      this.homeRangeRadiusSq = this.homeRangeRadius * this.homeRangeRadius;
      this.isMigrating = false;
      this.migrationTarget = null;
      this.migrationCooldown = 300;
      return;
    }
    
    let urgency = 0.5 + sc.migrationStrength * 0.5;
    if (this.hunger > 50 && this.localFoodScore < 0.3) urgency *= 1.5;
    
    // (A storm near the way bends where it steers: see stormBentTarget.)
    const aim = this._sim ? this.stormBentTarget(this.migrationTarget, this._sim) : this.migrationTarget;
    const seek = this.seek(aim, urgency, aim === this.migrationTarget ? 25 : 0);
    seek.mult(sc.migrationStrength);
    this.applyForce(seek);
  }

  // ============================================
  // SECURITY
  // ============================================

  updateSecurity(eagles, dt) {
    const safeDist = this.fleeRadiusSq * 0.64;
    let nearest = Infinity;
    
    for (let i = 0; i < eagles.length; i++) {
      const dx = eagles[i].pos.x - this.pos.x, dy = eagles[i].pos.y - this.pos.y;
      nearest = Math.min(nearest, dx * dx + dy * dy);
    }
    
    if (nearest > safeDist) this.securityTime += this.securityBonus * dt;
    else this.securityTime = Math.max(0, this.securityTime - dt * 2);
  }

  resistEagleAttack() {
    return this.eagleResistance > 0 && random() < this.eagleResistance;
  }

  // ---- Storms draw a moa (mechanics.stormAttract; on by default for upland moa on a journey
  // level: see stormAttractCfg) ----------------------------------------------------------------
  // A moa feels a storm near it as somewhere safe and leans toward it, but where it is GOING is
  // still its own: its walk (migration, a story's _boundFor) and, when hungry, food.
  //   - On a walk, the storm bends the way it steers (stormBentTarget): it aims at a point a
  //     little ahead along a heading between the destination and the storm, so its route bows
  //     toward the storm and passes through it, and it still arrives where it was going.
  //   - With nowhere to be, it ambles toward a storm near it and rests under it
  //     (applyStormPull).
  //   - Only the storm that draws it most counts; there is no pull inside a storm's inner part;
  //     a storm behind it (from where it is going) doesn't draw it (Moa.stormPullAt).
  //   - Hungry, the pull is weaker (cfg.hungryMult) and going to food is not bent at all;
  //     starving, feeding, mating or bolting, there is none.
  // The storm preview predicts the bent route with the same rule (Game._predictWalk).
  applyStormPull(simulation) {
    const cfg = stormAttractCfg();
    if (!cfg || !cfg.species.includes(this.speciesKey)) return;
    const st = this.currentState;
    if (st !== MOA_STATE.IDLE && st !== MOA_STATE.FORAGING) return;
    if (this.isFeeding || this.walkDestination() || this.hunger > this.hungerThreshold) return;
    const pull = Moa.stormPullAt(this.pos.x, this.pos.y, null, simulation.placeables, cfg);
    if (!pull) return;
    this.applyForce(this.seekPoint(pull.x, pull.y, 0.35 * pull.w + 0.1, 20));
  }

  // Where a walking moa steers, bent toward the storm that draws it (see above): the
  // destination itself when no storm does, it is close, or the walk is not this species'.
  stormBentTarget(dest, simulation) {
    const cfg = stormAttractCfg();
    if (!cfg || !cfg.species.includes(this.speciesKey) || this.hunger > this.criticalHunger) return dest;
    const dx = dest.x - this.pos.x, dy = dest.y - this.pos.y, d = Math.hypot(dx, dy);
    if (d < cfg.lookahead * 1.2) return dest;
    const pull = Moa.stormPullAt(this.pos.x, this.pos.y, dest, simulation.placeables, cfg);
    if (!pull) return dest;
    const h = Moa.bentHeading(this.pos.x, this.pos.y, dest, pull, cfg, this.hunger > this.hungerThreshold ? cfg.hungryMult : 1);
    const v = this._stormBentVec || (this._stormBentVec = createVector(0, 0));
    v.set(this.pos.x + h.x * cfg.lookahead, this.pos.y + h.y * cfg.lookahead);
    return v;
  }

  // The unit heading between a destination and a storm's pull ({ x, y, w }), for a bird at
  // (x, y). mult scales the pull (hunger).
  static bentHeading(x, y, dest, pull, cfg, mult = 1) {
    const dx = dest.x - x, dy = dest.y - y, d = Math.hypot(dx, dy) || 1;
    const px = pull.x - x, py = pull.y - y, pd = Math.hypot(px, py) || 1, k = cfg.strength * pull.w * mult;
    const hx = dx / d + px / pd * k, hy = dy / d + py / pd * k, n = Math.hypot(hx, hy) || 1;
    return { x: hx / n, y: hy / n };
  }

  // Where this moa is heading: a story's walk, its migration, else (hungry) the plant it is
  // going to. null when it has nowhere particular to be.
  walkDestination() {
    if (this._boundFor) return this._boundFor;
    if (this.isMigrating && this.migrationTarget) return this.migrationTarget;
    if (this.hunger > this.hungerThreshold && this.targetPlant && this.targetPlant.alive) return this.targetPlant.pos;
    return null;
  }

  // The storm that draws a bird at (x, y) heading for dest (or nowhere): { x, y, w } (its
  // centre and the pull's weight, 0..1), or null.
  static stormPullAt(x, y, dest, placeables, cfg, skip = null) {
    let best = null;
    const ddx = dest ? dest.x - x : 0, ddy = dest ? dest.y - y : 0, dLen = Math.hypot(ddx, ddy);
    for (const p of placeables) {
      if (!p.alive || p.type !== 'Storm' || p === skip) continue;
      const px = p._previewPos ? p._previewPos.x : p.pos.x, py = p._previewPos ? p._previewPos.y : p.pos.y;
      const sx = px - x, sy = py - y, d = Math.hypot(sx, sy);
      const inner = p.radius * cfg.inner, reach = p.radius + cfg.reach;
      if (d <= inner || d >= reach) continue;
      let w = 1 - (d - inner) / (reach - inner);
      if (dest && dLen > 1) {
        // Ahead of it: full pull; to the side: less; behind: none. And a storm past the end of
        // the walk is no reason to overshoot it.
        const cos = (sx * ddx + sy * ddy) / (d * dLen);
        if (cos < cfg.minCos) continue;
        w *= 0.35 + 0.65 * Math.max(0, cos);
        if (d > dLen + p.radius) continue;
      }
      if (!best || w > best.w) best = { x: px, y: py, w };
    }
    return best;
  }

  // A story's walk (CHAPTERS_KIT.headFor sets _boundFor = { x, y, r }): the moa is on its way
  // to a place, by its own migration walk. A fright drops a migration (see FLEEING), so while
  // it is bound for the place the walk is taken up again; within `r` of it the moa has arrived
  // and is its own bird once more. Nothing else sets _boundFor, so no other level is touched.
  _keepWalking() {
    const b = this._boundFor, dx = b.x - this.pos.x, dy = b.y - this.pos.y, dSq = dx * dx + dy * dy;
    if (dSq < b.r * b.r) { this._boundFor = null; return; }
    // (Anything a bird walks at is checked for progress, and dropped when there is none: twelve
    // seconds of walking and no nearer, and it gives the walk up. Time spent feeding or hiding
    // on the way is not counted. The place is still its home, and draws it.)
    // (b.gain, a living land's walks under yearCrossing.walkGain: progress is that many units
    // nearer, not 400 off the distance squared. 480 units off, 400 was half a unit, so a moa
    // shuffling in a pocket of the hills, its way round behind it, never gave its walk up. One given
    // up makes its home where it stands, or the pull of the old home holds it there. Hard years,
    // seed 62: an upland pair, made up as the year opened, walked for a glade beyond a ridge and
    // starved against it all year.)
    const nearer = b.best == null || (b.gain ? Math.sqrt(dSq) < Math.sqrt(b.best) - b.gain : dSq < b.best - 400);
    if (nearer) { b.best = dSq; b.stuck = 0; }
    else if (this.currentState === MOA_STATE.MIGRATING && ++b.stuck > 720) {
      // (b.tries: a walk begun again from where a chase or a meal has taken the bird, this many
      // times, since the way back to where it left off reads as no progress: mauri_crossing.js.)
      if (b.tries > 0) { b.tries--; b.best = dSq; b.stuck = 0; return; }
      this._boundFor = null; this.isMigrating = false; this.migrationTarget = null;
      if (b.gain) this.homeRange.set(this.pos.x, this.pos.y);
      return;
    }
    if (!this.isMigrating || !this.migrationTarget) {
      if (!this._boundVec) this._boundVec = createVector(b.x, b.y); else this._boundVec.set(b.x, b.y);
      this.migrationTarget = this._boundVec;
      this.isMigrating = true;
      this.migrationCooldown = 0;
    }
  }

  // Dispersal (mechanics.dispersal; Game._seasonalArrivals picks the bird): a grown young bird
  // walks to the edge of the land and is gone, to found a family elsewhere. It can still be
  // caught on the way. After forty seconds without reaching the edge it is taken as gone.
  beginLeaving(x, y, { speed = 1.15 } = {}) {
    this._stayAt = null;
    // (Leaving comes before mating: a mate it was with, or courting it, is let go.)
    const mp = this.matingPartner;
    if (mp && mp.matingPartner === this) { mp.matingPartner = null; mp.matingTimer = 0; mp.currentState = MOA_STATE.IDLE; }
    this.matingTimer = 0;
    this._leaving = { x, y, t: 0, speed };
    this.targetPlant = null; this.targetMate = null; this.matingPartner = null; this.isMigrating = false;
  }
  _leaveStep(dt) {
    const L = this._leaving;
    L.t += dt;
    this.currentState = MOA_STATE.MIGRATING;
    this.maxSpeed = this.baseSpeed * (L.speed || 1.15);
    this._leaveTarget = this._leaveTarget || createVector(L.x, L.y);
    this.applyForce(this.seek(this._leaveTarget, 0.9, 10));
    const avoid = this.avoidUnwalkable();
    avoid.mult(1.2);
    this.applyForce(avoid);
    const dx = L.x - this.pos.x, dy = L.y - this.pos.y;
    if (dx * dx + dy * dy < 16 * 16 || L.t > 2400) {
      if (L.onEdge) { L.onEdge(this); return; }   // (it goes on somewhere: mauri_quadrants.js)
      this.alive = false;
      this.causeOfDeath = 'dispersed';
    }
  }

  // Who this bird is and how it is doing, in a few plain lines, for the label over a selected
  // animal (Game._renderSelection): its name if a level gave it one, its kind, sex and age; how
  // well fed it is and what it is doing; and its family.
  describe(game) {
    const r = game && game.chapters;
    const title = (m) => (m && m.castName && r && r.castDefs[m.castName]) ? r.castDefs[m.castName].title : null;
    const kind = (game && game._freeplaySpeciesName) ? game._freeplaySpeciesName(this.speciesKey) : 'Moa';
    const sex = this.isFemale ? 'female' : 'male';
    const y = this._calYears();
    const age = y == null ? `grown ${sex}`
      : (y < 1 ? `chick, ${sex}` : `${sex}, ${Math.floor(y)} year${Math.floor(y) === 1 ? '' : 's'} old`);
    const name = title(this);
    const fed = this.hunger > this.criticalHunger ? 'starving'
      : (this.hunger > this.hungerThreshold + 20 ? 'hungry' : (this.hunger > this.hungerThreshold ? 'peckish' : 'well fed'));
    const doing = this._follow ? 'waiting at the edge, to go on with you'
      : this._boundFor && this._boundFor.why ? (this._boundFor.why === 'glade' ? 'walking to the glade' : 'walking home')
      : this._leaving ? 'leaving for the pass'
      : ({ fleeing: 'fleeing', mating: 'courting', seeking_mate: 'courting', foraging: 'looking for food',
           feeding: 'feeding', migrating: 'on the move', idle: 'resting' }[this.currentState] || '');
    const stays = !this._follow && typeof QUADRANTS !== 'undefined' && QUADRANTS.staysToBreed(this);
    const state = [fed, doing, this.inShelter ? 'under cover' : '', this.isPregnant ? 'about to lay' : '',
                   stays ? 'bred this spring: staying' : ''].filter(Boolean).join(' · ');
    let family = '';
    if (this.mother && this.mother.alive && y != null && y < 3) family = `young of ${title(this.mother) || 'a female ' + kind.toLowerCase()}`;
    else if (this.offspring) family = `has raised ${this.offspring} chick${this.offspring === 1 ? '' : 's'}`;
    return [name ? `${name.charAt(0).toUpperCase() + name.slice(1)} · ${kind}` : kind, age, state, family];
  }

  // ============================================
  // RENDERING
  // ============================================

  render() {
    if (!this.alive) return;
    if (this._carriedBy && !this._drawCarried) return;   // (a carried bird is drawn by its eagle)

    const variant = this.speciesConfig.spriteSet;
    const isMating = this.currentState === MOA_STATE.MATING;
    const sprite = EntitySprites.getMoaSprite(this.animTime, this.vel.magSq() > 0.01, this.isJuvenile(), variant, isMating);
    if (!sprite) return;
    
    push();
    translate(this.pos.x, this.pos.y);

    // Species highlight + field-guide selection share one sprite-shaped outline, emitted
    // below at the sprite draw so it lines up. The low-pop warning ring stays separate.

    // Shadow; sprite-shaped on GL (bake-free silhouette), ellipse blob on 2D.
    const _shW = this.size * 2.5 * (this.speciesConfig.spriteScale || 1);
    EntitySprites.drawSpriteShadow(sprite, 1.5, 1.5, _shW, _shW,
      0.11, 0.34, 0.72, null, this.size * 1.0, this.size * 0.5);
    
    // Billboard + lateral flip instead of top-down rotation: the sprite stays upright
    // (billboarded) and only mirrors horizontally to face its travel direction, so a
    // walking bird reads as turning around rather than spinning. _flip is the eased
    // facing (Boid.updateFacing): +1 right, -1 left, animating THROUGH 0 where the
    // sprite is edge-on (scaleX → 0) and squashes before opening out mirrored. The small
    // vertical stretch as |flip| → 0 is the turn-around bounce. faceSign corrects for the
    // set's native facing so +_flip always reads as "right".
    const flip = (this._flip !== undefined) ? this._flip : 1;
    const faceSign = EntitySprites.getMoaFaceSign(variant);
    scale(flip * faceSign, 1 + (1 - Math.abs(flip)) * 0.18);
    
    // Per-species tint (by genus), skipped for species with their own sprite set.
    const _tint = variant ? null : this.speciesConfig.tint;
    imageMode(CENTER);
    const _drawSize = this.size * 2.5 * (this.speciesConfig.spriteScale || 1);
    // Highlight outline (field-guide selection or the player's species toggle), drawn in
    // this rotated/mirrored frame so it lines up.
    // A mark on this one bird (EntitySprites.mark: the storm's cover preview, the selected
    // animal) outlines it in its own colour, over any species highlight.
    // (The Pouākai's quarry first: a pulsing red outline, huntedOutline in mauri_eagle.js.)
    const _mk = (typeof huntedOutline === 'function' && huntedOutline(this)) || EntitySprites.markOf(this);
    const _olCol = _mk ? _mk.col : (typeof highlightOutlineColor !== 'undefined')
      ? highlightOutlineColor(this.speciesKey, this.speciesConfig.highlightColor) : null;
    if (_olCol) EntitySprites.drawSpriteOutline(sprite, _drawSize, _drawSize, _olCol, this.speciesConfig.outlineThickness || 6, _mk ? _mk.alpha : null);
    // On the GL layer a live tint() is free (the batch multiplies the per-quad colour), so
    // use it; on 2D fall back to the cached pre-tinted frame.
    if (_tint && typeof GLBatch !== 'undefined' && GLBatch.enabled && GLBatch._open) {
      tint(_tint[0], _tint[1], _tint[2]);
      image(sprite, 0, 0, _drawSize, _drawSize);
      noTint();
    } else {
      const _img = _tint ? EntitySprites.getTintedMoaFrame(sprite, _tint) : sprite;
      image(_img, 0, 0, _drawSize, _drawSize);
    }
    pop();
  }

  // A bird under a storm's clouds (`storm`), drawn again over them (Simulation draws this
  // after the storms): just its outline, hollow, as a silhouette of the bird the clouds hide.
  // On GL only the hidden segments show (EntitySprites.drawSpriteOutlineOnly); in 2D the ring
  // is clipped to the storm. A highlighted bird keeps its highlight colour (and pulse); any
  // other gets a thinner, steady pale line.
  renderOverStorm(storm) {
    if (!this.alive) return;
    const mk = EntitySprites.markOf(this);
    const hl = mk ? mk.col : (typeof highlightOutlineColor !== 'undefined')
      ? highlightOutlineColor(this.speciesKey, this.speciesConfig.highlightColor) : null;
    const variant = this.speciesConfig.spriteSet;
    const sprite = EntitySprites.getMoaSprite(this.animTime, this.vel.magSq() > 0.01, this.isJuvenile(), variant,
      this.currentState === MOA_STATE.MATING);
    if (!sprite) return;
    const gl = typeof GLBatch !== 'undefined' && GLBatch.enabled && GLBatch._open;
    const dc = drawingContext;
    push();
    translate(this.pos.x, this.pos.y);
    const clip = !gl && storm;
    if (clip) {
      const q = storm._dragPos || storm.pos;
      dc.save();
      dc.beginPath();
      dc.arc(q.x - this.pos.x, q.y - this.pos.y, (storm.radius || 56) * 1.3, 0, Math.PI * 2);
      dc.clip();
    }
    const flip = (this._flip !== undefined) ? this._flip : 1;
    scale(flip * EntitySprites.getMoaFaceSign(variant), 1 + (1 - Math.abs(flip)) * 0.18);
    imageMode(CENTER);
    const size = this.size * 2.5 * (this.speciesConfig.spriteScale || 1);
    if (hl) EntitySprites.drawSpriteOutlineOnly(sprite, size, size, hl, this.speciesConfig.outlineThickness || 6, mk ? mk.alpha : null);
    else EntitySprites.drawSpriteOutlineOnly(sprite, size, size, Moa.STORM_OUTLINE, 4, 0.75);
    if (clip) dc.restore();
    pop();
  }

  // Vulnerable-founder marker: now a no-op (the highlight shows only as the sprite-
  // silhouette outline). Kept so renderIndicators / tutorial-overlay callers need no change.
  renderLowPopRing() {}

  renderIndicators() {
    if (this._carriedBy) return;
    const px = this.pos.x, py = this.pos.y, s = this.size;
    const yOff = -s * 0.8 - 4;

    // Low-population warning ring, drawn in the indicator pass so it stays visible over trees.
    this.renderLowPopRing();
    
    // Heart indicator
    if (this.heartTimer > 0) {
      const a = min(255, this.heartTimer * 8);
      fill(255, 120, 140, a);
      noStroke();
      push();
      translate(px, py - s - 5 + sin(this.animTime * 0.15) * 2);
      scale(0.4);
      beginShape(); vertex(0, -3); bezierVertex(-5, -8, -10, -3, 0, 5); endShape();
      beginShape(); vertex(0, -3); bezierVertex(5, -8, 10, -3, 0, 5); endShape();
      pop();
    }
    
    if (!CONFIG.showHungerBars) return;

    noStroke();

    // Hunger bar: its length is how fed the bird is, its colour how ready it is to breed
    // (green, to pink when ready, mating or with an egg on the way: _mateLevel).
    const _hf = this.hunger / this.maxHunger, _ml = this._mateLevel();
    for (let i = 0; i < 3; i++) _moaHungerBarCol[i] = BAR_COL_UNREADY[i] + (BAR_COL_READY[i] - BAR_COL_UNREADY[i]) * _ml;
    this._drawBar(px, py + yOff, 14, 2, 1 - _hf, _moaHungerBarCol);

    // A module family's moa keeps a second bar, its sense of safety (MoaLife.security): it
    // drains while the bird is out in the open with the eagle after it, from pale blue to red.
    if (this.lifeScript) {
      const sec = this.lifeScript.security;
      _moaSafetyBarCol[0] = 235 - sec * 85;
      _moaSafetyBarCol[1] = 90 + sec * 120;
      _moaSafetyBarCol[2] = 90 + sec * 160;
      this._drawBar(px, py + yOff - 3, 14, 2, sec, _moaSafetyBarCol);
    }

    // The sex of a grown bird; nothing else is marked.
    if (this.canMateByAge()) {
      textAlign(CENTER, BOTTOM);
      textSize(6);
      fill(200, 200, 200, 140);
      text(this.isFemale ? "♀" : "♂", px, py + yOff - (this.lifeScript ? 5 : 2));
    }
  }

  // How ready to breed, 0 to 1, for the hunger bar's colour: 1 when ready, mating or with an egg
  // on the way; on the way there, the share of the settled time she needs (securityTime); 0 for
  // the young, a bird resting after a clutch, and a story's bird until its story says.
  _mateLevel() {
    if (this._noBreed || !this.canMateByAge()) return 0;
    if (this.isPregnant || this.matingPartner || this.isReadyToMate()) return 1;
    if (!this.canMate || this.mateCooldown > 0) return 0;
    return Math.max(0, Math.min(1, this.securityTime / (this.securityTimeRequired * 0.5)));
  }

  // Small two-tone progress bar used by the indicators above. Square-cornered in performance
  // mode: a rounded rect is a path the canvas rasterises; a plain one is about half the cost,
  // and these are drawn four per moa per frame.
  _drawBar(x, y, w, h, pct, col) {
    // (No corner argument at all for the square one: p5 builds a rounded path for any radius.)
    const square = typeof CONFIG !== 'undefined' && CONFIG.perfMode;
    const fw = w * Math.max(0, Math.min(1, pct));
    fill(40, 40, 40, 150);
    if (square) rect(x - w/2, y, w, h); else rect(x - w/2, y, w, h, 1);
    fill(col[0], col[1], col[2]);
    if (square) rect(x - w/2, y, fw, h); else rect(x - w/2, y, fw, h, 1);
  }
}