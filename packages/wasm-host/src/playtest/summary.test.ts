import { expect, it } from 'vitest';
import type { PlaytestEvent } from './events';
import { summarise, summariseAll } from './summary';

it('sums marks and values, groups hotspots and merges runs without counting inter-run gaps', () => {
  const event = (step: number, kind: string, value = 0, x = 0, note = ''): PlaytestEvent => ({
    step,
    kind,
    value,
    x,
    y: 0,
    z: 0,
    note,
    game: true,
  });
  const run = {
    kind: 'human',
    hz: 60,
    steps: 3600,
    events: [
      event(60, 'death', 0, 0, 'spikes'),
      event(120, 'death', 0, 1, 'lava'),
      event(240, 'death', 0, 9, 'spikes'),
      event(300, 'reward', 5),
      event(360, 'reward', 10),
      event(420, 'damage', 3),
      event(480, 'damage', 4),
      event(500, 'checkpoint'),
      event(600, 'jump-in-air'),
      event(700, 'stuck', 4),
      event(800, 'missed-jump', 3, 9, 'gap'),
      event(900, 'custom'),
      event(1000, 'win'),
    ],
  };
  const one = summarise(run);
  expect(one).toMatchObject({
    kind: 'human',
    seconds: 60,
    wins: 1,
    firstWinSeconds: 16.67,
    deaths: 3,
    gameDeaths: 3,
    deathCauses: { spikes: 2, lava: 1 },
    checkpoints: 1,
    reward: 15,
    damage: 7,
    jumpsInAir: 1,
    marks: { custom: 1 },
    pace: {
      deathsPerMinute: 3,
      rewardsPerMinute: 2,
      checkpointsPerMinute: 1,
      stuckSeconds: 4,
      worstSpotShare: 0.67,
    },
  });
  expect(one.deathSpots.map((spot) => spot.count)).toEqual([2, 1]);
  expect(one.stuckSpots).toHaveLength(1);
  expect(one.missedJumps).toHaveLength(1);
  const combined = summariseAll([run, run]);
  expect(combined).toMatchObject({ seconds: 120, wins: 2, deaths: 6, reward: 30, damage: 14 });
  expect(combined.deathSpots.map((spot) => spot.count)).toEqual([4, 2]);
  expect(combined.pace.rewardsPerMinute).toBe(2);
});
