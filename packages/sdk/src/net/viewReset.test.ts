import { describe, expect, it } from 'vitest';

import { stubInput } from '../testing';
import { prefab } from '../prefab';
import { joined, left, rig, roomFrame } from './netTesting';

const AUTHORITY = '{"net":{"role":"authority"}}';
const CLIENT = '{"net":{"role":"client","localPlayer":1}}';

describe('acknowledged view resets', () => {
  it('keeps input look when a delayed join completes without a spawn', () => {
    const { guest, ctx } = rig({}, AUTHORITY);
    const input = stubInput();
    input.control = { yaw: 1.2, pitch: -0.4, moveX: 0, moveY: 0, spawn: 0 };
    guest.tick(roomFrame(0, [], [{ player: 1, seq: 1, input }]));
    guest.tick(roomFrame(1, [joined(1)], [{ player: 1, seq: 2, input }]));
    expect(ctx().players.get(1)?.camera.look.yaw).toBe(1.2);
    expect(ctx().players.get(1)?.spawn).toBe(0);
    guest.shutdown();
  });

  it('resets for possess and resetView once, rejects stale echoes, and wraps u16', () => {
    let action = '';
    const { guest, ctx } = rig(
      {
        init: (c) => {
          c.camera.look.pitch = -0.3;
        },
        systems: [
          (c) => {
            const p = c.players.get(1)!;
            if (action === 'possess') p.possess(17);
            if (action === 'reset') p.resetView();
            if (action === 'same') p.possess(17);
          },
        ],
      },
      AUTHORITY,
    );
    const input = stubInput();
    input.control = { yaw: 1.2, pitch: -0.4, moveX: 0, moveY: 0, spawn: 0 };
    const step = (frame: number) =>
      guest.tick(
        roomFrame(frame, frame === 0 ? [joined(1)] : [], [{ player: 1, seq: frame + 1, input }]),
      );
    step(0);
    action = 'possess';
    step(1);
    const p = ctx().players.get(1)!;
    expect(p.spawn).toBe(1);
    expect(p.camera.look).toMatchObject({ yaw: 0, pitch: -0.3 });
    action = '';
    step(2);
    expect(p.camera.look.yaw).toBe(0);
    input.control.spawn = 1;
    step(3);
    expect(p.camera.look.yaw).toBe(1.2);
    action = 'same';
    step(4);
    expect(p.spawn).toBe(1);
    expect(p.camera.look.yaw).toBe(1.2);
    action = 'reset';
    step(5);
    expect(p.spawn).toBe(2);
    expect(p.camera.look).toMatchObject({ yaw: 0, pitch: -0.3 });
    action = '';
    step(6);
    expect(p.camera.look.yaw).toBe(0);
    input.control.spawn = 2;
    step(7);
    expect(p.camera.look.yaw).toBe(1.2);
    // Exercise the actual increment, including the zero generation after wrapping.
    p.spawn = 0xffff;
    action = 'reset';
    step(8);
    expect(p.spawn).toBe(0);
    action = '';
    step(9);
    expect(p.camera.look.yaw).toBe(0);
    input.control.spawn = 0;
    step(10);
    expect(p.camera.look.yaw).toBe(1.2);
    guest.shutdown();
  });

  it('same-entity respawn by teleport preserves the look and generation', () => {
    const Body = prefab({
      name: 'view-reset-body',
      body: { kind: 'character', shape: 'capsule', dims: [0.3, 0.8] },
    });
    let respawn = false;
    const { guest, ctx } = rig(
      {
        player: { prefab: Body },
        systems: [
          (c) => {
            if (respawn) c.physics.teleport(c.players.get(1)!.entity, 5, 2, 3);
          },
        ],
      },
      AUTHORITY,
    );
    const input = stubInput();
    input.control = { yaw: 1.2, pitch: -0.4, moveX: 0, moveY: 0, spawn: 1 };
    guest.tick(roomFrame(0, [joined(1)], [{ player: 1, seq: 1, input }]));
    const p = ctx().players.get(1)!;
    const entity = p.entity;
    respawn = true;
    guest.tick(roomFrame(1, [], [{ player: 1, seq: 2, input }]));
    expect(p.entity).toBe(entity);
    expect(p.spawn).toBe(1);
    expect(p.camera.look).toMatchObject({ yaw: 1.2, pitch: -0.4 });
    guest.shutdown();
  });

  it('a genuinely new occupant starts a new generation on its character spawn', () => {
    const Avatar = prefab({ name: 'new-view-occupant' });
    const { guest, ctx } = rig({ player: { prefab: Avatar } }, AUTHORITY);
    const input = stubInput();
    input.control = { yaw: 1.2, pitch: -0.4, moveX: 0, moveY: 0, spawn: 1 };
    guest.tick(roomFrame(0, [joined(1)], [{ player: 1, seq: 1, input }]));
    expect(ctx().players.get(1)!.spawn).toBe(1);
    guest.tick(roomFrame(1, [left(1)]));
    guest.tick(roomFrame(2, [joined(1)], [{ player: 1, seq: 1, input }]));
    const player = ctx().players.get(1)!;
    expect(player.entity).not.toBe(0); // bitecs may reuse a despawned entity id
    expect(player.spawn).toBe(2);
    expect(player.camera.look.yaw).toBe(0);
    input.control.spawn = 2;
    guest.tick(roomFrame(3, [], [{ player: 1, seq: 2, input }]));
    expect(player.camera.look.yaw).toBe(1.2);
    guest.shutdown();
  });

  it('page resets before pointer integration only on a new generation, preserving resume look', () => {
    const { guest, ctx } = rig(
      {
        init: (c) => {
          c.camera.look.pitch = -0.3;
        },
      },
      CLIENT,
    );
    const input = stubInput();
    input.mouse.dx = 100;
    input.control = { yaw: 0, pitch: 0, moveX: 0, moveY: 0, spawn: 1 };
    const step = (frame: number, join = false) =>
      guest.tick(roomFrame(frame, join ? [joined(1)] : [], [{ player: 1, seq: frame + 1, input }]));
    step(0, true);
    const p = ctx().localPlayer!;
    expect(p.camera.look).toMatchObject({ yaw: -0.25, pitch: -0.3 });
    step(1);
    expect(p.camera.look.yaw).toBe(-0.5);
    guest.tick(roomFrame(2)); // held seat: no input
    step(3, true); // resumed/repeated join, same generation
    expect(p.camera.look.yaw).toBe(-0.75);
    input.control.spawn = 2;
    step(4);
    expect(p.camera.look.yaw).toBe(-0.25);
    step(5);
    expect(p.camera.look.yaw).toBe(-0.5);
    input.control.spawn = 0xffff;
    step(6);
    input.control.spawn = 0;
    step(7);
    expect(p.camera.look.yaw).toBe(-0.25);
    guest.shutdown();
  });
});
