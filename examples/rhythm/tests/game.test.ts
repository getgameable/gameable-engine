import { createGuest, type GameEvent } from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  endFrame,
  press,
  release,
} from 'gameable/test';
import { describe, expect, it } from 'vitest';
import game from '../src/game';

/** Drive the real guest and retain copies because SDK command records are pooled. */
function boot() {
  const guest = createGuest(createMockHost({ assets: ['song', 'tick'] }), game);
  guest.init(createGameConfig());
  const input = createInputState();
  const commands: { tag: string; val: unknown }[] = [];
  let frame = 0;
  let hud = { text: { score: 0, combo: 0, judgement: '', next: 4 }, message: '' };
  function tick(ms: number, hit = false, events: GameEvent[] = []) {
    if (hit) press(input, 'Space');
    const output = guest.tick(
      createFrameInput({ frame: frame++, elapsed: ms / 1000, input, events }),
    );
    commands.push(...structuredClone(output.commands));
    if (output.hud !== undefined) hud = JSON.parse(output.hud) as typeof hud;
    endFrame(input);
    if (hit) release(input, 'Space');
    return output.hud;
  }
  function beat(n: number, lateMs = 0, hit = false) {
    return tick(n * 500 + lateMs, hit, [
      { tag: 'beat', val: { beat: n, bar: Math.floor(n / 4), beatInBar: n % 4, lateMs } },
    ]);
  }
  tick(0);
  return {
    tick,
    beat,
    commands,
    get hud() {
      return hud;
    },
  };
}

describe('rhythm', () => {
  it('starts a 120 BPM, 4/4 song and a dry music bus at init', () => {
    const h = boot();
    expect(h.commands.find((c) => c.tag === 'play-music')?.val).toMatchObject({
      tracks: [1],
      bpm: 120,
      beatsPerBar: 4,
      looping: false,
    });
    expect(h.commands.find((c) => c.tag === 'set-bus-fx')?.val).toMatchObject({
      bus: 'music',
      preset: 'dry',
    });
  });

  it('schedules one tick for every beat event, including batched events', () => {
    const h = boot();
    h.beat(0);
    h.tick(1000, false, [
      { tag: 'beat', val: { beat: 1, bar: 0, beatInBar: 1, lateMs: 500 } },
      { tag: 'beat', val: { beat: 2, bar: 0, beatInBar: 2, lateMs: 0 } },
    ]);
    const ticks = h.commands.filter((c) => c.tag === 'play-sound-on-beat');
    expect(ticks).toHaveLength(3);
    for (const tick of ticks) {
      expect(tick.val).toMatchObject({ asset: 2, quantize: 'beat' });
    }
  });

  it.each([
    [-110, 'Good', 50],
    [-45, 'Perfect', 100],
    [0, 'Perfect', 100],
    [45, 'Perfect', 100],
    [46, 'Good', 50],
    [110, 'Good', 50],
    [-111, 'Miss', 0],
    [111, 'Miss', 0],
  ])('judges a press at %i ms as %s', (offset, judgement, score) => {
    const h = boot();
    h.beat(3);
    h.tick(2000 + Number(offset), true);
    expect(h.hud.text).toMatchObject({ score, judgement, combo: score ? 1 : 0, next: 5 });
  });

  it('builds a combo, resets it on a miss, and cannot score a note twice', () => {
    const h = boot();
    h.beat(4, 0, true);
    h.tick(2010, true);
    expect(h.hud.text).toMatchObject({ score: 100, combo: 1 });
    h.beat(5, 80, true);
    expect(h.hud.text).toMatchObject({ score: 150, combo: 2 });
    h.beat(6, 120, true);
    expect(h.hud.text).toMatchObject({ score: 150, combo: 0, judgement: 'Miss' });
  });

  it('expires only after 150 ms and never lets the following beat rescue the note', () => {
    const h = boot();
    h.beat(4);
    h.tick(2150);
    expect(h.hud.text.next).toBe(4);
    h.tick(2151);
    expect(h.hud.text).toMatchObject({ next: 5, combo: 0, judgement: 'Miss', score: 0 });
    h.beat(5, 0, true);
    expect(h.hud.text).toMatchObject({ next: 6, combo: 1, score: 100 });
  });

  it('muffles after three consecutive late misses and restores dry on the next hit', () => {
    const h = boot();
    h.beat(4);
    h.tick(2151);
    h.beat(5);
    h.tick(2651);
    expect(h.commands.filter((c) => c.tag === 'set-bus-fx')).toHaveLength(1);
    h.beat(6);
    h.tick(3151);
    h.beat(7, 0, true);
    expect(h.commands.filter((c) => c.tag === 'set-bus-fx').map((c) => c.val)).toMatchObject([
      { bus: 'music', preset: 'dry' },
      { bus: 'music', preset: 'muffled' },
      { bus: 'music', preset: 'dry' },
    ]);
    expect(h.hud.text).toMatchObject({ score: 100, combo: 1, judgement: 'Perfect' });
  });

  it('a successful hit breaks a miss streak', () => {
    const h = boot();
    h.beat(4, 120, true);
    h.beat(5, 120, true);
    h.beat(6, 60, true);
    h.beat(7, 120, true);
    expect(h.commands.filter((c) => c.tag === 'set-bus-fx')).toHaveLength(1);
  });

  it('catches up all expired notes after a stall and finishes the chart', () => {
    const h = boot();
    h.beat(31, 151);
    expect(h.hud.text).toMatchObject({ next: -1, judgement: 'Miss', combo: 0 });
    expect(h.hud.message).toContain('Finished');
    expect(h.tick(16000, true)).toBeUndefined();
  });

  it('ignores count-in presses and sends no unchanged HUD', () => {
    const h = boot();
    h.beat(0, 0, true);
    expect(h.tick(100)).toBeUndefined();
    expect(h.hud.text).toMatchObject({ score: 0, combo: 0, judgement: 'Ready', next: 4 });
  });
});
