import { describe, expect, it } from 'vitest';
import { audio } from './audio';
import { music } from './music';
import { defineGame } from './defineGame';
import { createGuest } from './runtime';
import { createStubHost, stubConfig, stubFrame } from './testing';
import { commandPoolSize } from './commands';

describe('music and grid audio facades', () => {
  it('emits the contract fields and defaults through ctx and public facades', () => {
    const host = createStubHost();
    const guest = createGuest(
      host,
      defineGame({
        init(ctx) {
          ctx.music.play(['theme', 2], {
            bpm: 120,
            firstBeat: 0.2,
            beatsPerBar: 3,
            fadeMs: 400,
            start: 'bar',
            loop: true,
            volume: 0.5,
          });
          music.stems([3, 4], { gains: [1, 0], bpm: 128 });
          music.layer(1, 0.5, 800);
          music.stop(1000);
          expect(ctx.audio.playOnBeat('kick')).toBe(1);
          audio.playOnBeat(5, { quantize: 'bar', subdivision: 2, volume: 0.5, bus: 'ui' });
          audio.fx('music', 'underwater', {
            reverb: 0.5,
            lowpassHz: 800,
            highpassHz: 100,
            compressor: false,
            fadeMs: 500,
          });
          audio.occlude(1, 0.5, 120);
        },
      }),
    );
    guest.init(stubConfig());
    const out = guest.tick(stubFrame(0));
    expect(out.commands).toEqual([
      {
        tag: 'play-music',
        val: {
          tracks: [1, 2],
          stems: [],
          stemGains: [],
          bpm: 120,
          beatsPerBar: 3,
          firstBeat: Math.fround(0.2),
          fadeMs: 400,
          start: 'bar',
          looping: true,
          volume: 0.5,
        },
      },
      {
        tag: 'play-music',
        val: {
          tracks: [],
          stems: [3, 4],
          stemGains: [1, 0],
          bpm: 128,
          beatsPerBar: 4,
          firstBeat: 0,
          fadeMs: 0,
          start: 'now',
          looping: false,
          volume: 1,
        },
      },
      { tag: 'set-music-layer', val: { layer: 1, gain: 0.5, fadeMs: 800 } },
      { tag: 'stop-music', val: 1000 },
      {
        tag: 'play-sound-on-beat',
        val: { sound: 1, asset: 2, quantize: 'beat', subdivision: 1, volume: 1, bus: 'sfx' },
      },
      {
        tag: 'play-sound-on-beat',
        val: { sound: 2, asset: 5, quantize: 'bar', subdivision: 2, volume: 0.5, bus: 'ui' },
      },
      {
        tag: 'set-bus-fx',
        val: {
          bus: 'music',
          preset: 'underwater',
          reverb: 0.5,
          lowpassHz: 800,
          highpassHz: 100,
          compressor: false,
          fadeMs: 500,
        },
      },
      { tag: 'set-sound-occlusion', val: { sound: 1, amount: 0.5, fadeMs: 120 } },
    ]);
  });

  it('ignores unknown ids without changing the tempo or minting a sound', () => {
    const host = createStubHost();
    host.resolveId = () => 0;
    const guest = createGuest(
      host,
      defineGame({
        init() {
          music.play('missing', { bpm: 99 });
          music.stems([1, 'missing']);
          expect(audio.playOnBeat('missing')).toBe(0);
          expect(music.bpm).toBe(0);
        },
      }),
    );
    guest.init(stubConfig());
    expect(guest.tick(stubFrame(0)).commands).toEqual([]);
  });

  it('uses lateMs and simulation time, preserves events and restores the beat clock', () => {
    let offset = 0;
    let nearest = 0;
    let state: number[] = [];
    const guest = createGuest(
      createStubHost(),
      defineGame({
        init() {
          music.play(1, { bpm: 120 });
          expect(music.offsetMs()).toBeNaN();
        },
        update(ctx) {
          offset = music.offsetMs();
          nearest = music.nearestBeat();
          state = [ctx.music.beat, music.bar, music.beatInBar, music.bpm, music.beatsPerBar];
          if (ctx.events.length) expect(ctx.events[0].tag).toBe('beat');
        },
      }),
    );
    guest.init(stubConfig());
    const frame = stubFrame(0);
    frame.events = [{ tag: 'beat', val: { beat: 8, bar: 2, beatInBar: 0, lateMs: 4 } }];
    guest.tick(frame);
    guest.tick(stubFrame(3));
    expect(offset).toBeCloseTo(54, 4);
    expect(nearest).toBe(8);
    expect(state).toEqual([8, 2, 0, 120, 4]);
    const saved = guest.snapshot();
    const later = stubFrame(27);
    later.elapsed = 0.446;
    guest.tick(later);
    expect(offset).toBeCloseTo(-50, 4);
    // 50 ms before beat 9: the nearest beat is the one still to come.
    expect(nearest).toBe(9);
    guest.restore(saved);
    guest.tick(stubFrame(3));
    expect(offset).toBeCloseTo(54, 4);
  });

  it('reuses command records and list storage after warming the pool', () => {
    const guest = createGuest(
      createStubHost(),
      defineGame({
        update() {
          music.stems([1, 2], { gains: [1, 0] });
          music.layer(1, 0.5);
          music.stop();
          audio.playOnBeat(1);
          audio.fx('sfx', 'dry');
          audio.occlude(1, 0);
        },
      }),
    );
    guest.init(stubConfig());
    const first = guest.tick(stubFrame(0)).commands[0];
    if (first.tag !== 'play-music') throw new Error('expected music');
    const stems = first.val.stems;
    const count = commandPoolSize();
    guest.tick(stubFrame(1));
    expect(guest.tick(stubFrame(2)).commands[0]).toBe(first);
    expect(first.val.stems).toBe(stems);
    expect(commandPoolSize()).toBe(count);
  });
});
