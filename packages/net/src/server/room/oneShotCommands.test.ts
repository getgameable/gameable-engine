import { describe, expect, it } from 'vitest';
import type { Command } from '@gameable/sdk';

import { copyTransient, transientEntity } from './oneShotCommands.js';

describe('vfx transient copies', () => {
  it('copies all effect vectors and keeps its relevance entity', () => {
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
    const copy = copyTransient(command);
    expect(copy).toEqual(command);
    if (copy?.tag !== 'effect') throw new Error('effect missing');
    expect(copy.val).not.toBe(command.val);
    expect(copy.val.position).not.toBe(command.val.position);
    expect(copy.val.direction).not.toBe(command.val.direction);
    expect(copy.val.tint).not.toBe(command.val.tint);
    command.val.position.x = 99;
    command.val.direction.y = 99;
    command.val.tint!.z = 99;
    expect(copy.val.position.x).toBe(1);
    expect(copy.val.direction.y).toBe(1);
    expect(copy.val.tint?.z).toBe(6);
    expect(transientEntity(copy)).toBe(5);
  });

  it('copies post tint/fog, preserves absent fields and has no relevance entity', () => {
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
    const copy = copyTransient(command);
    expect(copy).toEqual(command);
    if (copy?.tag !== 'set-post') throw new Error('post missing');
    expect(copy.val).not.toBe(command.val);
    expect(copy.val.tint).not.toBe(command.val.tint);
    expect(copy.val.fogColor).not.toBe(command.val.fogColor);
    command.val.tint!.x = 99;
    command.val.fogColor!.y = 99;
    expect(copy.val.tint?.x).toBe(1);
    expect(copy.val.fogColor?.y).toBe(5);
    expect(copy.val.exposure).toBeUndefined();
    expect(transientEntity(copy)).toBeUndefined();
    expect(copyTransient({ tag: 'set-post', val: { reset: false } })).toEqual({
      tag: 'set-post',
      val: { reset: false, tint: undefined, fogColor: undefined },
    });
  });
});
