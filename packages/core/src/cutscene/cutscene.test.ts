// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCutscenePlayer } from './cutscene.js';

/** jsdom has no media pipeline: `play` is stubbed per test, `pause` and `load` are no-ops. */
const played: HTMLVideoElement[] = [];
let playImpl: (video: HTMLVideoElement) => Promise<void>;

/**
 * A browser's refusal to start a clip with sound before a touch.
 *
 * @returns The error a phone throws.
 */
function notAllowed(): Error {
  const err = new Error("play() failed because the user didn't interact with the document first.");
  err.name = 'NotAllowedError';
  return err;
}

/**
 * Let the pending promises settle.
 *
 * @returns After the microtasks.
 */
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
}

/**
 * The clip in the layer right now.
 *
 * @returns The video element.
 */
function video(): HTMLVideoElement {
  const v = document.querySelector<HTMLVideoElement>('.aos-cutscene video');
  if (v === null) throw new Error('no video in the layer');
  return v;
}

/**
 * The layer.
 *
 * @returns The element.
 */
function layer(): HTMLElement {
  const l = document.querySelector<HTMLElement>('.aos-cutscene');
  if (l === null) throw new Error('no layer');
  return l;
}

beforeEach(() => {
  vi.useFakeTimers();
  played.length = 0;
  playImpl = () => Promise.resolve();
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value(this: HTMLVideoElement) {
      played.push(this);
      return playImpl(this);
    },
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

describe('createCutscenePlayer', () => {
  it('draws the layer over the stage, fades in, pauses and ducks, and comes back when the clip ends', async () => {
    const paused: boolean[] = [];
    const ducked: number[] = [];
    const player = createCutscenePlayer({
      onPause: (p) => paused.push(p),
      onDuck: (d) => ducked.push(d),
      now: () => Date.now(),
    });
    const l = layer();
    expect(l.style.display).toBe('none');
    expect(l.style.zIndex).toBe('25');

    const ends: string[] = [];
    player.on('end', (e) => ends.push(e.reason));
    const done = player.play('/cutscenes/kael-falls.mp4', {
      fadeIn: 100,
      fadeOut: 200,
      poster: '/cutscenes/kael-falls.jpg',
    });
    await settle();
    expect(player.playing).toBe('/cutscenes/kael-falls.mp4');
    expect(l.style.display).toBe('block');
    expect(l.style.opacity).toBe('1');
    expect(l.style.transition).toContain('100ms');
    expect(paused).toEqual([true]);
    expect(ducked).toEqual([0.15]);
    expect(played).toHaveLength(1);
    expect(video().getAttribute('playsinline')).toBe('');
    expect(video().muted).toBe(false);
    const poster = l.querySelector<HTMLImageElement>('.aos-cutscene-poster');
    expect(poster?.style.display).toBe('block');
    expect(poster?.src).toContain('/cutscenes/kael-falls.jpg');
    expect(l.querySelector('.aos-cutscene-hint')?.textContent).toBe('Tap to skip');

    // the first frame hides the poster
    Object.defineProperty(video(), 'currentTime', {
      configurable: true,
      value: 0.04,
      writable: true,
    });
    video().dispatchEvent(new Event('timeupdate'));
    expect(poster?.style.display).toBe('none');

    video().dispatchEvent(new Event('ended'));
    await settle();
    expect(player.playing).toBeNull();
    expect(l.style.opacity).toBe('0');
    expect(l.style.transition).toContain('200ms');
    expect(l.style.display).toBe('block');
    vi.advanceTimersByTime(200);
    const end = await done;
    expect(end.reason).toBe('ended');
    expect(end.url).toBe('/cutscenes/kael-falls.mp4');
    expect(l.style.display).toBe('none');
    expect(paused).toEqual([true, false]);
    expect(ducked).toEqual([0.15, 1]);
    expect(ends).toEqual(['ended']);
    player.dispose();
    expect(document.querySelector('.aos-cutscene')).toBeNull();
  });

  it('a tap or Escape skips when allowed; neither does when not', async () => {
    const player = createCutscenePlayer();
    let done = player.play('/a.mp4', { fadeOut: 0 });
    await settle();
    layer().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect((await done).reason).toBe('skipped');

    done = player.play('/a.mp4', { fadeOut: 0 });
    await settle();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await vi.advanceTimersByTimeAsync(0);
    expect((await done).reason).toBe('skipped');

    done = player.play('/a.mp4', { fadeOut: 0, skippable: false });
    await settle();
    expect(layer().querySelector<HTMLElement>('.aos-cutscene-hint')?.style.display).toBe('none');
    layer().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(player.playing).toBe('/a.mp4');
    player.skip();
    await vi.advanceTimersByTimeAsync(0);
    expect((await done).reason).toBe('skipped');
  });

  it('preloads a clip once and plays the same element', async () => {
    const player = createCutscenePlayer();
    const ready = player.preload('/b.mp4', { poster: '/b.jpg' });
    const videos = document.querySelectorAll('video');
    expect(videos).toHaveLength(0);
    const kept = Array.from(document.querySelectorAll('video'));
    expect(kept).toHaveLength(0);
    void player.preload('/b.mp4');
    const done = player.play('/b.mp4', { fadeOut: 0 });
    await settle();
    expect(document.querySelectorAll('video')).toHaveLength(1);
    expect(video().src).toContain('/b.mp4');
    video().dispatchEvent(new Event('loadeddata'));
    await ready;
    video().dispatchEvent(new Event('ended'));
    await vi.advanceTimersByTimeAsync(0);
    expect((await done).reason).toBe('ended');
  });

  it("a phone's refusal: muted first, then the next tap starts it", async () => {
    let refusals = 0;
    playImpl = (v) => {
      refusals += 1;
      return refusals <= 2 || !v.muted ? Promise.reject(notAllowed()) : Promise.resolve();
    };
    const player = createCutscenePlayer();
    const done = player.play('/c.mp4', { fadeOut: 0 });
    await settle();
    expect(played).toHaveLength(2);
    expect(video().muted).toBe(true);
    const hint = layer().querySelector<HTMLElement>('.aos-cutscene-hint');
    expect(hint?.textContent).toBe('Tap to play');
    expect(hint?.style.display).toBe('block');
    layer().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await settle();
    expect(played).toHaveLength(3);
    expect(hint?.textContent).toBe('Tap to skip');
    expect(player.playing).toBe('/c.mp4');
    video().dispatchEvent(new Event('ended'));
    await vi.advanceTimersByTimeAsync(0);
    expect((await done).reason).toBe('ended');
  });

  it('a clip that cannot play ends as failed with the words, and a second play skips the first', async () => {
    const player = createCutscenePlayer();
    const first = player.play('/d.mp4', { fadeOut: 0 });
    await settle();
    const second = player.play('/e.mp4', { fadeOut: 0 });
    await settle();
    expect((await first).reason).toBe('skipped');
    expect(player.playing).toBe('/e.mp4');
    expect(layer().style.display).toBe('block');
    Object.defineProperty(video(), 'error', {
      configurable: true,
      value: { message: 'MEDIA_ERR_SRC_NOT_SUPPORTED' },
    });
    video().dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(0);
    const end = await second;
    expect(end.reason).toBe('failed');
    expect(end.error).toBe('MEDIA_ERR_SRC_NOT_SUPPORTED');
    expect(layer().style.display).toBe('none');
  });

  it('without a DOM every call answers at once', async () => {
    const saved = globalThis.document;
    // @ts-expect-error the no-DOM case
    delete globalThis.document;
    try {
      const player = createCutscenePlayer();
      await player.preload('/x.mp4');
      expect((await player.play('/x.mp4')).reason).toBe('failed');
      player.dispose();
    } finally {
      globalThis.document = saved;
    }
  });
});
