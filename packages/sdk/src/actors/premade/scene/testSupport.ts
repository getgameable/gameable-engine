import { createGameConfig, createMockHost, simulate } from '@gameable/test-harness';
import { defineGame, type GameSpec } from '../../../defineGame';
import { createGuest } from '../../../runtime';
import type { FrameOutput } from '../../../types';

/**
 * Run scene actor tests with a strict manifest and copied frame outputs.
 *
 * @param spec Game hooks and systems.
 * @param frames Number of frames.
 * @returns Guest, host, copied outputs and hashes.
 * @example const run = runScene({}, 2);
 */
export function runScene(spec: GameSpec, frames = 3) {
  const host = createMockHost({ assets: ['crate', { name: 'guide', kind: 'character' }, 'wind'] });
  const guest = createGuest(
    host,
    defineGame({ ...spec, world: { maxEntities: 128, ...spec.world } }),
  );
  guest.init(createGameConfig());
  const outputs: FrameOutput[] = [];
  const result = simulate(guest, {
    frames,
    onOutput(_frame, out) {
      outputs.push(structuredClone(out));
    },
  });
  return { host, guest, outputs, result };
}
