import { expect, it } from 'vitest';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { destroyActor } from '../../lifecycle';
import { SpotLight } from './SpotLight';
import { runScene } from './testSupport';

it('sends camera light settings only on change and despawns normally', () => {
  const run = runScene(
    {
      init(ctx) {
        spawnActor(ctx, SpotLight, {
          position: { x: 1, y: 2, z: 3 },
          name: 'beam',
          props: { cameraAttached: true },
        });
      },
      systems: [
        (ctx) => {
          const beam = actors.ofClass(SpotLight)[0];
          if (ctx.frame === 1) beam.props.enabled = false;
          if (ctx.frame === 3) destroyActor(ctx, beam);
        },
      ],
    },
    4,
  );
  const commands = run.outputs.flatMap((o) => o.commands).filter((c) => c.tag === 'set-spot-light');
  expect(commands).toHaveLength(2);
  expect(commands[0].val).toMatchObject({ cameraAttached: true, enabled: true, intensity: 20 });
  expect(commands[1].val).toMatchObject({ enabled: false });
  expect(run.host.warnings()).toHaveLength(0);
  expect(run.outputs[3].commands.some((c) => c.tag === 'despawn')).toBe(true);
});
