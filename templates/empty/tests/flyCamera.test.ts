import { createGuest } from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  endFrame,
  press,
  release,
} from 'gameable/test';
import { expect, it } from 'vitest';
import game from '../src/game';
import { HERO_CENTRE } from '../src/heroDimensions';

it('starts behind the held hero and flies at the configured speed along its pitched view', () => {
  const guest = createGuest(createMockHost({ assets: ['char.hero'] }), game);
  guest.init(createGameConfig({ fixedHz: 60 }));
  const input = createInputState();
  const dt = 1 / 60;
  const start = guest.tick(createFrameInput({ frame: 0, input, dt })).camera;
  const pitch = Number(game.rules?.cameraPitch);
  const initial = { ...start.position };
  expect(start.mode).toBe('free');
  expect(start.follow).toBeUndefined();
  expect(initial.x).toBeCloseTo(0);
  expect(initial.y).toBeCloseTo(
    HERO_CENTRE +
      Number(game.rules?.cameraHeight) -
      Number(game.rules?.cameraDistance) * Math.sin(pitch),
  );
  expect(initial.z).toBeCloseTo(Number(game.rules?.cameraDistance) * Math.cos(pitch));
  expect(start.cameraCut).toBe(false);

  press(input, 'W');
  const step = Number(game.rules?.flySpeed) * dt;
  const flying = guest.tick(createFrameInput({ frame: 1, input, dt }));
  const forward = { ...flying.camera.position };
  expect(forward.y - initial.y).toBeCloseTo(step * Math.sin(pitch), 5);
  expect(forward.z - initial.z).toBeCloseTo(-step * Math.cos(pitch), 5);
  expect(flying.commands.some((command) => command.tag === 'move-character')).toBe(false);

  press(input, 'Shift');
  const boosted = guest.tick(createFrameInput({ frame: 2, input, dt }));
  const fast = { ...boosted.camera.position };
  expect(fast.y - forward.y).toBeCloseTo(3 * (forward.y - initial.y), 5);
  expect(fast.z - forward.z).toBeCloseTo(3 * (forward.z - initial.z), 5);

  release(input, 'W');
  release(input, 'Shift');
  press(input, 'E');
  const rising = guest.tick(createFrameInput({ frame: 3, input, dt })).camera.position;
  expect(rising.x).toBeCloseTo(fast.x, 5);
  expect(rising.y - fast.y).toBeCloseTo(step, 5);
  expect(rising.z).toBeCloseTo(fast.z, 5);
});

it('uses mouse look and the fly pitch limit, and resets flight on a new run', () => {
  const guest = createGuest(createMockHost({ assets: ['char.hero'] }), game);
  const config = createGameConfig({ fixedHz: 60 });
  guest.init(config);
  const input = createInputState();
  input.mouse.locked = true;
  input.mouse.dx = 100;
  input.mouse.dy = -10_000;
  const up = guest.tick(createFrameInput({ frame: 0, input }));
  expect(up.look?.yaw).toBeCloseTo(-0.24);
  expect(up.look?.pitch).toBeCloseTo(1.5);

  endFrame(input);
  press(input, 'F8');
  const possessed = guest.tick(createFrameInput({ frame: 1, input }));
  expect(possessed.camera.mode).toBe('third-person');
  expect(possessed.look?.pitch).toBeCloseTo(Number(game.rules?.cameraMaxPitch));

  guest.init(config);
  const restarted = guest.tick(createFrameInput({ frame: 0 }));
  expect(restarted.camera.mode).toBe('free');
  expect(restarted.look?.pitch).toBeCloseTo(Number(game.rules?.cameraPitch));
});

it('continues to hold and drive room heroes in third person even when F8 is pressed', () => {
  const floor = {
    body: 1000,
    entity: 0,
    point: { x: 0, y: -1, z: 0 },
    normal: { x: 0, y: 1, z: 0 },
    distance: 1,
  };
  let hasFloor = false;
  const guest = createGuest(
    createMockHost({ assets: ['char.hero'], raycast: () => (hasFloor ? floor : null) }),
    game,
  );
  guest.init(createGameConfig({ options: '{"net":{"role":"authority"}}' }));
  const input = createInputState();
  press(input, 'F8');
  press(input, 'W');
  const players = [{ player: 0, seq: 0, input }];
  const held = guest.tick(
    createFrameInput({
      frame: 0,
      input,
      players,
      events: [{ tag: 'player-joined', val: { player: 0, name: 'Builder', data: undefined } }],
    }),
  );
  const heldCamera = held.commands.find((command) => command.tag === 'set-player-camera');
  expect(heldCamera?.val.camera.mode).toBe('third-person');
  const disabled = held.commands.find((command) => command.tag === 'set-body-enabled');
  expect(disabled?.val.enabled).toBe(false);

  hasFloor = true;
  const released = guest.tick(createFrameInput({ frame: 1, input, players }));
  const releasedCamera = released.commands.find((command) => command.tag === 'set-player-camera');
  expect(releasedCamera?.val.camera.mode).toBe('third-person');
  const move = released.commands.find((command) => command.tag === 'move-character');
  expect(move?.val.desiredVelocity.z).toBeLessThan(0);
});

it('ejects from the follow eye and cuts back only after the fly camera has moved', () => {
  const guest = createGuest(createMockHost({ assets: ['char.hero'] }), game);
  guest.init(createGameConfig({ fixedHz: 60 }));
  const input = createInputState();
  const tick = (frame: number) => {
    const output = guest.tick(createFrameInput({ frame, input }));
    endFrame(input);
    return output.camera;
  };
  const initial = { ...tick(0).position };
  press(input, 'F8');
  const firstPossession = tick(1);
  expect(firstPossession.mode).toBe('third-person');
  expect(firstPossession.cameraCut).toBe(false);
  release(input, 'F8');
  tick(2);

  press(input, 'F8');
  const ejected = tick(3);
  expect(ejected.mode).toBe('free');
  expect(ejected.position).toEqual(initial);
  expect(ejected.cameraCut).toBe(false);
  release(input, 'F8');
  press(input, 'E');
  tick(4);

  press(input, 'F8');
  const possessed = tick(5);
  expect(possessed.mode).toBe('third-person');
  expect(possessed.follow).toBe(guest.state.player);
  expect(possessed.cameraCut).toBe(true);
});
