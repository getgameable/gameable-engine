import { createMockHost, createGameConfig } from '@gameable/test-harness';
import { createGuest } from '../../runtime';
import { Transform } from '../../ecs';
import type { GameContext } from '../../defineGame';
import { createCircuitRace } from './circuitRace';
import type { CircuitOptions } from './types';
import type { CircuitGate } from '../circuitProgress';

export const gate = (z: number, yaw = 0): CircuitGate => ({
  position: [0, 0, z],
  yaw,
  halfExtents: [3, 3, 1],
});
/**
 * Initialize an isolated test circuit.
 *
 * @param overrides Circuit options to replace.
 * @returns Race, context and guest fixture.
 */
export function boot(overrides: Partial<CircuitOptions> = {}) {
  const race = createCircuitRace({
    id: 'test',
    laps: 2,
    maxRacers: 8,
    gates: [gate(0), gate(10), gate(20)],
    ...overrides,
  });
  let ctx!: GameContext;
  const guest = createGuest(createMockHost(), {
    init(c) {
      ctx = c;
      race.init(c);
    },
  });
  guest.init(createGameConfig());
  return { race, ctx, guest };
}
/**
 * Move a registered test racer and tick the crossing system.
 *
 * @param r Circuit fixture.
 * @param id Racer identity.
 * @param z Forward position.
 * @param x Lateral position.
 */
export function move(r: ReturnType<typeof boot>, id: number, z: number, x = 0) {
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- The fixture requires a registered racer.
  const entity = r.race.progress(id)!.entity;
  Transform.x[entity] = x;
  Transform.y[entity] = 0;
  Transform.z[entity] = z;
  r.race.system(r.ctx);
}
/**
 * Accept one ordered test lap.
 *
 * @param r Circuit fixture.
 * @param id Racer identity.
 */
export function lap(r: ReturnType<typeof boot>, id: number) {
  for (const g of [1, 2, 0]) r.race.crossGate(r.ctx, id, g, 0.5);
}
