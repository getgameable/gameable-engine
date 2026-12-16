import { afterEach, expect, it } from 'vitest';
import { RigidBody, actors } from 'gameable';
import { press } from 'gameable/test';
import { Bolt, awardItem } from '../src/items';
import { items } from '../src/content';
import { brains, cars, held, race } from '../src/state';
import { boot } from './harness';

let t: ReturnType<typeof boot>;
afterEach(() => {
  t?.guest.shutdown();
});

it('a swept forward bolt hits once, opposes target velocity and lowers grip', () => {
  t = boot();
  t.start();
  t.poses[1].vz = 10;
  held[0] = 'bolt';
  press(t.input, 'E');
  t.tick();
  let shots = 0;
  t.host.raycast = (_origin, direction, distance) => {
    // Only the bolt's one-frame sweep hits; chase-camera probes miss.
    if (Math.abs(distance - 55 / 60) > 0.00001) return null;
    expect(direction.z).toBeGreaterThan(0.99);
    shots++;
    return {
      entity: cars[1].entity,
      body: RigidBody.handle[cars[1].entity],
      distance: 0.1,
      point: { x: 32, y: 0.8, z: 0 },
      normal: { x: 0, y: 0, z: -1 },
    };
  };
  const out = t.tick();
  expect(out.commands.some((c) => c.tag === 'apply-impulse' && c.val.impulse.z < 0)).toBe(true);
  expect(shots).toBe(1);
  t.run(() => {
    expect(actors.ofClass(Bolt)).toHaveLength(0);
  });
  const next = t.tick();
  expect(
    next.commands.filter((c) => c.tag === 'set-vehicle-input').map((c) => c.val.gripScale),
  ).toContainEqual(expect.closeTo(0.3));
  expect(shots).toBe(1);
});
it('drops a timed hazard behind the kart that affects a following rival and expires', () => {
  t = boot();
  t.start();
  t.poses[0].x = 30;
  t.poses[0].z = 20;
  t.poses[0].vz = 8;
  held[0] = 'slick';
  press(t.input, 'E');
  t.tick();
  t.poses[1].x = 30;
  t.poses[1].z = 15;
  const out = t.tick();
  expect(
    out.commands.filter((c) => c.tag === 'set-vehicle-input').map((c) => c.val.gripScale),
  ).toContainEqual(expect.closeTo(0.12));
  t.ticks(560);
  t.run(() => {
    expect(actors.withTag('kart-item')).toHaveLength(0);
  });
  const clean = t.tick();
  expect(
    clean.commands.filter((c) => c.tag === 'set-vehicle-input').every((c) => c.val.gripScale === 1),
  ).toBe(true);
}, 30_000);
it('award selection reads the racer position and the table weight field', () => {
  t = boot();
  t.start();
  t.lap();
  expect(race.progress(1)?.place).toBe(1);
  t.run((ctx) => {
    const saved = ctx.rng.save(),
      expected = items.pickWeighted(ctx.rng, 'front').id;
    ctx.rng.load(saved);
    expect(awardItem(ctx, 0)).toBe(true);
    expect(held[0]).toBe(expected);
  });
  held[0] = '';
  for (let i = 1; i < 6; i++) {
    t.lap(i);
    t.lap(i);
  }
  expect(race.progress(1)?.place).toBe(6);
  t.run((ctx) => {
    const saved = ctx.rng.save(),
      expected = items.pickWeighted(ctx.rng, 'back').id;
    ctx.rng.load(saved);
    expect(awardItem(ctx, 0)).toBe(true);
    expect(held[0]).toBe(expected);
  });
}, 30_000);
it('restart removes live projectiles and hazards as well as held items', () => {
  t = boot();
  t.start();
  held[0] = 'slick';
  press(t.input, 'E');
  t.tick();
  t.run(() => {
    expect(actors.withTag('kart-item')).toHaveLength(1);
  });
  // End a complete race normally; the live slick is still present at the finish.
  for (let i = 0; i < 6; i++) {
    t.lap(i);
    t.lap(i);
    t.lap(i);
  }
  press(t.input, 'R');
  t.tick();
  t.ticks(10);
  t.run(() => {
    expect(actors.withTag('kart-item')).toHaveLength(0);
  });
  expect(held.every((item) => item === '')).toBe(true);
}, 30_000);

it('the possessed player collects a box and a full slot leaves the respawned box available', () => {
  t = boot();
  t.start();
  let box!: NonNullable<ReturnType<typeof actors.named>>;
  t.run(() => {
    box = actors.named('box2')!;
  });
  t.poses[0].x = box.position.x;
  t.poses[0].z = box.position.z;
  t.tick();
  expect(held[0]).not.toBe('');
  const item = held[0];
  t.ticks(361);
  expect(held[0]).toBe(item);
  expect((box.state.pickup as { cooldown: number }).cooldown).toBe(0);
});

it('rescues an AI whose bounded driving recovery aborted and resumes the engine racing line', () => {
  t = boot();
  t.start();
  const out = t.run(() => {
    (brains[0].state.aiMovement as { moving: boolean }).moving = false;
  });
  expect(out.commands.some((c) => c.tag === 'reset-vehicle')).toBe(true);
  expect((brains[0].state.aiMovement as { moving: boolean }).moving).toBe(true);
});
