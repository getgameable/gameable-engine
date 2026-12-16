import { addComponent, characterBody, defineActor, Enemy } from 'gameable';
import { ENEMY_COLOUR, EnemyPrefab, tint } from '../prefabs';

/** Arena combatant; the existing AI and hitscan queries use its Enemy marker. */
export const ArenaEnemy = defineActor('ArenaEnemy', {
  components: { root: characterBody() },
  health: 40,
  configureComponents() {
    return { root: { character: EnemyPrefab.character, body: EnemyPrefab.body } };
  },
  construct(self, ctx) {
    addComponent(ctx.world, self.entity, Enemy);
    tint(self.entity, ENEMY_COLOUR[0], ENEMY_COLOUR[1], ENEMY_COLOUR[2]);
  },
});
