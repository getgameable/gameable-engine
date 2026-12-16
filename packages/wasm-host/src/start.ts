/** The shared page-side Play contract. No browser gesture is synthesized here. */
import type { Engine } from '@gameable/core';
import type { GameEvent } from '@gameable/sdk';

/** Why play begins. Capture callbacks must leave pointer lock and gated audio optional. */
export interface StartOptions {
  /** Defaults to `player`. */
  reason?: 'player' | 'capture' | 'playtest';
}

type StartHandler = (options: Readonly<Required<StartOptions>>) => void | Promise<void>;
const handlers: { fn: StartHandler }[] = [];
let started = false;
let requested = false;
let generation = 0;
let engine: Engine | null = null;
let events: GameEvent[] | null = null;
let attached: (() => void) | null = null;
let cancel: (() => void) | null = null;
let ready: Promise<void> | null = null;
let detachCurrent: (() => void) | null = null;

/**
 * Register what the page's Play does. Handlers run once in registration order.
 * The first handler runs synchronously, preserving a player's browser gesture.
 *
 * @param fn Hide the title and optionally unlock audio or pointer lock for a player.
 * @returns Unregister the handler when the page is disposed.
 * @example
 * ```ts
 * import { onStart, startGame } from 'gameable/host';
 * onStart(({ reason }) => {
 *   document.querySelector('#title')?.remove();
 *   if (reason === 'player') document.querySelector('canvas')?.requestPointerLock();
 * });
 * document.querySelector('#play')?.addEventListener('click', () => { void startGame(); });
 * ```
 */
export function onStart(fn: StartHandler): () => void {
  const entry = { fn };
  handlers.push(entry);
  return () => {
    const index = handlers.indexOf(entry);
    if (index >= 0) handlers.splice(index, 1);
  };
}

/**
 * Run Play once, queue the guest's `start` event, then wait for two rendered frames.
 * Repeated calls resolve immediately, including while the first call is pending.
 * With no handlers the guest still starts. Handler failures reject the first call; later calls still resolve immediately.
 *
 * @param opts The reason, available to each page handler.
 * @returns Completion of Play and two subsequent rendered frames.
 * @example
 * ```ts
 * import { startGame } from 'gameable/host';
 * await startGame({ reason: 'capture' });
 * ```
 */
export async function startGame(opts: StartOptions = {}): Promise<void> {
  if (requested) return;
  requested = true;
  const run = generation;
  const reason = opts.reason ?? 'player';
  const ran = new Set<(typeof handlers)[number]>();
  const runHandlers = async (): Promise<void> => {
    for (
      let next = handlers.find((handler) => !ran.has(handler));
      next;
      next = handlers.find((handler) => !ran.has(handler))
    ) {
      ran.add(next);
      await next.fn({ reason });
      if (generation !== run) return;
    }
  };
  await runHandlers();
  if (generation !== run) return;
  if (engine === null)
    await new Promise<void>((resolve) => {
      attached = resolve;
    });
  if (generation !== run) return;
  if (ready !== null) await ready;
  if (generation !== run) return;
  await runHandlers();
  if (generation !== run) return;
  const current = engine;
  const queue = events;
  if (current === null || queue === null) return;
  queue.push({ tag: 'start', val: { reason } });
  started = true;
  await new Promise<void>((resolve) => {
    let remaining = 2;
    const finish = (): void => {
      off();
      cancel = null;
      resolve();
    };
    const off = current.events.on('engine:frame', () => {
      remaining -= 1;
      if (remaining === 0) finish();
    });
    // Disposing a page must not leave its frame listener or caller hanging.
    cancel = finish;
  });
}

/**
 * Bind the contract to the host's existing event queue and rendered-frame clock.
 *
 * @param host The page's engine.
 * @param queue Events consumed by the next guest tick.
 * @returns Detach on host disposal.
 */
export function attachStart(host: Engine, queue: GameEvent[]): () => void {
  engine = host;
  events = queue;
  let offReady: (() => void) | null = null;
  let resolveReady: (() => void) | null = null;
  // Adapters are created before async sandbox boot. Wait for the actual loop
  // start so an early capture also runs Play handlers registered during boot.
  ready = !host.running
    ? new Promise<void>((resolve) => {
        resolveReady = resolve;
        offReady = host.events.on('engine:start', () => {
          offReady?.();
          offReady = null;
          if (engine === host && events === queue) ready = null;
          resolve();
        });
      })
    : null;
  publishStart();
  attached?.();
  attached = null;
  const detach = (): void => {
    if (engine !== host || events !== queue) return;
    detachCurrent = null;
    generation += 1;
    offReady?.();
    resolveReady?.();
    ready = null;
    cancel?.();
    engine = null;
    events = null;
    started = false;
    requested = false;
  };
  detachCurrent = detach;
  return detach;
}

/** Publish alongside editor/playtest, including before a template finishes booting. */
function publishStart(): void {
  const holder = globalThis as { __gameable?: object };
  const page = (holder.__gameable ??= {});
  Object.defineProperties(page, {
    startGame: { value: startGame, configurable: true, enumerable: true },
    started: { get: () => started, configurable: true, enumerable: true },
  });
}
publishStart();

/**
 * Cancel this session's Play, including a menu start waiting for a host that
 * failed to boot. Page handlers remain registered until their owners remove them.
 *
 * @example
 * import { resetStart } from 'gameable/host';
 * resetStart(); // Before showing the next session's menu.
 */
export function resetStart(): void {
  detachCurrent?.();
  generation += 1;
  requested = false;
  started = false;
  attached?.();
  attached = null;
}
