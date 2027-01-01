// ============================================
// MAURI; FIELD GUIDE / ENCYCLOPEDIA
// The game's ecology, a page at a time: species (four short sections and a source each), plants,
// land, climate, concepts. A page opens to the left of the species list in the right-hand column
// (GameUI's species column), from a species' row, a link on another page, or E. Content is the
// ENCYCLOPEDIA array; pages cross-link via seeAlso. Available on every level.
// ============================================

// What helps a moa of any kind, for the `help` of their pages (see Species, below): a moa of the
// tops and the forest first, then one of the flats.
const _MOA_TIPS = {
  patotara:  { tool: 'patotara', text: "tap it three times for berries, a rich meal for any moa. Kea come for them too." },
  sky:       { tool: 'Storm', when: (x) => x.sky, text: "in Storms mode, set one over them. A Pouākai can't see moa under it." },
  storm:     { tool: 'Storm', when: (x) => !x.sky, text: "set it over them, or on a hunting Pouākai, to break off the hunt." },
  shelter:   { tool: 'shelter', text: "set it near them. A Pouākai can't see moa inside." },
  wharariki: { tool: 'wharariki', text: "plant it before winter. It stays green when better food is gone." },
  harakeke:  { tool: 'harakeke', text: "plant it before winter, for food and a little cover." },
  kawakawa:  { tool: 'kawakawa', text: "plant it where they are hungry." },
  waterhole: { tool: 'waterhole', text: "set it where they gather, to slow their hunger." },
  any:       { text: "Keep them near food, and out of a Pouākai's sight." }
};
const _moaTips = (...keys) => keys.map(k => _MOA_TIPS[k]);
const MOA_HELP = _moaTips('patotara', 'sky', 'storm', 'shelter', 'wharariki', 'harakeke', 'kawakawa', 'waterhole', 'any');
const MOA_HELP_LOW = _moaTips('wharariki', 'harakeke', 'sky', 'storm', 'shelter', 'patotara', 'kawakawa', 'waterhole', 'any');

const ENCYCLOPEDIA = [
  // ---- Species ---------------------------------------------------------------
  // The four sections of a species' page (PAGE_SECTIONS). `here`: the short answer, as
  // the game has it, first under the heading (left out where there is nothing to say). `fact`: under
  // it, smaller, what is known of the real bird, which can differ, from its page on New Zealand Birds
  // Online (`cite`, shown at the foot of the page and opened from there).
  // `help`: what the player can do for it, first things first: { tool, text, when }. A line with a
  // `tool` follows that tool's name and a colon, and shows only on a level that has that tool, one with a `when` only where it is true of the
  // level (GuideLevel), and one with neither only when there is room (HELP_LINES).
  { id: 'upland_moa', category: 'Moa', title: 'Upland Moa', maori: 'moa pukepuke', latin: 'Megalapteryx didinus',
    habitat: {
      here: "Lives in the Forest Refuge and the Subalpine Tussock above it.",
      fact: "Subalpine herbfield, tussock and mountain forest, up to about 2,000 m." },
    food: {
      here: "Speargrass, which other moa get little from.",
      fact: "Alpine herbs, beech leaves, and the flowers of flax and tree fuchsia." },
    help: [
      { tool: 'speargrass', when: (x) => x.founds('upland_moa'), text: "plant two side by side. Once upland moa come to feed, they found a nest there." },
      { tool: 'speargrass', when: (x) => !x.founds('upland_moa'), text: "plant it on open high ground, for a meal the other moa leave alone." },
      ...MOA_HELP
    ],
    quirk: {
      here: "Gets less hungry in winter, not more.",
      fact: "Feathers ran down its lower legs, and its long, slender toes may have been for walking on snow." },
    cite: { by: 'Szabo, M.J. 2013 [updated 2022]', name: 'Upland moa | moa pukepuke', slug: 'upland-moa' },
    seeAlso: ['favoured_plants', 'subalpine'] },

  { id: 'little_bush_moa', category: 'Moa', title: 'Little Bush Moa', maori: 'moariki', latin: 'Anomalopteryx didiformis',
    habitat: {
      here: "Lives in the Forest Refuge and the shrubland below it.",
      fact: "Lowland forest with a closed canopy." },
    food: {
      here: "Young lancewood, which other moa get little from.",
      fact: "Twigs and other tough browse, cut with a short, sharp bill." },
    help: [
      { tool: 'lancewood', when: (x) => x.founds('little_bush_moa'), text: "plant two side by side. Once bush moa come to feed, they found a nest there." },
      { tool: 'lancewood', when: (x) => !x.founds('little_bush_moa'), text: "plant it in or beside the forest, for a meal the other moa leave alone." },
      ...MOA_HELP
    ],
    quirk: {
      here: "Small enough that a hunting Pouākai overlooks it half the time.",
      fact: "The smallest moa, about as big as a turkey, yet it probably took up to 8 years to grow up." },
    cite: { by: 'Szabo, M.J. 2013 [updated 2022]', name: 'Little bush moa | moariki', slug: 'little-bush-moa' },
    seeAlso: ['favoured_plants', 'beech_refuge'] },

  { id: 'south_island_giant_moa', category: 'Moa', title: 'South Island Giant Moa', short: 'Giant Moa', maori: 'moa nunui', latin: 'Dinornis robustus',
    habitat: {
      here: "Roams the Glacial Flats, up to the forest's lower half.",
      fact: "Nearly everywhere, from coastal dunes to subalpine herbfield." },
    food: {
      here: "Whatever is green and close by.",
      fact: "Twigs, leaves, flowers, berries and seeds, from as high as 3.6 m." },
    help: MOA_HELP_LOW,
    quirk: {
      here: "Shrugs off about one Pouākai strike in three.",
      fact: "The tallest bird known. Females weighed nearly three times as much as males." },
    cite: { by: 'Szabo, M.J. 2013 [updated 2022]', name: 'South Island giant moa | moa nunui', slug: 'south-island-giant-moa' },
    seeAlso: ['glacial_flats', 'coexistence'] },

  { id: 'stout_legged_moa', category: 'Moa', title: 'Stout-legged Moa', maori: 'moa hakahaka', latin: 'Euryapteryx curtus',
    habitat: {
      here: "Roams the Glacial Outwash, the flats and the Frost Shrubland.",
      fact: "Open lowland forest, shrubs and grass, mostly in the drier country near the coast." },
    food: {
      here: "The coprosma, flax and tussock of the flats.",
      fact: "Leaves and fruit of trees, shrubs and herbs, more than woody twigs." },
    help: MOA_HELP_LOW,
    quirk: {
      here: "In Endless Simulation and the journey, lays every spring, and its chicks are grown at two.",
      fact: "Its windpipe looped for up to a metre, so its call was probably louder than most moa's." },
    cite: { by: 'Szabo, M.J. 2013 [updated 2022]', name: 'Stout-legged moa | moa hakahaka', slug: 'stout-legged-moa' },
    seeAlso: ['glacial_flats', 'coexistence'] },

  { id: 'heavy_footed_moa', category: 'Moa', title: 'Heavy-footed Moa', maori: 'moa waewae taumaha', latin: 'Pachyornis elephantopus',
    habitat: {
      here: "Lives in the Frost Shrubland and the lower forest.",
      fact: "Lowland forest, shrubland and wetland edges in the east." },
    food: {
      here: "Whatever is green, and a lot of it: no moa gets hungry faster.",
      fact: "Small branches, herbs and flax. Flax fibres were found among its gizzard stones." },
    help: MOA_HELP_LOW,
    quirk: {
      here: "Shrugs off about one Pouākai strike in seven.",
      fact: "The heaviest moa for its height, with a keen sense of smell. It may have been partly nocturnal." },
    cite: { by: 'Szabo, M.J. 2013 [updated 2022]', name: 'Heavy-footed moa | moa waewae taumaha', slug: 'heavy-footed-moa' },
    seeAlso: ['glacial_flats', 'beech_refuge'] },

  { id: 'crested_moa', category: 'Moa', title: 'Crested Moa', maori: 'moa koukou', latin: 'Pachyornis australis',
    habitat: {
      here: "Lives in the Forest Refuge and the shrubland below it.",
      fact: "Subalpine shrubland and grassland, such as on Mt Arthur and Mt Owen in northwest Nelson." },
    food: {
      here: "Whatever is green and close by.",
      fact: "What the real bird ate is unknown. No trace of its meals has been found." },
    help: [
      { tool: 'speargrass', text: "plant it for the upland moa, who then leave more of the rest for the crested moa." },
      ...MOA_HELP
    ],
    quirk: {
      fact: "The only moa thought to have had a crest. Its youngest bones date from about 1400 to 1440." },
    cite: { by: 'Szabo, M.J. 2013 [updated 2022]', name: 'Crested moa | moa koukou', slug: 'crested-moa' },
    seeAlso: ['subalpine', 'coexistence'] },

  { id: 'haasts_eagle', category: 'Birds', title: 'Pouākai', maori: "Haast's eagle, hōkioi", latin: 'Hieraaetus moorei',
    habitat: {
      here: "Hunts wherever South Island moa are.",
      fact: "The drier east, from the coast to the subalpine, diving on prey from high treetops and crags." },
    food: {
      here: "Whichever moa are most plentiful.",
      fact: "Moa, even full-grown giants. Perhaps geese and other large birds too." },
    help: [
      { when: (x) => x.M.eagleLife, text: "Keep about six moa for each grown Pouākai. With fewer, they don't lay." },
      { when: (x) => x.M.eagleLife, text: "Let it make some kills. A female lays only after two good meals." },
      { text: "Look after the moa. When they run short, the Pouākai starve." }
    ],
    quirk: {
      here: "Can't see moa under a storm.",
      fact: "The largest eagle known: a wingspan of up to 3 m, and claws as big as a tiger's." },
    cite: { by: 'Szabo, M.J. 2013 [updated 2026]', name: "Haast's eagle", slug: 'haasts-eagle' },
    seeAlso: ['predator_prey', 'glacial_cycles'] },

  { id: 'kea', category: 'Birds', title: 'Kea', maori: null, latin: 'Nestor notabilis',
    habitat: {
      here: "Roams the open tops. Cold winters bring it down into the forest.",
      fact: "Mountain forest, and the subalpine and alpine country next to it." },
    food: {
      here: "Pātōtara berries, and moa eggs that no one is guarding.",
      fact: "Almost anything: shoots, fruit, leaves, nectar, seeds, grubs, roots and carrion." },
    help: [
      { tool: 'patotara', text: "plant it on the tops, away from moa nests. Kea come a long way for the berries." },
      { tool: 'keaLure', text: "set it to gather the flock and feed it." },
      { when: (x) => x.M.fedClutch, text: "See that they eat well before winter, when they lay." },
      { text: "Leave plenty growing on the tops. Kea eat any plant there." }
    ],
    quirk: {
      here: "Raids moa nests, but moa standing round theirs can drive it off.",
      fact: "Highly intelligent, with a long, playful youth. It breeds in winter." },
    cite: { by: 'Kemp, J. 2013 [updated 2021]', name: 'Kea', slug: 'kea' },
    seeAlso: ['patotara', 'subalpine', 'kaka'] },

  { id: 'kaka', category: 'Birds', title: 'Kākā', maori: null, latin: 'Nestor meridionalis',
    habitat: {
      here: "Lives in the Forest Refuge. The flock moves to the nearest trees.",
      fact: "Podocarp and beech forest." },
    food: {
      here: "Grown rimu, beech and ferns.",
      fact: "All of it from trees: seeds, fruit, nectar, sap, honeydew and wood-boring insects." },
    help: [
      { tool: 'forestBoost', when: (x) => x.M.fedClutch, text: "sow it by the forest. A female with five of your trees close by raises the most chicks." },
      { tool: 'forestBoost', when: (x) => !x.M.fedClutch, text: "sow it by the forest. The whole flock comes to the new trees." },
      { text: "Keep the forest standing. Kākā feed nowhere else." }
    ],
    quirk: {
      here: "Nests best in a mast year, when the trees fruit together.",
      fact: "A skilled flier, usually heard before it is seen." },
    cite: { by: 'Moorhouse, R.J. 2013 [updated 2025]', name: 'Kākā | Kaka', slug: 'kaka' },
    seeAlso: ['beech_refuge', 'rimu', 'kea'] },

  { id: 'kakapo', category: 'Birds', title: 'Kākāpō', maori: null, latin: 'Strigops habroptilus',
    habitat: {
      here: "Walks the Forest Refuge.",
      fact: "Forest. It was once common throughout New Zealand." },
    food: {
      here: "Rimu fruit when there is any, and any plant when there isn't.",
      fact: "Only plants: leaves, buds, flowers, fern fronds, roots, fruit and seeds." },
    help: [
      { tool: 'rimuScramble', text: "shake down fruit in a mast year. Well-fed females lay." },
      { tool: 'shelter', text: "set it in the forest. Males without a place of their own settle there." },
      { tool: 'forestBoost', text: "sow it for more forest to feed in." },
      { text: "Keep the forest standing, and wait for a mast year." }
    ],
    quirk: {
      here: "Breeds only in a mast year.",
      fact: "It can't fly, but climbs trees. Males boom from bowls they dig in the ground." },
    cite: { by: 'Elliott, G.P. 2013 [updated 2025]', name: 'Kākāpō | Kakapo', slug: 'kakapo' },
    seeAlso: ['rimu', 'beech_refuge'] },

  { id: 'kokako', category: 'Birds', title: 'Kōkako', maori: 'South Island kōkako, kōkā', latin: 'Callaeas cinereus',
    habitat: {
      here: "Lives in the Forest Refuge, each with ground of its own.",
      fact: "Beech, rātā, kāmahi and rimu forest, from the coast to the treeline." },
    food: {
      here: "Grown rimu, beech and ferns.",
      fact: "Leaves and fruit, such as karamū and other coprosmas." },
    help: [
      { tool: 'forestBoost', when: (x) => x.M.fedClutch, text: "sow it by the forest. A female with five of your trees close by raises the most chicks." },
      { tool: 'forestBoost', when: (x) => !x.M.fedClutch, text: "sow it by the forest. More trees mean room for more territories." },
      { text: "Keep the forest wide. Kōkako don't share their ground." }
    ],
    quirk: {
      fact: "It hops and bounds more than it flies, and sings one of the slowest songs of any songbird. The last accepted sighting was near Reefton in 2007." },
    cite: { by: 'Szabo, M.J. 2013 [updated 2022]', name: 'South Island kokako | kōkā', slug: 'south-island-kokako' },
    seeAlso: ['beech_refuge', 'rimu'] },

  // ---- Plants ----------------------------------------------------------------
  { id: 'beech', category: 'Plants', title: 'Beech', subtitle: 'Tawhai · Nothofagus/Fuscospora', art: 'beech',
    body: [
      "Evergreen canopy trees that dominate southern forest, from the lowlands to the",
      "treeline and onto poor soils where other trees fail. Some years, cued by a warm",
      "previous summer, the forest sets a heavy synchronised 'mast' seed crop."
    ], seeAlso: ['beech_refuge', 'winter_food'] },

  { id: 'tussock', category: 'Plants', title: 'Snow Tussock', subtitle: 'Chionochloa', art: 'tussock',
    body: [
      "Large snow-grasses that dominate the grasslands above the treeline, long-lived",
      "and slow-growing on cold, poor ground. The coarse foliage is low in nutrients,",
      "and in occasional mast years they flower heavily."
    ], seeAlso: ['winter_food', 'subalpine'] },

  { id: 'rimu', category: 'Plants', title: 'Rimu', subtitle: 'Podocarp', art: 'rimu',
    body: [
      "A tall, slow-growing podocarp that emerges above the lowland conifer-broadleaf",
      "forest, long-lived and weeping-leaved when young. In some years it carries bright",
      "fleshy fruit through summer and autumn, prized by kererū and kākāpō."
    ], seeAlso: ['winter_food', 'kereru'] },

  { id: 'favoured_plants', category: 'Plants', title: 'Lancewood & Speargrass', subtitle: 'Horoeka · Taramea', art: 'speargrass',
    body: [
      "Two tough, browse-resistant plants of the open country. Lancewood (horoeka)",
      "spends its early years as a single stem hung with long, hard, downward-angled",
      "leaves, widely read as a defence against moa browsing. Speargrass (taramea)",
      "forms a stiff rosette of sharp, spine-tipped leaves in tussock and rocky ground."
    ], seeAlso: ['coexistence', 'winter_food'] },

  // ---- Biomes ----------------------------------------------------------------
  { id: 'patotara', category: 'Plants', title: 'Pātōtara', subtitle: 'Leucopogon fraseri · dwarf mingimingi', art: 'patotara',
    body: [
      "A low, prickly shrub of the tussock tops and dry slopes, hugging the ground against the",
      "wind. In summer it carries small, sweet orange berries that birds and moa seek out;",
      "by winter the berries are gone and only the hard foliage is left.",
      "",
      "Kea, the alpine parrots, come a long way for the berries. A kea at a moa nest will try",
      "for an egg, but not with moa standing round it: together, the moa drive a kea off."
    ], seeAlso: ['kea', 'subalpine', 'upland_moa'] },

  // (The quotation: C. J. Burrows, "Alpine Grasslands", in G. A. Knox (ed.), The Natural History of
  // Canterbury (Reed, 1969), p. 137, its bracketed asides cut. The last paragraph: Winkworth et al.
  // 2005, as told in Winkworth 2009. See ALPINE_FLORA.md. One line here is one paragraph: `paras`.)
  { id: 'alpine_plants', category: 'Plants', title: 'Alpine Plants', subtitle: 'Mats, cushions & mountain daisies', art: 'vegetable_sheep', paras: true,
    body: [
      "Above the forest, plants stay low: tussock and spiny rosettes, then mats and tight woolly " +
      "cushions pressed to the rock, out of the wind. Most grow nowhere else on earth.",
      "",
      "\"Altogether our alpine flora ... and consequently our vegetation, is distinct, with its closest " +
      "links in the Sub-antarctic, the Australian Alps ... and more remote relationships with the floras " +
      "of the mountains of New Guinea ... and South America.\"",
      "C. J. Burrows, Natural History of Canterbury (1969)",
      "",
      "Genetics has since traced where many of them began: in the Northern Hemisphere or southern " +
      "South America, reaching these islands within the last 15 million years or so."
    ], seeAlso: ['subalpine', 'tussock', 'glacial_cycles'] },

  { id: 'beech_refuge', category: 'Land', title: 'The Forest Refuge', subtitle: 'A glacial-age haven',
    body: [
      "During the last glacial, tall forest collapsed across most of the South Island;",
      "but northwest Nelson and the Karamea coast kept small pockets of beech alive.",
      "These 'micro-refugia' are why forest could spread again when the ice retreated.",
      "",
      "On this map the forest band IS that refuge: thin, contested, and the one reliable",
      "winter larder. In a deep glacial the treeline creeps down and the band narrows."
    ], seeAlso: ['winter_food', 'glacial_cycles', 'beech'] },

  { id: 'glacial_flats', category: 'Land', title: 'Glacial Flats & Shrubland', subtitle: 'Outwash country',
    body: [
      "Open, frost-prone lowland; outwash gravels, tussock and hardy divaricating",
      "shrubs (coprosma, matagouri). Rich enough in the warm seasons, it freezes hard",
      "in winter and greens late in spring."
    ], seeAlso: ['stout_legged_moa', 'winter_food'] },

  { id: 'subalpine', category: 'Land', title: 'Subalpine Tussock', subtitle: 'Above the forest',
    body: [
      "Snow tussock, dracophyllum (inaka) and cushion herbs above the treeline; the",
      "upland moa's summer country. The snow line drops into it in winter, and drops",
      "further in every deepening glacial."
    ], seeAlso: ['upland_moa', 'tussock', 'alpine_plants'] },

  // ---- Climate & concepts ----------------------------------------------------
  { id: 'glacial_cycles', category: 'Climate', title: 'Glacial Cycles', subtitle: 'Ice ages come in waves',
    body: [
      "The ice ages came in waves. Long cold glacials broke against shorter warm",
      "interglacials, and over the last million years the cold peaks grew deeper each",
      "time. Beech recovered from a glacial faster than the slow podocarps, so it came",
      "to dominate later on, while the podocarps kept their hold on the wetter west.",
      "",
      "Free Play folds all of that into your run. The climate swings between glacial and",
      "interglacial years, each glacial biting a little harder than the last, until the",
      "land can no longer keep the flock fed. The warm years are your chance to rebuild."
    ], seeAlso: ['winter_food', 'beech_refuge'] },

  { id: 'winter_food', category: 'Climate', title: 'Why Winter Starves', subtitle: 'Food, not bare ground',
    body: [
      "Almost all of New Zealand's plants are evergreen. Beech, tussock and the hardy",
      "shrubs hold their leaves right through the year, so a glacial winter here doesn't",
      "strip the land back to bare ground. It leaves standing food with nothing left in",
      "it: the fruit and berries finish, new growth stops, frost toughens the old leaves.",
      "",
      "So a moa's problem in winter is never finding a plant, but finding one still worth",
      "eating. As the climate deepens, only the best evergreen browse keeps any value,",
      "and the forest refuge becomes the lifeline."
    ], seeAlso: ['beech_refuge', 'beech', 'tussock'] },

  { id: 'coexistence', category: 'Concepts', title: 'How Many Moa Coexist', subtitle: 'Niches & favoured plants',
    body: [
      "Several moa species shared this land by not competing head-on. Each kept to its",
      "own band of country and its own foods: the upland moa worked the tough subalpine",
      "tops, the little bush moa the dense forest, the stout-legged moa the eastern",
      "lowlands. Where their ranges met, a browse-resistant favoured plant let a weaker",
      "forest specialist hold on beside a dominant browser. The one patch they all",
      "contend for is the forest refuge, and crowding it hurts everyone."
    ], seeAlso: ['favoured_plants', 'beech_refuge'] },

  { id: 'predator_prey', category: 'Concepts', title: 'Predator & Prey', subtitle: 'Eagles lag the moa',
    body: [
      "No one sets the eagle numbers by hand. Each bird feeds or starves and breeds on",
      "its own, so the classic predator-prey lag falls out on its own: the eagles climb",
      "a season behind a moa boom, then crash behind the moa again when a hard winter",
      "thins the flock."
    ], seeAlso: ['haasts_eagle'] },

  { id: 'mauri', category: 'Concepts', title: 'Mauri', subtitle: 'The life force you spend',
    body: [
      "Mauri is life force, and it is your currency as kaitiaki, the guardian of this",
      "land. A healthy, balanced ecosystem earns it for you, and you spend it from the",
      "palette to feed, shelter and draw the moa. The mauri you bank in the warm years is",
      "what pays for surviving the cold ones."
    ], seeAlso: ['favoured_plants'] }
];

// Fast lookup by id (for seeAlso navigation).
const ENCYCLOPEDIA_BY_ID = {};
for (const e of ENCYCLOPEDIA) ENCYCLOPEDIA_BY_ID[e.id] = e;

// The page of a species key (a young Pouākai's is the Pouākai's), or null.
function guidePageOf(key) {
  if (!key) return null;
  return ENCYCLOPEDIA_BY_ID[key] || (key.indexOf('haasts_eagle') !== -1 ? ENCYCLOPEDIA_BY_ID.haasts_eagle : null);
}

// A species' own colour (its world highlight, its row in the list, its page).
function speciesColour(key) {
  const reg = typeof REGISTRY !== 'undefined' && REGISTRY.getSpecies ? REGISTRY.getSpecies(key) : null;
  const cfg = (typeof MOA_SPECIES !== 'undefined' && MOA_SPECIES[key]) || (typeof EAGLE_SPECIES !== 'undefined' && EAGLE_SPECIES[key]) || (reg && reg.config) || {};
  return cfg.highlightColor || [255, 235, 120];
}

// Highlight colour for the guide's selected species: [r,g,b] to outline in the
// world (via EntitySprites.drawSpriteOutline), or null.
const GUIDE_OUTLINE_COLOR = [150, 255, 130];
function guideOutlineColor(speciesKey) {
  if (!speciesKey || typeof game === 'undefined' || !game || !game.encyclopedia) return null;
  const enc = game.encyclopedia;
  if (!enc.shown || enc.viewMode !== 'page') return null;   // only while its page is showing
  const entry = ENCYCLOPEDIA[enc.index];
  return entry && guidePageOf(speciesKey) === entry ? GUIDE_OUTLINE_COLOR : null;
}

// In-world highlight colour for an animal sprite: [r,g,b] or null. The guide's
// selection (green) overrides the player's SPECIES_HIGHLIGHT toggle colour.
function highlightOutlineColor(speciesKey, highlightColor) {
  const g = guideOutlineColor(speciesKey);
  if (g) return g;
  if (typeof SPECIES_HIGHLIGHT !== 'undefined' && SPECIES_HIGHLIGHT.has(speciesKey))
    return highlightColor || [255, 235, 120];
  return null;
}

// The four sections of a species' page, in order.
const PAGE_SECTIONS = [
  { id: 'habitat', title: 'Preferred habitat' },
  { id: 'food', title: 'Favourite food' },
  { id: 'help', title: 'How to help' },
  { id: 'quirk', title: 'Special quirk' }
];
const HELP_LINES = 3;   // the most lines "How to help" shows

// The level as a page's `help` asks about it.
function guideLevel(g) {
  const M = (typeof LEVEL_MECHANICS !== 'undefined' && LEVEL_MECHANICS) || {}, L = g.currentLevel || {};
  const now = g.activePlaceables || {}, sky = typeof STORM_SKY !== 'undefined' && STORM_SKY.on();
  // (An endless level's toolbar changes with the year, so all its tools count, marked while they
  // are away. Elsewhere only what the player has now, so a tool still to come isn't given away.)
  const all = L.endless ? Object.assign({}, L.availablePlaceables, now) : now;
  return {
    M, sky,
    has: (k) => k in all || (k === 'Storm' && sky),
    now: (k) => k in now || (k === 'Storm' && sky),
    // Whether two patches of its favoured plant found this moa a nest just now.
    founds: (k) => { const w = g.simulation && g.simulation.moaNestingWatch; return !!w && w.speciesKey === k; }
  };
}

// The guide's one open page (or the index of them all). It doesn't pause the game. GameUI says
// where it goes (render) and passes it its clicks.
class Encyclopedia {
  constructor() { this.reset(); }

  // As a level begins: shut, at the first page.
  reset() {
    this.open = false;
    this.viewMode = 'page';  // 'page' | 'all' (the index)
    this.index = 0;          // the page (ENCYCLOPEDIA)
    this.scroll = 0;
    this._panelRect = null;  // where it was last drawn
    this._hits = [];         // what on it can be pressed: { x, y, w, h, act, round }, canvas px
    this._t = 0;             // 0..1, as it slides out
    this._drag = null;
    this._lay = null;
  }

  // On screen: open, and not slid away with the rest of the right-hand column.
  get shown() {
    if (!this.open || typeof game === 'undefined' || !game) return false;
    if (game.state !== GAME_STATE.PLAYING && game.state !== GAME_STATE.PAUSED) return false;
    return !(game.ui && game.ui.columnShut) && !this._blackedOut(game);
  }
  // (The screen is black, or on its way there or back: a module's opening or ending.)
  _blackedOut(g) { const f = g._screenFade; return !!f && (f.a > 0 || f.to > 0); }

  // (The player's own doing, by E: it sounds. close() on its own is also the game putting the
  // guide away, which stays silent.)
  toggle(game) {
    const was = this.shown;
    touchSound(was ? 'guideClose' : 'guideOpen');
    was ? this.close() : this.openGuide(game);
  }
  openGuide(game) {
    if (game && game.ui && game.ui.showColumn) game.ui.showColumn();   // (first: it shuts a page left open when the column was)
    if (!this.open) this._t = 0;
    this.open = true;
  }
  close() { this.open = false; this._panelRect = null; this._drag = null; }

  select(idOrIndex) {
    const i = typeof idOrIndex === 'string' ? ENCYCLOPEDIA.indexOf(guidePageOf(idOrIndex)) : idOrIndex;
    if (i >= 0 && i < ENCYCLOPEDIA.length) this.index = i;
    this.viewMode = 'page';
    this.scroll = 0;
  }

  // The id of the page on screen, or null.
  get page() { return this.shown && this.viewMode === 'page' ? ENCYCLOPEDIA[this.index].id : null; }

  // Returns true only for keys it consumes, so gameplay keys still reach the game.
  handleGlobalKey(k, game) {
    if (!game || (game.state !== GAME_STATE.PLAYING && game.state !== GAME_STATE.PAUSED)) return false;
    if (k === 'e' || k === 'E') { if (!this._blackedOut(game)) this.toggle(game); return true; }
    // (Graphics Settings, over everything, closes first.)
    if (k !== 'Escape' || !this.shown || (typeof VIEW_ANGLE !== 'undefined' && VIEW_ANGLE.open)) return false;
    touchSound('guideClose');
    this.close();
    return true;
  }

  pointerOverPanel(mx, my) { return this.shown && !!this._panelRect && this._hit(this._panelRect, mx, my); }

  handleWheel(delta) { if (this.shown) this.scroll += delta * 0.5; }   // (kept in bounds as it draws)

  // A press inside the page (GameUI has checked that it is).
  handleClick(mx, my) {
    const h = this._hits.find(h => this._hit(h, mx, my));
    if (h) h.act();
    else this._drag = { y: my, from: this.scroll };
    return true;
  }

  _hit(r, mx, my) { return mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h; }

  _go(id) { touchSound('page'); if (id) this.select(id); else { this.viewMode = 'all'; this.scroll = 0; } }

  // ---- Laying a page out ----------------------------------------------------------------------------
  // A page is two lists of things to draw, its head (which stays put) and its body (which scrolls if
  // it must), each { ops, h, hits }, worked out once and kept until what it says would change.

  _wrap(s, w) {
    const out = [];
    let line = '';
    for (const word of s.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (line && textWidth(t) > w) { out.push(line); line = word; } else line = t;
    }
    if (line) out.push(line);
    return out;
  }

  // Adds `s`, wrapped to `w`, to a list; returns the y under it.
  _para(L, s, x, y, w, size, col, lead = 1.3) {
    textSize(size);
    for (const line of this._wrap(s, w)) { L.ops.push({ s: line, x, y, size, col }); y += size * lead; }
    return y;
  }

  // Adds a row (or rows) of links: [label, page id, or null for the index].
  _chips(L, links, x, y, w) {
    const h = 28;
    let cx = x;
    textSize(13);
    for (const [label, id] of links) {
      const cw = textWidth(label) + 24;
      if (cx > x && cx + cw > x + w) { cx = x; y += h + 8; }
      L.ops.push({ chip: label, x: cx, y, w: cw, h, all: !id });
      L.hits.push({ x: cx, y, w: cw, h, r: h / 2, act: () => this._go(id) });
      cx += cw + 8;
    }
    return y + h;
  }

  _layPage(e, w, g) {
    const C = GUIDE_COLOURS, pad = 22, head = { ops: [], hits: [], h: 0 }, body = { ops: [], hits: [], h: 0 };
    push();
    textStyle(NORMAL);
    if (!e) {
      head.ops.push({ s: 'Field Guide', x: pad, y: 20, size: 34, col: C.head, title: true });
      head.h = 72;
      let y = 0;
      for (const cat of [...new Set(ENCYCLOPEDIA.map(p => p.category))]) {
        body.ops.push({ s: cat, x: pad, y, size: 20, col: C.head, title: true });
        y = this._chips(body, ENCYCLOPEDIA.filter(p => p.category === cat).map(p => [p.title, p.id]), pad, y + 30, w - pad * 2) + 18;
      }
      body.h = y;
      pop();
      return { head, body };
    }

    // The head: a picture on a disc, the names, and (a species') its highlight switch.
    const art = !!(e.latin || e.art), hc = e.latin ? speciesColour(e.id) : C.head, r = 48, tx = art ? pad + r * 2 + 18 : pad;
    if (art) head.ops.push({ portrait: e, x: pad + r, y: 16 + r, r, col: hc });
    push();
    textFont(FreckleFace);
    let size = 34;
    textSize(size);
    while (size > 20 && textWidth(e.title) > w - tx - 46) textSize(--size);
    pop();
    head.ops.push({ s: e.title, x: tx, y: 14 + (34 - size) * 0.5, size, col: hc, title: true });
    let ny = 53;
    for (const s of e.latin ? [e.maori, e.latin] : [e.subtitle]) if (s) ny = this._para(head, s, tx, ny, w - tx - pad, 14, C.dim);
    if (e.latin) {
      const bw = 142, bh = 28, y = Math.max(ny + 3, 84);
      head.ops.push({ lit: e.id, x: tx, y, w: bw, h: bh, col: hc });
      head.hits.push({ x: tx, y, w: bw, h: bh, r: bh / 2, act: () => g.ui.toggleHighlight(e.id) });
      ny = y + bh;
    }
    head.h = Math.max(ny, art ? 16 + r * 2 : 0) + 14;

    let y = 0;
    const ix = pad + 32, iw = w - ix - pad, SIZE = 15;
    if (e.latin) {
      for (const sec of PAGE_SECTIONS) {
        body.ops.push({ icon: sec.id, x: pad + 11, y: y + 11, col: hc });
        body.ops.push({ s: sec.title, x: ix, y: y - 1, size: 21, col: C.head, title: true });
        y += 28;
        if (sec.id === 'help') y = this._layHelp(body, e, ix, y, iw, SIZE, g);
        else {
          const d = e[sec.id];
          if (d.here) y = this._para(body, d.here, ix, y, iw, 16, C.lead) + 3;
          y = this._para(body, d.fact, ix, y, iw, 14, C.fact);
        }
        y += 11;
      }
      // Where the facts are from: the page itself opens in a new tab.
      const top = y;
      y = this._para(body, `Facts: ${e.cite.by}. ${e.cite.name}. In Miskelly, C.M. (ed.) New Zealand Birds Online. www.nzbirdsonline.org.nz`, pad + 12, y + 9, w - pad * 2 - 46, 12, C.dim, 1.35) + 7;
      body.ops.unshift({ box: true, x: pad, y: top, w: w - pad * 2, h: y - top });
      body.ops.push({ out: true, x: w - pad - 20, y: (top + y) / 2 });
      body.hits.push({ x: pad, y: top, w: w - pad * 2, h: y - top, r: 8, act: () => {
        touchSound('confirm');
        window.open(`https://www.nzbirdsonline.org.nz/species/${e.cite.slug}`, '_blank', 'noopener');
      } });
      y += 14;
    } else {
      // (A body's lines are joined up into paragraphs, a blank one between each; or, `paras`, each
      // line is a paragraph as it stands.)
      const paras = e.paras ? e.body.filter(Boolean) : e.body.join('\n').split(/\n\s*\n/).map(p => p.replace(/\n/g, ' ').trim()).filter(Boolean);
      for (const p of paras) y = this._para(body, p, pad, y, w - pad * 2, 16, C.ink, 1.36) + 12;
      y += 4;
    }
    y = this._chips(body, [...(e.seeAlso || []).filter(id => ENCYCLOPEDIA_BY_ID[id]).map(id => [ENCYCLOPEDIA_BY_ID[id].title, id]), ['All pages', null]], pad, y, w - pad * 2);
    body.h = y + 14;
    pop();
    return { head, body };
  }

  // The lines of "How to help": what can be done now, in the page's order; short of two of those, a
  // tool that is away just now; and short of two still, the line that is always true.
  helpFor(e, g) {
    const x = guideLevel(g), ok = e.help.filter(h => (!h.when || h.when(x)) && (!h.tool || (x.has(h.tool) && typeof PLACEABLES !== 'undefined' && PLACEABLES[h.tool])));
    const always = (h) => !h.tool && !h.when, away = (h) => !!h.tool && !x.now(h.tool);
    const out = ok.filter(h => !always(h) && !away(h)).slice(0, HELP_LINES);
    for (const h of [...ok.filter(away), ...ok.filter(always)]) if (out.length < 2) out.push(h);
    return out.map(h => ({ text: h.text, tool: h.tool, away: away(h) }));
  }
  _layHelp(L, e, x, y, w, size, g) {
    const C = GUIDE_COLOURS;
    for (const h of this.helpFor(e, g)) {
      const top = y, tx = x + 40, def = h.tool ? PLACEABLES[h.tool] : null, i = L.ops.length;
      y = this._para(L, def ? `${def.name}: ${h.text}${h.away ? ' (Not on the toolbar now.)' : ''}` : h.text, tx, y, w - 40, size, h.away ? C.dim : C.ink);
      if (def && !h.away) L.ops.push(Object.assign({}, L.ops[i], { s: def.name + ':', col: C.game }));   // (its name again, over itself, in colour)
      L.ops.push({ tool: def, x: x + 15, y: top + Math.max(17, (y - top) / 2 - 1), away: h.away });
      y = Math.max(y, top + 34) + 6;
    }
    return y - 6;
  }

  // ---- Drawing it -----------------------------------------------------------------------------------

  // The page, its right edge at `right`, no taller than maxH. Returns where it is.
  render(ui, { right, y, w, maxH }) {
    const g = ui.game, e = this.viewMode === 'page' ? ENCYCLOPEDIA[this.index] : null;
    const lit = e && e.latin && typeof SPECIES_HIGHLIGHT !== 'undefined' && SPECIES_HIGHLIGHT.has(e.id);
    const help = e && e.latin ? this.helpFor(e, g).map(h => h.text.length + (h.tool || '') + (h.away ? '-' : '')).join() : '';
    const pic = e ? !!ui.speciesPicture(e.latin ? e.id : null, e.art) : false;
    const sig = `${e ? e.id : 'all'}|${w}|${lit ? 1 : 0}${pic ? 1 : 0}|${help}|${HudCache._fontGen}`;
    if (!this._lay || this._lay.sig !== sig) this._lay = Object.assign({ sig }, this._layPage(e, w, g));
    const { head, body } = this._lay, h = Math.min(maxH, head.h + body.h), room = h - head.h, x = right - w;

    if (this._drag) { if (mouseIsPressed) this.scroll = this._drag.from + this._drag.y - mouseY; else this._drag = null; }
    this.scroll = Math.max(0, Math.min(body.h - room, this.scroll));
    this._t += (1 - this._t) * hudEase(60);
    if (this._t > 0.99) this._t = 1;

    this._panelRect = { x, y, w, h };
    const at = (L, dy, y0, y1) => L.hits.map(b => ({ x: x + b.x, y: Math.max(y0, dy + b.y), w: b.w, h: Math.min(y1, dy + b.y + b.h) - Math.max(y0, dy + b.y), r: b.r, act: b.act })).filter(b => b.h > 6);
    const shut = { x: x + w - 44, y: y + 10, w: 34, h: 34, r: 17, act: () => { touchSound('guideClose'); this.close(); } };
    this._hits = [shut, ...at(head, y, y, y + head.h), ...at(body, y + head.h - this.scroll, y + head.h, y + h)];

    push();
    translate((1 - this._t) * 70, 0);
    drawingContext.globalAlpha = this._t;
    fill(25, 35, 30, 248); stroke(60, 90, 70); strokeWeight(1.5);
    rect(x, y, w, h, 14);
    noStroke();
    HudCache.draw('guideHead', x, y, w, head.h, sig, () => this._paint(head, x, y, ui));
    drawingContext.save();
    drawingContext.beginPath();
    drawingContext.rect(x, y + head.h, w, room - 2);
    drawingContext.clip();
    translate(0, -this.scroll);
    HudCache.draw('guideBody', x, y + head.h, w, body.h, sig, () => this._paint(body, x, y + head.h, ui));
    translate(0, this.scroll);
    drawingContext.restore();
    if (body.h > room + 1) {   // a scroll bar
      const bh = Math.max(30, room * room / body.h), by = y + head.h + (room - bh - 8) * this.scroll / (body.h - room);
      fill(110, 150, 124, 150);
      rect(x + w - 9, by, 4, bh, 2);
    }
    const hov = this._hits.find(b => this._hit(b, mouseX, mouseY));
    if (hov) { noFill(); stroke(200, 240, 210); strokeWeight(1.5); rect(hov.x, hov.y, hov.w, hov.h, hov.r); }
    stroke(hov === shut ? [225, 245, 230] : [150, 172, 158]); strokeWeight(2.5);
    const cx = shut.x + 17, cy = shut.y + 17;
    line(cx - 6, cy - 6, cx + 6, cy + 6); line(cx - 6, cy + 6, cx + 6, cy - 6);
    pop();
    return this._panelRect;
  }

  _paint(L, x, y, ui) {
    push();
    translate(x, y);
    textAlign(LEFT, TOP);
    for (const o of L.ops) {
      noStroke();
      if (o.s != null) {
        fill(o.col);
        push();
        if (o.title) textFont(FreckleFace);
        textSize(o.size);
        text(o.s, o.x, o.y);
        pop();
      } else if (o.portrait) {
        const c = o.col;
        fill(c[0] * 0.3 + 10, c[1] * 0.3 + 14, c[2] * 0.3 + 12);
        stroke(c[0], c[1], c[2], 150); strokeWeight(2);
        circle(o.x, o.y, o.r * 2);
        noStroke();
        ui.drawSpeciesPicture(o.portrait.latin ? o.portrait.id : null, o.x, o.y, o.r * 1.42, 255, o.portrait.art);
      } else if (o.lit) {
        const on = SPECIES_HIGHLIGHT.has(o.lit), c = o.col;
        fill(on ? [c[0] * 0.32, c[1] * 0.32, c[2] * 0.32] : [34, 50, 41]);
        stroke(on ? c : [70, 110, 80]); strokeWeight(on ? 2 : 1);
        rect(o.x, o.y, o.w, o.h, o.h / 2);
        noStroke(); fill(on ? c : GUIDE_COLOURS.dim);
        circle(o.x + 17, o.y + o.h / 2, 9);
        fill(on ? [236, 246, 238] : GUIDE_COLOURS.ink);
        textAlign(LEFT, CENTER); textSize(13);
        text(on ? 'Highlighted' : 'Highlight', o.x + 30, o.y + o.h / 2);
        textAlign(LEFT, TOP);
      } else if (o.chip) {
        fill(o.all ? [28, 40, 33] : [40, 60, 49]); stroke(70, 110, 80); strokeWeight(1);
        rect(o.x, o.y, o.w, o.h, o.h / 2);
        noStroke(); fill(GUIDE_COLOURS.head); textAlign(LEFT, CENTER); textSize(13);
        text(o.chip, o.x + 12, o.y + o.h / 2);
        textAlign(LEFT, TOP);
      } else if (o.box) { fill(18, 27, 22); rect(o.x, o.y, o.w, o.h, 8); }
      else if (o.out) this._iconOut(o.x, o.y);
      else if (o.icon) this._sectionIcon(o.icon, o.x, o.y, o.col);
      else if ('tool' in o) {
        fill(38, 56, 46); circle(o.x, o.y, 32);
        if (o.tool) ui.renderPlaceableIcon(o.tool, o.x, o.y, 25, 17, o.away ? 110 : 255);
        else { fill(GUIDE_COLOURS.game); this._heart(o.x, o.y, 13); }
        textAlign(LEFT, TOP);
      }
    }
    pop();
  }

  _heart(x, y, s) {
    beginShape();
    vertex(x, y + s * 0.5);
    bezierVertex(x - s * 0.9, y - s * 0.05, x - s * 0.45, y - s * 0.75, x, y - s * 0.22);
    bezierVertex(x + s * 0.45, y - s * 0.75, x + s * 0.9, y - s * 0.05, x, y + s * 0.5);
    endShape(CLOSE);
  }

  // "Opens in a new tab": a box with an arrow leaving it.
  _iconOut(x, y) {
    noFill(); stroke(GUIDE_COLOURS.head); strokeWeight(1.8);
    line(x - 1, y - 6, x - 7, y - 6); line(x - 7, y - 6, x - 7, y + 7); line(x - 7, y + 7, x + 6, y + 7); line(x + 6, y + 7, x + 6, y + 1);
    line(x - 1, y + 1, x + 7, y - 7); line(x + 2, y - 7, x + 7, y - 7); line(x + 7, y - 7, x + 7, y - 2);
    noStroke();
  }

  // A section's picture, about 22 across: hills, a berried sprig, a heart, a star.
  _sectionIcon(kind, x, y, c) {
    fill(c[0], c[1], c[2]);
    if (kind === 'habitat') {
      triangle(x - 11, y + 9, x - 2, y - 9, x + 7, y + 9);
      fill(c[0] * 0.65, c[1] * 0.65, c[2] * 0.65);
      triangle(x, y + 9, x + 5.5, y - 2, x + 11, y + 9);
    } else if (kind === 'food') {
      stroke(c[0] * 0.7, c[1] * 0.7, c[2] * 0.7); strokeWeight(2); noFill();
      line(x - 5, y + 1, x + 2, y - 9); line(x + 5, y + 2, x + 2, y - 9);
      noStroke(); fill(c[0], c[1], c[2]);
      circle(x - 5, y + 4, 10); circle(x + 6, y + 5, 10);
      ellipse(x + 6, y - 8, 9, 5);
    } else if (kind === 'help') this._heart(x, y, 20);
    else {
      beginShape();
      for (let i = 0; i < 10; i++) { const a = -HALF_PI + i * PI / 5, r = i % 2 ? 4.8 : 11; vertex(x + Math.cos(a) * r, y + Math.sin(a) * r); }
      endShape(CLOSE);
    }
  }
}

// The guide's words: plain text, a section's first line and the facts under it, small print,
// headings, and the names of tools.
const GUIDE_COLOURS = { ink: [212, 226, 216], lead: [236, 246, 238], fact: [172, 192, 179], dim: [146, 168, 154], head: [200, 240, 210], game: [168, 218, 180] };
