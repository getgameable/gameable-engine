import { describe, expect, it, vi } from 'vitest';
import { Emitters } from './emitters';
import { ParticlePool } from './pool';
import { PRESETS } from './presets';
import type { EffectCommand, ResolveEntity } from './types';

function command(preset = 'trail', effect = 1): EffectCommand {
  return {
    action: 'play',
    effect,
    preset,
    position: { x: 0, y: 0, z: 0 },
    direction: { x: 0, y: 0, z: 0 },
    scale: 1,
    intensity: 1,
  };
}

function setup(resolveEntity?: ResolveEntity, seed = 42) {
  const additive = new ParticlePool(4096);
  const alpha = new ParticlePool(4096);
  const emitters = new Emitters(additive, alpha, seed, resolveEntity);
  emitters.update(0, 0);
  return { additive, alpha, emitters };
}

describe('Emitters', () => {
  it('scales and rounds burst counts and copies reused commands, including tint', () => {
    const { emitters, additive } = setup();
    const cmd = command('hit-sparks', 0);
    cmd.intensity = 0.75;
    cmd.scale = 2;
    cmd.tint = { x: 0.2, y: 1, z: 0.5 };
    cmd.position.x = 3;
    emitters.handle(cmd);
    cmd.position.x = 99;
    cmd.tint.y = 99;
    emitters.update(0, 0);
    expect(emitters.births).toBe(Math.round(PRESETS['hit-sparks'].burst * 0.75));
    expect(additive.data[0][0]).toBe(3);
    expect(additive.data[4][0]).toBeCloseTo(PRESETS['hit-sparks'].size[0] * 2);
    const colour = PRESETS['hit-sparks'].colourStart;
    const lum = colour[0] * 0.2126 + colour[1] * 0.7152 + colour[2] * 0.0722;
    expect(additive.data[2][1]).toBeCloseTo(lum * 0.75);
  });

  it('emits rate * elapsed time and stop lets existing particles finish', () => {
    const { emitters, additive } = setup();
    const cmd = command();
    emitters.handle(cmd);
    let count = 0;
    for (let n = 1; n <= 120; n++) {
      emitters.update(n / 60, 1 / 60);
      count += emitters.births;
    }
    expect(count).toBe(240);
    cmd.action = 'stop';
    emitters.handle(cmd);
    emitters.update(2.01, 0.01);
    expect(emitters.births).toBe(0);
    expect(emitters.count).toBe(0);
    expect(additive.alive(2.01)).toBeGreaterThan(0);
    expect(additive.alive(3)).toBe(0);
  });

  it('ends anonymous looping effects at one second, including a frame crossing the end', () => {
    const { emitters } = setup();
    emitters.handle(command('trail', 0));
    emitters.update(0.75, 0.75);
    const first = emitters.births;
    emitters.update(1.5, 0.75);
    expect(first + emitters.births).toBe(120);
    expect(emitters.count).toBe(0);
    emitters.update(2, 0.5);
    expect(emitters.births).toBe(0);
  });

  it('move changes birth anchors and copies the position', () => {
    const { emitters, additive } = setup();
    const cmd = command();
    emitters.handle(cmd);
    cmd.action = 'move';
    cmd.position.x = 12;
    emitters.handle(cmd);
    cmd.position.x = 100;
    emitters.update(0.1, 0.1);
    expect(emitters.births).toBe(12);
    expect(additive.data[0][0]).toBeCloseTo(1);
    expect(additive.data[0][44]).toBeCloseTo(12);
  });

  it('spreads entity births in space and time, inherits velocity, and stops when gone', () => {
    let x = 0;
    let exists = true;
    const { emitters, additive } = setup((_entity, out) => {
      out.x = x;
      out.y = 5;
      out.z = 0;
      return exists;
    });
    const cmd = command();
    cmd.entity = 7;
    cmd.position.y = 2;
    emitters.handle(cmd);
    cmd.entity = 88;
    cmd.position.y = 100;
    x = 12;
    emitters.update(0.1, 0.1);
    expect(emitters.births).toBe(12);
    for (let i = 0; i < 12; i++) {
      expect(additive.data[0][i * 4]).toBeCloseTo(i + 1);
      expect(additive.data[0][i * 4 + 1]).toBe(7);
      expect(additive.data[0][i * 4 + 3]).toBeCloseTo((i + 1) / 120);
      expect(additive.data[1][i * 4]).toBeCloseTo(120 * PRESETS.trail.inherit);
    }
    exists = false;
    emitters.update(0.2, 0.1);
    expect(emitters.births).toBe(0);
    expect(emitters.count).toBe(0);
  });

  it('warns once per unknown name, including prototype names, and spawns nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { emitters, additive, alpha } = setup();
      emitters.handle(command('missing'));
      emitters.handle(command('missing'));
      emitters.handle(command('toString'));
      emitters.handle(command('toString'));
      emitters.update(1, 1);
      expect(warn).toHaveBeenCalledTimes(2);
      expect(additive.alive(1) + alpha.alive(1)).toBe(0);
      expect(emitters.count).toBe(0);
    } finally {
      warn.mockRestore();
    }
  });

  it('is deterministic for a seed, different for another seed, and caps births', () => {
    const a = setup(undefined, 42);
    const b = setup(undefined, 42);
    const c = setup(undefined, 43);
    const cmd = command('hit-sparks');
    a.emitters.handle(cmd);
    b.emitters.handle(cmd);
    c.emitters.handle(cmd);
    expect(a.additive.data).toEqual(b.additive.data);
    expect(a.additive.data).not.toEqual(c.additive.data);
    cmd.intensity = 1e6;
    a.emitters.handle(cmd);
    a.emitters.update(0, 0);
    expect(a.emitters.births).toBe(2048);
    const trail = command();
    trail.intensity = 1e6;
    a.emitters.handle(trail);
    a.emitters.update(1, 1);
    expect(a.emitters.births).toBe(2048);
    a.emitters.update(1, 0);
    expect(a.emitters.births).toBe(0);
  });

  it('replaces the oldest looping slot at capacity and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { emitters } = setup();
      const cmd = command();
      for (let i = 1; i <= 258; i++) {
        cmd.effect = i;
        emitters.handle(cmd);
      }
      expect(emitters.count).toBe(256);
      expect(warn).toHaveBeenCalledTimes(1);
      cmd.effect = 1;
      cmd.action = 'stop';
      emitters.handle(cmd);
      expect(emitters.count).toBe(256);
      cmd.effect = 258;
      emitters.handle(cmd);
      expect(emitters.count).toBe(255);
    } finally {
      warn.mockRestore();
    }
  });

  it('rebases commands before the first host clock sample', () => {
    const pool = new ParticlePool(64);
    const emitters = new Emitters(pool, new ParticlePool(64));
    emitters.handle(command('fire', 0));
    emitters.update(100, 0.1);
    expect(pool.alive(100)).toBeGreaterThan(0);
    emitters.update(101, 1);
    expect(emitters.count).toBe(0);
  });
});
