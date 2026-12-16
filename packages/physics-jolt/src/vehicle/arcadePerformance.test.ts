import { expect, it } from 'vitest';
import { DRIVE, DT, car, setup } from './arcadeTestHelpers';

// Acceptance measures retained heap after GC, plus stable attachment storage identities.
// Exploratory V8 sampling still sees transient allocations (~3.9 MB / 1000 four-car
// steps at a 128-byte sampling interval); those samples are diagnostic, not failures.
it('reuses attachment storage for 1000 steps with four cars without retained heap growth', async () => {
  const w = await setup();
  const cars = [0, 1, 2, 3].map((i) => car(w, i + 2, [i * 5, 0.8, 0]));
  const states = cars.map((c) => c.state());
  const contacts = cars.map((c) => c.contacts.slice());
  const forces = cars.map((c) => c.output.wheels.slice());
  const run = () => {
    for (let step = 0; step < 1000; step++) {
      for (let i = 0; i < cars.length; i++) w.setVehicleInput(cars[i], DRIVE);
      w.step(DT);
    }
  };
  const heap = () => {
    globalThis.gc?.();
    return process.memoryUsage().heapUsed;
  };
  run();
  const growth: number[] = [];
  for (let window = 0; window < 5; window++) {
    const before = heap();
    run();
    growth.push(heap() - before);
  }
  growth.sort((a, b) => a - b);
  console.info(`four-car 1000-step retained heap median: ${String(growth[2])} bytes`);
  expect(growth[2]).toBeLessThan(100_000);
  for (let i = 0; i < cars.length; i++) {
    expect(cars[i].state()).toBe(states[i]);
    for (let j = 0; j < 4; j++) {
      expect(cars[i].contacts[j]).toBe(contacts[i][j]);
      expect(cars[i].output.wheels[j]).toBe(forces[i][j]);
    }
  }
  w.dispose();
}, 60_000);

// Timings are informational: correctness alone determines pass/fail on busy CI agents.
it.each([1, 12, 32])(
  'measures host step cost for %s cars',
  async (count) => {
    const w = await setup();
    const cars = Array.from({ length: count }, (_, i) => car(w, i + 2, [i * 5, 0.8, 0]));
    for (let step = 0; step < 300; step++) {
      for (let i = 0; i < count; i++) w.setVehicleInput(cars[i], DRIVE);
      w.step(DT);
    }
    let total = 0;
    for (let step = 0; step < 1000; step++) {
      for (let i = 0; i < count; i++) w.setVehicleInput(cars[i], DRIVE);
      const start = performance.now();
      w.step(DT);
      total += performance.now() - start;
    }
    console.info(
      `host step ${String(count)} cars: ${(total / 1000).toFixed(4)} ms/step (1000 steps, 300 warmup)`,
    );
    for (const c of cars) expect(c.state().supportBits).toBe(15);
    w.dispose();
  },
  60_000,
);
