import { describe, expect, it } from 'vitest';

import { assess } from './assess';
import type { PlaytestEvent } from './events';
import { summarise, summariseAll } from './summary';

/**
 * @param step The step.
 * @param kind What.
 * @param where Where: `[x, z]`.
 * @param note Why.
 * @param y Height.
 * @returns An event.
 */
function at(step: number, kind: string, where: [number, number], note = '', y = 12): PlaytestEvent {
  const [x, z] = where;
  return { step, kind, value: kind === 'reward' ? 1 : 0, x, y, z, note, game: true };
}

/**
 * A run: level 1 (goal at z -16) cleared after two falls, level 2 (goal at z -23) with three falls at one spot.
 *
 * @returns The run's summary.
 */
function twoLevels() {
  return summarise({
    kind: 'pilot',
    hz: 60,
    steps: 3600,
    events: [
      at(0, 'goal', [0, -16]),
      at(300, 'death', [0, 5], 'fell'),
      at(700, 'death', [0, -6], 'fell'),
      at(800, 'reward', [0, -3]),
      at(1200, 'reached-goal', [0, -16]),
      at(1200, 'goal', [-1.4, -23]),
      at(1600, 'death', [1, -13], 'fell'),
      at(2000, 'death', [1, -13], 'fell'),
      at(2400, 'death', [1, -13.5], 'fell'),
      at(3000, 'timeout', [1, -12]),
    ],
  });
}

describe('summary by goal', () => {
  it('splits play at each new goal the game says, and counts each level apart', () => {
    const s = twoLevels();
    expect(s.goals).toHaveLength(2);
    const [one, two] = s.goals;
    expect(one).toMatchObject({
      reached: 1,
      deaths: 2,
      attempts: 3,
      timeouts: 0,
      firstReachedSeconds: 20,
    });
    expect(two).toMatchObject({ reached: 0, deaths: 3, attempts: 4, timeouts: 1 });
    expect(two.hardest?.count).toBe(3);
    expect(s.pace.deathsPerMinute).toBe(5);
    expect(s.pace.worstSpotShare).toBe(0.6);
  });

  it('counts only played steps in goal times across runs', () => {
    const run = { kind: 'pilot', hz: 60, steps: 600 };
    const different = summariseAll([
      { ...run, events: [at(0, 'goal', [0, -16])] },
      { ...run, events: [at(0, 'goal', [0, -23])] },
    ]);
    expect(different.seconds).toBe(20);
    expect(different.goals.map((g) => g.seconds)).toEqual([10, 10]);
    const same = summariseAll([
      { ...run, events: [at(0, 'goal', [0, -16])] },
      { ...run, events: [at(0, 'goal', [0, -16]), at(600, 'reached-goal', [0, -16])] },
    ]);
    expect(same.goals[0]?.seconds).toBe(20);
    expect(same.goals[0]?.firstReachedSeconds).toBe(20);
    const deaths = summariseAll([
      { ...run, events: [at(599, 'death', [0, 5])] },
      { ...run, events: [at(0, 'death', [0, 5])] },
    ]);
    expect(deaths.deaths).toBe(2);
    expect(deaths.respawnDeaths).toHaveLength(0);
  });

  it('takes a goal said again where it was for the same level', () => {
    const s = summarise({
      kind: 'agent',
      hz: 60,
      steps: 1200,
      events: [
        at(0, 'goal', [0, -16]),
        at(300, 'death', [0, 5], 'fell'),
        at(301, 'goal', [0, -16]),
        at(900, 'win', [0, -16]),
      ],
    });
    expect(s.goals).toHaveLength(1);
    expect(s.goals[0]).toMatchObject({ reached: 1, deaths: 1, attempts: 2 });
  });
});

describe('respawn deaths', () => {
  it('says when players die again right after coming back to life at one spot', () => {
    const s = summarise({
      kind: 'pilot',
      hz: 60,
      steps: 2000,
      events: [
        at(100, 'death', [0, 5], 'fell'),
        at(400, 'death', [-0.8, -3.2], 'enemy'),
        at(460, 'death', [-0.8, -3.2], 'enemy'),
        at(520, 'death', [-0.9, -3.2], 'enemy'),
        at(1500, 'death', [0, -6], 'fell'),
      ],
    });
    expect(s.respawnDeaths[0]?.count).toBe(2);
    expect(
      s.findings.some(
        (f) => f.includes('within 2 s of coming back to life') && f.includes('enemy'),
      ),
    ).toBe(true);
  });
});

describe('assess', () => {
  it('says a level is possible when someone reached it, and rates how hard', () => {
    const verdict = assess([{ player: 'pilot', summary: twoLevels() }]);
    expect(verdict.levels).toHaveLength(2);
    expect(verdict.levels[0]).toMatchObject({
      possible: true,
      difficulty: 'fair',
      attemptsPerClear: { pilot: 3 },
    });
    expect(verdict.levels[1]).toMatchObject({ possible: null, difficulty: 'unknown' });
    expect(verdict.possible).toBe('unknown');
    expect(verdict.why).toContain('1 of 2');
    expect(verdict.findings.some((f) => f.startsWith('Level 2 was never reached'))).toBe(true);
  });

  it('takes the best player for difficulty, and says impossible when there is no route', () => {
    const easy = summarise({
      kind: 'human',
      hz: 60,
      steps: 600,
      events: [at(0, 'goal', [0, -16]), at(500, 'win', [0, -16])],
    });
    const verdict = assess([
      { player: 'pilot', summary: twoLevels() },
      { player: 'human', summary: easy },
    ]);
    expect(verdict.levels[0]?.difficulty).toBe('trivial');
    expect(verdict.levels[0]?.attemptsPerClear).toEqual({ pilot: 3, human: 1 });

    const blocked = summarise({
      kind: 'pilot',
      hz: 60,
      steps: 600,
      events: [
        at(0, 'goal', [0, -16]),
        {
          ...at(1, 'no-route', [0, 6]),
          note: 'the nearest ground the goal can be reached from is 5.0 m away',
          game: false,
        },
      ],
    });
    const no = assess([{ player: 'pilot', summary: blocked }]);
    expect(no.possible).toBe('no');
    expect(no.levels[0]?.possible).toBe(false);
    expect(no.findings[0]).toContain('No route to the goal');
  });

  it('flags a difficulty spike, and a game the pilot clears at once', () => {
    const spike = assess([{ player: 'pilot', summary: twoLevels() }]);
    expect(spike.fun.some((f) => f.startsWith('Difficulty spike'))).toBe(true);
    const easy = summarise({
      kind: 'pilot',
      hz: 60,
      steps: 1200,
      events: [
        at(0, 'goal', [0, -16]),
        at(500, 'reached-goal', [0, -16]),
        at(500, 'goal', [5, -30]),
        at(1100, 'win', [5, -30]),
      ],
    });
    const verdict = assess([{ player: 'pilot', summary: easy }]);
    expect(verdict.possible).toBe('yes');
    expect(verdict.fun.some((f) => f.startsWith('Maybe too easy'))).toBe(true);
  });

  it('says nothing can be known without a goal', () => {
    const none = summarise({ kind: 'pilot', hz: 60, steps: 600, events: [] });
    const verdict = assess([{ player: 'pilot', summary: none }]);
    expect(verdict.possible).toBe('unknown');
    expect(verdict.why).toContain('playtest.goal');
  });
});
