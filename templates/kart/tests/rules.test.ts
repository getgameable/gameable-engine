import { afterEach, describe, expect, it } from 'vitest';
import { actors, vehicleStateOf } from 'gameable';
import { press, release } from 'gameable/test';
import { classNames, driftTiers, items, kartClasses, rules } from '../src/content';
import { boost, brains, cars, charge, held, race, run, wrongWay } from '../src/state';
import { awardItem } from '../src/items';
import { boot } from './harness';

let t: ReturnType<typeof boot>;
afterEach(() => {
  t?.guest.shutdown();
});
const setup = () => {
  t = boot();
  t.start();
  return t;
};

describe('Mint Circuit guest loop', () => {
  it('applies all four class stats to the six real vehicle attachments', () => {
    t = boot();
    const out = t.tick();
    expect(cars).toHaveLength(6);
    expect(brains).toHaveLength(5);
    const commands = out.commands.filter((c) => c.tag === 'add-vehicle');
    expect(commands).toHaveLength(6);
    commands.forEach((command, i) => {
      const stats = kartClasses.get(classNames[i])!;
      expect(command.val.settings).toMatchObject({
        maxSpeed: stats.speed,
        acceleration: stats.accel,
        steerAngle: stats.handling,
        mass: stats.weight,
      });
    });
  });
  it('waits for start, freezes the grid through countdown and binds player input', () => {
    t = boot();
    t.ticks(30);
    expect(run.phase).toBe('waiting');
    press(t.input, 'W');
    t.tick(true);
    expect(run.phase).toBe('countdown');
    expect(cars.every((car) => car.state.frozen)).toBe(true);
    t.ticks(182);
    const out = t.tick();
    expect(run.phase).toBe('racing');
    expect(
      out.commands.some((c) => c.tag === 'set-vehicle-input' && c.val.controls.throttle === 1),
    ).toBe(true);
  });
  it.each(['spark', 'flare', 'comet'])(
    'charges %s and grants its table-defined boost duration on release',
    (tier) => {
      setup();
      const row = driftTiers.get(tier)!;
      t.poses[0].vz = 8;
      press(t.input, 'D');
      press(t.input, 'Space');
      t.ticks(Math.ceil(row.charge * 60));
      expect(charge[0]).toBeCloseTo(row.charge, 1);
      release(t.input, 'Space');
      t.tick();
      expect(boost[0]).toBeCloseTo(row.seconds - 1 / 60, 2);
      t.ticks(Math.ceil(row.seconds * 60));
      expect(boost[0]).toBe(0);
    },
  );
  it('requires steering and supported speed to charge drift', () => {
    setup();
    press(t.input, 'Space');
    t.ticks(180);
    expect(charge[0]).toBe(0);
    t.poses[0].vz = 8;
    t.ticks(180);
    expect(charge[0]).toBe(0);
  });
  it('grants a boost once per pad entry, with thrust commands', () => {
    setup();
    t.poses[0].x = 30;
    t.poses[0].z = 12;
    t.poses[0].vz = 8;
    const out = t.tick();
    expect(boost[0]).toBeCloseTo(rules.padBoost - 1 / 60, 2);
    expect(out.commands.some((c) => c.tag === 'apply-impulse')).toBe(true);
    t.ticks(90);
    expect(boost[0]).toBe(0);
    t.poses[0].z = 17;
    t.tick();
    t.poses[0].z = 12;
    t.tick();
    expect(boost[0]).toBeGreaterThan(1);
  });
  it('off-road volume reduces traction and the terrain policy opposes speed', () => {
    setup();
    t.poses[0].x = 5;
    t.poses[0].z = 0;
    t.poses[0].vz = 15;
    const out = t.tick();
    expect(
      out.commands.filter((c) => c.tag === 'set-vehicle-input').map((c) => c.val.gripScale),
    ).toContainEqual(expect.closeTo(0.35));
    expect(out.commands.some((c) => c.tag === 'apply-impulse' && c.val.impulse.z < 0)).toBe(true);
  });
  it('counts three laps only after all ordered forward gate crossings', () => {
    setup();
    t.lap();
    expect(t.progress()?.completedLaps).toBe(1);
    t.lap();
    expect(t.progress()?.completedLaps).toBe(2);
    t.lap();
    expect(t.progress()).toMatchObject({ completedLaps: 3, status: 'finished', finishPlace: 1 });
    expect(cars[0].state.parked).toBe(true);
  });
  it('rejects skipped gates and backward start crossings', () => {
    setup();
    for (const z of [-3, 3, -3, 3]) {
      t.poses[0].z = z;
      t.tick();
    }
    expect(t.progress()?.completedLaps).toBe(0);
    expect(t.progress()?.nextGate).toBe(1);
  });
  it('detects backward travel and clears the warning when driving forward', () => {
    setup();
    t.poses[0].x = 30;
    t.poses[0].z = 0;
    t.poses[0].vz = -6;
    t.tick();
    expect(wrongWay[0]).toBe(1);
    t.poses[0].vz = 6;
    t.tick();
    expect(wrongWay[0]).toBe(0);
  });
  it('orders positions by validated progress every tick', () => {
    setup();
    t.lap(2);
    t.lap(1);
    expect(race.progress(3)?.place).toBeLessThan(race.progress(1)!.place);
    expect(race.standings.map((r) => r.place).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it('uses different item weights for leaders and trailing racers', () => {
    setup();
    const front = { surge: 0, bolt: 0, slick: 0 },
      back = { ...front };
    t.run((ctx) => {
      for (let i = 0; i < 1200; i++) {
        front[items.pickWeighted(ctx.rng, 'front').id as keyof typeof front]++;
        back[items.pickWeighted(ctx.rng, 'back').id as keyof typeof back]++;
      }
    });
    expect(front.slick).toBeGreaterThan(front.surge * 4);
    expect(back.surge).toBeGreaterThan(back.slick * 4);
  });
  it('collects respawning Pickup boxes for bots as well as the player, with one held item', () => {
    setup();
    let box!: NonNullable<ReturnType<typeof actors.named>>;
    t.run(() => {
      box = actors.named('box2')!;
    });
    t.poses[1].x = box.position.x;
    t.poses[1].z = box.position.z;
    t.tick();
    expect(held[1]).not.toBe('');
    const item = held[1];
    t.run((ctx) => {
      expect(awardItem(ctx, 1)).toBe(false);
    });
    expect(held[1]).toBe(item);
    expect((box.state.pickup as { cooldown: number }).cooldown).toBeGreaterThan(0);
    t.poses[1].x = 28;
    t.poses[1].z = -20;
    t.ticks(361);
    expect((box.state.pickup as { cooldown: number }).cooldown).toBe(0);
  });
  it('uses a held surge once and empties the slot', () => {
    setup();
    held[0] = 'surge';
    press(t.input, 'E');
    t.tick();
    expect(held[0]).toBe('');
    expect(boost[0]).toBe(2);
    t.tick();
    expect(boost[0]).toBeLessThan(2);
  });
  it('rewards a fresh accelerate press in the final start window', () => {
    t = boot();
    t.tick(true);
    t.ticks(164);
    press(t.input, 'W');
    t.tick();
    while (run.phase === 'countdown') t.tick();
    expect(boost[0]).toBeGreaterThan(0.9);
  });
  it('does not reward holding accelerate from the start of countdown', () => {
    t = boot();
    press(t.input, 'W');
    t.tick(true);
    t.ticks(182);
    expect(boost[0]).toBe(0);
  });
  it('preserves finish order and enters results after all six finish', () => {
    setup();
    for (const index of [2, 0, 4, 1, 5, 3]) {
      t.lap(index);
      t.lap(index);
      t.lap(index);
    }
    t.tick();
    expect(run.phase).toBe('results');
    expect(race.standings.map((r) => r.racer)).toEqual([3, 1, 5, 2, 6, 4]);
    expect(race.standings.map((r) => r.finishPlace)).toEqual([1, 2, 3, 4, 5, 6]);
  }, 30_000);
  it('times out a losing run, then restarts all laps, items and positions', () => {
    setup();
    t.lap(1);
    held[0] = 'slick';
    t.ticks(rules.timeLimit * 60);
    expect(run.phase).toBe('results');
    expect(t.progress()?.finishPlace).toBe(0);
    press(t.input, 'R');
    t.tick();
    release(t.input, 'R');
    t.ticks(10);
    expect(run.phase).toBe('countdown');
    expect(held.every((item) => item === '')).toBe(true);
    expect(race.standings.every((r) => r.completedLaps === 0 && r.finishPlace === 0)).toBe(true);
    t.run(() => {
      expect(vehicleStateOf(cars[0])?.speed).toBe(0);
    });
  }, 60000);
});
