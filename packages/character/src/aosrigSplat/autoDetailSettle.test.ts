/**
 * The scene budget and its own swaps: a load's stall is not the frames' fault (counted as one, the budget
 * undoes its own lift), the budget never shrinks while the rate is at or above the target, and the default budget comes
 * from the characters' own level sizes.
 */
import { describe, expect, it } from 'vitest';

import { createAutoDetail, createSceneDetail, type AutoDetailCharacter, type AutoDetailEvent } from './autoDetail.js';

const LEVELS = ['128', '256', '512'] as const;
const POINTS: Record<string, number> = { '128': 21_400, '256': 63_000, '512': 147_000 };

/** A hero whose swap resolves when the test says (a load that takes its time). */
function hero(id: string, angle: number) {
  const state = { level: '128', angle, swaps: [] as string[], resolve: null as null | (() => void) };
  const character: AutoDetailCharacter = {
    id,
    levels: LEVELS,
    current: () => state.level,
    points: (l) => POINTS[l],
    screenHeightPx: () => 600,
    viewAngleDeg: () => state.angle,
    swap: (to) =>
      new Promise<void>((resolve) => {
        state.swaps.push(to);
        state.resolve = () => {
          state.level = to;
          state.resolve = null;
          resolve();
        };
      }),
  };
  return { character, state };
}

function clock() {
  let t = 0;
  return {
    now: () => t,
    /** Frames at `fps` for `seconds`, the rate given per frame by `rate(t)` when supplied. */
    async run(detail: ReturnType<typeof createAutoDetail>, seconds: number, fps: number, rate?: (t: number) => number) {
      const dt = 1 / 90;
      for (let i = 0; i < Math.round(seconds * 90); i++) {
        t += dt;
        detail.frame(rate ? rate(t) : fps, dt);
        if (i % 10 === 0) await Promise.resolve();
      }
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

describe('the scene budget and its own swaps', () => {
  it("does not count a load's stall as slow: the budget stays and the lifted hero stays lifted", async () => {
    const c = clock();
    const log: AutoDetailEvent[] = [];
    const detail = createSceneDetail({ now: c.now, budgetPoints: 130_000, deriveBudget: false, targetFps: 40, minSecondsBetween: 1, log: (e) => log.push(e) });
    const heroes = [hero('a', 40), hero('b', 0), hero('c', 45), hero('d', 70)];
    for (const h of heroes) detail.add(h.character);
    // steady 60 against a target of 40: b is asked up after the dwell
    await c.run(detail, 4, 60);
    expect(heroes[1].state.swaps).toEqual(['256']);
    // the load stalls the frames to 12 a second for three seconds, then lands
    await c.run(detail, 3, 12);
    heroes[1].state.resolve?.();
    await c.run(detail, 0.5, 12);
    // and a steady 60 again
    await c.run(detail, 8, 60);
    expect(log.filter((e) => e.kind === 'budget-down')).toHaveLength(0);
    // a steady 60 against a 40 may raise the budget; it never lowers it
    expect(detail.budget().points).toBeGreaterThanOrEqual(130_000);
    expect(heroes[1].state.level).toBe('256');
    expect(heroes[1].state.swaps).toEqual(['256']);
  });

  it('never shrinks the budget while the rate is at or above the target', async () => {
    const c = clock();
    const log: AutoDetailEvent[] = [];
    const detail = createAutoDetail({ now: c.now, budgetPoints: 260_000, targetFps: 72, minSecondsBetween: 1, log: (e) => log.push(e) });
    const heroes = [hero('a', 0), hero('b', 30)];
    for (const h of heroes) {
      detail.add(h.character);
    }
    // the swaps land at once here
    const settle = async () => {
      for (const h of heroes) h.state.resolve?.();
      await Promise.resolve();
    };
    for (let k = 0; k < 30; k++) {
      await c.run(detail, 1, 72);
      await settle();
    }
    expect(log.filter((e) => e.kind === 'budget-down')).toHaveLength(0);
    expect(detail.budget().points).toBeGreaterThanOrEqual(260_000);
    // a rate under the target for long enough still lowers it (the rule is not dead)
    for (let k = 0; k < 6; k++) {
      await c.run(detail, 1, 30);
      await settle();
    }
    expect(log.some((e) => e.kind === 'budget-down')).toBe(true);
  });

  it('derives the default budget from the characters: four at 21.4k / 63k give about 130k and one lift fits', async () => {
    const c = clock();
    const detail = createSceneDetail({ now: c.now, minSecondsBetween: 1 });
    expect(detail.budget().points).toBe(130_000);
    const heroes = [hero('a', 40), hero('b', 0), hero('c', 45), hero('d', 70)];
    for (const h of heroes) detail.add(h.character);
    // 4 x 21,400 + (63,000 - 21,400) = 127,200, and 2 % room
    expect(detail.budget().points).toBe(Math.round(127_200 * 1.02));
    await c.run(detail, 4, 72);
    expect(heroes[1].state.swaps).toEqual(['256']);
    heroes[1].state.resolve?.();
    await c.run(detail, 1, 72);
    expect(detail.budget().shown).toBeLessThanOrEqual(detail.budget().points);
  });
});
