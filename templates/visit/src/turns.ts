/**
 * When the fuller copy of a computer's character comes, so a published character is ready to talk as soon as it
 * can be. The place and the fuller copy (about 40 MB on the line)
 * no longer share it: the place waits for the first character to stand (the engine's loading order, `placeTurn`), and
 * the fuller copy waits for the place to be in and for a quiet moment (`fullTurn`). It ends as it always did, with
 * everything in; only when changes.
 *
 * @module
 */

/** How long the page must have been quiet (no conversation open) before the fuller copy starts, ms. */
export const FULL_QUIET_MS = 2_000;
/** How long the fuller copy waits for that quiet at most once its place is in, ms: a visitor who talks on and on must not
 * be left looking at the lighter copy. */
const FULL_TALK_MS = 60_000;
/** How often the page looks whether a conversation is open, ms. */
const LOOK_MS = 100;
/** How long the fuller copy waits for the place at most, ms: a place that never comes (it failed, it is not there) must
 * not keep the fuller copy away. */
export const FULL_PLACE_MS = 60_000;

/**
 * When the fuller copy may load: the place is in (or there is none, or it has failed), and for the whole of
 * `FULL_QUIET_MS` no conversation has been open; a conversation that stays open puts it off `FULL_TALK_MS` at most. A
 * computer drew the lighter copy; what it looks like once everything is in is as before.
 *
 * @param options What the page knows.
 * @param options.placeIn Resolves once the place is in, or there is none, or it has failed.
 * @param options.talking Whether a conversation is open now.
 * @param options.after How to wait (a test's stand-in).
 * @param options.now The time, ms (a test's stand-in).
 * @returns Resolves when the fuller copy may load; the page loads it then.
 */
export function fullTurn(options: {
  placeIn: Promise<unknown>;
  talking: () => boolean;
  after?: (ms: number, go: () => void) => unknown;
  now?: () => number;
}): Promise<void> {
  const now = options.now ?? ((): number => performance.now());
  const after = options.after ?? ((ms: number, go: () => void): unknown => setTimeout(go, ms));
  const wait = (ms: number): Promise<void> => new Promise((go) => after(ms, go));
  const placed = Promise.race([
    options.placeIn.then(
      () => undefined,
      () => undefined,
    ),
    wait(FULL_PLACE_MS),
  ]);
  return placed.then(async () => {
    const from = now();
    /** Since when no conversation has been open, or null while one is. */
    let quietFrom: number | null = null;
    for (;;) {
      quietFrom = options.talking() ? null : (quietFrom ?? now());
      if (quietFrom !== null && now() - quietFrom >= FULL_QUIET_MS) return;
      if (now() - from >= FULL_TALK_MS) return;
      await wait(LOOK_MS);
    }
  });
}
