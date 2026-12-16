import { characterBody, defineActor } from 'gameable';

/** The hangout visitor's capsule; its camera and tap movement stay in game.ts. */
export const VISITOR_RADIUS = 0.25;
export const VISITOR_HALF = 0.55;

/** A body without automatic movement: hangout input and floor taps drive it. */
export const Visitor = defineActor('Visitor', {
  components: {
    root: {
      ...characterBody({
        mass: 70,
        layer: { player: true },
        mask: { defaultLayer: true, staticGeometry: true, character: true },
      }),
      dims: [VISITOR_RADIUS, VISITOR_HALF],
    },
  },
  configureComponents() {
    // Preserve the original visitor's character-controller flags as well as its dimensions.
    return {
      root: {
        body: {
          shape: 'capsule',
          dims: [VISITOR_RADIUS, VISITOR_HALF],
          kind: 'character',
          mass: 70,
          layer: { player: true },
          mask: { defaultLayer: true, staticGeometry: true, character: true },
          flags: { lockRotation: true, noSleep: true },
        },
      },
    };
  },
});
