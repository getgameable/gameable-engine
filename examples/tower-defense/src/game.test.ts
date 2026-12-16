import { createGuest, Transform, type Guest } from 'gameable';
import {
  createMockHost,
  createGameConfig,
  createInputState,
  createFrameInput,
  endFrame,
  press,
  release,
  hashTransforms,
} from '@gameable/test-harness';
import { describe, expect, it } from 'vitest';
import game, { creeps, health, towers, rocks, hudModel, queueTower, spawned } from './game';

function boot() {
  const host = createMockHost({
    seed: 123,
    nowMs: () => 0,
    assets: ['cube-dark', 'cube-muted', 'cube-mint', 'cube-white', 'sphere-pink'],
  });
  const guest: Guest = createGuest(host, game);
  guest.init(createGameConfig({ seed: 123n, fixedHz: 60 }));
  const input = createInputState();
  let frame = 0;
  let hud = '';
  const hashes: string[] = [];
  function step(frames = 1, sample = false) {
    for (let i = 0; i < frames; i++) {
      const output = guest.tick(
        createFrameInput({ frame, dt: 1 / 60, elapsed: frame / 60, input }),
      );
      if (output.hud !== undefined) hud = output.hud;
      hashes.push(String(hashTransforms(output.transforms)));
      if (sample) checkFootprints();
      endFrame(input);
      frame++;
    }
  }
  function tap(key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Space') {
    press(input, key);
    step();
    release(input, key);
    step();
  }
  function build(x: number, z: number): boolean {
    const before = hudModel.text.towers;
    queueTower(x, z);
    step();
    return hudModel.text.towers > before;
  }
  step();
  return {
    build,
    guest,
    input,
    step,
    tap,
    hashes,
    get hud() {
      return hud;
    },
  };
}
function checkFootprints() {
  for (let i = 0; i < creeps.length; i++) {
    if (health[i] === 0) continue;
    const x = Transform.x[creeps[i]],
      z = Transform.z[creeps[i]];
    for (let r = 0; r < rocks.length; r += 4) {
      expect(
        Math.abs(x - rocks[r]) < rocks[r + 2] && Math.abs(z - rocks[r + 1]) < rocks[r + 3],
      ).toBe(false);
    }
    for (let t = 0; t < hudModel.text.towers; t++) {
      expect(
        Math.abs(x - Transform.x[towers[t]]) < 0.5 && Math.abs(z - Transform.z[towers[t]]) < 0.5,
      ).toBe(false);
    }
  }
}

describe('tower defense', () => {
  it('spawns creeps and loses lives within twenty seconds', () => {
    const h = boot();
    h.step(20 * 60, true);
    expect(spawned).toBeGreaterThan(0);
    expect(hudModel.text.lives).toBeLessThan(10);
    expect(h.hud).toContain('lives');
  }, 30_000);
  it('moves one cell per press and builds with Space', () => {
    const h = boot();
    press(h.input, 'ArrowRight');
    h.step(10);
    release(h.input, 'ArrowRight');
    h.step();
    h.tap('Space');
    expect(hudModel.text.towers).toBe(1);
    expect(Transform.x[towers[0]]).toBe(-9.5);
    h.tap('Space');
    expect(hudModel.text.towers).toBe(1);
  });
  it('refuses the final wall segment, keeps a route and clears its warning after two seconds', () => {
    const h = boot();
    // Inflated one-metre towers touch across the field; the final segment seals the north gap.
    for (let z = -9; z <= 7.5; z += 1.5) expect(h.build(10, z)).toBe(true);
    const before = hudModel.text.towers;
    expect(h.build(10, 9)).toBe(false);
    expect(hudModel.text.towers).toBe(before);
    h.step();
    expect(h.hud).toContain('That would block the path');
    h.step(121, true);
    expect(hudModel.text.message).toBe('');
    // Give living creeps extra health so this isolates navigation past the wall
    // while the real towers keep firing and keep their original footprints.
    for (let frame = 0; frame < 25 * 60; frame++) {
      for (let i = 0; i < health.length; i++) if (health[i] > 0) health[i] = 255;
      h.step(1, true);
    }
    expect(hudModel.text.lives).toBeLessThan(10);
  }, 60_000);
  it('kills creeps with towers along the route without entering obstacles', () => {
    const h = boot();
    expect(h.build(-11, -2)).toBe(true);
    expect(h.build(-11, 2)).toBe(true);
    expect(h.build(-9, -3)).toBe(true);
    expect(h.build(-9, 3)).toBe(true);
    h.step(30 * 60, true);
    expect(hudModel.text.score).toBeGreaterThan(0);
  }, 30_000);
  it('rejects building on a creep', () => {
    const h = boot();
    h.step(90);
    const i = health.findIndex((value) => value > 0);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(h.build(Transform.x[creeps[i]], Transform.z[creeps[i]])).toBe(false);
    expect(hudModel.text.towers).toBe(0);
  });
  it('stops spawning at game over', () => {
    const h = boot();
    h.step(45 * 60);
    expect(hudModel.text.lives).toBe(0);
    expect(h.hud).toContain('Game over');
    const count = spawned;
    const before = h.hashes[h.hashes.length - 1];
    h.step(180);
    expect(spawned).toBe(count);
    expect(h.hashes[h.hashes.length - 1]).toBe(before);
  }, 30_000);
  it('produces identical per-frame transform hashes for the same input script', () => {
    function run() {
      const h = boot();
      h.tap('ArrowUp');
      h.tap('ArrowUp');
      h.tap('ArrowUp');
      h.tap('ArrowUp');
      h.tap('Space');
      h.step(30 * 60);
      return h.hashes;
    }
    expect(run()).toEqual(run());
  }, 30_000);
});
