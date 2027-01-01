// ============================================================================
// ENDLESS SIMULATION; TUTORIAL SCRIPT (levels/level_endless_simulation.js)
// Endless Simulation speaks the first Endless level's tips and dialog (Mutunga kore:
// levels/tutorial_freeplay_kahurangi.js), read from its script, so a change there changes both.
// (It had five tips of its own until 2026-12-16; they are in git history.) A few are told
// this mode's way, over the top of the first level's:
//   - The opening. es_refugia sets the place and time first (a northern refuge as the ice
//     advances), then leads into the first level's opening shot, fp_speargrass.
//   - The kea's berries. Where the pātōtara patch is the Berry Cache (mechanics.berryPatch), the
//     "BERRIES!" tip answers a patch set down (or sprouted, where only a sprouted patch draws kea),
//     in the Year of the Kea; Strongbeak then tells of pātōtara and the kea taking a nest, not the
//     player's Nest Raid, which this mode doesn't have.
//   - The storm. Storms are called and moved in the STORMS mode, not dropped from the toolbar:
//     es_storm points at its button, and es_hunt_hidden follows the first time a focus moa gets
//     under cover and the Pouākai loses it (TUTORIAL_EVENTS.PREY_HIDDEN).
// Loaded after tutorial_freeplay_kahurangi.js (index.html), whose script it reads.
// ============================================================================
(function () {

const FP = TUTORIAL_REGISTRY.get('freeplay_kahurangi');

// The Year of the Kea: kea are this year's focus.
const esKeaYear = (game) => (game.freeplayFocus || []).includes('kea');
// The pātōtara patch is the Berry Cache here (mechanics.berryPatch), and draws kea once set down
// (berryPatch.placed) or once sprouted.
const esPatch = () => typeof LEVEL_MECHANICS !== 'undefined' ? LEVEL_MECHANICS.berryPatch : null;

// The "BERRIES!" tip has three triggers here; whichever fires first shows it (queued counts too).
const ES_KEA_BERRIES_IDS = ['fp_kea_berries', 'fp_kea_berries_sprouted', 'fp_kea_berries_autumn'];
const esKeaBerriesShown = (game) => {
  const t = game.tutorial;
  return ES_KEA_BERRIES_IDS.some(id => t.shownTips.has(id)) ||
         t.pendingTips.some(p => ES_KEA_BERRIES_IDS.includes(p.id));
};

const esName = (game, k) => ({ upland_moa: 'upland moa', little_bush_moa: 'bush moa' })[k] ||
  (k && game._freeplaySpeciesName ? game._freeplaySpeciesName(k) : 'focus species');

const TIPS = Object.assign({}, FP, {
  // ---------- The opening: a refuge in the north, as the ice advances ----------
  // The quotation is word for word from C. J. Burrows, "Alpine Grasslands", in G. A. Knox (ed.),
  // The Natural History of Canterbury (Reed, 1969), p. 138; how it stands today: ALPINE_FLORA.md.
  es_refugia: {
    id: 'es_refugia',
    trigger: FP.fp_speargrass.trigger,
    title: "A refuge in the north",
    content: [
      "\"With the onset of more frigid conditions during later ice advances there were extinctions " +
      "in the central South Island and numbers of species were confined to refugia in the north and south.\"",
      "C. J. Burrows, Natural History of Canterbury (1969)",
      "",
      "Kahurangi is one of those refuges in the north, and the ice is advancing."
    ],
    guidePosition: 'center',
    nextTip: 'fp_speargrass', pauseGame: true, showOnce: true, priority: 1
  },
  // The first level's opening shot follows it (there, the year's start brings it up).
  fp_speargrass: Object.assign({}, FP.fp_speargrass, { trigger: { type: TRIGGER_TYPE.IMMEDIATE } }),

  // A Berry Cache, or a pātōtara patch that draws kea as it's set down.
  fp_kea_berries: Object.assign({}, FP.fp_kea_berries, {
    trigger: {
      type: TRIGGER_TYPE.EVENT, event: TUTORIAL_EVENTS.PLACEMENT,
      condition: (game, data) => !!data && esKeaYear(game) && !esKeaBerriesShown(game) &&
        (data.type === 'keaLure' || (data.type === 'patotara' && !!esPatch() && !!esPatch().placed))
    }
  }),
  // ...or one sprouted, where only a sprouted patch draws them.
  fp_kea_berries_sprouted: Object.assign({}, FP.fp_kea_berries, {
    id: 'fp_kea_berries_sprouted',
    trigger: {
      type: TRIGGER_TYPE.EVENT, event: TUTORIAL_EVENTS.PLANT_SPROUTED,
      condition: (game, data) => !!data && data.type === 'patotara' && esKeaYear(game) && !esKeaBerriesShown(game)
    }
  }),
  // ...or the kea year's autumn, with neither (they find the berries themselves).
  fp_kea_berries_autumn: Object.assign({}, FP.fp_kea_berries_autumn, {
    trigger: {
      type: TRIGGER_TYPE.EVENT, event: TUTORIAL_EVENTS.SEASON_CHANGE,
      condition: (game, data) => !!data && data.seasonKey === 'autumn' && esKeaYear(game) && !esKeaBerriesShown(game)
    }
  }),

  fp_kea_strongbeak: Object.assign({}, FP.fp_kea_strongbeak, {
    content: () => {
      const BP = esPatch(), M = typeof LEVEL_MECHANICS !== 'undefined' ? LEVEL_MECHANICS : {};
      const takeover = !!(M.keaRaid && M.keaRaid.takeover);
      const bait = BP ? 'pātōtara' : 'berries';
      return [
        `The kea will follow wherever you place ${bait}, and you can disperse them with STORMS.`,
        "As well as berries, they snack on moa eggs...",
        takeover
          ? `If your Moa are taking up too much territory, set ${bait} by their nest: two more kea than moa there will take it over.`
          : `If your Moa are taking up too much territory, set ${bait} by their nest, and the kea will raid it.`,
        BP && BP.nest
          ? "With Moa driven out, Kea can nest by the berries in winter."
          : "With Moa driven out, Kea have the forest to themselves."
      ];
    },
    highlight: () => esPatch() ? { type: 'element', target: 'tool:patotara' } : { type: 'element', target: 'tool:keaLure' },
    highlightAlt: { type: 'element', target: 'stormsButton' }
  }),

  // ---------- A focus species is being hunted: open STORMS ----------
  // The first level's fp_storm (its grace window on the hunting eagles, the hunter flashing above
  // the overlay), pointing at the STORMS button.
  fp_storm: Object.assign({}, FP.fp_storm, {
    title: (game, data) => `The Pouākai is hunting your ${esName(game, data && data.target && data.target.speciesKey)}!`,
    content: ["STORMS can be used to protect moa from eagles. Open STORMS to call upon Tāwhirimātea!"],
    guidePosition: 'center',
    highlight: { type: 'element', target: 'stormsButton' },
    guidedPlaceable: null
  }),

  // ---------- ...and once a hunted focus moa is hidden from it ----------
  es_hunt_hidden: {
    id: 'es_hunt_hidden',
    trigger: {
      type: TRIGGER_TYPE.EVENT, event: TUTORIAL_EVENTS.PREY_HIDDEN,
      condition: (game, data) => !!(data && data.speciesKey && game._freeplayFocusSet &&
                                    game._freeplayFocusSet().has(data.speciesKey))
    },
    title: "Hidden from the Pouākai",
    content: [
      "The Pouākai still need to hunt! Your role as kaitiaki is to guide their hunts to keep the forest in balance.",
      "Observe how this hunt ends."
    ],
    guidePosition: 'center',
    renderAboveOverlay: (game, data) => game.renderSpotlightAboveUI({
      species: [], at: data && data.moa && data.moa.alive ? data.moa.pos : null
    }),
    nextTip: null, pauseGame: true, showOnce: true, priority: 1
  }
});

TUTORIAL_REGISTRY.register('endless_simulation', TIPS);
})();
