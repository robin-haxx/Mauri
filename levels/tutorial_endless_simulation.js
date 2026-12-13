// ============================================================================
// ENDLESS SIMULATION; TUTORIAL SCRIPT (levels/level_endless_simulation.js)
// See levels/tutorial_01_kahurangi.js for the tip-format authoring guide.
// Five short tips, each when it is first wanted: what is different here, the storm at the
// first hunt, the breeding year at the first egg, the glade in the first autumn, and the move to
// the second quadrant.
// The player is taken to know the first Endless level or the story levels.
// ============================================================================
(function () {

const TIPS = {
  es_same: {
    id: 'es_same',
    trigger: { type: TRIGGER_TYPE.EVENT, event: TUTORIAL_EVENTS.YEAR_START, condition: (game, data) => !!data && data.cycle === 0 },
    title: "Four places, all alive",
    content: [
      "This is one of four places. Each has its own animals, and they live on while we are away. We visit each for a year, then move on.",
      "Meet the year's goals, and more moa will come with us. Tap a moa to see who it is, how old it is, and whose chick it was."
    ],
    guidePosition: 'center',
    nextTip: null, pauseGame: true, showOnce: true, priority: 0
  },

  es_storm: {
    id: 'es_storm',
    trigger: { type: TRIGGER_TYPE.EVENT, event: TUTORIAL_EVENTS.EAGLE_HUNTING },
    title: "The Pouākai is hunting!",
    content: [
      "Call a STORM over the moa it is after. The Pouākai can't see a moa under cloud.",
      "Press and hold a storm to move it. A moa on its way somewhere will lean toward the cloud."
    ],
    guidePosition: 'bottomLeft',
    highlight: { type: 'element', target: 'tool:Storm' },
    guidedPlaceable: 'Storm',
    nextTip: null, pauseGame: true, showOnce: true, priority: 1
  },

  es_egg: {
    id: 'es_egg',
    trigger: { type: TRIGGER_TYPE.EVENT, event: TUTORIAL_EVENTS.EGG_LAID },
    title: "A nest, then one egg",
    content: [
      "A hen needs a nest before she can lay, and lays one egg every year or two. Upland moa lay in summer, the other moa in spring.",
      "A chick takes three years to grow up. A young hen then needs a nest of her own: two patches of her favourite plant, side by side, will make one."
    ],
    guidePosition: 'center',
    renderAboveOverlay: (game, data) => game.renderSpotlightAboveUI({
      species: data && data.speciesKey ? [data.speciesKey] : [],
      at: data && data.egg ? data.egg.pos : null
    }),
    nextTip: null, pauseGame: true, showOnce: true, priority: 2
  },

  es_glade: {
    id: 'es_glade',
    trigger: { type: TRIGGER_TYPE.EVENT, event: TUTORIAL_EVENTS.SEASON_CHANGE, condition: (game, data) => !!data && data.seasonKey === 'autumn' },
    title: "Winter is coming",
    content: [
      "The moa will soon walk down to the GLADE, the small lake in the forest. There is food beside it all winter, but only enough for a few.",
      "They are in the open on the way. Lead them with storms, and grow WHARARIKI for those who go hungry."
    ],
    guidePosition: 'bottomLeft',
    renderAboveOverlay: (game) => {
      const g = game.simulation && game.simulation.placeables.find(p => p.alive && p.scenery);
      if (g) game.renderSpotlightAboveUI({ species: [], at: g.pos });
    },
    nextTip: null, pauseGame: true, showOnce: true, priority: 1
  },

  es_walk: {
    id: 'es_walk',
    trigger: { type: TRIGGER_TYPE.EVENT, event: TUTORIAL_EVENTS.YEAR_START, condition: (game, data) => !!data && data.cycle === 1 },
    title: "Time to move on",
    content: [
      "The moa we leave will live on without us, and we will see them again in four years. A few come with us, and walk in over the edge to the nearest glade.",
      "A storm is coming over with them. Move it along their way, and call others ahead of it."
    ],
    guidePosition: 'center',
    nextTip: null, pauseGame: true, showOnce: true, priority: 0
  }
};

TUTORIAL_REGISTRY.register('endless_simulation', TIPS);
})();
