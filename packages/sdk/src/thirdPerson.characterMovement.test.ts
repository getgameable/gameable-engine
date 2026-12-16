import { expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createInputState, press } from '@gameable/test-harness';
import { characterTestHost } from './movement/characterTestHost';
import { createGuest } from './runtime';
import { defineGame } from './defineGame';
import { defineActor } from './actors/registry';
import { spawnActor } from './actors/spawn';
import { box, scene } from './actors/components';
import { possess, setSeat } from './actors/framework/possession';
import { characterMovement } from './actors/premade/components/characterMovement';
import type { ActorHandle } from './actors/types';
import { createThirdPersonController } from './thirdPerson';

it('drives a component camera-relative, reports walk/run/idle, and leaves the host character command unused', async () => {
  const bridge = await characterTestHost();
  try {
    const Pawn = defineActor('ThirdPersonCMPawn', {
      components: { root: characterMovement({ maxWalkSpeed: 2 }) },
    });
    const Floor = defineActor('ThirdPersonCMFloor', {
      components: { root: box([100, 0.5, 100], { collision: 'BlockAll' }) },
    });
    const Controller = defineActor('ThirdPersonCMController', { components: { root: scene() } });
    const controller = createThirdPersonController();
    let pawn: ActorHandle;
    const guest = createGuest(
      bridge.host,
      defineGame({
        world: { maxEntities: 64 },
        init(ctx) {
          spawnActor(ctx, Floor, { position: { x: 0, y: -0.5, z: 0 } });
          pawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0.922, z: 0 } });
          const pc = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
          setSeat(pc, 0);
          possess(ctx, pc, pawn);
          controller.reset(ctx);
          ctx.camera.look.yaw = Math.PI / 2;
        },
        systems: [
          (ctx) => {
            controller.update(ctx);
          },
        ],
      }),
    );
    guest.init(createGameConfig());
    let frame = 0;
    function tick(frames: number, input = createInputState()) {
      for (let i = 0; i < frames; i++) {
        const out = guest.tick(createFrameInput({ frame: frame++, input }));
        expect(out.commands.some((c) => c.tag === 'move-character')).toBe(false);
        bridge.apply(out);
      }
    }
    const walk = createInputState();
    press(walk, 'W');
    tick(70, walk);
    expect(pawn!.position.x).toBeLessThan(-1);
    expect(Math.abs(pawn!.position.z)).toBeLessThan(0.01);
    expect(controller.state.state).toBe('walk');
    expect(controller.state.speed).toBeCloseTo(2, 3);
    press(walk, 'Shift');
    tick(70, walk);
    expect(controller.state.state).toBe('run');
    expect(controller.state.speed).toBeCloseTo((2 * 6) / 3.2, 3);
    tick(70);
    expect(controller.state.state).toBe('idle');
  } finally {
    bridge.world.dispose();
  }
});
