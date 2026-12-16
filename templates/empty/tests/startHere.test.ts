import { actors, createGuest, Transform, type QueryFilter, type Vec3 } from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  press,
} from 'gameable/test';
import { expect, it, vi } from 'vitest';
import game from '../src/game';
import { levels } from '../src/levels';
import { HERO_CENTRE, spawnCentreY } from '../src/heroDimensions';
import { START_HERE_MESSAGE } from '../src/startHereMessage';

const ground = {
  body: 1000,
  entity: 0,
  point: { x: 2, y: 0, z: -4 },
  normal: { x: 0, y: 1, z: 0 },
  distance: 5,
};

it.each([
  { aim: 'floor', dy: 150, normalY: 1, placed: true },
  { aim: 'sky', dy: -250, normalY: 1, placed: false },
  { aim: 'wall', dy: 150, normalY: 0.49, placed: false },
])('handles P aimed at the $aim from the fly camera', ({ dy, normalY, placed }) => {
  const raycast =
    vi.fn<(origin: Vec3, direction: Vec3, distance: number, filter: QueryFilter) => void>();
  const host = createMockHost({
    assets: ['char.hero'],
    raycast(origin, direction, distance, filter) {
      raycast({ ...origin }, { ...direction }, distance, {
        ...filter,
        layers: { ...filter.layers },
      });
      if (distance === 50 || direction.y >= 0) return null;
      return { ...ground, normal: { ...ground.normal, y: normalY } };
    },
  });
  let marker: number | undefined;
  const guest = createGuest(host, {
    ...game,
    init(ctx) {
      game.init?.(ctx);
      marker = actors.named('playerStart')?.entity;
    },
  });
  guest.init(createGameConfig());
  const first = guest.tick(createFrameInput({ frame: 0 }));
  const eye = { ...first.camera.position };
  expect(first.camera.mode).toBe('free');

  const input = createInputState();
  input.mouse.locked = true;
  input.mouse.dx = 100;
  input.mouse.dy = dy;
  press(input, 'P');
  const output = guest.tick(createFrameInput({ frame: 1, input }));
  const search = raycast.mock.calls.find((call) => call[2] === 200);
  expect(search?.[0]).toEqual(eye);
  expect(search?.[3].layers).toEqual({ staticGeometry: true });
  expect(Math.sign(search?.[1].y ?? 0)).toBe(dy > 0 ? -1 : 1);
  const sent = output.commands.find((command) => command.tag === 'send');
  expect(marker).toBeDefined();

  const hero = guest.state.player;
  if (!placed) {
    expect(sent).toBeUndefined();
    expect(Transform.x[marker!]).toBe(0);
    expect(Transform.x[hero]).toBe(0);
    expect(output.camera.mode).toBe('free');
    return;
  }
  const facing = Math.PI - 0.24;
  expect(output.camera.mode).toBe('third-person');
  expect(output.camera.follow).toBe(hero);
  expect(output.camera.cameraCut).toBe(true);
  for (const entity of [marker!, hero]) {
    expect(Transform.x[entity]).toBe(2);
    expect(Transform.y[entity]).toBeCloseTo(spawnCentreY(0));
    expect(Transform.z[entity]).toBe(-4);
    expect(2 * Math.atan2(Transform.qy[entity], Transform.qw[entity])).toBeCloseTo(facing);
  }
  expect(
    output.commands.some(
      (command) =>
        command.tag === 'set-body-transform' &&
        command.val.teleport &&
        command.val.position.x === 2,
    ),
  ).toBe(true);
  expect(sent?.val.name).toBe(START_HERE_MESSAGE);
  const payload = JSON.parse(sent?.val.payload ?? 'null') as { position: number[]; facing: number };
  expect(payload.position).toEqual([2, 0, -4]);
  expect(payload.facing).toBeCloseTo((facing * 180) / Math.PI);
  expect(Transform.y[hero]).toBeGreaterThan(HERO_CENTRE);
});

it('uses the saved PlayerStart position and heading on a fresh guest run', () => {
  const original = levels.main;
  levels.main = {
    ...original,
    actors: [{ class: 'PlayerStart', name: 'playerStart', position: [2, 1.2, -4], yaw: 120 }],
  };
  try {
    const guest = createGuest(
      createMockHost({ assets: ['char.hero'], raycast: () => ground }),
      game,
    );
    guest.init(createGameConfig());
    const output = guest.tick(createFrameInput({ frame: 0 }));
    expect(output.camera.mode).toBe('third-person');
    expect(output.look?.yaw).toBeCloseTo(-Math.PI / 3);
    const hero = guest.state.player;
    expect(Transform.x[hero]).toBe(2);
    expect(Transform.y[hero]).toBeCloseTo(1.2);
    expect(Transform.z[hero]).toBe(-4);
  } finally {
    levels.main = original;
  }
});
