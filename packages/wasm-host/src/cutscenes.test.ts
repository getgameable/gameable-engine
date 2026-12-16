import { pauseFor } from '@gameable/core';
// @vitest-environment jsdom
import { createAssetRegistry, parseManifest } from '@gameable/assets';
import type { Engine } from '@gameable/core';
import type { GameEvent } from '@gameable/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCutsceneBridge } from './cutscenes';

/**
 * Enough of an engine for the bridge: the manifest and the clock.
 *
 * @returns The stand-in and its time.
 */
function engineStub(): { engine: Engine; time: { timeScale: number } } {
  const assets = createAssetRegistry({
    manifest: parseManifest({
      version: 1,
      baseUrl: '/assets/',
      assets: [
        {
          id: 'kael-falls',
          type: 'video',
          src: 'cutscenes/kael-falls.mp4',
          poster: 'cutscenes/kael-falls.jpg',
        },
        { id: 'shot', type: 'audio', src: 'sfx/shot.ogg' },
      ],
    }),
  });
  const time = { timeScale: 0.25 };
  const engine = { assets, ctx: { time } } as unknown as Engine;
  return { engine, time };
}

/**
 * A mixer whose master gain records what it was told.
 *
 * @returns The mixer and the targets it was set to.
 */
function mixerStub(): {
  mixer: { context: { currentTime: number }; buses: { master: { gain: AudioParam } } };
  targets: number[];
} {
  const targets: number[] = [];
  const gain = {
    value: 0.8,
    setTargetAtTime(target: number) {
      targets.push(target);
    },
  } as unknown as AudioParam;
  return { mixer: { context: { currentTime: 1 }, buses: { master: { gain } } }, targets };
}

/**
 * Let the pending promises settle.
 *
 * @returns After the microtasks.
 */
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: () => Promise.resolve(),
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
    configurable: true,
    value: () => undefined,
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'load', {
    configurable: true,
    value: () => undefined,
  });
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('createCutsceneBridge', () => {
  it('plays a video asset over the stage, pauses the clock, ducks the mixer, and hands the end to the game', async () => {
    const { engine, time } = engineStub();
    const { mixer, targets } = mixerStub();
    const events: GameEvent[] = [];
    const bridge = createCutsceneBridge({ engine, events, mixer });
    const asset = engine.assets.resolve('kael-falls');

    bridge.handle({
      action: 'preload',
      asset,
      fadeInMs: 0,
      fadeOutMs: 0,
      skippable: true,
      pause: true,
    });
    expect(document.querySelector('video')).toBeNull(); // fetched, not yet on the page

    bridge.handle({
      action: 'play',
      asset,
      fadeInMs: 100,
      fadeOutMs: 0,
      skippable: true,
      pause: true,
    });
    await settle();
    // A root-absolute manifest base names the game's folder (the game root), here the page's origin.
    expect(bridge.player.playing).toBe(
      new URL('/assets/cutscenes/kael-falls.mp4', document.baseURI).href,
    );
    expect(document.querySelector('video')?.src).toContain('/assets/cutscenes/kael-falls.mp4');
    expect(time.timeScale).toBe(0);
    expect(targets).toEqual([0.8 * 0.15]);
    const poster = document.querySelector<HTMLImageElement>('.aos-cutscene-poster');
    expect(poster?.src).toContain('/assets/cutscenes/kael-falls.jpg');

    pauseFor(time).push('menu');
    document.querySelector('video')?.dispatchEvent(new Event('ended'));
    await vi.advanceTimersByTimeAsync(0);
    await settle();
    expect(time.timeScale).toBe(0);
    pauseFor(time).pop('menu');
    expect(time.timeScale).toBe(0.25);
    expect(targets).toEqual([0.8 * 0.15, 0.8]);
    expect(events).toHaveLength(1);
    expect(events[0]?.tag).toBe('cutscene-event');
    expect(events[0]?.val).toMatchObject({ asset, kind: 'ended' });
    bridge.dispose();
  });

  it('a skip ends the clip as skipped; a clip played without pause leaves the clock and the sound alone', async () => {
    const { engine, time } = engineStub();
    const { mixer, targets } = mixerStub();
    const events: GameEvent[] = [];
    const bridge = createCutsceneBridge({ engine, events, mixer });
    const asset = engine.assets.resolve('kael-falls');
    bridge.handle({
      action: 'play',
      asset,
      fadeInMs: 0,
      fadeOutMs: 0,
      skippable: true,
      pause: false,
    });
    await settle();
    expect(time.timeScale).toBe(0.25);
    expect(targets).toEqual([]);
    bridge.handle({
      action: 'skip',
      asset: 0,
      fadeInMs: 0,
      fadeOutMs: 0,
      skippable: true,
      pause: true,
    });
    await vi.advanceTimersByTimeAsync(0);
    await settle();
    expect(events[0]?.val).toMatchObject({ asset, kind: 'skipped' });
    bridge.dispose();
  });

  it('an asset that is not a video fails at once, with a warning, and a cutscene-event for the game', async () => {
    const { engine } = engineStub();
    const warnings: string[] = [];
    const events: GameEvent[] = [];
    const bridge = createCutsceneBridge({ engine, events, warn: (m) => warnings.push(m) });
    bridge.handle({
      action: 'play',
      asset: engine.assets.resolve('shot'),
      fadeInMs: 0,
      fadeOutMs: 0,
      skippable: true,
      pause: true,
    });
    bridge.handle({
      action: 'preload',
      asset: 99,
      fadeInMs: 0,
      fadeOutMs: 0,
      skippable: true,
      pause: true,
    });
    await settle();
    expect(warnings).toEqual([
      'gameable: cutscene asset "shot" is a audio, not a video',
      'gameable: cutscene asset 99 is not in the manifest',
    ]);
    expect(events).toEqual([
      {
        tag: 'cutscene-event',
        val: { asset: engine.assets.resolve('shot'), kind: 'failed', seconds: 0 },
      },
    ]);
    expect(bridge.player.playing).toBeNull();
    bridge.dispose();
  });
});

it('disposes the underlying cutscene player', () => {
  const { engine } = engineStub();
  const bridge = createCutsceneBridge({ engine, events: [] });
  const dispose = vi.spyOn(bridge.player, 'dispose');
  bridge.dispose();
  expect(dispose).toHaveBeenCalledOnce();
});
