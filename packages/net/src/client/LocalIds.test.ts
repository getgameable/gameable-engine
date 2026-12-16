import { describe, expect, it } from 'vitest';
import type { Command } from '@gameable/sdk';

import { LOCAL_EFFECT_BASE, LocalIds } from './LocalIds.js';

describe('LocalIds vfx', () => {
  it('shifts effect handles and entities without mutating guest payloads', () => {
    const ids = new LocalIds(1000);
    const command: Command = {
      tag: 'effect',
      val: {
        action: 'play',
        effect: 7,
        preset: 'magic',
        position: { x: 1, y: 2, z: 3 },
        direction: { x: 0, y: 1, z: 0 },
        entity: 5,
        scale: 2,
        intensity: 3,
        tint: { x: 4, y: 5, z: 6 },
      },
    };
    const mapped = ids.map(command);
    if (mapped?.tag !== 'effect') throw new Error('effect missing');
    expect(mapped.val.effect).toBe(LOCAL_EFFECT_BASE + 7);
    expect(mapped.val.entity).toBe(1005);
    expect(command.val.effect).toBe(7);
    expect(command.val.entity).toBe(5);
    ids.begin();
    command.val.effect = 0;
    command.val.entity = undefined;
    expect(ids.map(command)).toBe(mapped);
    expect(mapped.val.effect).toBe(0);
    expect(mapped.val.entity).toBeUndefined();
  });

  it('shifts handles for move and stop while retaining absent/zero entities', () => {
    const ids = new LocalIds(1000);
    for (const action of ['move', 'stop'] as const) {
      const command: Command = {
        tag: 'effect',
        val: {
          ...{
            action: 'play',
            effect: 7,
            preset: 'magic',
            position: { x: 1, y: 2, z: 3 },
            direction: { x: 0, y: 1, z: 0 },
            entity: 5,
            scale: 2,
            intensity: 3,
            tint: { x: 4, y: 5, z: 6 },
          },
          action,
          entity: 0,
        },
      };
      const mapped = ids.map(command);
      if (mapped?.tag !== 'effect') throw new Error('effect missing');
      expect(mapped.val.effect).toBe(LOCAL_EFFECT_BASE + 7);
      expect(mapped.val.entity).toBe(0);
    }
  });

  it('passes partial post settings through unchanged', () => {
    const command: Command = {
      tag: 'set-post',
      val: {
        reset: true,
        bloom: 0.5,
        toneMapping: 'aces',
        tint: { x: 1, y: 2, z: 3 },
        fogColor: { x: 4, y: 5, z: 6 },
      },
    };
    expect(new LocalIds(1000).map(command)).toBe(command);
  });
});
