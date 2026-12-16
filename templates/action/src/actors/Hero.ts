import { characterBody, defineActor } from 'gameable';

/** A cast member on the selector's walker, later possessed by the player. */
export const Hero = defineActor('ActionHero', {
  components: {
    root: {
      ...characterBody({
        mass: 75,
        layer: { player: true },
        mask: { defaultLayer: true, staticGeometry: true, enemy: true, character: true },
      }),
      dims: [0.3, 0.6],
    },
  },
  health: 100,
  props: { character: '' },
  configureComponents(props) {
    return { root: { character: props.character } };
  },
});
