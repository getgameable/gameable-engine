/** Each player wears their own manifest slot, on the authority. */
import { simulatePlayers } from 'gameable/test';
import { expect, it } from 'vitest';

import manifest from '../src/assets.json';
import { boot } from './authority';

it('spawns two players with char.p0 and char.p1 bundles', () => {
  const { guest, host } = boot();
  const result = simulatePlayers(guest, {
    frames: 1,
    players: 2,
    keepOutputs: true,
    script: (_, tape) => {
      tape.join(0);
      tape.join(1);
    },
  });
  const bundles = result.outputs[0].commands.flatMap((command) =>
    command.tag === 'spawn-character' ? [command.val.bundle] : [],
  );
  expect(bundles).toEqual([host.resolveId('char.p0'), host.resolveId('char.p1')]);
  expect(manifest.assets.map((asset) => asset.id)).toEqual([
    ...Array.from({ length: 12 }, (_, seat) => `char.p${seat}`),
  ]);
});
