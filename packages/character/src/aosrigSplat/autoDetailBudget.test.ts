/**
 * Automatic detail under a scene budget: the looked-at or nearest character heavier, the others lighter, a holder's
 * margin, and the budget moving with the frames.
 */
import { describe, expect, it } from 'vitest';

import { createAutoDetail, type AutoDetailCharacter, type AutoDetailEvent } from './autoDetail.js';

const LEVELS = ['128', '256', '512'] as const;
const POINTS: Record<string, number> = { '128': 21_000, '256': 63_000, '512': 147_000 };

/**
 * A hero whose swap resolves at once.
 *
 * @param id Its name.
 * @param height Its height on screen, pixels.
 * @param angle Its angle from the view's direction, degrees.
 * @returns The hero and its state.
 */
function hero(id: string, height: number, angle: number) {
  const state = { level: '128', height, angle, swaps: [] as string[] };
  const character: AutoDetailCharacter = {
    id,
    levels: LEVELS,
    current: () => state.level,
    points: (l) => POINTS[l],
    screenHeightPx: () => state.height,
    viewAngleDeg: () => state.angle,
    swap: (to) => {
      state.swaps.push(to);
      state.level = to;
      return Promise.resolve();
    },
  };
  return { character, state };
}

/** A clock and a frame runner at 90 frames a second. */
function clock() {
  let t = 0;
  return {
    now: () => t,
    async run(detail: ReturnType<typeof createAutoDetail>, seconds: number, fps: number) {
      const dt = 1 / 90;
      for (let i = 0; i < seconds * 90; i++) {
        t += dt;
        detail.frame(fps, dt);
        if (i % 30 === 0) await Promise.resolve();
      }
      await Promise.resolve();
    },
  };
}

describe('the scene budget', () => {
  it('gives the looked-at hero 256 and keeps the others at 128 under 130k, four heroes 600 px tall', async () => {
    const c = clock();
    const detail = createAutoDetail({ now: c.now, budgetPoints: 130_000, minSecondsBetween: 1 });
    const heroes = [hero('a', 600, 40), hero('b', 600, 5), hero('c', 600, 45), hero('d', 600, 70)];
    for (const h of heroes) detail.add(h.character);
    await c.run(detail, 6, 90);
    // 4 x 21k = 84k lightest; b (looked at) to 256: 84 - 21 + 63 = 126k fits; nobody else fits a 256 (126 + 42 > 130)
    expect(heroes.map((h) => h.state.level)).toEqual(['128', '256', '128', '128']);
    expect(detail.budget()).toEqual({ points: 130_000, shown: 126_000 });
  });

  it('moves the heavier level to the hero now looked at, with a margin against flicker', async () => {
    const c = clock();
    // 100k: one hero at 256 fits (63 + 21 = 84k), two do not (126k)
    const detail = createAutoDetail({ now: c.now, budgetPoints: 100_000, minSecondsBetween: 1 });
    const a = hero('a', 600, 5);
    const b = hero('b', 600, 40);
    detail.add(a.character);
    detail.add(b.character);
    await c.run(detail, 3, 90);
    expect([a.state.level, b.state.level]).toEqual(['256', '128']);
    // b a little better than a: the holder keeps it (the 20 % margin)
    a.state.angle = 12;
    b.state.angle = 8;
    await c.run(detail, 3, 90);
    expect([a.state.level, b.state.level]).toEqual(['256', '128']);
    // b clearly looked at: a steps down first, then b steps up
    a.state.angle = 60;
    b.state.angle = 0;
    await c.run(detail, 4, 90);
    expect([a.state.level, b.state.level]).toEqual(['128', '256']);
  });

  it('lowers the budget when the frames stay low and raises it with headroom, logging each move', async () => {
    const c = clock();
    const log: AutoDetailEvent[] = [];
    const detail = createAutoDetail({ now: c.now, budgetPoints: 200_000, targetFps: 72, minSecondsBetween: 1, log: (e) => log.push(e) });
    const heroes = [hero('a', 900, 0), hero('b', 900, 30), hero('c', 900, 50)];
    for (const h of heroes) detail.add(h.character);
    await c.run(detail, 8, 90);
    const shownBefore = detail.budget().shown;
    expect(shownBefore).toBeGreaterThan(63_000);
    await c.run(detail, 12, 40);
    expect(detail.budget().points).toBeLessThan(200_000);
    expect(log.some((e) => e.kind === 'budget-down')).toBe(true);
    // the frames neither slow nor roomy: the budget holds and the plan settles (the dwell, then the swap)
    await c.run(detail, 4, 68);
    expect(detail.budget().shown).toBeLessThanOrEqual(detail.budget().points);
    await c.run(detail, 30, 90);
    expect(log.some((e) => e.kind === 'budget-up')).toBe(true);
    // the budget never falls under the lightest levels' sum
    expect(detail.budget().points).toBeGreaterThanOrEqual(63_000);
  });
});
