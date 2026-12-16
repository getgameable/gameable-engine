import { expect, it } from 'vitest';
import { createHeadlessEngine } from '@gameable/core/headless';
import { physics } from '@gameable/physics-jolt';
import { createInputState } from '@gameable/test-harness';
import {
  addMovementInput,
  CharacterPawn,
  defineGame,
  movementOf,
  setDesiredRotation,
  spawnActor,
  type ActorHandle,
} from '@gameable/sdk';
import { createGameSlot } from '../adapter/GameSlot';
import { createDirectSandbox } from '../sandbox';
import { createServerAdapter } from './createServerAdapter';
import { createServerHost } from './ServerHost';
import { createServerLoop } from './ServerLoop';

// The browser's character bridge adds real kinematic ragdoll parts inside its pawn.
// A single torso is enough to reproduce this; no renderer or character asset is needed.
it.each([
  { label: 'without a ragdoll', ragdoll: false, centre: 0.3 + 0.6 },
  { label: 'with its ragdoll', ragdoll: true, centre: 0.3 + 0.6 },
  { label: 'with its ragdoll and a floor gap', ragdoll: true, centre: 0.922 },
])(
  'walks on real Jolt $label',
  async ({ ragdoll, centre }) => {
    let pawn: ActorHandle;
    let movement: ReturnType<typeof movementOf>;
    const right = { x: 1, y: 0, z: 0 };
    const game = defineGame({
      init(ctx) {
        pawn = spawnActor(ctx, CharacterPawn, {
          position: { x: 0, y: centre, z: 0 },
          props: { orientRotationToMovement: false, maxWalkSpeed: 2.6, rotationRate: 720 },
        });
        ctx.physics.teleport(pawn.entity, 0, centre, 0);
        setDesiredRotation(pawn.entity, Math.PI / 2);
      },
      systems: [
        () => {
          movement = movementOf(pawn.entity);
          addMovementInput(pawn.entity, right);
        },
      ],
    });
    const slot = createGameSlot();
    const engine = await createHeadlessEngine({ modules: [physics(), slot.module] });
    try {
      const world = engine.modules.get('physics');
      // Like Four Quarters' room, this floor is created outside the guest body map.
      world.addBody({
        id: 1_000_000,
        shape: 'box',
        dims: [50, 0.25, 50],
        position: [0, -0.25, 0],
        rotation: [0, 0, 0, 1],
        kind: 'static',
        mass: 0,
        layer: 1 << 1,
        mask: 0xffff,
        friction: 0.8,
        restitution: 0,
      });
      const adapter = createServerAdapter(world);
      const host = createServerHost(world, engine.assets, adapter, { seed: 7 });
      const sandbox = createDirectSandbox({ mode: 'direct', game, host });
      let bodyWrites = 0;
      let authoredX = NaN;
      const tick = sandbox.tick;
      sandbox.tick = (input) => {
        const out = tick(input);
        for (let i = 0; i < out.commands.length; i += 1) {
          const command = out.commands[i];
          if (command.tag === 'set-body-transform') {
            bodyWrites += 1;
            authoredX = command.val.position.x;
          }
        }
        return out;
      };
      const input = createInputState();
      await slot.attach(
        createServerLoop(engine, sandbox, adapter, {
          players: () => [0],
          snapshotFor: () => input,
        }),
        engine.ctx,
      );
      engine.step(0);
      const torso = ragdoll
        ? world.createRagdoll({
            ownerEntity: pawn!.entity,
            // Defaults from character/src/characters.ts: debris, colliding with
            // props, static geometry, pickups and debris; deliberately NOT pawns.
            layer: 1 << 8,
            mask: (1 << 0) | (1 << 1) | (1 << 5) | (1 << 8),
            parts: [
              {
                name: 'torso',
                parent: -1,
                mass: 10,
                shape: { kind: 'capsule', a: [0, 0.8, 0], b: [0, 1.5, 0], radius: 0.18 },
                restPosition: [0, 1.15, 0],
                restRotation: [0, 0, 0, 1],
                limit: null,
              },
            ],
          })
        : undefined;
      expect(torso?.ownerEntity).toBe(ragdoll ? pawn!.entity : undefined);
      if (torso) {
        const body = torso.partIds[0];
        expect(adapter.world.entityOfBody(body)).toBe(pawn!.entity);
        const origin = { x: -2, y: 1.15, z: 0 };
        const filter = { layers: { debris: true }, solidOnly: true };
        expect(host.raycast(origin, right, 4, filter)).toMatchObject({
          body,
          entity: pawn!.entity,
        });
        expect(
          host.raycast(origin, right, 4, { ...filter, excludeEntity: pawn!.entity }),
        ).toBeNull();
        expect(host.overlapSphere({ x: 0, y: 1.15, z: 0 }, 0.5, filter, 8)[0]).toMatchObject({
          body,
          entity: pawn!.entity,
        });
      }

      for (let i = 1; i <= 120; i += 1) engine.step(i * (1000 / 60));
      expect(sandbox.dead).toBe(false);
      expect(bodyWrites).toBeGreaterThan(100);
      const record = adapter.world.entities.get(pawn!.entity);
      expect(record?.body).toBeDefined();
      const rows = new Float32Array(15);
      expect(world.readBodies(rows)).toBe(1);
      expect(rows[1]).toBe(record!.position[0]);
      expect(pawn!.position.x).toBe(record!.position[0]);
      expect(
        record!.position[0],
        JSON.stringify({ position: Array.from(record!.position), authoredX, mode: movement?.mode }),
      ).toBeGreaterThan(1);
    } finally {
      await engine.dispose();
    }
  },
  60_000,
);
