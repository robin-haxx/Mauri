// ============================================
// HAAST'S EAGLE CLASS
// ============================================

// A bird an eagle is after tires: from afterSec of the chase its top speed falls, over
// overSec, to `to` of what it was, and comes back once nothing is after it. A level can tune it
// (mechanics.chaseTire: { afterSec, overSec, to }) or turn it off (chaseTire: false).
const CHASE_TIRE = { afterSec: 2, overSec: 2, to: 0.55 };

// The share of its top speed a hunted bird (moa or flyer) has left (see CHASE_TIRE).
function chaseTireMult(b) {
  if (!b || b._chasedAt == null || frameCount - b._chasedAt > 3) return 1;
  const M = typeof LEVEL_MECHANICS !== 'undefined' ? LEVEL_MECHANICS : null;
  if (M && M.chaseTire === false) return 1;
  const T = Object.assign({}, CHASE_TIRE, (M && M.chaseTire) || {});
  const k = Math.max(0, Math.min(1, ((b._chasedFrames || 0) / 60 - T.afterSec) / Math.max(0.01, T.overSec)));
  return 1 - (1 - T.to) * k;
}

// How close (in catch radii) the bird it is after must be for the Pouākai to come down among the
// trees to strike (`in`), and how far it must get again before the Pouākai is drawn over the
// canopy once more (`out`). See HaastsEagle.isStriking.
const EAGLE_STRIKE_REACH = { in: 2.5, out: 3.5 };

class HaastsEagle extends Boid {
  static WARN_COL = [255, 190, 70];   // eagleTelegraph: the outline of a bird near its hunt
  get outlinable() { return true; }   // (its sprite takes an outline mark: EntitySprites.mark)
  constructor(x, y, terrain, config = null, speciesData = null) {
    super(x, y, terrain);
    
    this.config = config;
    
    // Movement
    this.baseSpeed = 0.3;
    this.huntSpeed = 0.45;
    this.maxSpeed = this.baseSpeed;
    this.maxForce = 0.05;
    this.perceptionRadius = 160;
    this.separationDist = 100;
    this.separationDistSq = 10000;
    this.wanderStrength = 1.2;
    
    // Hunting
    // UPDATE SQUARED VALUES WITH RADIUS VALUES
    this.huntRadius = 130;
    this.huntRadiusSq = 16900;
    this.catchRadius = 12;
    this.catchRadiusSq = 144;
    this.target = null;
    this.hunting = false;
    this.huntSearchTimer = 0;
    this.huntSearchTimeout = 300;
    this.lastTargetTime = 0;
    this._huntEventFired = false;

    // Tutorial grace: while > 0 the bird chases (so the threat reads) but circles slower
    // and can't strike, giving a first-time player a window to react. Ticks down only in hunts.
    this.tutorialGraceTimer = 0;

    // Strike windup: every fresh lock-on starts a short timer before a catch can land,
    // so prey always gets a beat to react.
    this.huntWindupTimer = 0;
    this.huntWindupDuration = 60;   // ~1 second @60fps
    
    // Hunger
    this.hunger = random(20, 25);
    this.maxHunger = 100;
    this.hungerRate = 0.012;
    this.huntThreshold = 45;
    this.kills = 0;
    
    // Patrol
    this.patrolCenter = createVector(x, y);
    this.patrolRadius = random(70, 100);
    this.patrolAngle = random(TWO_PI);
    this.patrolSpeed = random(0.008, 0.012);
    this._driftTimer = 0;
    
    // State
    this.state = 'patrol';
    this.restTimer = 0;
    this.restDuration = 180;
    this.distractedBy = null;
    this.distractedTimer = 0;
    this.relocateTarget = null;
    this.relocateTimer = 0;

    // Chase-loop (flighted-bird pursuit quirk): occasionally an eagle chasing a flyer
    // matches its pace and repeatedly turns back rather than closing. Never for moa.
    this._chaseLoop = null;   // { target, phase:'match'|'turn', timer, reps } while active
    this._chaseLoopChance = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS &&
      LEVEL_MECHANICS.eagleChaseLoopChance != null) ? LEVEL_MECHANICS.eagleChaseLoopChance : 0.35;

    // Visual
    this.wingspan = random(14, 18);
    this.wingPhase = random(TWO_PI);
    this.bodyLength = this.wingspan * 0.45;
    this.animTime = random(1000);
    
    // Reusable vectors
    this._tempForce = createVector();
    this._targetVec = createVector();
    this._edgeForce = createVector();
    this._separationForce = createVector();
    this._relocateTargetVec = createVector();

    // Alive flag; emergent eagles can die of starvation and be cleaned up like moa.
    this.alive = true;

    // Sex. Emergent reproduction is sexual: a female lays only with a mature male near,
    // so losing a sex means eventual extinction.
    this.isFemale = random() < 0.5;

    // ---- Emergent population model (opt-in via LEVEL_MECHANICS.emergentEagles) ----
    // Each bird holds a nest, feeds or starves on its own energy, and breeds with a
    // varied drive scaled to prey abundance. Population ebbs from these births and deaths.
    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS : {};
    this.emergent = !!M.emergentEagles;

    // Nest: a fixed home site the bird patrols around and returns to. Placed by the
    // simulation; defaults to the spawn point until then.
    this.nest = createVector(x, y);

    // Age & maturity; hatchlings must mature before they can breed.
    this.age = 0;
    this.mature = true;                 // spawned founders are already adults
    this.maturityAge = M.eagleMaturityAge ?? 1500;
    this.adultWingspan = this.wingspan; // restored when a juvenile matures

    // Starvation budget. Hunger already climbs each frame; when it stays above
    // starveThreshold for starveTimeout ticks with no catch, the bird dies.
    this.starveTimer = 0;
    this.starveThreshold = M.eagleStarveThreshold ?? 85;
    this.starveTimeout = M.eagleStarveTimeout ?? 900;

    // Reproduction: a varied per-bird drive, gated on being well-fed, mature, and off
    // cooldown, scaled by how far below the target eagle:moa ratio (see _tryReproduce).
    this.reproDrive = random(0.6, 1.4);
    this.reproCooldown = 0;
    this.reproCheckInterval = M.eagleReproCheckInterval ?? 220;
    this.reproCheckTimer = random(0, this.reproCheckInterval);

    // Pair bond: emergent birds hold a partner so a mated pair keeps a shared territory
    // (else they drift beyond eagleMateRadius and reproduction stalls).
    this.partner = null;

    if (this.emergent) {
      // Emergent birds metabolise faster so the population visibly ebbs across a season.
      this.hungerRate = M.eagleHungerRate ?? 0.03;
    }
  }
  
  isHunting() { 
    return this.hunting && this.target !== null; 
  }
  
  // ============================================
  // BEHAVIOR
  // ============================================
  
  behave(simulation, mauri, dt = 1) {
    // Module levels fly their eagle from a script (EagleLife in mauri_module.js). When one is
    // attached it does everything, and none of the behaviour below runs.
    if (this.lifeScript) { this.lifeScript.behave(simulation, mauri, dt); return; }

    this.animTime += dt;
    this._clock = (this._clock || 0) + dt;   // (its own frames; frameCount stands still in a headless run)
    // (How long it has been without a target: a lock after a real gap is a new attempt, with
    // its wind-up; one that flickers off and on within half a second is not. eagleTelegraph.)
    this._noTargetFrames = this.target ? 0 : (this._noTargetFrames || 0) + dt;

    // Held over a place by a story (holdOver): it circles there, not hunting and not getting
    // hungrier, until the story releases it (as module 0's eagle waits through the opening).
    if (this._hold) { this._holdFlight(dt); return; }
    // A story's landing (landAt) and its chase off the land (chaseOff): out of the hunt too.
    if (this._perch) { this._perchFlight(dt); return; }
    if (this._chase) { this._chaseFlight(dt); return; }

    const pace = typeof QUADRANTS !== 'undefined' ? QUADRANTS.huntPace() : 1;   // (slower where nobody is watching, if the level says)
    this.hunger = Math.min(this.hunger + this.hungerRate * pace * dt, this.maxHunger);
    if (this._hungerRamp) this._stepHungerRamp(dt);

    // On an errand off the land (sendAway): nothing else it does runs until it is back.
    if (this._away) { this._awayFlight(dt); return; }
    // Carrying a bird off for a story (carryOff): the same, until the bird is gone with it.
    if (this._carry) { this._carryFlight(dt); return; }

    // A chapter level's `aim` (mauri_chapters.js): for a while this bird hunts a named moa
    // first, whatever its hunger, cutting short a rest. It's still blind to it under cover
    // (see hunt).
    if (this.aimAt && (!this.aimAt.alive || (this.aimTimer -= dt) <= 0)) this.aimAt = null;
    if (this.aimAt) this.restTimer = 0;

    // Emergent population model: age, maybe starve, and (when calm) maybe breed.
    const _life = this.emergent && typeof EAGLE_LIFE !== 'undefined' && !!EAGLE_LIFE.cfg();
    if (this.emergent) {
      this.age += dt;
      if (!this.mature && this.age >= this.maturityAge) {
        this.mature = true;
        this.wingspan = this.adultWingspan;
        this.bodyLength = this.wingspan * 0.45;
      }

      // Starvation: sustained high hunger kills; a recent feed pays the debt back.
      if (this.hunger >= this.starveThreshold) {
        this.starveTimer += dt;
        if (this.starveTimer >= this.starveTimeout) {
          this.alive = false;
          if (simulation.onEagleDeath) simulation.onEagleDeath(this);
          return;
        }
      } else if (this.starveTimer > 0) {
        this.starveTimer = Math.max(0, this.starveTimer - dt * 2);
      }

      // Reproduction check (throttled). Only when calm; never mid-hunt.
      this.reproCooldown = Math.max(0, this.reproCooldown - dt);
      this.reproCheckTimer -= dt;
      if (this.reproCheckTimer <= 0) {
        this.reproCheckTimer = this.reproCheckInterval;
        this._refreshPartner(simulation);
        if (this.state !== 'hunting' && this.state !== 'distracted') {
          // (mechanics.eagleLife: a hen lays at her eyrie once she has eaten enough. mauri_eyrie.js)
          if (_life) EAGLE_LIFE.breedCheck(this, simulation);
          else this._tryReproduce(simulation);
        }
      }
    }

    // mechanics.eagleLife: after a kill it stands where the prey fell, flies home to its eyrie and
    // roosts there; and it goes to the eyrie to breed, or over an edge to new ground (EAGLE_LIFE.step).
    if (_life && EAGLE_LIFE.step(this, simulation, dt)) { this.edges(); return; }

    const nearbyPlaceables = simulation.getNearbyPlaceables(this.pos.x, this.pos.y, 100);
    this.checkStorms(nearbyPlaceables);
    
    if (this.distractedTimer > 0) {
      this.state = 'distracted';
      this.distractedTimer -= dt;
      this._chaseLoop = null;
      this.beDistracted();
      return;
    }

    if (this.restTimer > 0) {
      this.state = 'resting';
      this.restTimer -= dt;
      this._chaseLoop = null;
      this._graceGiven = false;   // (the next hunt gets its wind-up again: eagleTelegraph)
      this.rest();
      return;
    }

    if (this.relocateTimer > 0) {
      this.state = 'relocating';
      this._chaseLoop = null;
      this.relocate(dt);
      return;
    }
    
    const nearbyEagles = simulation.getNearbyEagles(this.pos.x, this.pos.y, this.separationDist * 1.5);
    const sep = this.separate(nearbyEagles);
    sep.mult(2);
    this.applyForce(sep);
    this.applyForce(this.avoidEdges());
    
    // Lotka-Volterra predation restraint: over the target eagle:moa ratio, each bird
    // tolerates more hunger before hunting, so a moa die-off thins the surplus predators
    // by starvation instead of cropping the last herd.
    let _huntThresh = this.huntThreshold;
    if (this.emergent && !_life) {   // (eagleLife: no ratio; a bird hunts when it is hungry)
      const _M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS : {};
      const _moaN = simulation.getMoaPopulation();
      const _target = _moaN * (_M.eagleTargetRatio ?? (1 / 6));
      const _eagleN = simulation.countAliveEagles ? simulation.countAliveEagles() : this.eagles?.length ?? 1;
      if (_target > 0 && _eagleN > _target) {
        const _over = _eagleN / _target;   // >1 → predators above prey capacity
        _huntThresh += Math.min((_over - 1) * (_M.eagleOverhuntRestraint ?? 30), _M.eagleRestraintCap ?? 45);
      }
    }

    this._huntThreshEff = _huntThresh;   // (read by the telegraph cue in render)
    if (this.hunger > _huntThresh || this.aimAt) {
      this.hunt(simulation, mauri, dt);
    } else {
      this.state = 'patrol';
      this.hunting = false;
      this.target = null;
      this.huntSearchTimer = 0;
      this._huntEventFired = false;
      this._graceGiven = false;
      this._chaseLoop = null;
      this._coverFoils = 0;   // (fed, or not hungry: the next hunger starts its count afresh)
      this.patrol(dt);
    }
    
    this.edges();
  }
  
  avoidEdges() {
    const force = this._edgeForce;
    force.set(0, 0);
    
    const margin = 50;
    const strongMargin = 25;
    const mapW = this.terrain.mapWidth;
    const mapH = this.terrain.mapHeight;
    const px = this.pos.x;
    const py = this.pos.y;
    
    let urgency = 1;
    
    if (px < margin) {
      force.x += (margin - px) / margin * 2;
      if (px < strongMargin) urgency = 3;
    } else if (px > mapW - margin) {
      force.x -= (px - (mapW - margin)) / margin * 2;
      if (px > mapW - strongMargin) urgency = 3;
    }
    
    if (py < margin) {
      force.y += (margin - py) / margin * 2;
      if (py < strongMargin) urgency = 3;
    } else if (py > mapH - margin) {
      force.y -= (py - (mapH - margin)) / margin * 2;
      if (py > mapH - strongMargin) urgency = 3;
    }
    
    if (force.magSq() > 0) force.setMag(this.maxForce * urgency);
    return force;
  }
  
  // Keep clear of other Pouākai in the air. Not of one that is down (resting where it fed, roosting
  // or waiting at its eyrie, or landed for a story): kept 100 apart from a mate roosting there, a bird
  // hunting a moa near the eyrie was held on a ring round it, back and forth, as long as the moa
  // stayed. And while it is after a bird of its own it only keeps from running into another (a
  // third of the distance).
  separate(nearbyEagles) {
    const force = this._separationForce;
    force.set(0, 0);
    let count = 0;
    const px = this.pos.x, py = this.pos.y;
    const R2 = (this.state === 'hunting' && this.target) ? this.separationDistSq / 9 : this.separationDistSq;
    
    for (let i = 0; i < nearbyEagles.length; i++) {
      const other = nearbyEagles[i];
      if (other === this || !other.alive) continue;
      if (other.state === 'resting' || other._perch) continue;   // (down, not flying)
      
      const dx = px - other.pos.x;
      const dy = py - other.pos.y;
      const distSq = dx * dx + dy * dy;
      
      if (distSq < R2 && distSq > 0.0001) {
        force.x += dx / distSq;
        force.y += dy / distSq;
        count++;
      }
    }
    
    if (count > 0) {
      force.mult(1 / count);
      force.setMag(this.maxSpeed);
      force.sub(this.vel);
      force.limit(this.maxForce);
    }
    
    return force;
  }
  
  checkStorms(nearbyPlaceables) {
    if (this.distractedTimer > 0) return;
    
    for (let i = 0; i < nearbyPlaceables.length; i++) {
      const p = nearbyPlaceables[i];
      if (!p.alive || !p.def.distractsEagles) continue;
      
      const dx = p.pos.x - this.pos.x;
      const dy = p.pos.y - this.pos.y;
      
      if (dx * dx + dy * dy < p.radius * p.radius && this.hunting) {
        this.distractedBy = p;
        this.distractedTimer = 180;
        this.hunting = false;
        this.target = null;
        this.huntSearchTimer = 0;
        break;
      }
    }
  }
  
  beDistracted() {
    this.maxSpeed = this.baseSpeed * 0.8;
    
    if (this.distractedBy?.alive) {
      const dx = this.distractedBy.pos.x - this.pos.x;
      const dy = this.distractedBy.pos.y - this.pos.y;
      
      // Orbit around the distraction
      this._tempForce.set(-dy, dx);
      this._tempForce.normalize();
      this._tempForce.mult(this.maxForce * 0.8);
      this.applyForce(this._tempForce);
      
      const distSq = dx * dx + dy * dy;
      if (distSq > 400) {
        const dist = Math.sqrt(distSq);
        this._tempForce.set(dx / dist * this.maxForce * 0.3, dy / dist * this.maxForce * 0.3);
        this.applyForce(this._tempForce);
      }
    } else {
      this.distractedTimer = 0;
    }
    
    this.edges();
  }
  
  patrol(dt = 1) {
    this.maxSpeed = this.baseSpeed;
    
    this.patrolAngle += this.patrolSpeed * this.wanderStrength * dt;
    
    this._targetVec.set(
      this.patrolCenter.x + cos(this.patrolAngle) * this.patrolRadius,
      this.patrolCenter.y + sin(this.patrolAngle) * this.patrolRadius
    );
    
    // Seek the orbit point harder and wander less, so the eagle traces a clear circle.
    this.applyForce(this.seek(this._targetVec, 0.55));

    const wander = this.wander();
    wander.mult(0.12);
    this.applyForce(wander);

    // Gentle, infrequent random re-centring, so the patrol holds its ground and the
    // player can read where an eagle is guarding.
    this._driftTimer += dt;
    if (this._driftTimer >= 420) {
      this._driftTimer -= 420;
      this.driftPatrolCenter(10);
    }
  }
  
  rest() {
    this.maxSpeed = this.baseSpeed * 0.5;
    this.hunting = false;
    this.target = null;

    const wander = this.wander();
    wander.mult(0.15);
    this.applyForce(wander);
    // Arrival radius stops the post-kill "spin": without the target-speed ramp the bird
    // overshoots its nest and whips back and forth. Easing down inside 45px lets it settle.
    this.applyForce(this.seek(this.patrolCenter, 0.2, 45));

    this.edges();
  }
  
  // ============================================
  // HUNTING
  // ============================================
  
  hunt(simulation, mauri, dt = 1) {
    // Tutorial grace window (see constructor): chase slower than a fleeing moa
    // (fleeSpeed 0.3) so the gap holds, and hold off the strike entirely.
    const inGrace = this.tutorialGraceTimer > 0;
    if (inGrace) this.tutorialGraceTimer = Math.max(0, this.tutorialGraceTimer - dt);
    this.maxSpeed = inGrace ? this.baseSpeed * 0.6 : this.huntSpeed;
    
    const nearbyMoas = simulation.getNearbyMoas(this.pos.x, this.pos.y, this.huntRadius);
    
    let nearestDistSq = Infinity;
    let nearestEff = Infinity;
    let nearestMoa = null;
    const px = this.pos.x, py = this.pos.y;

    const _M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS : {};
    const _preyThreshold = _M.eaglePreyPopThreshold ?? 12;
    const _scarcePenalty = _M.eagleScarcePreyPenalty ?? 6;

    for (let i = 0; i < nearbyMoas.length; i++) {
      const moa = nearbyMoas[i];
      if (!moa.alive) continue;
      if (this._offLimits(simulation, moa.speciesKey)) continue; // never a protected floor species, nor one a story spares (Simulation.eagleSpare)
      const dx = moa.pos.x - px;
      const dy = moa.pos.y - py;
      const dSq = dx * dx + dy * dy;

      // Fern cover hides a moa from a fresh scan. A partial shelter (shelterSpotFrac > 0) only
      // hides it beyond that fraction of the hunt radius; up close the eagle still spots it.
      // With coverBreaksLock (a chapter level's rule) the bird it is already chasing is tested
      // like any other, so a moa that gets under a storm mid-chase is lost to it.
      if (moa.inShelter && (this.target !== moa || _M.coverBreaksLock)) {
        const frac = moa.shelterSpotFrac || 0;
        const spotR = this.huntRadius * frac;
        if (frac <= 0 || dSq > spotR * spotR) continue;
      }
      // (coverSendsEagleAway: the kind it has given up on for now reads as not there.)
      if (this._shunSpecies === moa.speciesKey && this._clock < (this._shunUntil || 0) && moa !== this.aimAt) continue;
      // (A moa's eagleResistance is rolled at the strike, not here: rolled on every scan it made
      // the bird's pick flicker between herd members, so no wind-up ever finished.)
      // Camouflage: chance the eagle doesn't spot this moa during a scan. Once it's the
      // current target camo no longer hides it (harder to find, not harder to chase).
      if (moa.camouflage > 0 && this.target !== moa && random() < moa.camouflage) continue;

      // Prefer abundant prey: a species at/below the threshold feels much farther away, so
      // eagles crop common species and spare rare ones (breaks the moa death-spiral).
      let eff = dSq;
      if (this.emergent && simulation.getCachedSpeciesCount) {
        const _n = simulation.getCachedSpeciesCount(moa.speciesKey);
        if (_n <= _preyThreshold) eff *= _scarcePenalty;
        // eagleSurplusPreference: a plentiful species reads as nearer, so a hungry bird turns to
        // the herd with numbers to spare before the few it has been kept from.
        else if (_M.eagleSurplusPreference) eff *= Math.max(0.5, _preyThreshold / _n);
      }
      if (moa === this.aimAt) eff = -1;   // (an aimed moa it can see comes first)

      if (eff < nearestEff) {
        nearestEff = eff;
        nearestDistSq = dSq;   // keep the TRUE distance for the catch check
        nearestMoa = moa;
      }
    }
    
    // Opportunistic predation on flighted birds. Moa are always preferred; a hungry eagle
    // (past eagleFlyerHungerGate) also considers any flyer in range, felt eagleFlyerPreyPenalty×
    // farther so it's taken only when easy. Grounded kākāpō are exempt. Gated by eagleHuntsFlyers.
    let target = nearestMoa, targetDistSq = nearestDistSq, targetEff = nearestEff, targetIsFlyer = false;
    if (_M.eagleHuntsFlyers && this.hunger >= (_M.eagleFlyerHungerGate ?? 55)) {
      const penalty = _M.eagleFlyerPreyPenalty ?? 1.7;
      const huntRSq = this.huntRadius * this.huntRadius;
      const others = simulation.otherEntities;
      for (const type in others) {
        const list = others[type];
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (!b.alive || !b.isFlyer) continue;   // only flighted birds; grounded kākāpō is safe
          // (eagleSparesFloor: not one it would only be refused at the strike, held at its floor.
          // Without this it dived, was refused, and locked on again at once, back and forth.)
          if (_M.eagleSparesFloor && !simulation.eagleMayTake(b)) continue;
          const dx = b.pos.x - px, dy = b.pos.y - py, dSq = dx * dx + dy * dy;
          if (dSq > huntRSq) continue;
          const eff = dSq * penalty;
          if (eff < targetEff) { targetEff = eff; targetDistSq = dSq; target = b; targetIsFlyer = true; }
        }
      }
    }

    // eagleTelegraph: the bird commits to the one it has picked for as long as it can still see
    // it and it is in range, and does not turn to a nearer one part-way through a dive. So a
    // change of target only happens when the first is truly lost, every change is a new hunt
    // with its own wind-up (see `retarget` below), and nothing is struck without warning.
    const cur = this.target;
    if (_M.eagleTelegraph && cur && cur.alive && cur !== target && cur.pos) {
      const dx = cur.pos.x - px, dy = cur.pos.y - py, dSq = dx * dx + dy * dy;
      const frac = cur.shelterSpotFrac || 0;
      const hidden = !!cur.inShelter && (frac <= 0 || dSq > this.huntRadius * this.huntRadius * frac * frac);
      const shunned = this._shunSpecies === cur.speciesKey && this._clock < (this._shunUntil || 0);
      const guarded = this._offLimits(simulation, cur.speciesKey) || (!!_M.eagleSparesFloor && !simulation.eagleMayTake(cur));
      if (!hidden && !shunned && !guarded && dSq <= this.huntRadius * this.huntRadius * 1.3) {
        target = cur; targetDistSq = dSq; targetIsFlyer = !!cur.isFlyer;
      }
    }

    // An aimed moa out in the open (a chapter level's `aim`) is gone after from any distance,
    // ahead of nearer prey. Under cover it can't be seen, so the scan above decides.
    const aim = this.aimAt;
    if (aim && aim.alive && !aim.inShelter && target !== aim && !this._offLimits(simulation, aim.speciesKey)) {
      const dx = aim.pos.x - px, dy = aim.pos.y - py;
      target = aim; targetDistSq = dx * dx + dy * dy; targetIsFlyer = false;
    }

    // coverSendsEagleAway { after = 2, sec = 45 } (a level's rule): each time the bird it was on
    // gets under cover counts as a foil. After `after` of them in one hunger it gives that kind
    // up for `sec` seconds and takes its hunt to other prey, by preference a species with
    // numbers to spare (see _leaveForOtherPrey). So hiding the family sends the eagle to the herd.
    const _away = _M.coverSendsEagleAway;
    const _prev = this.target;
    // (The moa it was after is under cover and lost to it: a tip can answer that. PREY_HIDDEN)
    if (_prev && _prev !== target && _prev.alive && _prev.inShelter && !_prev.isFlyer &&
        simulation.game && simulation.game.tutorial && typeof TUTORIAL_EVENTS !== 'undefined') {
      simulation.game.tutorial.fireEvent(TUTORIAL_EVENTS.PREY_HIDDEN, { eagle: this, moa: _prev, speciesKey: _prev.speciesKey });
    }
    if (_away && _prev && _prev !== target && _prev.alive && _prev.inShelter && !_prev.isFlyer) {
      this._coverFoils = (this._coverFoils || 0) + 1;
      if (this._coverFoils >= (_away.after ?? 2) && this._leaveForOtherPrey(simulation, _prev.speciesKey, _away, _M)) {
        this.edges();
        return;
      }
    }

    if (target) {
      const hadNoTarget = this.target === null;
      // A change of target counts as a fresh lock (a new wind-up, and the hunt event again, so a
      // lesson can answer it): under eagleTelegraph always, since the bird only changes when its
      // first is lost (above); under coverBreaksLock alone, when the last one is gone from view
      // (under cover, or dead), and not when it merely turns to a nearer bird mid-chase.
      const retarget = !hadNoTarget && this.target !== target &&
        (!!_M.eagleTelegraph || (!!_M.coverBreaksLock && (!this.target.alive || !!this.target.inShelter)));

      this.state = 'hunting';
      this.hunting = true;
      this.target = target;
      this.huntSearchTimer = 0;
      this.lastTargetTime = frameCount;

      // The hunted bird tires (chaseTireMult): how long this eagle has been after it, handed to
      // the bird, which slows from CHASE_TIRE.afterSec on, so a chase closes rather than running
      // the length of the land. (The count starts again on a new bird.)
      if (this._chaseOf !== target) { this._chaseOf = target; this._chaseFrames = 0; }
      else this._chaseFrames += dt;
      target._chasedFrames = this._chaseFrames;
      target._chasedAt = frameCount;

      // Fresh lock-on: arm the strike windup so the catch can't land in the first moments.
      if (hadNoTarget || retarget) this.huntWindupTimer = this.huntWindupDuration;

      // eagleTelegraph: a hunt opens with a grace window (the bird chases slowly and can't strike,
      // its "!" showing): on a lock after at least half a second without a target, on a lock onto
      // a different moa than last time, and on a change of target after cover; unless a
      // tutorial has set one already. Not on a lock that flickers off and on within a moment.
      const _T = _M.eagleTelegraph;
      if (hadNoTarget || retarget) {
        const fresh = retarget || (this._noTargetFrames || 0) >= 30 || target !== this._lastTarget;
        this._lastTarget = target;
        // (The full window for each fresh lock: a bird it turns to part-way through another's
        // wind-up gets its own, not the seconds left over. A longer one a tutorial set stands.)
        if (_T && fresh) {
          this.tutorialGraceTimer = Math.max(this.tutorialGraceTimer, Math.round((_T.graceSec ?? 4) * 60));
        }
      }

      if ((hadNoTarget && !this._huntEventFired) || retarget) {
        simulation.onEagleStartHunt(this, this.target);
        this._huntEventFired = true;
        if (audioManager) audioManager.playEagleHunt();
      }

      // Chase-loop quirk (flyers only): a fresh lock onto a flyer may fall into a pursuit
      // loop. A moa target ends any loop.
      if (targetIsFlyer) {
        if (hadNoTarget && !this._chaseLoop && !inGrace &&
            this.tutorialGraceTimer <= 0 && random() < this._chaseLoopChance) {
          this._startChaseLoop(target);
        }
      } else if (this._chaseLoop) {
        this._chaseLoop = null;
      }

      if (this._chaseLoop && this._chaseLoop.target === target) {
        // In a loop: trail-and-turn, and NO strike lands (the eagle never commits).
        this._runChaseLoop(target, dt);
        if (this.huntWindupTimer > 0) this.huntWindupTimer -= dt;
      } else {
        // Normal pursuit; close in with lead prediction and strike in range.
        this._targetVec.set(
          target.pos.x + target.vel.x * 12,
          target.pos.y + target.vel.y * 12
        );
        this.applyForce(this.seek(this._targetVec, 1.4));

        if (this.huntWindupTimer > 0) this.huntWindupTimer -= dt;

        if (targetDistSq < this.catchRadiusSq && !inGrace && this.huntWindupTimer <= 0) {
          if (!targetIsFlyer && typeof target.resistEagleAttack === 'function' && target.resistEagleAttack()) {
            // The strike is shrugged off (a giant moa's size: its eagleResistance). The bird
            // breaks off and rests a moment where it is before it hunts again.
            this.hunting = false; this.target = null; this.huntSearchTimer = 0;
            this.state = 'resting'; this.restTimer = Math.round(this.restDuration * 0.5);
            this.vel.mult(0.3);
          }
          else if (targetIsFlyer) simulation.handleEagleCatchFlyer(this, target);
          else simulation.handleEagleCatch(this, target, mauri);
        }
      }
    } else {
      this.huntSearchTimer += dt;
      this.hunting = true;
      this.target = null;
      this._huntEventFired = false;

      // Close the gap on a fleeing straggler: when no moa is in huntRadius but one is within
      // pursuitRadius, seek it directly at hunt speed rather than orbiting the patrol centre
      // (which read as rubber-banding). Hands back to lock-on when the moa re-enters huntRadius.
      if (this.emergent && this.huntSearchTimer < this.huntSearchTimeout && simulation.getClosestMoa) {
        const pr = _M.eaglePursuitRadius ?? 320;
        const prey = simulation.getClosestMoa(this.pos.x, this.pos.y, pr, m =>
          m.alive && !m.inShelter &&
          !(this._shunSpecies === m.speciesKey && this._clock < (this._shunUntil || 0)) &&
          !this._offLimits(simulation, m.speciesKey));
        if (prey) {
          this.huntSearchTimer = 0;            // an active chase never "times out" into a relocate
          this.maxSpeed = this.huntSpeed;
          this._targetVec.set(prey.pos.x + prey.vel.x * 12, prey.pos.y + prey.vel.y * 12);
          this.applyForce(this.seek(this._targetVec, 1.3));
          this.edges();
          return;
        }
      }

      if (this.huntSearchTimer >= this.huntSearchTimeout) {
        if (this.emergent) {
          // Follow the prey: if a moa exists in a wide radius, shift the territory toward it
          // (eagles trail the herds downhill in winter). No moa found → stay put and let hunger take its course.
          const followR = _M.eagleFollowRadius ?? 900;
          // Patrol tracks moa nests: prefer the nearest moa egg, so the territory follows where
          // moa breed. Falls back to the nearest adult moa when no nests are about.
          let anchor = null;
          if (_M.eaglePatrolTracksNests) {
            // Prefer an established nesting site, so raiding one out from under them relocates them.
            if (simulation.getNearestNestingSite) {
              const site = simulation.getNearestNestingSite(this.pos.x, this.pos.y, followR);
              if (site) anchor = site.pos;
            }
            if (!anchor && simulation.getClosestMoaNest) {   // else a loose egg
              const nest = simulation.getClosestMoaNest(this.pos.x, this.pos.y, followR);
              if (nest) anchor = nest.pos;
            }
          }
          if (!anchor) {
            const prey = simulation.getClosestMoa
              ? simulation.getClosestMoa(this.pos.x, this.pos.y, followR, m => m.alive && !this._offLimits(simulation, m.speciesKey))
              : null;
            if (prey) anchor = prey.pos;
          }
          if (anchor) {
            // Drag a bonded partner along so the pair tracks prey together within mate range.
            this._relocateTerritory(anchor.x, anchor.y);
          }
          this.state = 'patrol';
          this.hunting = false;
          this.target = null;
          this.huntSearchTimer = 0;
          return;
        }
        this.startRelocation();
        return;
      }

      this.searchForPrey();
    }
    
    if (this.state !== 'hunting') this._huntEventFired = false;
  }

  // Begin a chase loop against a flighted bird: a few turn-arounds, starting on a
  // "match pace" leg. Durations are jittered so no two loops read the same.
  _startChaseLoop(target) {
    this._chaseLoop = {
      target,
      phase: 'match',
      timer: random(36, 66),               // ~0.6–1.1s trailing at the bird's pace
      reps: Math.floor(random(2, 5))       // 2–4 turn-arounds before giving up
    };
  }

  // Drive one frame of the chase loop. 'match' trails the bird at its own fleeing speed
  // (no lead, so no catch lands); 'turn' peels away for a beat. Each turn spends a rep;
  // when they run out (or the bird escapes) normal pursuit resumes.
  _runChaseLoop(target, dt) {
    const loop = this._chaseLoop;
    const dx = target.pos.x - this.pos.x, dy = target.pos.y - this.pos.y;
    const dSq = dx * dx + dy * dy;
    const bailR = this.huntRadius * 1.4;
    if (!target.alive || dSq > bailR * bailR) { this._chaseLoop = null; return; }

    loop.timer -= dt;
    if (loop.phase === 'match') {
      // Match the bird's fleeing pace (with a floor) and seek its actual position (no lead),
      // so the eagle rides the gap instead of intercepting.
      const birdSpeed = Math.hypot(target.vel.x, target.vel.y);
      this.maxSpeed = Math.max(birdSpeed, this.baseSpeed * 0.6);
      this.applyForce(this.seek(target.pos, 1.0));
      if (loop.timer <= 0) { loop.phase = 'turn'; loop.timer = random(18, 34); }
    } else {
      // Turn around: steer to a point behind the eagle, away from the bird.
      this.maxSpeed = this.huntSpeed;
      this.applyForce(this.seekPoint(this.pos.x - dx, this.pos.y - dy, 1.1));
      if (loop.timer <= 0) {
        loop.reps -= 1;
        if (loop.reps <= 0) this._chaseLoop = null;        // give up → normal hunt resumes
        else { loop.phase = 'match'; loop.timer = random(36, 66); }
      }
    }
  }

  searchForPrey() {
    this.maxSpeed = this.huntSpeed * 0.8;
    
    const searchAngle = frameCount * 0.02 + this.wingPhase;
    const searchRadius = this.patrolRadius + (this.huntSearchTimer * 0.3);
    
    const mapW = this.terrain.mapWidth;
    const mapH = this.terrain.mapHeight;
    
    this._targetVec.set(
      constrain(this.patrolCenter.x + cos(searchAngle) * searchRadius, 50, mapW - 50),
      constrain(this.patrolCenter.y + sin(searchAngle) * searchRadius, 50, mapH - 50)
    );
    
    this.applyForce(this.seek(this._targetVec, 0.8));
    
    const wander = this.wander();
    wander.mult(0.3);
    this.applyForce(wander);
  }
  
  startRelocation() {
    this.huntSearchTimer = 0;
    this.hunting = false;
    this.target = null;
    this.state = 'relocating';
    
    const mapW = this.terrain.mapWidth;
    const mapH = this.terrain.mapHeight;
    const minRelocateDistSq = 22500; // 150^2
    
    let newX, newY;
    for (let attempts = 0; attempts <= 10; attempts++) {
      newX = random(80, mapW - 80);
      newY = random(80, mapH - 80);
      
      const dx = newX - this.pos.x;
      const dy = newY - this.pos.y;
      if (dx * dx + dy * dy >= minRelocateDistSq || attempts === 10) break;
    }
    
    this._relocateTargetVec.set(newX, newY);
    this.relocateTarget = this._relocateTargetVec;
    this.relocateTimer = 180;
    
    if (CONFIG.debugMode) {
      console.log(`Eagle relocating from (${this.pos.x.toFixed(0)}, ${this.pos.y.toFixed(0)}) to (${newX.toFixed(0)}, ${newY.toFixed(0)})`);
    }
  }
  
  relocate(dt = 1) {
    this.relocateTimer -= dt;
    this.maxSpeed = this.huntSpeed * 1.2;
    
    if (!this.relocateTarget) {
      this.relocateTimer = 0;
      return;
    }
    
    const dx = this.relocateTarget.x - this.pos.x;
    const dy = this.relocateTarget.y - this.pos.y;
    
    if (dx * dx + dy * dy < 900 || this.relocateTimer <= 0) {
      this.patrolCenter.set(this.relocateTarget.x, this.relocateTarget.y);
      this.patrolAngle = random(TWO_PI);
      this.relocateTarget = null;
      this.relocateTimer = 0;
      this.state = 'hunting';
      return;
    }
    
    this.applyForce(this.seek(this.relocateTarget, 1.2));
    this.edges();
  }
  
  driftPatrolCenter(amount) {
    const mapW = this.terrain.mapWidth;
    const mapH = this.terrain.mapHeight;
    this.patrolCenter.x = constrain(this.patrolCenter.x + random(-amount, amount), 80, mapW - 80);
    this.patrolCenter.y = constrain(this.patrolCenter.y + random(-amount, amount), 80, mapH - 80);
  }

  // ============================================
  // REPRODUCTION (emergent population)
  // ============================================

  // Keep a live pair bond: drop a dead/stale partner and, when single, adopt the nearest
  // mature opposite-sex emergent bird (bonding both ways). Throttled by the caller.
  _refreshPartner(simulation) {
    if (this.partner && (!this.partner.alive || this.partner.isFemale === this.isFemale)) {
      this.partner = null;
    }
    if (this.partner && this.partner.alive) return;

    const eagles = simulation.eagles;
    let best = null, bestSq = Infinity;
    for (let i = 0; i < eagles.length; i++) {
      const o = eagles[i];
      if (o === this || !o.alive || !o.emergent || !o.mature) continue;
      if (o.isFemale === this.isFemale) continue;
      if (o.partner && o.partner !== this && o.partner.alive) continue; // already paired
      const dx = o.pos.x - this.pos.x, dy = o.pos.y - this.pos.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestSq) { bestSq = dSq; best = o; }
    }
    if (best) { this.partner = best; best.partner = this; }
  }

  // Move this bird's territory onto (x, y) and drag a bonded partner to a nearby offset,
  // so a relocating pair stays inside mate range.
  // A kind it may not hunt right now: one held at its population floor
  // (Simulation.isSpeciesProtected), or one a story spares for a while (Simulation.eagleSpare,
  // a chapter's eagle { spare }). Only the hunt: a spared kind still starves like any other.
  _offLimits(simulation, key) {
    if (simulation.eagleSpare && simulation.eagleSpare.has(key)) return true;
    return !!(simulation.isSpeciesProtected && simulation.isSpeciesProtected(key));
  }

  // Give up on `shun` (a species whose birds keep getting under cover) and take the hunt to
  // other prey: the nearest moa in the open of another kind, a plentiful kind reading as nearer
  // and a scarce one as further. The territory moves there, and the shunned kind is not seen
  // for cfg.sec seconds. false (and nothing changes) when there is no other prey to go to.
  _leaveForOtherPrey(simulation, shun, cfg, M) {
    const thresh = M.eaglePreyPopThreshold ?? 12, scarce = M.eagleScarcePreyPenalty ?? 6;
    let best = null, bestScore = Infinity;
    const moas = simulation.moas;
    for (let i = 0; i < moas.length; i++) {
      const m = moas[i];
      if (!m.alive || m.inShelter || m.speciesKey === shun) continue;
      if (this._offLimits(simulation, m.speciesKey)) continue;
      const n = simulation.getCachedSpeciesCount ? simulation.getCachedSpeciesCount(m.speciesKey) : 1;
      const dx = m.pos.x - this.pos.x, dy = m.pos.y - this.pos.y;
      let score = Math.sqrt(dx * dx + dy * dy) / Math.max(1, n);
      if (n <= thresh) score *= scarce;
      if (score < bestScore) { bestScore = score; best = m; }
    }
    if (!best) return false;
    this._relocateTerritory(best.pos.x, best.pos.y);
    this._shunSpecies = shun;
    this._shunUntil = this._clock + (cfg.sec ?? 45) * 60;
    this._coverFoils = 0;
    this.target = null;
    this._huntEventFired = false;
    this.huntSearchTimer = 0;
    if (simulation.game && simulation.game.tutorial && typeof TUTORIAL_EVENTS !== 'undefined') {
      simulation.game.tutorial.fireEvent(TUTORIAL_EVENTS.EAGLE_GAVE_UP, { eagle: this, speciesKey: best.speciesKey, from: shun });
    }
    return true;
  }

  // A story making it hungrier (a chapter's `eagle: { hunger }`): its hunger climbs to `h` at
  // HUNGER_RAMP a frame, on top of its own hunger, so its bar is seen to drain (and its amber
  // warning to come on) instead of jumping there. A hunger at or below where it is now (it has
  // eaten) is set at once. A meal on the way ends the climb.
  static HUNGER_RAMP = 0.12;   // hunger a frame: about 7 a second, 30 to 50 in under 3 s
  hungerTo(h) {
    h = Math.max(0, Math.min(this.maxHunger, h));
    if (h <= this.hunger) { this.hunger = h; this._hungerRamp = null; return; }
    this._hungerRamp = { to: h, last: this.hunger };
  }

  _stepHungerRamp(dt) {
    const r = this._hungerRamp;
    if (this.hunger < r.last - 0.5) { this._hungerRamp = null; return; }   // (it ate meanwhile)
    this.hunger = Math.min(r.to, this.hunger + HaastsEagle.HUNGER_RAMP * dt);
    r.last = this.hunger;
    if (this.hunger >= r.to) this._hungerRamp = null;
  }

  // A scripted errand off the land (a chapter's `eagle: { away }`; tile 1's Pouākai going to
  // scuffle with the kea for scraps, as module 0's did): it flies off over the nearest edge,
  // fading out, is gone for `sec` seconds, and flies back in to its patrol. `hungerBack`: its
  // hunger when it returns (it ate something out there). One discrete event: nothing it does
  // on its own is changed, and it takes up where it left off.
  sendAway(sec, { hungerBack = null } = {}) {
    const t = this.terrain, W = t.mapWidth, H = t.mapHeight, x = this.pos.x, y = this.pos.y;
    const out = [[x, -90, y], [x, H + 90, H - y], [-90, y, x], [W + 90, y, W - x]].sort((a, b) => a[2] - b[2])[0];
    this._away = { phase: 'out', to: { x: out[0], y: out[1] }, t: 0, frames: Math.max(1, sec) * 60, hungerBack, fade: 1 };
    this._hungerRamp = null;
    this.hunting = false; this.target = null; this.aimAt = null;
    this.state = 'patrol'; this._chaseLoop = null; this._huntEventFired = false;
    this._coverFoils = 0; this.tutorialGraceTimer = 0;
  }

  // A story moment, outside play (CHAPTERS_KIT.carryOff; the end of the journey's five years,
  // when the Pouākai takes Pipi): it stoops on `prey` and lifts it, whatever covers it, then
  // flies off over the nearest of `sides` with the bird hanging beneath it, fading out as
  // sendAway does. At the edge the bird leaves the land alive (causeOfDeath 'carried': the
  // chapters runner records it as taken, not lost), and the eagle is away for `sec` seconds
  // before it flies back in fed. Nothing that happens in play changes: this is never a hunt.
  carryOff(prey, { sides = ['north', 'south', 'west', 'east'], sec = 30 } = {}) {
    if (!prey || !prey.alive) return false;
    const t = this.terrain, W = t.mapWidth, H = t.mapHeight, x = prey.pos.x, y = prey.pos.y;
    const edge = { north: [x, -90, y], south: [x, H + 90, H - y], west: [-90, y, x], east: [W + 90, y, W - x] };
    const out = sides.map(s => edge[s]).filter(Boolean).sort((a, b) => a[2] - b[2])[0] || edge.north;
    this._hold = null; this._away = null; this._perch = null; this._chase = null; this._hungerRamp = null;
    this._carry = { phase: 'stoop', prey, to: { x: out[0], y: out[1] }, t: 0, sec, fade: 1, held: false };
    this.hunting = false; this.target = null; this.aimAt = null;
    this.state = 'patrol'; this._chaseLoop = null; this._huntEventFired = false;
    return true;
  }

  get isCarrying() { return !!this._carry; }

  // About to take its prey: on a hunt it can strike (no grace window), its bird within
  // EAGLE_STRIKE_REACH catch radii, or a story's stoop that close to the bird. The Pouākai is drawn
  // over the trees in flight and down among them only then, with the bird it strikes
  // (Simulation.render). It lets go a little further out than it takes hold (the `out` reach), so
  // a bird dodging about at the edge doesn't flick it above and below the canopy.
  isStriking() {
    let prey = null;
    if (this._carry) prey = this._carry.phase === 'stoop' ? this._carry.prey : null;
    else if (this.hunting && this.tutorialGraceTimer <= 0) prey = this.target;
    if (!prey || !prey.alive || !prey.pos) return (this._strikeDraw = false);
    const reach = this.catchRadius * (this._strikeDraw ? EAGLE_STRIKE_REACH.out : EAGLE_STRIKE_REACH.in);
    const dx = prey.pos.x - this.pos.x, dy = prey.pos.y - this.pos.y;
    return (this._strikeDraw = dx * dx + dy * dy < reach * reach);
  }

  _carryFlight(dt) {
    const c = this._carry, p = c.prey;
    this.hunting = false; this.target = null; this.state = 'patrol';
    c.t += dt;
    if (c.phase === 'stoop') {
      if (!p || !p.alive) { this._carry = null; return; }   // (nothing left to take)
      // (A fast, straight stoop: a few seconds at most, since the player can only watch.)
      this.maxSpeed = this.baseSpeed * 2.4;
      this.applyForce(this.seekPoint(p.pos.x, p.pos.y, 1.6));
      // (Six seconds of chasing a bolting chick is long enough: it has it.)
      if (Math.hypot(this.pos.x - p.pos.x, this.pos.y - p.pos.y) < 12 || c.t > 6 * 60) {
        c.phase = 'lift'; c.held = true; c.t = 0;
        p._carriedBy = this;
        if (p.vel) p.vel.mult(0);   // (an egg has no velocity)
        if (typeof audioManager !== 'undefined' && audioManager && audioManager.playEagleCatch) audioManager.playEagleCatch();
      }
    } else {
      this.maxSpeed = this.baseSpeed * 1.1;
      this.applyForce(this.seekPoint(c.to.x, c.to.y, 1));
      if (p) p.pos.set(this.pos.x, this.pos.y + 5);
      const d = Math.hypot(this.pos.x - c.to.x, this.pos.y - c.to.y);
      c.fade = Math.min(c.fade, Math.max(0, Math.min(1, (d - 20) / 140)));
      if (d < 20) {
        if (p && p.alive) { p.alive = false; p.causeOfDeath = 'carried'; }
        if (p) p._carriedBy = null;
        // Off the land with it, and away a while before flying back in, fed.
        this._carry = null;
        this._away = { phase: 'gone', to: c.to, t: 0, frames: Math.max(1, c.sec) * 60, hungerBack: 0, fade: 0 };
      }
    }
  }

  // A story's entrance (a chapter's `eagle: { hold }`; tile 1, as module 0): it circles a
  // point, out of the hunt, until release(). Its patrol is moved there too.
  // (`speed`: how fast it flies there and circles, as a share of its own; 0.6 by default.)
  holdOver(x, y, r = 22, speed = 0.6) {
    this._hold = { x, y, r, speed, a: random(TWO_PI) };
    this.hunting = false; this.target = null; this.aimAt = null;
    this.state = 'patrol'; this._chaseLoop = null; this._huntEventFired = false; this.restTimer = 0;
    this._relocateTerritory(x, y);
  }

  release() {
    if (!this._hold && !this._perch && !this._chase) return;
    this._hold = null; this._perch = null; this._chase = null;
    if (this.state === 'resting') this.state = 'patrol';
    this._noTargetFrames = 30;   // (its first hunt is a fresh one, with its wind-up)
  }

  // A story's landing (the end of 2f: the Pouākai that stays sets down where the nest was): it
  // flies to (x, y) and settles there, resting, out of the hunt, until release() or another
  // errand.
  landAt(x, y) {
    this._hold = null; this._carry = null; this._chase = null;
    this._perch = { x, y };
    this.hunting = false; this.target = null; this.aimAt = null;
    this.state = 'patrol'; this._chaseLoop = null; this._huntEventFired = false;
  }

  _perchFlight(dt) {
    const p = this._perch;
    this.hunting = false; this.target = null;
    const d = Math.hypot(this.pos.x - p.x, this.pos.y - p.y);
    if (d < 3) { this.vel.mult(0); this.state = 'resting'; return; }
    this.state = 'patrol';
    this.maxSpeed = this.baseSpeed * 1.1;
    this.applyForce(this.seekPoint(p.x, p.y, 1, 40));
  }

  // A story's chase (the end of 2f: the Pouākai drives Pukepuke off the land): it flies at
  // `target` and keeps `gap` behind it, never closing, until the bird has left the land; then
  // it goes off after it over the nearest edge and is away `sec` seconds. Never a hunt: it
  // cannot catch what it chases.
  chaseOff(target, { gap = 28, sec = 40 } = {}) {
    if (!target || !target.alive) return false;
    this._hold = null; this._carry = null; this._perch = null;
    this._chase = { target, gap, sec };
    this.hunting = false; this.target = null; this.aimAt = null;
    this.state = 'patrol'; this._chaseLoop = null; this._huntEventFired = false;
    return true;
  }

  _chaseFlight(dt) {
    const c = this._chase, t = c.target;
    this.hunting = false; this.target = null; this.state = 'patrol';
    if (!t || !t.alive) { this._chase = null; this.sendAway(c.sec, { hungerBack: 30 }); return; }
    const v = t.vel, m = Math.hypot(v.x, v.y) || 1;
    const bx = t.pos.x - (v.x / m) * c.gap, by = t.pos.y - (v.y / m) * c.gap;
    this.maxSpeed = Math.max(this.baseSpeed * 0.8, (t.maxSpeed || 1) * 1.1);
    this.applyForce(this.seekPoint(bx, by, 1.2, 20));
  }

  _holdFlight(dt) {
    const h = this._hold;
    this.hunting = false; this.target = null; this.state = 'patrol';
    this.maxSpeed = this.baseSpeed * (h.speed || 0.6);
    h.a += 0.02 * dt * (this.personality ? this.personality.turniness || 1 : 1);
    this.applyForce(this.seekPoint(h.x + Math.cos(h.a) * h.r, h.y + Math.sin(h.a) * h.r, 0.7));
    this.edges();
  }

  // Whether it is off on an errand (sendAway) and not back over the land yet.
  get isAway() { return !!this._away; }

  _awayFlight(dt) {
    const a = this._away;
    this.hunting = false; this.target = null; this.state = 'patrol';
    if (a.phase === 'out') {
      this.maxSpeed = this.baseSpeed * 1.1;
      this.applyForce(this.seekPoint(a.to.x, a.to.y, 1));
      const d = Math.hypot(this.pos.x - a.to.x, this.pos.y - a.to.y);
      a.fade = Math.min(a.fade, Math.max(0, Math.min(1, (d - 20) / 140)));
      if (d < 20) { a.phase = 'gone'; a.t = 0; a.fade = 0; }
    } else if (a.phase === 'gone') {
      this.vel.mult(0);
      a.t += dt;
      if (a.t >= a.frames) {
        a.phase = 'back';
        if (a.hungerBack != null) this.hunger = Math.max(0, Math.min(this.maxHunger, a.hungerBack));
      }
    } else {
      // Back in over its patrol, aimed well inside the land: it is back once it is over the
      // land and seen in full. (Aimed at a patrol centre by the edge, it settled there short
      // of the land's margin and hung at the edge of the screen, still "away": not hunting,
      // and so not fled from.)
      const t = this.terrain, m = 30, c = this._onLand(this.patrolCenter.x, this.patrolCenter.y);
      this.maxSpeed = this.baseSpeed;
      this.applyForce(this.seekPoint(c.x, c.y, 0.9, 30));
      a.fade = Math.min(1, a.fade + dt / 50);
      if (a.fade >= 1 && this.pos.x > m && this.pos.y > m && this.pos.x < t.mapWidth - m && this.pos.y < t.mapHeight - m) {
        this._away = null;
        this._noTargetFrames = 30;   // (its next hunt is a fresh one, with its wind-up)
      }
    }
  }

  // (x, y) kept at least `inset` inside the land (as driftPatrolCenter keeps a patrol), or at
  // its middle on a land too small for that.
  _onLand(x, y, inset = 80) {
    const W = this.terrain.mapWidth, H = this.terrain.mapHeight;
    const ix = Math.min(inset, W / 2), iy = Math.min(inset, H / 2);
    return { x: Math.max(ix, Math.min(W - ix, x)), y: Math.max(iy, Math.min(H - iy, y)) };
  }

  // Its territory moved over (x, y) (a story's watch, aim or hold). The patrol is kept on the
  // land: it circles a place by the edge from a little inside it, its orbit still passing
  // over the place, rather than circling half off the map against its own edge-avoidance.
  _relocateTerritory(x, y) {
    const c = this._onLand(x, y);
    // (eagleLife: only its hunting range moves; the eyrie stays, unless the range is now far off.)
    if (this.emergent && this.eyrie && typeof EAGLE_LIFE !== 'undefined' && EAGLE_LIFE.cfg()) { EAGLE_LIFE.moveRange(this, c); return; }
    this.nest.set(c.x, c.y);
    this.patrolCenter.set(c.x, c.y);
    const mate = this.partner;
    if (mate && mate.alive) {
      const o = this._onLand(c.x + random(-40, 40), c.y + random(-40, 40));
      mate.nest.set(o.x, o.y);
      mate.patrolCenter.set(o.x, o.y);
    }
  }

  // Lay an egg in the nest when prey is plentiful. Per-bird (varied drive, fed state,
  // cooldown) with a rate pulled toward a target eagle:moa ratio: pressure is 0 at/above
  // target and rises to 1 below it, so numbers self-regulate around the ratio.
  _tryReproduce(simulation) {
    if (!this.mature || this.reproCooldown > 0) return;

    // Sexual reproduction: the female lays (a lone male or unmated female does not).
    if (!this.isFemale) return;

    // Must be well-fed to invest in an egg.
    const wellFed = this.maxHunger * 0.45;
    if (this.hunger > wellFed) return;

    const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS : {};

    const cap = M.eagleMaxPopulation ?? 12;
    const eagleN = simulation.countAliveEagles
      ? simulation.countAliveEagles()
      : simulation.eagles.length;
    if (eagleN >= cap) return;

    const moaN = simulation.getMoaPopulation();
    if (moaN <= 0) return;

    // Need a mature male within mating range to pair with.
    const mateR = M.eagleMateRadius ?? 250;
    const mateRSq = mateR * mateR;
    let hasMate = false;
    const eagles = simulation.eagles;
    for (let i = 0; i < eagles.length; i++) {
      const o = eagles[i];
      if (o === this || !o.alive || o.isFemale || !o.mature) continue;
      const dx = o.pos.x - this.pos.x, dy = o.pos.y - this.pos.y;
      if (dx * dx + dy * dy <= mateRSq) { hasMate = true; break; }
    }
    if (!hasMate) return;

    // The tuning knob: ~one eagle per six moa by default. Free Play ramps this RATIO up over
    // the run (see _applyFreeplayYearPressure), so eagle numbers still track the moa population
    // — when the moa decline, the target falls with them and the surplus predators starve off.
    const ratio = M.eagleTargetRatio ?? (1 / 6);
    const targetEagles = moaN * ratio;
    if (targetEagles <= 0) return;

    // Pressure: 0 when at/over the target, → 1 when well below it.
    let pressure = 1 - (eagleN / targetEagles);
    if (pressure <= 0) return;
    if (pressure > 1) pressure = 1;

    // Better-fed birds are likelier to breed.
    const fed = 1 - (this.hunger / wellFed); // 0..1
    const base = M.eagleReproChance ?? 0.5;
    const p = base * pressure * this.reproDrive * (0.5 + 0.5 * fed);

    if (random() < p) {
      const egg = simulation.addEgg(this.nest.x, this.nest.y);
      egg.offspringType = 'eagle';
      egg.parentSpecies = this.speciesKey || egg.parentSpecies || null;
      egg.incubationTime *= 1.6; // eagles brood a little longer than moa
      egg.forcedSex = null;      // hatchling sex is auto-balanced in _hatchEagleEgg
      this.reproCooldown = M.eagleReproCooldown ?? 2600;
      // Laying is costly; the parent must hunt again soon.
      this.hunger = Math.min(this.maxHunger, this.hunger + 25);
      if (simulation.game) {
        simulation.game.addNotification('A Pouākai pair nests. +egg', 'info');
      }
    }
  }

  // ============================================
  // RENDERING
  // ============================================
  
  // Tutorial spotlight: re-draws the sprite with a pulsing white flash, above the
  // tutorial's dark overlay, so the player can spot the hunting eagle.
  renderSpotlight() {
    const isActiveHunt = this.hunting && this.target !== null;
    const spriteState = isActiveHunt ? 'hunting' : (this.state === 'resting' ? 'resting' : 'flying');
    const sprite = EntitySprites.getEagleSprite(this.animTime, spriteState);
    if (!sprite) return;

    const _pulse = 0.5 + 0.5 * Math.sin(frameCount * 0.12);
    push();
    translate(this.pos.x, this.pos.y);
    rotate(this._displayAngle || 0);
    if (SpriteAngle.shouldMirror(this._displayAngle || 0)) scale(-1, 1);
    imageMode(CENTER);
    const w = this.wingspan * 2.8, h = this.wingspan * 2.1;
    image(sprite, 0, 0, w, h);        // the bird itself, above the overlay
    blendMode(ADD);                   // additive second pass = white-hot pulse
    tint(255, 90 + _pulse * 165);
    image(sprite, 0, 0, w, h);
    noTint();
    blendMode(BLEND);
    pop();
  }

  render() {
    // A module's scripted eagle fades out as it flies off the map and is unseen while it's
    // away (EagleLife.fade).
    const fade = (this.lifeScript && this.lifeScript.fade != null) ? this.lifeScript.fade
               : this._away ? this._away.fade : this._carry ? this._carry.fade : 1;
    if (fade <= 0) return;
    const isActiveHunt = (this.hunting && this.target !== null) || (!!this._carry && this._carry.phase === 'stoop') || !!this._chase;
    const spriteState = isActiveHunt ? 'hunting' : (this.state === 'resting' ? 'resting' : 'flying');
    const sprite = EntitySprites.getEagleSprite(this.animTime, spriteState);

    if (sprite) {
      push();
      if (fade < 1) drawingContext.globalAlpha *= fade;   // restored by pop()
      translate(this.pos.x, this.pos.y);

      // Species highlight + field-guide selection share one sprite-shaped outline, emitted
      // below at the sprite draw so it lines up.

      // Shadow
      noStroke();
      fill(0, 0, 0, isActiveHunt ? 35 : 25);
      ellipse(isActiveHunt ? 2 : 5, 3, this.wingspan * 1.5, this.wingspan * 0.6);
      
      const targetAngle = this.vel.heading() + HALF_PI;
      this._displayAngle = SpriteAngle.snapWithHysteresis(this._displayAngle, targetAngle);
      rotate(this._displayAngle);
      
      if (SpriteAngle.shouldMirror(this._displayAngle)) scale(-1, 1);
      
      imageMode(CENTER);
      const _eW = this.wingspan * 2.8, _eH = this.wingspan * 2.1;
      // Highlight outline, first that applies: a mark on this bird (EntitySprites.mark: the
      // selected animal); the eagleTelegraph warning, amber and pulsing, as its hunger nears the
      // hunt (so a player can see a hunt coming and act before it starts); Free Play's eagle
      // (redWhenHunting), red while it hunts; the field-guide selection or the player's species
      // toggle (ember default).
      const _mk = EntitySprites.markOf(this);
      const _warn = !_mk && this._telegraphing();
      const _olCol = _mk ? _mk.col
        : _warn ? HaastsEagle.WARN_COL
        : (this.redWhenHunting && this.hunting) ? [235, 45, 35]
        : (typeof highlightOutlineColor !== 'undefined')
          ? highlightOutlineColor(this.speciesKey, (this.config && this.config.highlightColor) || [255, 145, 90]) : null;
      const _olA = _mk ? _mk.alpha : _warn ? 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(this.animTime * 0.15)) : null;
      if (_olCol) EntitySprites.drawSpriteOutline(sprite, _eW, _eH, _olCol, _warn ? 7 : 6, _olA);
      image(sprite, 0, 0, _eW, _eH);

      pop();
    }
    // The bird it carries off, fading with it (Moa.render draws it only from here). Drawn over
    // the eagle, trailing toward its tail, so the player can see what it has taken: seen from
    // above, a chick truly under its body would be hidden. (Placed by the eagle, not where the
    // bird was last kept: the land holds a moa inside its edge, and the eagle flies on past it.)
    const held = this._carry && this._carry.held ? this._carry.prey : null;
    if (held && held.alive) {
      const v = this.vel, m = Math.hypot(v.x, v.y) || 1, back = this.wingspan * 0.4;
      push();
      if (fade < 1) drawingContext.globalAlpha *= fade;   // restored by pop()
      translate(this.pos.x - (v.x / m) * back, this.pos.y - (v.y / m) * back);
      if (!held.vel) scale(1.8);   // (an egg, drawn large enough to read in the talons)
      translate(-held.pos.x, -held.pos.y);
      held._drawCarried = true;
      held.render();
      held._drawCarried = false;
      pop();
    }
    if (this._away || this._carry || this._perch || this._chase) return;   // (on its errand: no rings or bars over a bird half gone)

    if (this.state === 'distracted') {
      fill(255, 200, 100);
      noStroke();
      textSize(7);
      textAlign(CENTER, CENTER);
      text("?", this.pos.x, this.pos.y - this.wingspan - 5);
    } else if (this.tutorialGraceTimer > 0 && this.hunting) {
      // Telegraphed strike during the tutorial grace window; the bird to drop the storm on.
      fill(255, 120, 80);
      noStroke();
      textSize(8);
      textAlign(CENTER, CENTER);
      text("!", this.pos.x, this.pos.y - this.wingspan - 5);
    } else if (this.state === 'relocating') {
      fill(150, 200, 255);
      noStroke();
      textSize(6);
      textAlign(CENTER, CENTER);
      text("→", this.pos.x, this.pos.y - this.wingspan - 2);
    }
    
    // (eagleTelegraph's amber warning is the sprite's outline, drawn with it above.)
    const _T = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS.eagleTelegraph : null;
    if (CONFIG.showHungerBars || _T) this.renderHungerBar();
  }

  // eagleTelegraph: whether the bird is giving away a hunt to come (its hunger near the hunt
  // threshold, not hunting yet): its outline shows amber (render).
  _telegraphing() {
    const _T = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) ? LEVEL_MECHANICS.eagleTelegraph : null;
    return !!_T && !this._away && !this._carry && !this._perch && !this._chase && !this.hunting && this.state !== 'resting' && this.state !== 'distracted' &&
      this.hunger >= (this._huntThreshEff ?? this.huntThreshold) - (_T.warnBelow ?? 10);
  }

  // How the bird is doing, in a few words (a chapter level's tap-to-inspect; Game._renderInspect).
  describe(game) {
    const thresh = this._huntThreshEff ?? this.huntThreshold;
    const h = this.hunger;
    const hungerWords = h < 25 ? 'well fed' : h < thresh - 10 ? 'getting peckish' : h < thresh ? 'hungry' : 'very hungry';
    const name = (k) => (game && game._freeplaySpeciesName) ? game._freeplaySpeciesName(k).toLowerCase() : (k || 'prey');
    let doing;
    if (this.state === 'resting') doing = 'resting after a meal';
    else if (this.state === 'distracted') doing = 'thrown off by the storm';
    else if (this.hunting && this.target) {
      const n = this.target.speciesKey ? name(this.target.speciesKey) : 'bird';
      doing = `hunting ${/^[aeiouāēīōū]/i.test(n) ? 'an' : 'a'} ${n}`;
    }
    else if (this.hunting) doing = 'looking for prey';
    else doing = 'circling its territory';
    return `Pouākai · ${hungerWords} · ${doing}`;
  }
  
  renderHungerBar() {
    const barWidth = 16;
    const barHeight = 2;
    const px = this.pos.x;
    const py = this.pos.y - 16;
    
    const hasTarget = this.target !== null;
    const isHunting = this.state === 'hunting';
    
    noStroke();
    
    // Background
    fill(50, 50, 50, 150);
    rect(px - 8, py, barWidth, barHeight, 1);
    
    // Hunger level
    const hungerPct = this.hunger / this.maxHunger;
    fill(100 + hungerPct * 100, 160 - hungerPct * 80, 120);
    rect(px - 8, py, barWidth * (1 - hungerPct), barHeight, 1);
    
    // State dot
    if (isHunting) {
      fill(hasTarget ? [255, 80, 80] : [255, 200, 80]);
      ellipse(px + 11, py + 1, 4, 4);
    } else if (this.state === 'relocating') {
      fill(100, 150, 255);
      ellipse(px + 11, py + 1, 4, 4);
    }
    
    // Search timer bar
    if (isHunting && !hasTarget && this.huntSearchTimer > 0) {
      fill(255, 200, 80, 150);
      rect(px - 8, py + 3, barWidth * (this.huntSearchTimer / this.huntSearchTimeout), 1, 0.5);
    }
    
    // Debug
    if (CONFIG.debugMode) {
      fill(200, 200, 200, 180);
      textSize(6);
      textAlign(CENTER, TOP);
      text(
        isHunting 
          ? (hasTarget ? 'HUNTING' : `SEARCH ${((this.huntSearchTimer / 60) | 0)}s`)
          : this.state.toUpperCase(), 
        px, py + 5
      );
    }
  }
}
// The bird a Pouākai is hunting right now is drawn with a pulsing red outline (Moa.render,
// Kereru.render), so the player can see whose life is at stake. The eagle names its quarry each
// step (Simulation.updateEagles sets _huntedBy); this checks the hunt is still on. Render only.
function huntedOutline(e) {
  const h = e && e._huntedBy;
  if (!h || !h.alive || !h.hunting || h.target !== e) return null;
  const t = (typeof millis === 'function') ? millis() : 0;
  return { col: [235, 40, 30], alpha: 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t / 130)) };
}
