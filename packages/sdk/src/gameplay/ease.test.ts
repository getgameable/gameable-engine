import { describe, expect, it } from 'vitest';
import { createGameConfig, createMockHost, simulate } from '@gameable/test-harness';
import { defineGame } from '../defineGame';
import { createGuest } from '../runtime';
import { ease } from './ease';

describe('ease', () => {
  for (const name of Object.keys(ease) as (keyof typeof ease)[]) {
    it(`${name} has exact endpoints and clamps input`, () => {
      expect(ease[name](0)).toBe(0);
      expect(ease[name](1)).toBe(1);
      expect(ease[name](-Infinity)).toBe(0);
      expect(ease[name](Infinity)).toBe(1);
      for (let i = 0; i <= 100; i++) expect(Number.isFinite(ease[name](i / 100))).toBe(true);
    });
  }
  it('matches standard curve values, including overshoot and bounce', () => {
    expect(ease.linear(0.25)).toBe(0.25);
    expect(ease.quadIn(0.5)).toBe(0.25);
    expect(ease.quadOut(0.5)).toBe(0.75);
    expect(ease.quadInOut(0.25)).toBe(0.125);
    expect(ease.quadInOut(0.75)).toBe(0.875);
    expect(ease.cubicIn(0.5)).toBe(0.125);
    expect(ease.cubicOut(0.5)).toBe(0.875);
    expect(ease.cubicInOut(0.25)).toBe(0.0625);
    expect(ease.cubicInOut(0.75)).toBe(0.9375);
    expect(ease.sineIn(0.5)).toBeCloseTo(1 - Math.SQRT1_2);
    expect(ease.sineOut(0.5)).toBeCloseTo(Math.SQRT1_2);
    expect(ease.sineInOut(0.5)).toBeCloseTo(0.5);
    expect(ease.backOut(0.5)).toBeCloseTo(1.0876975);
    expect(ease.elasticOut(0.5)).toBeCloseTo(1.015625);
    expect(ease.bounceOut(0.5)).toBe(0.765625);
    expect(ease.bounceOut(0.8)).toBeCloseTo(0.94);
    expect(ease.bounceOut(0.95)).toBeCloseTo(0.98453125);
  });
  it('replays curves deterministically in a guest for 300 frames', () => {
    function run() {
      const hud = { value: 0 };
      const game = defineGame({
        init() {
          hud.value = 0;
        },
        systems: [
          (ctx) => {
            hud.value = ease.elasticOut(ctx.rng.float());
            ctx.hud.set(hud);
          },
        ],
      });
      const guest = createGuest(createMockHost({ seed: 19, nowMs: () => 0 }), game);
      guest.init(createGameConfig({ seed: 19n }));
      return simulate(guest, { frames: 300 }).hashes;
    }
    expect(run()).toEqual(run());
  });
  it('continues easing observations after a JSON-round-tripped guest snapshot', () => {
    function boot() {
      const hud = { value: 0 };
      const game = defineGame({
        init() {
          hud.value = 0;
        },
        systems: [
          (ctx) => {
            hud.value = ease.bounceOut(ctx.rng.float());
            ctx.hud.set(hud);
          },
        ],
      });
      const guest = createGuest(createMockHost({ seed: 19, nowMs: () => 0 }), game);
      guest.init(createGameConfig({ seed: 19n }));
      return guest;
    }
    const first = boot();
    simulate(first, { frames: 150 });
    const state = JSON.parse(JSON.stringify(Array.from(first.snapshot()))) as number[];
    const expected = simulate(first, { frames: 150 }).hud;
    const second = boot();
    second.restore(state);
    expect(simulate(second, { frames: 150 }).hud).toEqual(expected);
  });
});
