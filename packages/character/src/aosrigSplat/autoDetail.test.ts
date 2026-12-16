/**
 * Automatic detail: the size rule, the budget rule, and the no-flicker rules, on a fake clock.
 */
import { describe, expect, it } from 'vitest';

import {
  createAutoDetail,
  levelForScreenHeight,
  planLevels,
  screenHeightPx,
  type AutoDetailCharacter,
  type AutoDetailEvent,
} from './autoDetail.js';

const LEVELS = ['128', '256', '512'] as const;
const POINTS: Record<string, number> = { '128': 20_617, '256': 62_193, '512': 145_858 };

/**
 * A character whose swap resolves when the test says so.
 *
 * @param id Its name.
 * @param level Its first level.
 * @param height Its height on screen, pixels (changeable).
 * @returns The character, its state and the pending swap's release.
 */
function fake(id: string, level: string, height: number) {
  const state = { level, height, pending: null as null | (() => void), swaps: [] as string[] };
  const character: AutoDetailCharacter = {
    id,
    levels: LEVELS,
    current: () => state.level,
    points: (l) => POINTS[l],
    screenHeightPx: () => state.height,
    swap: (to) =>
      new Promise<void>((resolve) => {
        state.swaps.push(to);
        state.pending = () => {
          state.level = to;
          state.pending = null;
          resolve();
        };
      }),
  };
  return { character, state };
}

/** A clock and a frame runner: `run(seconds, fps)` steps the governor at 72 frames a second. */
function clock() {
  let t = 0;
  return {
    now: () => t,
    async run(detail: ReturnType<typeof createAutoDetail>, seconds: number, fps: number) {
      const dt = 1 / 72;
      for (let i = 0; i < seconds * 72; i++) {
        t += dt;
        detail.frame(fps, dt);
        if (i % 24 === 0) await Promise.resolve();
      }
      await Promise.resolve();
    },
  };
}

describe('levelForScreenHeight', () => {
  it('gives the heaviest level the height clears, with a band near a threshold', () => {
    expect(levelForScreenHeight(100, LEVELS)).toBe('128');
    expect(levelForScreenHeight(500, LEVELS)).toBe('256');
    expect(levelForScreenHeight(1000, LEVELS)).toBe('512');
    // gaining 512 needs 800 x 1.15 = 920; keeping it holds down to 800 x 0.85 = 680
    expect(levelForScreenHeight(850, LEVELS, undefined, '256')).toBe('256');
    expect(levelForScreenHeight(850, LEVELS, undefined, '512')).toBe('512');
    expect(levelForScreenHeight(600, LEVELS, undefined, '512')).toBe('256');
  });

  it('works out a figure on screen from metres and the eye', () => {
    // 1.7 m at 1.5 m through an eye 1,346 px tall with a 98-degree field: about 660 px
    expect(Math.round(screenHeightPx(1.7, 1.5, 1346, 98))).toBeGreaterThan(600);
    expect(Math.round(screenHeightPx(1.7, 1.5, 1346, 98))).toBeLessThan(720);
    expect(screenHeightPx(1.7, 0, 1346, 98)).toBe(0);
  });
});

describe('createAutoDetail', () => {
  it('steps the heaviest character down after two slow seconds, one change at a time, and logs it', async () => {
    const c = clock();
    const log: AutoDetailEvent[] = [];
    const detail = createAutoDetail({ now: c.now, log: (e) => log.push(e) });
    const a = fake('a', '512', 900);
    const b = fake('b', '256', 900);
    detail.add(a.character);
    detail.add(b.character);
    await c.run(detail, 1.5, 40);
    expect(a.state.swaps).toEqual([]);
    await c.run(detail, 1, 40);
    expect(a.state.swaps).toEqual(['256']);
    expect(b.state.swaps).toEqual([]);
    // nothing else moves while the swap is in flight, nor within four seconds of it
    await c.run(detail, 3, 40);
    expect(b.state.swaps).toEqual([]);
    a.state.pending?.();
    await c.run(detail, 0.5, 40);
    expect(log.map((e) => [e.kind, e.id, e.from, e.to])).toEqual([
      ['step-down', 'a', '512', '256'],
    ]);
    // after the interval and two more slow seconds the next heaviest (b at 256, a at 256: a has equal points) steps
    await c.run(detail, 3, 40);
    expect(a.state.swaps.length + b.state.swaps.length).toBe(2);
  });

  it('steps the nearest character up with five seconds of headroom, never past its size, and not just after a step down', async () => {
    const c = clock();
    const detail = createAutoDetail({ now: c.now });
    const near = fake('near', '128', 1000);
    const far = fake('far', '128', 200);
    detail.add(near.character);
    detail.add(far.character);
    await c.run(detail, 6, 72);
    expect(near.state.swaps).toEqual(['256']);
    expect(far.state.swaps).toEqual([]);
    near.state.pending?.();
    await c.run(detail, 10, 72);
    expect(near.state.swaps).toEqual(['256', '512']);
    near.state.pending?.();
    // the far one is 200 px tall: never above 128
    await c.run(detail, 20, 72);
    expect(far.state.swaps).toEqual([]);
    // a slow spell steps near down; headroom right after does not step it up again for twelve seconds
    await c.run(detail, 3, 40);
    expect(near.state.swaps.at(-1)).toBe('256');
    near.state.pending?.();
    await c.run(detail, 8, 72);
    expect(near.state.swaps.at(-1)).toBe('256');
    await c.run(detail, 6, 72);
    expect(near.state.swaps.at(-1)).toBe('512');
  });

  it('lightens a character that shrank on screen at once (after the interval), whatever the frames', async () => {
    const c = clock();
    const detail = createAutoDetail({ now: c.now });
    const a = fake('a', '512', 1000);
    detail.add(a.character);
    await c.run(detail, 1, 72);
    // 250 px asks for 128: a figure that shrank goes straight to the level its size asks for (no detour via 256)
    a.state.height = 250;
    await c.run(detail, 0.1, 72);
    expect(a.state.swaps).toEqual(['128']);
    a.state.pending?.();
    // grown again to 500 px: 256 after the interval and five seconds of headroom, never 512 (needs 920 to gain)
    a.state.height = 500;
    await c.run(detail, 10, 72);
    expect(a.state.swaps).toEqual(['128', '256']);
  });

  it('does nothing once disposed or with nobody to look after', async () => {
    const c = clock();
    const detail = createAutoDetail({ now: c.now });
    await c.run(detail, 3, 10);
    const a = fake('a', '512', 1000);
    detail.add(a.character);
    detail.dispose();
    await c.run(detail, 5, 10);
    expect(a.state.swaps).toEqual([]);
  });
});

describe('planLevels: the levels under a scene budget, by rank', () => {
  // Fight Lab's phone fighters: two levels each, the points of their packages.
  const fighter = (id: string, p128: number, p256: number, rank: number, height = 500) => ({
    id,
    levels: ['128', '256'],
    points: (l: string) => (l === '128' ? p128 : p256),
    rank: () => rank,
    screenHeightPx: () => height,
  });

  it('starts everyone at the heaviest level when they all fit the budget', () => {
    const plan = planLevels(
      [fighter('elio', 30_007, 117_210, 0), fighter('desmond', 26_683, 103_851, 1)],
      252_000,
    );
    expect([...plan.entries()]).toEqual([
      ['elio', '256'],
      ['desmond', '256'],
    ]);
  });

  it('gives the first in rank the heavier level and steps the rest down when they do not fit, whatever their size', () => {
    const plan = planLevels(
      [
        fighter('rex', 30_561, 119_333, 0, 300),
        fighter('elio', 30_007, 117_210, 1, 900),
        fighter('desmond', 26_683, 103_851, 2, 900),
        fighter('max', 27_949, 108_943, 3, 900),
      ],
      252_000,
    );
    // A rumble of four: the player at 256 with the rest at 128 is 203,972; a second at 256 would be 291,175, over.
    expect(plan.get('rex')).toBe('256');
    expect(plan.get('elio')).toBe('128');
    expect(plan.get('desmond')).toBe('128');
    expect(plan.get('max')).toBe('128');
    // Three: two at 256 with the third at 128 would be 263,226, over; one on one, both at 256 are 236,543, in.
    const three = planLevels(
      [
        fighter('rex', 30_561, 119_333, 0),
        fighter('elio', 30_007, 117_210, 1),
        fighter('desmond', 26_683, 103_851, 2),
      ],
      252_000,
    );
    expect([...three.values()]).toEqual(['256', '128', '128']);
    const pair = planLevels(
      [fighter('rex', 30_561, 119_333, 0), fighter('elio', 30_007, 117_210, 1)],
      252_000,
    );
    expect([...pair.values()]).toEqual(['256', '256']);
  });

  it('without a rank, the biggest on screen comes first, as the governor always chose', () => {
    const plan = planLevels(
      [
        {
          id: 'far',
          levels: ['128', '256'],
          points: (l) => (l === '128' ? 30_000 : 117_000),
          screenHeightPx: () => 200,
        },
        {
          id: 'near',
          levels: ['128', '256'],
          points: (l) => (l === '128' ? 30_000 : 117_000),
          screenHeightPx: () => 800,
        },
      ],
      160_000,
    );
    expect(plan.get('near')).toBe('256');
    expect(plan.get('far')).toBe('128');
  });

  it('the governor ranks by the game first: the player keeps 256 though the opponent is nearer the camera', async () => {
    const c = clock();
    const log: AutoDetailEvent[] = [];
    // Two at 256 are 124,386 points: over a 100,000 budget by one of them.
    const detail = createAutoDetail({
      now: c.now,
      budgetPoints: 100_000,
      log: (e) => log.push(e),
      minSecondsBetween: 0.1,
      dwellSeconds: 0.1,
    });
    const player = fake('player', '256', 500);
    const opponent = fake('opponent', '256', 800);
    player.character = { ...player.character, levels: ['128', '256'], rank: () => 0 };
    opponent.character = { ...opponent.character, levels: ['128', '256'], rank: () => 1 };
    detail.add(player.character);
    detail.add(opponent.character);
    await c.run(detail, 4, 72);
    opponent.state.pending?.();
    await c.run(detail, 1, 72);
    expect(opponent.state.swaps).toEqual(['128']);
    expect(player.state.swaps).toEqual([]);
  });
});
