import { actors, createGuest } from '@gameable/sdk';
import type { ActorHandle, GameDefinition, GameEvent, Vec3 } from '@gameable/sdk';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  endFrame,
  press,
  release,
} from './frame-input';
import { createMockHost } from './mock-host';
import type { LogLine, MockAsset } from './mock-host';

/**
 * An actor snapshot, safe for assertions.
 *
 * @example
 * ```ts
 * import type { GameTestActor } from 'gameable/test';
 * const door: GameTestActor = { position: { x: 0, y: 0, z: 0 }, props: { open: true } };
 * console.log(door.props.open);
 * ```
 */
export interface GameTestActor {
  position: Readonly<Vec3>;
  props: Record<string, unknown>;
}

/**
 * Render an assertion value, including objects and strings.
 *
 * @param value Assertion operand.
 * @returns Readable assertion text.
 */
function display(value: unknown): string {
  try {
    // JSON.stringify(undefined) returns undefined despite its library return type.
    const text = JSON.stringify(value) as string | undefined;
    return text ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Small runtime assertions without a Vitest dependency.
 *
 * @param actual Value to assert on.
 * @returns Strict equality, truthiness and null assertions.
 * @example
 * ```ts
 * import { expect } from 'gameable/test';
 * expect(2).toBe(2);
 * ```
 */
export function expect(actual: unknown): {
  toBe(expected: unknown): void;
  toBeTruthy(): void;
  toBeNull(): void;
} {
  return {
    toBe(expected) {
      if (!Object.is(actual, expected))
        throw new Error(`Expected ${display(actual)} to be ${display(expected)}`);
    },
    toBeTruthy() {
      if (!actual) throw new Error(`Expected ${display(actual)} to be truthy`);
    },
    toBeNull() {
      if (actual !== null) throw new Error(`Expected ${display(actual)} to be null`);
    },
  };
}

/**
 * A fresh deterministic game, using mock assets and no real physics.
 *
 * @example
 * ```ts
 * import type { GameTest } from 'gameable/test';
 * export function test_smoke(t: GameTest): void {
 *   t.step(60);
 *   t.expect(t.log.some((line) => line.level === 'error')).toBe(false);
 * }
 * ```
 */
export interface GameTest {
  step(frames?: number): void;
  press(key: string): void;
  release(key: string): void;
  actor(name: string): GameTestActor | null;
  hud(): Record<string, unknown> | null;
  expect: typeof expect;
  readonly log: readonly LogLine[];
}

/**
 * Create a gameplay test context. Shut it down when the test finishes.
 *
 * @param definition This game's default export.
 * @param assets Manifest entries resolved by the strict mock host.
 * @returns The test context and its cleanup function.
 * @example
 * ```ts
 * import { defineGame } from 'gameable';
 * import { createGameTest } from 'gameable/test';
 * const { t, shutdown } = createGameTest(defineGame({}));
 * t.step(60);
 * shutdown();
 * ```
 */
export function createGameTest(
  definition: GameDefinition,
  assets: readonly MockAsset[] = [],
): {
  t: GameTest;
  shutdown(): void;
} {
  const host = createMockHost({ assets });
  let currentActors: readonly ActorHandle[] = [];
  const capture = (): void => {
    currentActors = actors.all();
  };
  const guest = createGuest(host, {
    ...definition,
    init(ctx) {
      definition.init?.(ctx);
      capture();
    },
    update(ctx) {
      definition.update?.(ctx);
      capture();
    },
  });
  const config = createGameConfig();
  guest.init(config);
  const input = createInputState();
  let frame = 0;
  const start: GameEvent[] = [
    {
      tag: 'resized',
      val: { width: config.viewportWidth, height: config.viewportHeight, devicePixelRatio: 1 },
    },
    { tag: 'start', val: { reason: 'playtest' } },
  ];
  const noEvents: GameEvent[] = [];
  return {
    shutdown: () => {
      guest.shutdown();
    },
    t: {
      expect,
      log: host.log_,
      step(frames = 1) {
        if (!Number.isSafeInteger(frames) || frames < 0)
          throw new Error('step expects a nonnegative integer');
        for (let i = 0; i < frames; i++) {
          guest.tick(createFrameInput({ frame, input, events: frame === 0 ? start : noEvents }));
          frame++;
          endFrame(input);
        }
      },
      press: (key) => {
        press(input, key);
      },
      release: (key) => {
        release(input, key);
      },
      actor(actorName) {
        const actor = currentActors.find((actor) => actor.name === actorName && actor.alive);
        return actor?.alive
          ? {
              position: { ...actor.position },
              props: structuredClone(actor.props) as Record<string, unknown>,
            }
          : null;
      },
      hud: () => structuredClone(guest.state.hud.last),
    },
  };
}
