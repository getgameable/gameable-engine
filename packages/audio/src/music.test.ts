import { describe, expect, it, vi } from 'vitest';

import { createMusicPlayer, type BeatTick } from './music';
import {
  asAudioContext,
  asMediaElement,
  createFakeAudioBuffer,
  createFakeAudioContext,
  createFakeMediaElement,
} from './testing/fakeAudioContext';

function setup() {
  const context = createFakeAudioContext();
  const media = [createFakeMediaElement(), createFakeMediaElement()];
  let index = 0;
  const player = createMusicPlayer(asAudioContext(context), asAudioContext(context).destination, {
    createMediaElement: () => asMediaElement(media[index++]),
  });
  return { context, media, player };
}
const ignore = () => undefined;
const stems = [createFakeAudioBuffer(4), createFakeAudioBuffer(4)];

describe('music grid and stems', () => {
  it('computes exact context grid points, subdivisions, bars and firstBeat', () => {
    const { context, player } = setup();
    expect(player.nextGridTime('beat')).toBeUndefined();
    expect(player.nextGridTime('now')).toBe(0);
    player.play({ stems, loop: true, grid: { bpm: 120, firstBeat: 0.125 } });
    context.currentTime = 0.24;
    context.outputLatency = 0.2;
    expect(player.grid).toEqual({ bpm: 120, firstBeat: 0.125, beatsPerBar: 4 });
    expect(player.nextGridTime('beat')).toBe(0.625);
    expect(player.nextGridTime('beat', 2)).toBe(0.375);
    expect(player.nextGridTime('beat', 4)).toBe(0.375);
    expect(player.nextGridTime('bar')).toBe(2.125);
    context.currentTime = 0.115;
    expect(player.nextGridTime('beat')).toBe(0.625);
    expect(player.nextGridTime('now')).toBe(0.115);
  });

  it('starts every stem at one exact quantized time and preserves layer ramps', () => {
    const { context, player } = setup();
    player.play({ stems, loop: true, grid: { bpm: 120 } });
    context.currentTime = 0.3;
    player.play({ stems, start: 'bar', stemGains: [0.2, 0], loop: true });
    expect(context.sources.slice(-2).map((source) => source.startedAt)).toEqual([2, 2]);
    expect(context.sources.slice(-2).every((source) => source.loop)).toBe(true);
    context.currentTime = 2;
    player.setLayer(1, 1, 1000);
    const layer = context.gains.at(-1)!.gain;
    expect(layer.valueAt(2.5)).toBe(0.5);
    context.currentTime = 2.5;
    player.setLayer(1, 0, 1000);
    expect(layer.valueAt(2.5)).toBe(0.5);
    expect(layer.valueAt(3)).toBe(0.25);
  });

  it('emits every beat once over sixty seconds with deterministic frame jitter', () => {
    const { context, player } = setup();
    player.play({ stems, loop: true, grid: { bpm: 120, beatsPerBar: 3 } });
    const ticks: BeatTick[] = [];
    let step = 0;
    const collect = (tick: Readonly<BeatTick>) => {
      expect(tick.lateMs).toBeGreaterThanOrEqual(0);
      expect(tick.lateMs).toBeLessThanOrEqual(step * 1000 + 1e-8);
      ticks.push({ ...tick });
    };
    player.update();
    player.drain(collect, ignore);
    for (let frame = 0; context.currentTime < 60; frame++) {
      step = 1 / 60 + (((frame * 17) % 7) - 3) / 1000;
      context.currentTime += step;
      player.update();
      player.drain(collect, ignore);
    }
    expect(ticks).toHaveLength(121);
    for (let n = 0; n < ticks.length; n++) {
      expect(ticks[n]).toMatchObject({ beat: n, bar: Math.floor(n / 3), beatInBar: n % 3 });
    }
  });

  it('uses output latency, then base latency, and retains only the newest sixteen ticks', () => {
    const { context, player } = setup();
    player.play({ stems, loop: true, grid: { bpm: 120 } });
    context.outputLatency = 0.1;
    context.baseLatency = 0.2;
    const beats: number[] = [];
    const collect = (tick: Readonly<BeatTick>) => beats.push(tick.beat);
    context.currentTime = 0.09;
    player.update();
    player.drain(collect, ignore);
    expect(beats).toEqual([]);
    context.currentTime = 0.1;
    player.update();
    player.drain(collect, ignore);
    expect(beats).toEqual([0]);
    context.outputLatency = 0;
    context.currentTime = 0.69;
    player.update();
    player.drain(collect, ignore);
    expect(beats).toEqual([0]);
    context.currentTime = 0.7;
    player.update();
    player.drain(collect, ignore);
    // Decimal rounding can put this clock infinitesimally before the grid.
    context.currentTime = 0.701;
    player.update();
    player.drain(collect, ignore);
    expect(beats).toEqual([0, 1]);
    beats.length = 0;
    context.currentTime = 20.2;
    player.update();
    player.drain(collect, ignore);
    expect(beats).toEqual(Array.from({ length: 16 }, (_, i) => i + 25));
    player.drain(collect, ignore);
    expect(beats).toHaveLength(16);
  });

  it('reuses the sixteen tick objects and performs no graph construction while pumping', () => {
    const { context, player } = setup();
    player.play({ stems, loop: true, grid: { bpm: 120 } });
    const objects = new Set<Readonly<BeatTick>>();
    const collect = (tick: Readonly<BeatTick>) => objects.add(tick);
    const source = vi.spyOn(context, 'createBufferSource');
    const gain = vi.spyOn(context, 'createGain');
    const media = vi.spyOn(context, 'createMediaElementSource');
    for (let i = 0; i < 1000; i++) {
      context.currentTime = i / 10;
      player.update();
      player.drain(collect, ignore);
    }
    expect(objects.size).toBe(16);
    expect(source).not.toHaveBeenCalled();
    expect(gain).not.toHaveBeenCalled();
    expect(media).not.toHaveBeenCalled();
  });
});

describe('music decks and streaming', () => {
  it('crossfades both decks and stops the old deck at the fade endpoint', () => {
    const { context, media, player } = setup();
    player.play({ tracks: [{ url: 'a' }] });
    context.currentTime = 1;
    player.play({ tracks: [{ url: 'b' }], fadeMs: 2000, volume: 0.8 });
    expect(context.gains[0].gain.valueAt(2)).toBe(0.5);
    expect(context.gains[1].gain.valueAt(2)).toBe(0.4);
    context.currentTime = 2.99;
    player.update();
    expect(media[0].paused).toBe(false);
    context.currentTime = 3;
    player.update();
    expect(media[0].paused).toBe(true);
    player.stop(1000);
    expect(context.gains[1].gain.valueAt(3.5)).toBe(0.4);
    context.currentTime = 4;
    player.update();
    expect(player.playing).toBe(false);
  });

  it('anchors streams on playback, ignores 10 ms drift and corrects over 20 ms', () => {
    const { context, media, player } = setup();
    context.currentTime = 5;
    player.play({ tracks: [{ url: 'a' }], grid: { bpm: 60 } });
    context.currentTime = 5.2;
    media[0].currentTime = 0.1;
    player.update();
    expect(player.nextGridTime('beat')).toBeCloseTo(6.1, 12);
    context.currentTime = 5.31;
    media[0].currentTime = 0.2;
    player.update();
    expect(player.nextGridTime('beat')).toBeCloseTo(6.1, 12);
    context.currentTime = 5.34;
    player.update();
    expect(player.nextGridTime('beat')).toBeCloseTo(6.14, 12);
  });

  it('waits for playing before anchoring a buffering stream', () => {
    const { context, media, player } = setup();
    media[0].play = () => {
      media[0].paused = false;
      return Promise.resolve();
    };
    player.play({ tracks: [{ url: 'a' }], grid: { bpm: 60 } });
    const onBeat = vi.fn();
    const onTrack = vi.fn();
    player.update();
    player.drain(onBeat, onTrack);
    expect(onBeat).not.toHaveBeenCalled();
    expect(onTrack).not.toHaveBeenCalled();
    context.currentTime = 1;
    media[0].emit('playing');
    player.update();
    player.drain(onBeat, onTrack);
    expect(onBeat).toHaveBeenCalledOnce();
    expect(onTrack).toHaveBeenCalledWith(0);
    expect(player.nextGridTime('beat')).toBe(2);
  });

  it('defers quantized streamed starts until the clock reaches the next bar', () => {
    const { context, media, player } = setup();
    player.play({ stems, loop: true, grid: { bpm: 120 } });
    context.currentTime = 0.2;
    player.play({ tracks: [{ url: 'b' }], start: 'bar', fadeMs: 100 });
    expect(media[1].playCalls).toBe(0);
    context.currentTime = 1.999;
    player.update();
    expect(media[1].playCalls).toBe(0);
    context.currentTime = 2;
    player.update();
    expect(media[1].playCalls).toBe(1);
    expect(context.sources[0].stoppedAt).toBe(2.1);
  });

  it('advances playlists, reports indices, wraps and creates each media source once', () => {
    const { context, media, player } = setup();
    for (const element of media) element.duration = 5;
    player.play({ tracks: [{ url: 'a' }, { url: 'b' }], loop: true, fadeMs: 1000 });
    const indices: number[] = [];
    const collect = (index: number) => indices.push(index);
    player.drain(ignore, collect);
    expect(indices).toEqual([0]);
    context.currentTime = 4;
    media[0].currentTime = 4;
    player.update();
    player.drain(ignore, collect);
    expect(indices).toEqual([0, 1]);
    expect(media[1].src).toBe('b');
    expect(media[1].loop).toBe(false);
    context.currentTime = 8;
    media[1].currentTime = 4;
    player.update();
    player.drain(ignore, collect);
    expect(indices).toEqual([0, 1, 0]);
    expect(media[0].src).toBe('a');
    expect(context.mediaElementSources).toHaveLength(2);
  });

  it('retains every playlist start across more than sixteen undrained transitions', () => {
    const { context, media, player } = setup();
    for (const element of media) element.duration = 1;
    player.play({ tracks: [{ url: 'a' }, { url: 'b' }], loop: true });
    for (let i = 0; i < 24; i++) {
      context.currentTime += 1;
      media[i % 2].currentTime = 1;
      player.update();
    }
    // Explicit plays also preserve starts which have not yet been drained.
    player.play({ tracks: [{ url: 'c' }] });
    const indices: number[] = [];
    player.drain(ignore, (index) => indices.push(index));
    expect(indices).toEqual([...Array.from({ length: 25 }, (_, i) => i % 2), 0]);
  });

  it('lets the last playlist track end, and uses the 50 ms threshold for cuts', () => {
    const { context, media, player } = setup();
    for (const element of media) element.duration = 5;
    player.play({ tracks: [{ url: 'a' }, { url: 'b' }] });
    media[0].currentTime = 4.96;
    context.currentTime = 4.96;
    player.update();
    expect(media[1].src).toBe('b');
    media[1].currentTime = 5;
    context.currentTime = 10;
    player.update();
    expect(player.playing).toBe(false);
  });

  it('keeps beat numbers increasing across single-track loops', () => {
    const { context, media, player } = setup();
    media[0].duration = 2;
    player.play({ tracks: [{ url: 'a' }], loop: true, grid: { bpm: 60 } });
    expect(media[0].loop).toBe(true);
    const beats: number[] = [];
    const collect = (tick: Readonly<BeatTick>) => beats.push(tick.beat);
    player.update();
    player.drain(collect, ignore);
    for (let i = 1; i <= 8; i++) {
      context.currentTime = i * 0.5;
      media[0].advance(0.5);
      player.update();
      player.drain(collect, ignore);
    }
    expect(beats).toEqual([0, 1, 2, 3, 4]);
    beats.length = 0;
    context.currentTime = 24;
    media[0].advance(20);
    player.update();
    player.drain(collect, ignore);
    expect(beats).toEqual(Array.from({ length: 16 }, (_, i) => i + 9));
  });

  it('primes both elements synchronously and retries a rejected play', async () => {
    const { media, player } = setup();
    player.prime();
    expect(media.map((element) => [element.playCalls, element.paused, element.muted])).toEqual([
      [1, true, false],
      [1, true, false],
    ]);
    player.prime();
    expect(media[0].playCalls).toBe(1);
    media[0].rejectNextPlay();
    player.play({ tracks: [{ url: 'a' }] });
    await Promise.resolve();
    expect(player.blocked).toBe(true);
    player.prime();
    expect(player.blocked).toBe(false);
    expect(media[0].paused).toBe(false);
    player.dispose();
    expect(media.every((element) => element.src === '' && element.paused)).toBe(true);
    const active = setup();
    active.player.play({ tracks: [{ url: 'already-playing' }] });
    active.player.prime();
    expect(active.media[0].playCalls).toBe(3);
    expect(active.media[0].paused).toBe(false);
    expect(active.media[1].playCalls).toBe(1);
    active.player.dispose();
  });

  it('warns once for oversized decoded stems and cancels playlist advancement on stop', () => {
    const { context, media, player } = setup();
    const buffer = createFakeAudioBuffer(1);
    Object.defineProperty(buffer, 'length', { value: 13 * 1024 * 1024 });
    const warn = vi.spyOn(console, 'warn').mockImplementation(ignore);
    player.play({ stems: [buffer] });
    player.play({ stems: [buffer] });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    player.play({ tracks: [{ url: 'a' }, { url: 'b' }], fadeMs: 1000 });
    const active = media.find((element) => element.src === 'a')!;
    active.duration = 5;
    context.currentTime = 3.9;
    active.currentTime = 3.9;
    player.stop(2000);
    context.currentTime = 4.5;
    active.currentTime = 4.5;
    player.update();
    expect(media.some((element) => element.src === 'b')).toBe(false);
    context.currentTime = 6;
    player.update();
    expect(player.playing).toBe(false);
    expect(player.grid).toBeUndefined();
  });

  it('warns only once without media support and still plays stems', () => {
    const context = createFakeAudioContext();
    const player = createMusicPlayer(asAudioContext(context), asAudioContext(context).destination);
    const warn = vi.spyOn(console, 'warn').mockImplementation(ignore);
    player.play({ tracks: [{ url: 'a' }] });
    player.play({ tracks: [{ url: 'a' }] });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(player.playing).toBe(false);
    player.play({ stems });
    expect(player.playing).toBe(true);
    context.currentTime = 5;
    player.update();
    expect(player.playing).toBe(false);
    warn.mockRestore();
  });
});
