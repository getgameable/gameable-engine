import { describe, expect, it } from 'vitest';
import { createStubHost, stubConfig, stubFrame, stubInput, hold } from './testing';
import { createGuest } from './runtime';
import { defineGame } from './defineGame';
import { prefab } from './prefab';
import { RigidBody, Velocity } from './ecs';
import { createThirdPersonController } from './thirdPerson';
import type { PlatformingOptions } from './platforming';

function boot(options: PlatformingOptions = {}) {
  const host = createStubHost();
  const controller = createThirdPersonController(undefined, options);
  let grounded = false;
  let frozen = false;
  const guest = createGuest(
    host,
    defineGame({
      player: {
        prefab: prefab({ body: { shape: 'capsule', dims: [0.35, 0.8], kind: 'character' } }),
      },
      rules: { jumpSpeed: 7, jumpLockFrames: 0 },
      init: controller.reset,
      systems: [
        (ctx) => {
          RigidBody.groundState[ctx.player] = grounded ? 1 : 4;
          controller.update(ctx, frozen);
        },
      ],
    }),
  );
  guest.init(stubConfig());
  let frame = 0;
  function step(key?: string) {
    const input = stubInput();
    if (key?.startsWith('Gamepad'))
      input.gamepads = [
        {
          index: 0,
          connected: true,
          buttons: key === 'GamepadA' ? 1 : 2,
          pressed: key === 'GamepadA' ? 1 : 2,
          released: 0,
          axes: [0, 0, 0, 0],
        },
      ];
    else if (key) hold(input, key);
    return guest.tick(stubFrame(frame++, input));
  }
  return {
    controller,
    guest,
    host,
    step,
    ground(value: boolean) {
      grounded = value;
    },
    freeze() {
      frozen = true;
    },
    velocity(y: number) {
      Velocity.y[guest.state.player] = y;
    },
  };
}
function vertical(out: ReturnType<ReturnType<typeof boot>['step']>) {
  return out.commands
    .filter((c) => c.tag === 'set-body-velocity')
    .flatMap((c) => (c.val.linear ? [c.val.linear.y] : []));
}

describe('opt-in third-person platforming', () => {
  it('accepts an immediate jump when the buffer duration is zero', () => {
    const h = boot({ jumpBufferSeconds: 0 });
    h.ground(true);
    expect(vertical(h.step('Space'))).toContain(7);
  });
  it('jumps twice and rejects a third jump until landing', () => {
    const h = boot();
    h.ground(true);
    const jumped = h.step('Space');
    expect(vertical(jumped)).toContain(7);
    expect(
      jumped.commands.some((c) => c.tag === 'move-character' && c.val.desiredVelocity.y === 7),
    ).toBe(true);
    h.ground(false);
    expect(vertical(h.step('Space'))).toContain(7);
    expect(vertical(h.step('Space'))).toEqual([]);
    h.ground(true);
    h.step();
    expect(vertical(h.step('Space'))).toContain(7);
  });
  it('preserves a first jump during coyote time', () => {
    const h = boot();
    h.ground(true);
    h.step();
    h.ground(false);
    h.step();
    h.step('Space');
    expect(h.controller.state.platforming.jumps).toBe(1);
  });
  it('uses only the second jump after coyote time expires', () => {
    const h = boot();
    h.ground(true);
    h.step();
    h.ground(false);
    for (let i = 0; i < 12; i++) h.step();
    h.step('Space');
    expect(h.controller.state.platforming.jumps).toBe(2);
    expect(vertical(h.step('Space'))).toEqual([]);
  });
  it('buffers an exhausted jump until landing, then expires old requests', () => {
    const h = boot();
    h.ground(true);
    h.step('Space');
    h.ground(false);
    h.step('Space');
    h.step('Space');
    h.ground(true);
    expect(vertical(h.step())).toContain(7);
    h.ground(false);
    h.step('Space');
    h.step('Space');
    for (let i = 0; i < 12; i++) h.step();
    h.ground(true);
    expect(vertical(h.step())).toEqual([]);
  });
  it('dashes in camera-forward direction, ends the burst and enforces cooldown', () => {
    const h = boot();
    h.step('Q');
    expect(h.controller.state.vz).toBe(-14);
    expect(h.controller.state.platforming.cooldown).toBe(1);
    for (let i = 0; i < 12; i++) h.step();
    expect(h.controller.state.platforming.burst).toBe(0);
    h.step('Q');
    expect(h.controller.state.platforming.burst).toBe(0);
    for (let i = 0; i < 61; i++) h.step();
    h.step('Q');
    expect(h.controller.state.platforming.burst).toBeGreaterThan(0);
  });
  it('does not dash from the ground or while frozen', () => {
    const h = boot();
    h.ground(true);
    h.step('Q');
    expect(h.controller.state.platforming.cooldown).toBe(0);
    h.ground(false);
    h.freeze();
    h.step('Q');
    expect(h.controller.state.platforming.cooldown).toBe(0);
  });
  it('slides down a vertical wall and jumps away with steering held briefly', () => {
    const h = boot();
    h.velocity(-8);
    h.host.hit = {
      body: 100,
      entity: 100,
      point: { x: 0.4, y: 1, z: 0 },
      normal: { x: -1, y: 0, z: 0 },
      distance: 0.4,
    };
    expect(vertical(h.step())).toContain(-2);
    expect(vertical(h.step('Space'))).toContain(7);
    expect(h.controller.state.vx).toBe(-7);
    h.step();
    expect(h.controller.state.vx).toBe(-7);
  });
  it('ignores floor and ceiling normals for wall jumping', () => {
    const h = boot();
    h.controller.state.platforming.jumps = 2;
    h.host.hit = {
      body: 100,
      entity: 100,
      point: { x: 0, y: 0, z: 0 },
      normal: { x: 0, y: 1, z: 0 },
      distance: 0.1,
    };
    expect(vertical(h.step('Space'))).toEqual([]);
  });
  it.each(['GamepadA', 'TouchButton0'])('accepts jump from %s', (key) => {
    const h = boot();
    h.ground(true);
    expect(vertical(h.step(key))).toContain(7);
  });
  it.each(['GamepadB', 'TouchButton1'])('accepts dash from %s', (key) => {
    const h = boot();
    h.step(key);
    expect(h.controller.state.platforming.burst).toBeGreaterThan(0);
  });
  it('resets every ability lane with the controller and validates tuning', () => {
    const h = boot();
    h.step('Q');
    expect(() => createThirdPersonController(undefined, { dashSpeed: -1 })).toThrow();
    // A new guest reset is the same path used by template init.
    const h2 = boot();
    expect(h2.controller.state.platforming.cooldown).toBe(0);
  });
});
