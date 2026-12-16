import { defineActor, scene, spawnActor } from 'gameable';
import cast from '../cast.json';
import { MAX_HEROES, state } from '../state';
import { Hero } from './Hero';

/** The cast's turntable row, centred on the level's selector marker. */
export const Selector = defineActor('ActionSelector', {
  components: { root: scene() },
  props: { spacing: 1.25 },
  construct(self, ctx) {
    state.heroCount = Math.min(cast.heroes.length, MAX_HEROES);
    for (let i = 0; i < state.heroCount; i += 1) {
      const hero = cast.heroes[i];
      if (!hero) continue;
      state.heroes[i] = spawnActor(ctx, Hero, {
        position: {
          x: self.position.x + (i - (state.heroCount - 1) / 2) * self.props.spacing,
          y: self.position.y,
          z: self.position.z,
        },
        props: { character: `char.hero.${hero.id}` },
        owner: self,
      }).entity;
    }
  },
});
