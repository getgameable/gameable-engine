/**
 * The cutscene bridge: the core's cutscene player wired to a running engine
 * and to the game.
 *
 * The game asks through the SDK (`cutscene.preload / play / skip`, a `video`
 * asset of the manifest, never a URL); the bridge resolves the asset's URL and
 * poster, plays it over the stage with the core player, pauses the stage under
 * it (the time scale to 0 and back to what it was), ducks the game's sound (the
 * mixer's master bus, back when it ends), and hands the end to the game as a
 * `cutscene-event` (`ended`, `skipped` or `failed`).
 *
 * A cutscene is an option a game asks for, never a default: a page wires the
 * bridge only when its game calls one.
 */
import type { Engine } from '@gameable/core';
import { createCutscenePlayer, pauseFor } from '@gameable/core';
import type { CutscenePlayer, CutscenePlayerOptions } from '@gameable/core';
import type { CutsceneCmd, GameEvent } from '@gameable/sdk';

/** What the bridge needs of a mixer: the master bus and the clock. The audio module's engine fits. */
export interface CutsceneMixer {
  readonly context: { readonly currentTime: number };
  readonly buses: { readonly master: { readonly gain: AudioParam } };
}

/** Options for {@link createCutsceneBridge}. */
export interface CutsceneBridgeOptions {
  /** The engine: the manifest's URLs and the time scale. */
  readonly engine: Engine;
  /** Where the game's events go (`adapter.events` of the engine adapter). */
  readonly events: GameEvent[];
  /** The mixer to duck under a clip. Nothing is ducked without one. */
  readonly mixer?: CutsceneMixer;
  /** Seconds the duck takes to settle, each way. Default 0.25. */
  readonly duckSeconds?: number;
  /** Passed to the core player (the container, the stacking order, the words). */
  readonly player?: Omit<CutscenePlayerOptions, 'onPause' | 'onDuck'>;
  /** Where warnings go. Defaults to `console.warn`. */
  readonly warn?: (message: string) => void;
}

/** The bridge. */
export interface CutsceneBridge {
  /** The core player underneath, for a page that plays a clip of its own. */
  readonly player: CutscenePlayer;
  /** The engine adapter's `cutscene` option: hand the game's commands here. */
  handle(command: CutsceneCmd): void;
  /** Drop the player and its preloaded clips. */
  dispose(): void;
}

const DEFAULT_DUCK_SECONDS = 0.25;

/**
 * Make the bridge.
 *
 * @param options See {@link CutsceneBridgeOptions}.
 * @returns The bridge; pass `bridge.handle` as the adapter's `cutscene` option.
 *
 * @example
 * ```ts
 * import { createCutsceneBridge } from 'gameable/host';
 *
 * const cutscenes = createCutsceneBridge({ engine, events: adapter.events, mixer: engine.get('audio') });
 * // createEngineAdapter({ ..., cutscene: cutscenes.handle })
 * cutscenes.handle({ action: 'preload', asset: engine.assets.resolve('kael-falls'), fadeInMs: 0, fadeOutMs: 0, skippable: true, pause: true });
 * ```
 */
export function createCutsceneBridge(options: CutsceneBridgeOptions): CutsceneBridge {
  const { engine, events } = options;
  const warn =
    options.warn ??
    ((m: string) => {
      console.warn(m);
    });
  const duckSeconds = options.duckSeconds ?? DEFAULT_DUCK_SECONDS;
  /** The master gain before a clip ducked it. */
  let gainBefore: number | null = null;

  const player = createCutscenePlayer({
    ...options.player,
    onPause(paused) {
      if (paused) pauseFor(engine.ctx.time).push('cutscene');
      else pauseFor(engine.ctx.time).pop('cutscene');
    },
    onDuck(level) {
      const mixer = options.mixer;
      if (mixer === undefined) return;
      const gain = mixer.buses.master.gain;
      const now = mixer.context.currentTime;
      if (level < 1) {
        if (gainBefore === null) gainBefore = gain.value;
        gain.setTargetAtTime(gainBefore * level, now, duckSeconds / 3);
      } else if (gainBefore !== null) {
        gain.setTargetAtTime(gainBefore, now, duckSeconds / 3);
        gainBefore = null;
      }
    },
  });

  /**
   * The clip's URL and poster for an asset handle.
   *
   * @param asset The `video` asset's handle.
   * @returns The URLs, or `null` with a warning when the handle names no video.
   */
  function urlsOf(asset: number): { url: string; poster?: string } | null {
    const entry = engine.assets.entry(asset);
    const url = engine.assets.url(asset);
    if (entry === undefined || url === undefined) {
      warn(`gameable: cutscene asset ${String(asset)} is not in the manifest`);
      return null;
    }
    if (entry.type !== 'video') {
      warn(`gameable: cutscene asset "${entry.id}" is a ${entry.type}, not a video`);
      return null;
    }
    const poster = engine.assets.poster(asset);
    return poster === undefined ? { url } : { url, poster };
  }

  return {
    player,
    handle(command) {
      switch (command.action) {
        case 'preload': {
          const urls = urlsOf(command.asset);
          if (urls === null) return;
          void player.preload(urls.url, { poster: urls.poster });
          return;
        }
        case 'play': {
          const urls = urlsOf(command.asset);
          if (urls === null) {
            events.push({
              tag: 'cutscene-event',
              val: { asset: command.asset, kind: 'failed', seconds: 0 },
            });
            return;
          }
          const asset = command.asset;
          void player
            .play(urls.url, {
              fadeIn: command.fadeInMs,
              fadeOut: command.fadeOutMs,
              skippable: command.skippable,
              pause: command.pause,
              // `pause` false means the game goes on under the clip, sound included
              ...(command.pause ? {} : { duck: 1 }),
              ...(urls.poster === undefined ? {} : { poster: urls.poster }),
            })
            .then((end) => {
              events.push({
                tag: 'cutscene-event',
                val: { asset, kind: end.reason, seconds: end.seconds },
              });
            });
          return;
        }
        case 'skip':
          player.skip();
          return;
        default: {
          const exhaustive: never = command.action;
          warn(`gameable: unknown cutscene action ${String(exhaustive)}`);
        }
      }
    },
    dispose() {
      player.dispose();
    },
  };
}
