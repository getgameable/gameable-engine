import { expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { createGuest } from '../runtime';
import { createMatchModule } from './match';
import { createMoverModule } from './movers';

it('course floors and moving obstacles block the Vehicle channel without becoming sensors', () => {
  const match = createMatchModule({
    maxPlayers: 1,
    history: 8,
    spawns: [[0, 3, 0]],
    start: 'all-ready',
    minPlayers: 1,
    soloMinPlayers: 1,
    lateJoin: 'spectate-after-loading',
    spectatorSpawnZ: 3,
    loadingSeconds: 20,
    cardSeconds: 1.5,
    countdownSeconds: 4.5,
    limitSeconds: 180,
    afterFirstSeconds: 90,
    resultsSeconds: 8,
  });
  const movers = createMoverModule(match, {
    floors: [[0, -1, 0, 10, 1, 10]],
    movers: [
      {
        id: 'bar',
        position: [0, 1, 4],
        bounds: [2, 1, 0.5],
        collider: { shape: 'box', dims: [2, 1, 0.5], rotation: [0, 0, 0, 1] },
        motion: { kind: 'rotate-y', angularRate: 1 },
        carry: false,
        knock: 'none',
      },
    ],
    contact: { foot: 1, carryTolerance: 0.1 },
    knock: { speed: 1, duration: 1, cooldown: 1, margin: 0.1 },
    palette: [[1, 1, 1]],
  });
  const guest = createGuest(createMockHost(), { spawns: movers.spawns });
  guest.init(createGameConfig());
  const bodies = guest.tick(createFrameInput()).commands.filter((c) => c.tag === 'add-body');
  expect(bodies).toHaveLength(2);
  expect(bodies.map((c) => c.val.kind)).toEqual(['fixed', 'kinematic']);
  for (const body of bodies) {
    expect(body.val.mask.user4).toBe(true);
    expect(body.val.flags.sensor).toBe(false);
  }
  guest.shutdown();
});
