/**
 * A game compiled before the contract's lists grew, on the host of today.
 *
 * The lists of the contract grow: `broken` and `mended` came into `world-event-kind` with
 * things in pieces, `cutscene-event` into the events before that. A game compiled before a
 * case existed has no number for it, and being handed one used to end the game (`"broken"
 * is not one of the cases of world-event-kind`). The host now reads what a compiled game
 * was compiled with from its own module and leaves out the rest, saying so once.
 *
 * The same fixture game is compiled twice: against the contract of today, and against a
 * copy of it without those cases (`ensureOlderFixtureBuilt`). Both are driven by the host's
 * own world bridge: a world with a stone urn in two pieces is in, and the urn is broken and
 * mended, twice over, with a cutscene ending in between. The older game must keep ticking
 * and hear none of it; the game of today must hear all of it.
 *
 * Gated behind `GAMEABLE_BOUNDARY=1` like the rest of the suite.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import {
  BOUNDARY_ENABLED,
  createBoundaryHost,
  createWasmSandbox,
  ensureFixtureBuilt,
  ensureOlderFixtureBuilt,
  type BuiltFixture,
} from './harness.ts';
import type { GameEvent } from '@gameable/sdk';
import type { MockHost } from '@gameable/test-harness';
import type { WorldNotice, WorldService } from '@gameable/world';

/** A thing as the host's world holds it. */
type WorldThing = NonNullable<WorldNotice['thing']>;

/** What one run of a fixture showed. */
interface Run {
  /** The sandbox died. */
  dead: boolean;
  /** Why, when it did. */
  error: string | null;
  /** The frames the game's HUD crossed on: it refreshes every 30 frames while it ticks. */
  hudFrames: number[];
  /** What the game said it heard, in order. */
  heard: string[];
  /** What the host was told was not delivered, in order. */
  withheld: string[];
  /** What the game's own module says it was compiled with. */
  has: { broken: boolean; mended: boolean; joint: boolean; cutscenes: boolean };
}

describe.skipIf(!BOUNDARY_ENABLED)('a game compiled before a kind of event existed', () => {
  let older: Run;
  let today: Run;

  /**
   * Run a fixture for 240 ticks under the host's world bridge.
   *
   * @param built The fixture to run.
   * @returns What it showed.
   */
  async function run(built: BuiltFixture): Promise<Run> {
    const harness = await import('@gameable/test-harness');
    const { createWorldBridge } = await import('@gameable/world');
    const { guestKinds } = await import('../../packages/wasm-host/src/guest-kinds.ts');
    const { pathToFileURL } = await import('node:url');

    const host: MockHost = await createBoundaryHost();
    const sandbox = await createWasmSandbox(host, built);
    sandbox.init(harness.createGameConfig({ seed: 0xa05en, fixedHz: 60 }));

    // The world as the host holds it: a stone urn whose pedestal and bowl come apart.
    const at = { position: { x: 2, y: 0, z: -3 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
    const urn = { index: 0, state: 'loose', label: 'stone urn', ...at } as WorldThing;
    const pedestal = {
      index: 1,
      state: 'loose',
      label: 'stone urn: pedestal',
      ...at,
    } as WorldThing;
    const bowl = { index: 2, state: 'loose', label: 'stone urn: bowl', ...at } as WorldThing;
    const list = {
      version: 1,
      id: 'yard',
      name: 'Yard',
      things: [
        { label: 'stone urn', pieces: [1, 2] },
        { label: 'stone urn: pedestal', pieceOf: 0, away: true },
        { label: 'stone urn: bowl', pieceOf: 0, away: true },
      ],
    };
    let listener: ((notice: WorldNotice) => void) | null = null;
    const world = {
      current: { list },
      things: [urn, pedestal, bowl],
      onNotice(cb: (notice: WorldNotice) => void) {
        listener = cb;
        return () => undefined;
      },
    } as unknown as WorldService;
    // The queue the bridge fills is the one a tick is handed, as on a page.
    const queued: GameEvent[] = [];
    createWorldBridge({ world, events: queued });
    const say = (kind: 'broken' | 'mended'): void => {
      (listener as ((notice: WorldNotice) => void) | null)?.({
        kind,
        thing: urn,
        strength: kind === 'broken' ? 1 : 0,
        joint: 0,
        list: null,
        pieces: [pedestal, bowl],
      });
    };

    const hudFrames: number[] = [];
    const input = harness.createInputState();
    for (let frame = 0; frame < 240; frame += 1) {
      if (frame === 30 || frame === 150) say('broken');
      if (frame === 90 || frame === 210) say('mended');
      if (frame === 120) {
        queued.push({ tag: 'cutscene-event', val: { asset: 1, kind: 'ended', seconds: 2 } });
      }
      const out = sandbox.tick(harness.createFrameInput({ frame, input, events: [...queued] }));
      queued.length = 0;
      if (out.hud !== undefined && out.hud !== null) hudFrames.push(frame);
      harness.endFrame(input);
    }

    const mod = (await import(/* @vite-ignore */ pathToFileURL(built.guestEntry).href)) as {
      instantiate: () => unknown;
    };
    const kinds = guestKinds(Function.prototype.toString.call(mod.instantiate));
    const lines = host.log_;
    return {
      dead: sandbox.dead,
      error: sandbox.error?.message ?? null,
      hudFrames,
      heard: lines.filter((l) => l.msg.startsWith('tiny-game heard')).map((l) => l.msg),
      withheld: lines.filter((l) => l.msg.includes('not delivered')).map((l) => l.msg),
      has: {
        broken: kinds.has('world-event-kind', 'broken'),
        mended: kinds.has('world-event-kind', 'mended'),
        joint: kinds.has('world-event-kind', 'joint'),
        cutscenes: kinds.has('event', 'cutscene-event'),
      },
    };
  }

  beforeAll(async () => {
    older = await run(await ensureOlderFixtureBuilt());
    today = await run(await ensureFixtureBuilt());
  }, 900_000);

  it('builds the older fixture without the later kinds, and reads that from its module', () => {
    expect(older.has).toEqual({ broken: false, mended: false, joint: true, cutscenes: false });
    expect(today.has).toEqual({ broken: true, mended: true, joint: true, cutscenes: true });
  });

  it('keeps the older game ticking through a thing broken and mended under it', () => {
    expect(older.error).toBeNull();
    expect(older.dead).toBe(false);
    // Its HUD went on refreshing every 30 frames to the end.
    expect(older.hudFrames).toEqual([0, 30, 60, 90, 120, 150, 180, 210]);
    expect(older.heard).toEqual([]);
  });

  it('tells the host once for each kind that was not delivered', () => {
    expect(older.withheld).toEqual([
      'this compiled game does not take world-event-kind "broken" (it was compiled before that existed): not delivered to it',
      'this compiled game does not take world-event-kind "mended" (it was compiled before that existed): not delivered to it',
      'this compiled game does not take "cutscene-event" events (it was compiled before that existed): not delivered to it',
    ]);
  });

  it('hands the game of today every one of them', () => {
    expect(today.error).toBeNull();
    expect(today.dead).toBe(false);
    expect(today.withheld).toEqual([]);
    expect(today.hudFrames).toEqual([0, 30, 60, 90, 120, 150, 180, 210]);
    expect(today.heard).toEqual([
      'tiny-game heard broken for thing 0: 2 pieces out',
      'tiny-game heard mended for thing 0: 0 pieces out',
      'tiny-game heard a cutscene ended',
      'tiny-game heard broken for thing 0: 2 pieces out',
      'tiny-game heard mended for thing 0: 0 pieces out',
    ]);
  });
});
