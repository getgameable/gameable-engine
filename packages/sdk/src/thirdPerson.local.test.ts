import { beforeEach, describe, expect, it } from 'vitest';

import { joined, payloads, rig, roomFrame } from './net/netTesting';
import { prefab, resetPrefabRegistry } from './prefab';
import { hold, stubInput } from './testing';
import { createThirdPersonController } from './thirdPerson';
import type { AddBodyCmd, MoveCharacterCmd } from './types';

const CLIENT = '{"net":{"role":"client","localPlayer":2}}';

describe('createThirdPersonController().updateLocal', () => {
  beforeEach(() => {
    resetPrefabRegistry();
  });

  it('drives only the given body from the local seat, including its mouse look', () => {
    const Body = prefab({
      name: 'own',
      body: { shape: 'capsule', dims: [0.35, 0.8], kind: 'character' },
    });
    const controller = createThirdPersonController();
    let own = 0;
    let other = 0;
    const start = { x: 0, y: 1.15, z: 0 };
    const { guest } = rig(
      {
        player: { sensitivity: 0.0024 },
        init: (context) => {
          controller.reset(context);
          own = context.spawn(Body, start);
          other = context.spawn(Body, start);
        },
        systems: [
          {
            on: 'client',
            run: (context) => {
              controller.updateLocal(context, own);
            },
          },
        ],
      },
      CLIENT,
    );
    const local = stubInput();
    const remote = stubInput();
    hold(local, 'W');
    hold(remote, 'D');
    const players = [
      { player: 2, seq: 0, input: local },
      { player: 3, seq: 0, input: remote },
    ];
    const first = guest.tick(roomFrame(0, [joined(2), joined(3)], players));
    const bodies = new Map(
      payloads<AddBodyCmd>(first.commands, 'add-body').map((c) => [c.body, c.entity]),
    );
    local.mouse.dx = 100;
    remote.mouse.dx = -200;
    const out = guest.tick(roomFrame(1, [], players));
    const moves = payloads<MoveCharacterCmd>(out.commands, 'move-character');
    expect(moves).toHaveLength(1);
    expect(bodies.get(moves[0].body)).toBe(own);
    expect(bodies.get(moves[0].body)).not.toBe(other);
    expect(controller.stateOf(2)?.yaw).toBeCloseTo(-0.24, 5);
    expect(controller.stateOf(3)).toBeUndefined();
    expect(moves[0].desiredVelocity.x).toBeGreaterThan(0);
    expect(moves[0].desiredVelocity.z).toBeLessThan(0);
  });

  it('does nothing for entity zero', () => {
    const controller = createThirdPersonController();
    const { guest } = rig(
      {
        systems: [
          {
            on: 'client',
            run: (ctx) => {
              controller.updateLocal(ctx, 0);
            },
          },
        ],
      },
      CLIENT,
    );
    const out = guest.tick(roomFrame(0));
    expect(payloads(out.commands, 'move-character')).toEqual([]);
  });
});
