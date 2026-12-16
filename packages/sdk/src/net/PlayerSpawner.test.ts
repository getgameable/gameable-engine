import { beforeEach, describe, expect, it } from 'vitest';

import { prefab, resetPrefabRegistry } from '../prefab';
import { joined, rig, roomFrame } from './netTesting';

const AUTHORITY = '{"net":{"role":"authority"}}';

describe('player character slots', () => {
  beforeEach(() => { resetPrefabRegistry(); });

  it('overrides the character per seat without changing the prefab', () => {
    const resident = prefab({ character: 'char.default' });
    const { guest, host } = rig(
      { player: { prefab: resident, character: (seat) => `char.p${String(seat)}` } },
      AUTHORITY,
    );
    const output = guest.tick(roomFrame(0, [joined(0), joined(1)]));
    const bundles = output.commands.flatMap((command) =>
      command.tag === 'spawn-character' ? [command.val.bundle] : [],
    );
    expect(bundles).toEqual([host.resolveId('char.p0'), host.resolveId('char.p1')]);
    expect(resident.character).toBe('char.default');
  });

  it('uses the prefab character when there is no override', () => {
    const { guest, host } = rig(
      { player: { prefab: prefab({ character: 'char.default' }) } },
      AUTHORITY,
    );
    const output = guest.tick(roomFrame(0, [joined(0)]));
    const command = output.commands.find((c) => c.tag === 'spawn-character');
    expect(command?.tag === 'spawn-character' && command.val.bundle).toBe(
      host.resolveId('char.default'),
    );
  });
});
