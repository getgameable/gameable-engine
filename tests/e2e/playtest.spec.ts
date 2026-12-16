/**
 * Playtests, end to end, on a real GPU and real Jolt physics: the page's host loop
 * publishes `window.__gameable.playtest`; a person's runs are recorded through the
 * keyboard, the agent learns from them in the page, and then plays.
 *
 * What each assertion protects:
 *
 * - **the player is found** — the declarative `player` block says `player` for the
 *   game, and the tracker finds that entity's body among the body rows.
 * - **the height map sees the floor** — its rays cast with back faces on: the
 *   arena's floor is a mesh whose triangles face down, which a character stands on and
 *   a default ray passes through. Without them every step reads "a gap ahead".
 * - **the route is planned** — with a goal said, the level is scanned from above (one
 *   batch of real Jolt rays) and the goal on the arena floor is reachable.
 * - **training learns** — behaviour cloning in the page reaches a held-out accuracy
 *   well above what copying the most common walk alone gets.
 * - **the agent plays** — the policy writes the input block, the game moves the hero,
 *   and a run of lives comes back summed up, the mode back to `play`.
 * - **traces travel** — a run gzips and reads back whole, as the sandbox uploads it.
 * - **the agent practises** — a round of play and learning ends with a policy, and
 *   none of practice's runs is kept as a trace.
 * - **the route pilot plays** — with no policy of its own it walks the route on real
 *   physics, and its run is kept as kind `pilot`.
 */
import { expect, test } from '@playwright/test';

import { THIRD_PERSON_BASE_URL } from './playwright.config';

/** The part of the page's playtest controller this spec reads (`gameable/host`). */
interface Pt {
  mode: string;
  traces: {
    header: { steps: number; obsSize: number };
    obs: Float32Array;
    actions: Uint8Array;
  }[];
  tracker: { state: { x: number; z: number } };
  status(): { playerFound: boolean; route: { cells: number; reachable: boolean } | null };
  record(meta?: Record<string, string>): void;
  stop(): unknown;
  train(
    traces?: unknown,
    options?: { epochs?: number },
  ): Promise<{ progress: { moveAccuracy: number } }>;
  run(options: {
    episodes: number;
    maxSeconds: number;
    temperature: number;
    speed: number;
  }): Promise<{ outcomes: string[]; trace: { header: { steps: number } } }>;
  pilot(options: {
    episodes: number;
    maxSeconds: number;
    speed: number;
  }): Promise<{ outcomes: string[]; trace: { header: { kind: string; steps: number } } }>;
  practice(options: {
    rounds: number;
    episodes: number;
    maxSeconds: number;
    speed: number;
  }): Promise<{ rounds: unknown[] }>;
  exportTrace(trace: unknown): Promise<Uint8Array>;
  importTrace(bytes: Uint8Array): Promise<{ header: { steps: number } }>;
}

/** The window this spec reads. */
interface W {
  __AOS_READY__?: unknown;
  __gameable?: { playtest?: Pt };
}

/**
 * Offsets in an observation (`gameable/host` OBS): footing one-hot, the height map's
 * cell half a metre straight ahead (row 1, the middle of five columns).
 */
const ON_GROUND = 4;
const AHEAD = 47 + 5 + 2;

test('records a person, learns from them in the page, and lets the agent play', async ({
  page,
}) => {
  await page.goto(`${THIRD_PERSON_BASE_URL}/?test=1`);
  await page.waitForFunction(
    () => (window as unknown as W).__AOS_READY__ !== undefined,
    undefined,
    {
      timeout: 120_000,
    },
  );
  await page.waitForFunction(
    () => (window as unknown as W).__gameable?.playtest?.status().playerFound === true,
    undefined,
    { timeout: 60_000 },
  );
  await page.click('canvas');

  const hold = async (key: string, ms: number): Promise<void> => {
    await page.keyboard.down(key);
    await page.waitForTimeout(ms);
    await page.keyboard.up(key);
  };
  // The game says no goal: say one on the floor 8 m ahead, as `playtest.goal` would.
  const goalAhead = async (): Promise<void> => {
    await page.evaluate(() => {
      const pt = (window as unknown as W).__gameable?.playtest as unknown as {
        tracker: { state: { x: number; y: number; z: number } };
        mark(mark: unknown): void;
      };
      const { x, y, z } = pt.tracker.state;
      pt.mark({ kind: 'goal', value: 0, entity: 0, position: { x, y, z: z - 8 }, note: '' });
    });
  };
  await goalAhead();
  for (let run = 0; run < 3; run += 1) {
    await page.evaluate((r) => {
      (window as unknown as W).__gameable?.playtest?.record({ run: String(r) });
    }, run);
    for (let lap = 0; lap < 3; lap += 1) {
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(900 + run * 150);
      await hold('Space', 120);
      await page.waitForTimeout(400);
      await hold('KeyD', 500);
      await page.keyboard.up('KeyW');
      await hold('KeyS', 800);
      await hold('KeyA', 450);
    }
    await page.evaluate(() => (window as unknown as W).__gameable?.playtest?.stop());
  }

  const recorded = await page.evaluate(
    ({ onGround, ahead }) => {
      const pt = (window as unknown as W).__gameable?.playtest;
      return (pt?.traces ?? []).map((t) => {
        const size = t.header.obsSize;
        let grounded = 0;
        let seen = 0;
        const moves = new Array<number>(9).fill(0);
        for (let i = 0; i < t.header.steps; i += 1) {
          const move = t.actions[i * 6] ?? 4;
          moves[move] = (moves[move] ?? 0) + 1;
          if (t.obs[i * size + onGround] !== 1) continue;
          grounded += 1;
          // Ground, not a gap: a drop of less than 4 m (a cell is metres / 4 above the feet).
          if ((t.obs[i * size + ahead] ?? -2) > -1) seen += 1;
        }
        return { steps: t.header.steps, grounded, seen, common: Math.max(...moves) };
      });
    },
    { onGround: ON_GROUND, ahead: AHEAD },
  );
  expect(recorded).toHaveLength(3);
  const route = await page.evaluate(
    () => (window as unknown as W).__gameable?.playtest?.status().route,
  );
  expect(route?.reachable).toBe(true);
  expect(route?.cells ?? 0).toBeGreaterThan(100);
  for (const run of recorded) {
    expect(run.steps).toBeGreaterThan(300);
    expect(run.grounded).toBeGreaterThan(100);
    expect(run.seen / run.grounded).toBeGreaterThan(0.9);
  }

  // Copying the most common walk alone would be right this often.
  const common =
    recorded.reduce((sum, run) => sum + run.common, 0) /
    recorded.reduce((sum, run) => sum + run.steps, 0);
  const accuracy = await page.evaluate(async () => {
    const pt = (window as unknown as W).__gameable?.playtest;
    const result = await pt?.train(undefined, { epochs: 15 });
    return result?.progress.moveAccuracy ?? 0;
  });
  expect(accuracy).toBeGreaterThan(common + 0.1);

  // The agent starts where the person stopped: the goal 8 m ahead of it again, as
  // each recording began, not behind it where the person's laps drifted past.
  await goalAhead();
  const played = await page.evaluate(async () => {
    const pt = (window as unknown as W).__gameable?.playtest;
    if (!pt) return null;
    // The way walked, not where it ended: the person's laps come back on themselves, and so do the agent's.
    let walked = 0;
    let x = pt.tracker.state.x;
    let z = pt.tracker.state.z;
    const sample = window.setInterval(() => {
      const step = Math.hypot(pt.tracker.state.x - x, pt.tracker.state.z - z);
      // a life restarted at the run's start is a move of ours, not a walk
      if (step < 2) walked += step;
      x = pt.tracker.state.x;
      z = pt.tracker.state.z;
    }, 50);
    const result = await pt.run({ episodes: 2, maxSeconds: 4, temperature: 0.3, speed: 2 });
    window.clearInterval(sample);
    return {
      outcomes: result.outcomes,
      steps: result.trace.header.steps,
      moved: walked,
      mode: pt.mode,
    };
  });
  expect(played?.outcomes).toEqual(['timeout', 'timeout']);
  expect(played?.steps).toBeGreaterThan(200);
  expect(played?.moved).toBeGreaterThan(2);
  expect(played?.mode).toBe('play');

  const travelled = await page.evaluate(async () => {
    const pt = (window as unknown as W).__gameable?.playtest;
    const first = pt?.traces[0];
    if (!pt || !first) return null;
    const back = await pt.importTrace(await pt.exportTrace(first));
    return { steps: back.header.steps, original: first.header.steps };
  });
  expect(travelled?.steps).toBe(travelled?.original);

  const practised = await page.evaluate(async () => {
    const pt = (window as unknown as W).__gameable?.playtest;
    if (!pt) return null;
    const before = pt.traces.length;
    const result = await pt.practice({ rounds: 1, episodes: 1, maxSeconds: 3, speed: 2 });
    return { rounds: result.rounds.length, kept: pt.traces.length - before, mode: pt.mode };
  });
  expect(practised).toEqual({ rounds: 2, kept: 0, mode: 'play' });

  await goalAhead();
  const piloted = await page.evaluate(async () => {
    const pt = (window as unknown as W).__gameable?.playtest;
    if (!pt) return null;
    const before = pt.traces.length;
    const x = pt.tracker.state.x;
    const z = pt.tracker.state.z;
    const result = await pt.pilot({ episodes: 1, maxSeconds: 3, speed: 2 });
    return {
      kind: result.trace.header.kind,
      kept: pt.traces.length - before,
      moved: Math.hypot(pt.tracker.state.x - x, pt.tracker.state.z - z),
      mode: pt.mode,
    };
  });
  expect(piloted?.kind).toBe('pilot');
  expect(piloted?.kept).toBe(1);
  expect(piloted?.moved).toBeGreaterThan(1);
  expect(piloted?.mode).toBe('play');
});
