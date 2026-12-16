import { characterBody, defineActor, sphere, worldText, setText } from 'gameable';

/** Cast athlete: a possessable physics walker without adventure interactions. */
export const Athlete = defineActor('StreetAthlete', {
  props: { character: 'char.guide', label: 'Athlete' },
  components: {
    root: characterBody({ collision: 'Pawn' }),
    label: worldText('', { offset: [0, 1.5, 0], size: 'sm', tone: 'accent' }),
  },
  construct(self) {
    setText(self, self.props.label);
  },
  configureComponents(props) {
    return { root: { character: props.character, dims: [0.35, 0.8] } };
  },
});
/** Dynamic ball, watched by the engine's point-overlap triggers. */
export const Ball = defineActor('StreetBall', {
  overlaps: true,
  components: {
    root: sphere([0.25], { body: 'dynamic', mass: 0.45, collision: 'PhysicsActor', ccd: true }),
  },
});
