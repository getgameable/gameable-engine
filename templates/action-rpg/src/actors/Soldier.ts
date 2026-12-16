import {
  AIController,
  actors,
  destroyActor,
  moveTo,
  possess,
  spawnActor,
  activeRuntime,
  addComponent,
  characterBody,
  defineActor,
  Enemy,
  Health,
} from 'gameable';

import { state } from '../state';
import { stats } from '../stats';

/** A risen soldier. Spawner owns its placement; combat keeps the shared hit hook. */
export const Soldier = defineActor('ActionSoldier', {
  components: {
    stats: stats(60),
    root: {
      ...characterBody({
        mass: 70,
        layer: { enemy: true },
        mask: {
          defaultLayer: true,
          staticGeometry: true,
          player: true,
          enemy: true,
          character: true,
        },
      }),
      dims: [0.3, 0.6],
    },
  },
  health: 60,
  configureComponents() {
    return { root: { character: 'char.soldier' } };
  },
  endPlay(self, ctx) {
    const controller = actors.of(Number(self.state.controller));
    if (controller) destroyActor(ctx, controller);
  },
  construct(self, ctx) {
    const controller = spawnActor(ctx, AIController, {
      position: { x: 0, y: 0, z: 0 },
      props: { moveSpeed: 1.8, acceptanceRadius: 1.3 },
    });
    self.state.controller = controller.entity;
    possess(ctx, controller, self.entity);
    const target = actors.of(state.hero);
    if (target) moveTo(ctx, controller, target);
    addComponent(ctx.world, self.entity, Enemy);
    Health.current[self.entity] = Health.max[self.entity] = Number(ctx.rules.enemyHealth ?? 60);
    activeRuntime().commands.setMaterialParam(self.entity, 'color', {
      tag: 'color',
      val: { r: 0.22, g: 0.2, b: 0.21, a: 1 },
    });
  },
});
