/**
 * The scene budget under a sweeping gaze: the heavier level never chases a gaze that sweeps across the heroes, and
 * follows a gaze that rests, after the dwell; the scene-detail defaults.
 */
import { describe, expect, it } from 'vitest';

import { createAutoDetail, createSceneDetail, SCENE_DETAIL_DEFAULTS, type AutoDetailCharacter, type AutoDetailEvent } from './autoDetail.js';

const LEVELS = ['128', '256', '512'] as const;
const POINTS: Record<string, number> = { '128': 21_000, '256': 63_000, '512': 147_000 };

/** Four heroes across the view, 600 px tall (21k / 63k / 147k points: one at 256 and three at 128 need 126k, so the
 * tests give 130k); the gaze is a yaw in degrees. */
function heroes() {
  const gaze = { yaw: 0 };
  const made = [-30, -10, 10, 30].map((at, k) => {
    const state = { level: '128', swaps: [] as string[] };
    const character: AutoDetailCharacter = {
      id: `h${String(k)}`,
      levels: LEVELS,
      current: () => state.level,
      points: (l) => POINTS[l],
      screenHeightPx: () => 600,
      viewAngleDeg: () => Math.abs(gaze.yaw - at),
      swap: (to) => {
        state.swaps.push(to);
        state.level = to;
        return Promise.resolve();
      },
    };
    return { character, state, at };
  });
  return { gaze, made };
}

function clock() {
  let t = 0;
  return {
    now: () => t,
    async run(detail: ReturnType<typeof createAutoDetail>, seconds: number, step?: (tSeconds: number) => void) {
      const dt = 1 / 90;
      const frames = Math.round(seconds * 90);
      for (let i = 0; i < frames; i++) {
        t += dt;
        step?.(t);
        detail.frame(90, dt);
        if (i % 30 === 0) await Promise.resolve();
      }
      await Promise.resolve();
    },
  };
}

describe('the scene budget under a sweeping gaze', () => {
  it('moves nothing while the gaze sweeps across the four, then follows the gaze that rests', async () => {
    const c = clock();
    const log: AutoDetailEvent[] = [];
    const detail = createSceneDetail({ now: c.now, budgetPoints: 130_000, minSecondsBetween: 1, log: (e) => log.push(e), targetFps: undefined });
    const { gaze, made } = heroes();
    for (const h of made) detail.add(h.character);
    // the gaze rests on the second hero: it gets 256
    gaze.yaw = -10;
    await c.run(detail, 6);
    expect(made.map((h) => h.state.level)).toEqual(['128', '256', '128', '128']);
    const swapsBefore = made.map((h) => h.state.swaps.length);
    // three sweeps across the four, 2 s each way: nothing moves
    await c.run(detail, 12, (t) => {
      const phase = ((t * 1000) % 4000) / 4000;
      gaze.yaw = -40 + 80 * (phase < 0.5 ? phase * 2 : 2 - phase * 2);
    });
    expect(made.map((h) => h.state.swaps.length)).toEqual(swapsBefore);
    expect(made.map((h) => h.state.level)).toEqual(['128', '256', '128', '128']);
    // the gaze rests on the fourth: within a few seconds the second steps down and the fourth up, once each
    gaze.yaw = 30;
    await c.run(detail, 8);
    expect(made.map((h) => h.state.level)).toEqual(['128', '128', '128', '256']);
    expect(made[1].state.swaps.length).toBe(swapsBefore[1] + 1);
    expect(made[3].state.swaps.length).toBe(swapsBefore[3] + 1);
    expect(log.filter((e) => e.kind === 'failed')).toHaveLength(0);
  });

  it('keeps the dwell: a gaze that rests shorter than the dwell moves nothing', async () => {
    const c = clock();
    const detail = createAutoDetail({ now: c.now, budgetPoints: 130_000, minSecondsBetween: 1, dwellSeconds: 1.5 });
    const { gaze, made } = heroes();
    for (const h of made) detail.add(h.character);
    gaze.yaw = -30;
    await c.run(detail, 5);
    expect(made[0].state.level).toBe('256');
    // hops of one second between heroes: under the dwell, nothing moves
    for (let k = 0; k < 6; k++) {
      gaze.yaw = made[(k + 1) % 4].at;
      await c.run(detail, 1);
    }
    expect(made.map((h) => h.state.level)).toEqual(['256', '128', '128', '128']);
  });

  it('has the scene defaults', () => {
    expect(SCENE_DETAIL_DEFAULTS.budgetPoints).toBe(130_000);
    expect(SCENE_DETAIL_DEFAULTS.dwellSeconds).toBe(1.5);
    expect(SCENE_DETAIL_DEFAULTS.settleSeconds).toBe(1);
    const detail = createSceneDetail();
    expect(detail.budget().points).toBe(130_000);
  });
});
