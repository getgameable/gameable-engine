/**
 * Two lines of the contract joined: a game that has only one side's kinds of event gets
 * what it knows, on the host that has both.
 *
 * The `event` list grew on two lines at once: ours brought `cutscene-event`,
 * `world-event` and `motion-event`, the team's rooms brought `player-joined`, `player-left`, `message`,
 * `exchange-result` and `game-data`. When the two were joined both sets went
 * into the one list, ours first. A kind crosses to a compiled game by its name, never by
 * its place in the list, so neither order would break a game; what a game was compiled
 * without is left out by the host's guard (`packages/wasm-host/src/guest-kinds.ts`).
 *
 * The same fixture game is compiled three times: with our kinds only, with the team's
 * only, and with both (the contract of today). Each runs as a room's authority and is
 * handed the same tape: a player joins and sends two pings (the team's kinds), and a
 * cutscene ends and a thing in a made world is knocked (ours). The fixture answers a ping
 * with a pong and says a line when it hears a cutscene end.
 *
 * Gated behind `GAMEABLE_BOUNDARY=1` like the rest of the suite.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import {
  BOUNDARY_ENABLED,
  SIDES,
  createBoundaryHost,
  createWasmSandbox,
  ensureFixtureBuilt,
  ensureFixtureBuiltWithout,
  type BuiltFixture,
} from './harness.ts';
import type { GameEvent } from '@gameable/sdk';
import type { MockHost } from '@gameable/test-harness';

/** How many frames the tape runs. */
const FRAMES = 90;

/** `game-config.options` a two-seat room's authority boots with. */
const TWO_SEATS = '{"net":{"role":"authority","maxPlayers":1}}';

/** What one run of a fixture showed. */
interface Run {
  /** The sandbox died. */
  dead: boolean;
  /** Why, when it did. */
  error: string | null;
  /** How many steps ran to their end. */
  frames: number;
  /** The pongs seat 0 was sent: one for each ping the game heard. */
  pongs: number;
  /** What the game said it heard of ours, in order. */
  heard: string[];
  /** What the host was told was not delivered, in order. */
  withheld: string[];
}

describe.skipIf(!BOUNDARY_ENABLED)("a game with only one side's kinds of event", () => {
  let ours: Run;
  let theirs: Run;
  let both: Run;

  /**
   * Run a fixture as a room's authority under the one tape.
   *
   * @param built The fixture to run.
   * @returns What it showed.
   */
  async function run(built: BuiltFixture): Promise<Run> {
    const harness = await import('@gameable/test-harness');
    const host: MockHost = await createBoundaryHost();
    const sandbox = await createWasmSandbox(host, built);
    sandbox.init(harness.createGameConfig({ seed: 0xa05en, fixedHz: 60, options: TWO_SEATS }));

    const cutscene: GameEvent = {
      tag: 'cutscene-event',
      val: { asset: 1, kind: 'ended', seconds: 2 },
    };
    const knock: GameEvent = {
      tag: 'world-event',
      val: {
        kind: 'hit',
        thing: 0,
        text: '',
        position: { x: 1, y: 0, z: -2 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        strength: 0.5,
      },
    };
    const tape = harness.simulatePlayers(sandbox, {
      frames: FRAMES,
      players: 2,
      script: (frame, players) => {
        if (frame === 0) players.join(0, 'ana');
        if (frame === 20 || frame === 60) players.message(0, 'ping', '{}');
        if (frame === 40) return { events: [cutscene] };
        if (frame === 50) return { events: [knock] };
        return {};
      },
    });

    const lines = host.log_;
    return {
      dead: sandbox.dead,
      error: sandbox.error?.message ?? null,
      frames: tape.views.length,
      pongs: tape.views
        .flatMap((frame) => frame.find((view) => view.player === 0)?.sends ?? [])
        .filter((send) => send.name === 'pong').length,
      heard: lines.filter((l) => l.msg.startsWith('tiny-game heard')).map((l) => l.msg),
      withheld: lines.filter((l) => l.msg.includes('not delivered')).map((l) => l.msg),
    };
  }

  beforeAll(async () => {
    ours = await run(await ensureFixtureBuiltWithout('ours-only', { events: SIDES.theirs }));
    theirs = await run(await ensureFixtureBuiltWithout('theirs-only', { events: SIDES.ours }));
    both = await run(await ensureFixtureBuilt());
  }, 1_200_000);

  it('hands the game with only our kinds the cutscene, and none of the room', () => {
    expect(ours.error).toBeNull();
    expect(ours.dead).toBe(false);
    expect(ours.frames).toBe(FRAMES);
    expect(ours.heard).toEqual(['tiny-game heard a cutscene ended']);
    expect(ours.pongs).toBe(0);
    expect(ours.withheld).toEqual([
      'this compiled game does not take "player-joined" events (it was compiled before that existed): not delivered to it',
      'this compiled game does not take "message" events (it was compiled before that existed): not delivered to it',
    ]);
  });

  it("hands the game with only the team's kinds the room, and none of ours", () => {
    expect(theirs.error).toBeNull();
    expect(theirs.dead).toBe(false);
    expect(theirs.frames).toBe(FRAMES);
    expect(theirs.pongs).toBe(2);
    expect(theirs.heard).toEqual([]);
    expect(theirs.withheld).toEqual([
      'this compiled game does not take "cutscene-event" events (it was compiled before that existed): not delivered to it',
      'this compiled game does not take "world-event" events (it was compiled before that existed): not delivered to it',
    ]);
  });

  it('hands the game of today both', () => {
    expect(both.error).toBeNull();
    expect(both.dead).toBe(false);
    expect(both.frames).toBe(FRAMES);
    expect(both.pongs).toBe(2);
    expect(both.heard).toEqual(['tiny-game heard a cutscene ended']);
    expect(both.withheld).toEqual([]);
  });
});
