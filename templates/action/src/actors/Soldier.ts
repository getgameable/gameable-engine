import { activeRuntime, addComponent, characterBody, defineActor, Enemy, Health } from 'gameable';

/** A risen soldier. Spawner owns its placement; combat keeps the shared hit hook. */
export const Soldier = defineActor('ActionSoldier', {
  components: {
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
  construct(self, ctx) {
    addComponent(ctx.world, self.entity, Enemy);
    Health.current[self.entity] = Health.max[self.entity] = Number(ctx.rules.enemyHealth ?? 60);
    activeRuntime().commands.setMaterialParam(self.entity, 'color', {
      tag: 'color',
      val: { r: 0.22, g: 0.2, b: 0.21, a: 1 },
    });
  },
});
