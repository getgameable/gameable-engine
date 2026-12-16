import { afterEach, beforeEach, expect, it } from 'vitest';
import { createGameConfig, createFrameInput } from '@gameable/test-harness';
import { characterTestHost } from '../../../movement/characterTestHost';
import { defineGame } from '../../../defineGame';
import { createGuest } from '../../../runtime';
import { Transform } from '../../../ecs';
import { spawnActor } from '../../spawn';
import { defineActor, actorClass } from '../../registry';
import { box } from '../../components';
import { characterMovementState } from '../components/characterMovementState';
import { addMovementInput, jump, setDesiredRotation } from '../components/characterMovementInput';
import type { ActorHandle } from '../../types';
import { CharacterPawn } from './Character';

let bridge: Awaited<ReturnType<typeof characterTestHost>>;
let serial = 0;
beforeEach(async () => {
  bridge = await characterTestHost();
});
afterEach(() => {
  bridge.world.dispose();
});
const back = { x: 0, y: 0, z: -1 };

it.each([true, false])('walks and jumps on a characterMovement root; orient=%s', (orient) => {
  const Floor = defineActor(`CharacterFloor${String(serial++)}`, {
    components: { root: box([50, 0.5, 50], { collision: 'BlockAll' }) },
  });
  let pawn!: ActorHandle;
  let maximumY = 0;
  const guest = createGuest(
    bridge.host,
    defineGame({
      world: { maxEntities: 64 },
      init(ctx) {
        spawnActor(ctx, Floor, { position: { x: 0, y: -0.5, z: 0 } });
        pawn = spawnActor(ctx, CharacterPawn, {
          position: { x: 0, y: 0.922, z: 0 },
          props: { maxWalkSpeed: 2, jumpZVelocity: 5, orientRotationToMovement: orient },
        });
        expect(characterMovementState(pawn.entity)).toBeDefined();
        setDesiredRotation(pawn.entity, 0);
      },
      systems: [
        (ctx) => {
          addMovementInput(pawn.entity, back);
          if (ctx.frame === 25) jump(pawn.entity);
          maximumY = Math.max(maximumY, pawn.position.y);
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  try {
    expect(actorClass('Character')).toBe(CharacterPawn);
    expect(CharacterPawn.spec.components.root.kind).toBe('capsule');
    expect(CharacterPawn.spec.components.root.body).toBe('kinematic');
    for (let frame = 0; frame < 120; frame++) {
      bridge.apply(guest.tick(createFrameInput({ frame })));
      if (!orient) expect(Transform.qy[pawn.entity]).toBe(0);
    }
    expect(pawn.position.z).toBeLessThan(-2);
    expect(maximumY).toBeGreaterThan(1.9);
    if (orient) expect(Math.abs(Transform.qy[pawn.entity])).toBeCloseTo(1);
  } finally {
    guest.shutdown();
  }
});

it('attaches a bundle to the movement root and sends then clears its held facing', async () => {
  const { runScene } = await import('../scene/testSupport');
  let pawn!: ActorHandle;
  const away = { x: -1, y: 0, z: 0 };
  const run = runScene(
    {
      init(ctx) {
        pawn = spawnActor(ctx, CharacterPawn, {
          position: { x: 0, y: 2, z: 0 },
          yaw: 90,
          props: { character: 'guide', orientRotationToMovement: false },
        });
        setDesiredRotation(pawn.entity, Math.PI / 2);
      },
      systems: [
        (ctx) => {
          addMovementInput(pawn.entity, away);
          if (ctx.frame === 3) setDesiredRotation(pawn.entity, undefined);
        },
      ],
    },
    6,
  );
  try {
    const first = run.outputs[0].commands;
    expect(first.find((c) => c.tag === 'add-body')?.val).toMatchObject({ kind: 'kinematic' });
    expect(first.find((c) => c.tag === 'spawn-character')?.val).toMatchObject({
      entity: pawn.entity,
    });
    expect(first.find((c) => c.tag === 'set-character-motion')?.val).toMatchObject({
      carry: false,
    });
    const held = run.outputs[2].commands.find((c) => c.tag === 'set-character-state');
    expect(held?.tag).toBe('set-character-state');
    if (held?.tag === 'set-character-state') {
      expect(held.val.facing).toBeCloseTo(Math.PI / 2);
      expect(held.val.velocity.x).toBeLessThan(0);
    }
    const released = run.outputs[5].commands.find((c) => c.tag === 'set-character-state');
    expect(released?.tag).toBe('set-character-state');
    if (released?.tag === 'set-character-state') expect(released.val.facing).toBeUndefined();
  } finally {
    run.guest.shutdown();
  }
});
