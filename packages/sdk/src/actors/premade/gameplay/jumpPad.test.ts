import { expect, it } from 'vitest';
import { JumpPad } from './jumpPad';
import { spawnActor } from '../../spawn';
import { defineActor } from '../../registry';
import { scene, characterBody } from '../../components';
import { Velocity, addComponent } from '../../../ecs';
import { boot, origin } from './testUtils';
import type { ActorHandle } from '../../types';

it('launches entering Velocity actors once until they exit', () => {
  let actor!: ActorHandle;
  const cls = defineActor('LaunchTarget', {
    components: { root: scene() },
    overlaps: true,
    construct(self, ctx) {
      addComponent(ctx.world, self.entity, Velocity);
    },
  });
  const env = boot({
    init(ctx) {
      spawnActor(ctx, JumpPad, { position: origin, props: { launch: [2, 12, 3] } });
      actor = spawnActor(ctx, cls, { position: origin });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) expect(Velocity.y[actor.entity]).toBe(12);
        if (ctx.frame === 1) Velocity.y[actor.entity] = 1;
      },
    ],
  });
  env.run(3);
  expect(Velocity.y[actor.entity]).toBe(1);
});
it('sends a character-controller velocity command and ignores scene-only actors', () => {
  const cls = defineActor('LaunchCharacter', {
    components: { root: characterBody() },
    overlaps: true,
  });
  const env = boot({
    init(ctx) {
      spawnActor(ctx, JumpPad, { position: origin });
      spawnActor(ctx, cls, { position: origin });
    },
  });
  const result = env.run(1);
  expect(result.commandTags[0]).toContain('move-character');
  expect(result.commandTags[0]).toContain('set-body-velocity');
});
