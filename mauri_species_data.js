// ============================================
// SPECIES UI COLOURS
// The identifying UI colour of each focus species: its in-world highlight, its
// focus-species tile, and the frame + icon backing of every toolbar placeable meant
// for it (PLACEABLES[*].fauna). Kept mutually distinct because focus species share a
// year (kea / kākā beside the bush + upland moa). Two group keys cover tools that
// aren't for one species: `moa` (serves every moa) and `eagle` (acts on the eagle).
// ============================================
const SPECIES_UI_COLORS = {
  upland_moa:      [235, 238, 242],  // white
  little_bush_moa: [255, 215, 70],   // yellow
  kea:             [95, 210, 195],   // teal; the kea's blue-green flight feathers
  kaka:            [230, 85, 110],   // crimson; the kākā's red underwing
  kakapo:          [190, 240, 115],  // moss green
  kokako:          [250, 165, 80],   // orange; the South Island kōkako's wattle
  moa:             [200, 160, 115],  // tan; any moa
  eagle:           [255, 145, 90],   // ember; Haast's eagle
  mauri:           [110, 225, 140]   // the Mauri dial's green: a tool whose work feeds the mauri (toolColorKey)
};

// A fauna key's UI colour as [r,g,b], or the neutral UI green for an unknown/absent key.
function speciesUIColor(key) {
  return (key && SPECIES_UI_COLORS[key]) || [110, 170, 125];
}

// The colour key a toolbar tool is dressed in: its `colorway` where a level gives it one (Endless
// Simulation's Forest Seed and Rimu Scramble wear the Mauri dial's: what they grow counts toward
// the mast), else the fauna it is for.
function toolColorKey(def) {
  return def ? (def.colorway || def.fauna) : null;
}

// What a toolbar tool's hover card says of it (GameUI.renderToolTooltip): the first sentence of
// its description, with the next one too where the first is only a name or a few words
// ("Taramea.", "Sows a grove."). The rest of a long description is left out.
function toolTooltipLead(description) {
  const sentences = String(description || '').trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  let lead = sentences.shift() || '';
  if (lead.length < 24 && sentences.length) lead += ' ' + sentences.shift();
  return lead;
}

// ============================================
// SPECIES DATA DEFINITIONS
// All moa species and their characteristics
// ============================================

const MOA_SPECIES = {
  // ==========================================
  // UPLAND MOA (Megalapteryx didinus)
  // Small, forest-dwelling, cold-adapted
  // ==========================================
  upland_moa: {
    // The breeding year, where a level asks every moa to keep one (mechanics.moaCalendar, with
    // seasonalBirdBreeding: 'calendar'). optIn: without moaCalendar this species breeds as it
    // always has. One egg in summer, a hen laying again a year or two later; grown at three.
    calendar: { optIn: true, lay: 'summer', layFrom: 0.05, layTo: 0.75, clutch: [1, 1], maturityYears: 3, every: [1, 2], success: 1 },
    displayName: "Upland Moa",
    scientificName: "Megalapteryx didinus",
    spriteSet: 'upland',       // dedicated Moa/upland_walk art; renders untinted
    tint: null,                // Megalapteryx; rendered as-is (unused while spriteSet is set)
    highlightColor: SPECIES_UI_COLORS.upland_moa,  // player highlight
    description: "Small, hardy moa adapted to high-altitude forests",
    rarity: 'common',
    
    // Physical characteristics
    size: { min: 10, max: 12 },
    // Every male is the same size and every female 2 units bigger (moa hens were the larger
    // sex). Replaces the random size and the usual 10% sexual dimorphism (Moa.updateAge).
    sizeBySex: { male: 10, female: 12 },
    bodyColor: { r: [90, 110], g: [60, 75], b: [28, 40] },
    
    // Movement
    baseSpeed: 0.16,
    fleeSpeed: 0.25,
    maxForce: 0.02,
    
    // Survival
    maxHunger: 100,
    baseHungerRate: 0.02,
    hungerThreshold: 35,
    criticalHunger: 80,
    
    // Reproduction
    eggCooldownTime: 1100,
    securityTimeBase: 550,
    securityTimeVariation: 300,
    
    // Habitat preferences
    preferredElevation: { min: 0.35, max: 0.70 },
    temperatureTolerance: { cold: 0.8, heat: 0.5 },  // Good in cold
    
    // Behavior modifiers
    flockTendency: 0.8,    // How much they stick together
    curiosity: 0.6,        // Tendency to investigate new things
    flightiness: 0.7,      // How easily spooked
    
    // Seasonal adaptations
    seasonalModifiers: {
      summer: { hungerRate: 1.1, speed: 1.0 },
      autumn: { hungerRate: 1.0, speed: 1.0 },
      winter: { hungerRate: 0.8, speed: 0.9 }, // strongly cold-adapted
      spring: { hungerRate: 1.0, speed: 1.1 }
    }
  },
  
  // ==========================================
  // SOUTH ISLAND GIANT MOA (Dinornis robustus)
  // Largest moa species, plains dweller
  // ==========================================
  south_island_giant_moa: {
    displayName: "South Island Giant Moa",
    scientificName: "Dinornis robustus",
    // The breeding year (seasonalBirdBreeding: 'calendar'): one egg in spring, every two or
    // three years; bone growth rings say the young took many years to grow up.
    calendar: { lay: 'spring', layFrom: 0.2, layTo: 0.6, clutch: [1, 1], maturityYears: 8, every: [2, 3], success: 1 },
    tint: [170, 150, 130],     // Dinornis; desaturated brown
    highlightColor: [190, 140, 90],   // brown; player highlight
    // The outline scales with the sprite, and these are drawn big: a thinner one (source px;
    // the default is 6) keeps it in line with the other moa's.
    outlineThickness: 3.5,
    description: "Massive moa of the lowland plains, up to 3.6m tall",
    rarity: 'uncommon',
    
    size: { min: 12, max: 16 },
    bodyColor: { r: [100, 120], g: [75, 90], b: [45, 60] },
    
    baseSpeed: 0.15,      // Slower due to size
    fleeSpeed: 0.21,
    maxForce: 0.02,
    
    maxHunger: 140,       // Needs more food
    baseHungerRate: 0.03,
    hungerThreshold: 45,
    criticalHunger: 110,
    
    eggCooldownTime: 1200,  // Longer between eggs
    securityTimeBase: 1100,
    securityTimeVariation: 500,
    
    preferredElevation: { min: 0.15, max: 0.40 },
    temperatureTolerance: { cold: 0.4, heat: 0.7 },
    
    flockTendency: 0.5,    // More solitary
    curiosity: 0.4,
    flightiness: 0.5,      // Harder to scare due to size
    
    // Special: harder for eagles to catch
    eagleResistance: 0.3,  // 30% chance to resist attack
    
    seasonalModifiers: {
      summer: { hungerRate: 0.9, speed: 1.0 },
      autumn: { hungerRate: 1.0, speed: 1.0 },
      winter: { hungerRate: 1.2, speed: 0.8 },
      spring: { hungerRate: 1.0, speed: 1.0 }
    }
  },
  
  // ==========================================
  // NORTH ISLAND GIANT MOA (Dinornis novaezealandiae)
  // ==========================================
  north_island_giant_moa: {
    displayName: "North Island Giant Moa",
    scientificName: "Dinornis novaezealandiae",
    tint: [170, 150, 130],     // Dinornis; desaturated brown
    highlightColor: [190, 140, 90],   // brown; player highlight
    description: "Large moa of northern forests",
    rarity: 'uncommon',
    
    size: { min: 11, max: 14 },
    bodyColor: { r: [95, 115], g: [70, 85], b: [40, 55] },
    
    baseSpeed: 0.14,
    fleeSpeed: 0.3,
    maxForce: 0.02,
    
    maxHunger: 120,
    baseHungerRate: 0.05,
    hungerThreshold: 40,
    criticalHunger: 95,
    
    preferredElevation: { min: 0.18, max: 0.45 },
    temperatureTolerance: { cold: 0.5, heat: 0.6 },
    
    flockTendency: 0.6,
    curiosity: 0.5,
    flightiness: 0.55,
    
    eagleResistance: 0.2,
    
    seasonalModifiers: {
      summer: { hungerRate: 0.95, speed: 1.0 },
      autumn: { hungerRate: 1.0, speed: 1.0 },
      winter: { hungerRate: 1.15, speed: 0.85 },
      spring: { hungerRate: 1.0, speed: 1.05 }
    }
  },
  
  // ==========================================
  // EASTERN MOA (Emeus crassus)
  // Medium-sized, adaptable
  // ==========================================
  eastern_moa: {
    displayName: "Eastern Moa",
    scientificName: "Emeus crassus",
    tint: [190, 120, 60],      // emeid; saturated brown
    highlightColor: [205, 195, 120],  // wheat; player highlight
    description: "Adaptable medium-sized moa of varied habitats",
    rarity: 'common',
    
    size: { min: 8, max: 11 },
    bodyColor: { r: [85, 105], g: [65, 80], b: [35, 50] },
    
    baseSpeed: 0.2,
    fleeSpeed: 0.3,
    maxForce: 0.02,
    
    maxHunger: 95,
    baseHungerRate: 0.038,
    hungerThreshold: 32,
    criticalHunger: 75,
    
    preferredElevation: { min: 0.20, max: 0.55 },
    temperatureTolerance: { cold: 0.6, heat: 0.6 },  // Balanced
    
    flockTendency: 0.75,
    curiosity: 0.7,
    flightiness: 0.65,
    
    // Special: finds food more efficiently
    foragingBonus: 1.2,
    
    seasonalModifiers: {
      summer: { hungerRate: 1.0, speed: 1.0 },
      autumn: { hungerRate: 0.95, speed: 1.0 },  // Good at finding autumn food
      winter: { hungerRate: 1.05, speed: 0.95 },
      spring: { hungerRate: 0.95, speed: 1.05 }
    }
  },
  
  // ==========================================
  // STOUT-LEGGED MOA (Euryapteryx curtus)
  // ==========================================
  stout_legged_moa: {
    // The breeding year, where a level asks every moa to keep one (mechanics.moaCalendar, with
    // seasonalBirdBreeding: 'calendar'). optIn: without moaCalendar this species breeds as it
    // always has. The herd of the flats: an egg or two each spring; grown at two.
    calendar: { optIn: true, lay: 'spring', layFrom: 0, layTo: 0.9, clutch: [1, 2], maturityYears: 2, every: [1, 1], success: 1 },
    displayName: "Stout-legged Moa",
    scientificName: "Euryapteryx curtus",
    tint: [205, 170, 80],      // yellow-brown; distinct from the rust bush moa
    highlightColor: [235, 165, 70],   // orange; player highlight
    description: "Stocky moa with powerful legs, coastal to lowland",
    rarity: 'common',
    
    size: { min: 7, max: 10 },
    bodyColor: { r: [88, 108], g: [58, 73], b: [32, 45] },
    
    baseSpeed: 0.18,
    fleeSpeed: 0.35,  // Fast runner despite stocky build
    maxForce: 0.024,  // More agile
    
    maxHunger: 90,
    baseHungerRate: 0.042,
    hungerThreshold: 33,
    criticalHunger: 72,
    
    preferredElevation: { min: 0.12, max: 0.35 },
    temperatureTolerance: { cold: 0.5, heat: 0.7 },
    
    flockTendency: 0.85,
    curiosity: 0.5,
    flightiness: 0.75,
    
    seasonalModifiers: {
      summer: { hungerRate: 0.9, speed: 1.05 },
      autumn: { hungerRate: 1.0, speed: 1.0 },
      winter: { hungerRate: 1.1, speed: 0.9 },
      spring: { hungerRate: 1.0, speed: 1.0 }
    }
  },
  
  // ==========================================
  // HEAVY-FOOTED MOA (Pachyornis elephantopus)
  // ==========================================
  heavy_footed_moa: {
    // The breeding year, where a level asks every moa to keep one (mechanics.moaCalendar, with
    // seasonalBirdBreeding: 'calendar'). optIn: without moaCalendar this species breeds as it
    // always has. One egg in spring, every year or two; grown at three.
    calendar: { optIn: true, lay: 'spring', layFrom: 0.1, layTo: 0.8, clutch: [1, 1], maturityYears: 3, every: [1, 2], success: 1 },
    displayName: "Heavy-footed Moa",
    scientificName: "Pachyornis elephantopus",
    tint: [165, 168, 172],     // Pachyornis; grey
    highlightColor: [178, 184, 194],  // grey; player highlight
    description: "Robust moa with massive legs, lowland specialist",
    rarity: 'uncommon',
    
    size: { min: 10, max: 13 },
    bodyColor: { r: [105, 125], g: [78, 93], b: [50, 65] },
    
    baseSpeed: 0.14,
    fleeSpeed: 0.2,
    maxForce: 0.018,
    
    maxHunger: 130,
    baseHungerRate: 0.05,
    hungerThreshold: 42,
    criticalHunger: 100,
    
    preferredElevation: { min: 0.30, max: 0.44 },  // forest-edge competitor (lower forest band + top of flats)
    temperatureTolerance: { cold: 0.45, heat: 0.65 },
    
    flockTendency: 0.55,
    curiosity: 0.35,
    flightiness: 0.45,
    
    eagleResistance: 0.15,
    
    seasonalModifiers: {
      summer: { hungerRate: 0.95, speed: 0.9 },
      autumn: { hungerRate: 1.2, speed: 0.8 },
      winter: { hungerRate: 1.15, speed: 0.75 },
      spring: { hungerRate: 1.1, speed: 0.85 }
    }
  },
  
  // ==========================================
  // CRESTED MOA (Pachyornis australis)  
  // ==========================================
  crested_moa: {
    displayName: "Crested Moa",
    scientificName: "Pachyornis australis",
    tint: [165, 168, 172],     // Pachyornis; grey
    highlightColor: [178, 184, 194],  // grey; player highlight
    description: "Southern moa with distinctive head crest",
    rarity: 'rare',
    
    size: { min: 9, max: 12 },
    bodyColor: { r: [92, 112], g: [62, 77], b: [38, 52] },
    hasCrest: true,  // Visual flag for rendering
    crestColor: { r: [140, 160], g: [100, 120], b: [60, 80] },
    
    baseSpeed: 0.21,
    fleeSpeed: 0.3,
    maxForce: 0.02,
    
    maxHunger: 105,
    baseHungerRate: 0.044,
    hungerThreshold: 36,
    criticalHunger: 82,
    
    preferredElevation: { min: 0.25, max: 0.50 },
    temperatureTolerance: { cold: 0.7, heat: 0.5 },
    
    flockTendency: 0.7,
    curiosity: 0.8,  // More curious
    flightiness: 0.6,
    
    seasonalModifiers: {
      summer: { hungerRate: 1.05, speed: 1.0 },
      autumn: { hungerRate: 1.0, speed: 1.0 },
      winter: { hungerRate: 0.95, speed: 0.95 },
      spring: { hungerRate: 0.95, speed: 1.1 }
    }
  },
  
  // ==========================================
  // MANTELL'S MOA (Pachyornis geranoides)
  // ==========================================
  mantells_moa: {
    displayName: "Mantell's Moa",
    scientificName: "Pachyornis geranoides",
    tint: [165, 168, 172],     // Pachyornis; grey
    highlightColor: [178, 184, 194],  // grey; player highlight
    description: "North Island relative of the heavy-footed moa",
    rarity: 'uncommon',
    
    size: { min: 9, max: 11 },
    bodyColor: { r: [98, 118], g: [72, 87], b: [42, 57] },
    
    baseSpeed: 0.19,
    fleeSpeed: 0.3,
    maxForce: 0.021,
    
    maxHunger: 110,
    baseHungerRate: 0.046,
    hungerThreshold: 38,
    criticalHunger: 88,
    
    preferredElevation: { min: 0.18, max: 0.42 },
    temperatureTolerance: { cold: 0.55, heat: 0.6 },
    
    flockTendency: 0.65,
    curiosity: 0.55,
    flightiness: 0.55,
    
    seasonalModifiers: {
      summer: { hungerRate: 0.95, speed: 1.0 },
      autumn: { hungerRate: 1.0, speed: 1.0 },
      winter: { hungerRate: 1.1, speed: 0.9 },
      spring: { hungerRate: 1.0, speed: 1.0 }
    }
  },
  
  // ==========================================
  // LITTLE BUSH MOA (Anomalopteryx didiformis)
  // ==========================================
  little_bush_moa: {
    // The breeding year, where a level asks every moa to keep one (mechanics.moaCalendar, with
    // seasonalBirdBreeding: 'calendar'). optIn: without moaCalendar this species breeds as it
    // always has. One egg in spring, every year or two; grown at three.
    calendar: { optIn: true, lay: 'spring', layFrom: 0.1, layTo: 0.8, clutch: [1, 1], maturityYears: 3, every: [1, 2], success: 1 },
    displayName: "Little Bush Moa",
    scientificName: "Anomalopteryx didiformis",
    spriteSet: 'bush',         // dedicated LB_moa art; renders untinted
    spriteScale: 1.5,          // LB art drawn small; render at 1.5x
    tint: [190, 120, 60],      // emeid; saturated brown (unused while spriteSet is set)
    highlightColor: SPECIES_UI_COLORS.little_bush_moa,  // player highlight
    description: "Smallest moa, nimble forest dweller",
    rarity: 'common',
    
    size: { min: 5, max: 7 },
    bodyColor: { r: [82, 100], g: [55, 68], b: [25, 38] },
    
    baseSpeed: 0.15,       // Fastest moa
    fleeSpeed: 0.35,
    maxForce: 0.028,
    
    maxHunger: 70,        // Smallest needs least food
    baseHungerRate: 0.025,
    hungerThreshold: 28,
    criticalHunger: 58,
    
    eggCooldownTime: 690,  // Breeds faster
    securityTimeBase: 600,
    securityTimeVariation: 200,
    
    preferredElevation: { min: 0.22, max: 0.48 },
    temperatureTolerance: { cold: 0.65, heat: 0.55 },
    
    flockTendency: 0.9,    // Very social
    curiosity: 0.75,
    flightiness: 0.6,     // skittish
    
    // Fudged: harder to spot by eagles
    camouflage: 0.5,       // 50% chance eagle doesn't see

    // When migrating, biases toward dense forest. 0..1 weight in target scoring.
    forestAffinity: 0.8,
    
    seasonalModifiers: {
      summer: { hungerRate: 1.0, speed: 1.05 },
      autumn: { hungerRate: 0.95, speed: 1.0 },
      winter: { hungerRate: 1.0, speed: 0.95 },
      spring: { hungerRate: 0.9, speed: 1.1 }
    }
  }
};

// ==========================================
// EAGLE SPECIES
// ==========================================
const EAGLE_SPECIES = {
  haasts_eagle: {
    displayName: "Haast's Eagle",
    scientificName: "Hieraaetus moorei",
    description: "Largest known eagle, apex predator of moa",
    rarity: 'common',
    highlightColor: SPECIES_UI_COLORS.eagle,  // player highlight
    
    wingspan: { min: 20, max: 26 },
    
    baseSpeed: 0.4,
    huntSpeed: 1.2,
    maxForce: 0.05,
    
    maxHunger: 100,
    hungerRate: 0.02,
    huntThreshold: 5,
    
    huntRadius: 130,
    catchRadius: 12,
    
    patrolRadius: { min: 70, max: 100 },
    
    // Hunting preferences
    preferredPreySize: { min: 5, max: 12 },  // Optimal moa size
    largePenalty: 0.7,  // Multiplier for attacking larger moa
    
    restDuration: 180
  },
  
  // Could add young/old eagles, or regional variants
  young_haasts_eagle: {
    displayName: "Young Haast's Eagle",
    scientificName: "Hieraaetus moorei (juvenile)",
    description: "Inexperienced but energetic hunter",
    rarity: 'uncommon',
    highlightColor: SPECIES_UI_COLORS.eagle,  // player highlight
    
    wingspan: { min: 16, max: 20 },
    
    baseSpeed: 0.5,
    huntSpeed: 1.3,    // Faster but less accurate
    maxForce: 0.045,
    
    maxHunger: 90,
    hungerRate: 0.024, // Higher metabolism
    huntThreshold: 45, // Hunts when less hungry
    
    huntRadius: 100,   // Less experienced at spotting
    catchRadius: 10,   // Less accurate
    
    patrolRadius: { min: 50, max: 70 },
    
    preferredPreySize: { min: 5, max: 9 },
    largePenalty: 0.5,
    
    restDuration: 120  // Recovers faster
  }
};

// ==========================================
// REGISTRATION FUNCTION
// Call this during game initialization
// ==========================================
function registerAllSpecies() {
  // Register base animal types first
  REGISTRY.registerAnimalType('moa', {
    // Default moa config (can be empty, species will override)
  }, Moa);
  
  REGISTRY.registerAnimalType('eagle', {}, HaastsEagle);
  
  // Register all moa species
  for (const [key, config] of Object.entries(MOA_SPECIES)) {
    REGISTRY.registerSpecies(key, 'moa', config);
  }
  
  // Register all eagle species
  for (const [key, config] of Object.entries(EAGLE_SPECIES)) {
    REGISTRY.registerSpecies(key, 'eagle', config);
  }
  
  console.log('All species registered:', REGISTRY.getSummary());
}