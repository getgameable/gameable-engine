/**
 * The cutscene facade: a clip drawn over the stage at a moment that matters (a
 * boss falls, a level ends, a reveal). The clip is a `video` asset of the
 * manifest, made at build time by the studio's maker and shipped with the game;
 * the host plays it (the core's cutscene player through the bridge), pauses
 * the stage under it, ducks the game's sound and tells the game when it is
 * over as a `cutscene-event` (`ended`, `skipped` or `failed`).
 */
import { assetId } from './assets';
import { requireRuntime } from './state';

/** Options for `cutscene.play`. */
export interface CutscenePlayOptions {
  /** Fade in over the stage, milliseconds. Default 400. */
  fadeIn?: number;
  /** Fade out, milliseconds. Default 400. */
  fadeOut?: number;
  /** A tap or a key ends it early. Default true. */
  skippable?: boolean;
  /** Pause the stage under it and duck the game's sound. Default true. */
  pause?: boolean;
}

/**
 * The cutscene facade.
 *
 * @example
 * ```ts
 * import { cutscene } from 'gameable';
 *
 * cutscene.preload('kael-falls'); // when the fight starts
 * cutscene.play('kael-falls', { fadeIn: 300, skippable: true }); // when the boss falls
 * // later, in the events: { tag: 'cutscene-event', val: { asset, kind: 'ended' | 'skipped' | 'failed', seconds } }
 * ```
 */
export const cutscene = {
  /**
   * Fetch a clip ahead of time so `play` starts the moment it is called.
   *
   * @param asset Manifest id of a `video` entry, or its handle.
   * @returns The asset handle, or 0 when the id is unknown.
   */
  preload(asset: string | number): number {
    const id = typeof asset === 'string' ? assetId(asset) : asset;
    if (id === 0) return 0;
    requireRuntime().commands.cutscene('preload', id);
    return id;
  },

  /**
   * Play a clip over the stage.
   *
   * @param asset Manifest id of a `video` entry, or its handle.
   * @param options Fades, skip, pause.
   * @returns The asset handle (the one a `cutscene-event` will name), or 0 when the id is unknown.
   */
  play(asset: string | number, options?: CutscenePlayOptions): number {
    const id = typeof asset === 'string' ? assetId(asset) : asset;
    if (id === 0) return 0;
    requireRuntime().commands.cutscene(
      'play',
      id,
      options?.fadeIn ?? 400,
      options?.fadeOut ?? 400,
      options?.skippable ?? true,
      options?.pause ?? true,
    );
    return id;
  },

  /**
   * End the clip playing now (it comes back as `skipped`).
   *
   * @returns Nothing.
   */
  skip(): void {
    requireRuntime().commands.cutscene('skip', 0);
  },
};
