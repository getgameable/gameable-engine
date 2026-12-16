import { createGuest } from '../../../runtime';
import { defineGame, type GameSpec } from '../../../defineGame';
import { createMockHost, createGameConfig, simulate } from '@gameable/test-harness';
/**
 * Run real fixed guest steps with a seeded mock host.
 *
 * @param spec Game declaration.
 * @param frames Number of frames.
 * @returns Host, guest and simulation hashes.
 * @example const run = runWorld({}, 2);
 */
export function runWorld(spec: GameSpec, frames = 4) {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({ ...spec, world: { maxEntities: 64, ...spec.world } }),
  );
  guest.init(createGameConfig());
  let commands: ReturnType<typeof guest.tick>['commands'] = [];
  const result = simulate(guest, {
    frames,
    onOutput(frame, out) {
      if (frame === 0) commands = structuredClone(out.commands);
    },
  });
  return { guest, host, result, commands };
}
