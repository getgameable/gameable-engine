import { defineActor, scene } from 'gameable';

/**
 * The published character has no guest physics body: the page supplies its stage
 * and the engine walks its animation rig. CharacterActor would add a capsule.
 * @example spawnActor(ctx, Visited, { name: 'visited' });
 */
export const Visited = defineActor('Visited', {
  components: { root: scene() },
  props: { character: 'char.visit' },
  configureComponents(props) {
    return { root: { character: props.character } };
  },
});
