import { describe, expect, it } from 'vitest';
import type { EffectCmd, PostCmd } from '@gameable/sdk';

import { TransientCommands } from './TransientCommands';

describe('pooled vfx transients', () => {
  it('copies effect vectors and reuses them after absent tint', () => {
    const transients = new TransientCommands();
    const command: EffectCmd = {
      action: 'play',
      effect: 7,
      preset: 'magic',
      position: { x: 1, y: 2, z: 3 },
      direction: { x: 0, y: 1, z: 0 },
      entity: 5,
      scale: 2,
      intensity: 3,
      tint: { x: 4, y: 5, z: 6 },
    };
    transients.effect(command);
    const copy = transients.list[0];
    if (copy.tag !== 'effect') throw new Error('effect missing');
    expect(copy.val).toEqual(command);
    expect(copy.val.position).not.toBe(command.position);
    expect(copy.val.direction).not.toBe(command.direction);
    const tint = copy.val.tint;
    expect(tint).not.toBe(command.tint);
    command.position.x = 99;
    command.direction.y = 99;
    command.tint!.z = 99;
    expect(copy.val.position.x).toBe(1);
    expect(copy.val.direction.y).toBe(1);
    expect(copy.val.tint?.z).toBe(6);
    transients.rewind();
    command.tint = undefined;
    command.entity = undefined;
    transients.effect(command);
    expect(transients.list[0]).toBe(copy);
    expect(copy.val.tint).toBeUndefined();
    expect(copy.val.entity).toBeUndefined();
    transients.rewind();
    command.tint = { x: 1, y: 2, z: 3 };
    transients.effect(command);
    expect(copy.val.tint).toBe(tint);
  });

  it('copies post vectors and clears stale option fields on reuse', () => {
    const transients = new TransientCommands();
    const command: PostCmd = {
      reset: true,
      bloom: 0.5,
      toneMapping: 'aces',
      tint: { x: 1, y: 2, z: 3 },
      fogColor: { x: 4, y: 5, z: 6 },
    };
    transients.setPost(command);
    const copy = transients.list[0];
    if (copy.tag !== 'set-post') throw new Error('post missing');
    expect(copy.val).toEqual(command);
    const tint = copy.val.tint;
    const fogColor = copy.val.fogColor;
    expect(tint).not.toBe(command.tint);
    expect(fogColor).not.toBe(command.fogColor);
    command.tint!.x = 99;
    command.fogColor!.y = 99;
    expect(copy.val.tint?.x).toBe(1);
    expect(copy.val.fogColor?.y).toBe(5);
    transients.rewind();
    transients.setPost({ reset: false });
    expect(transients.list[0]).toBe(copy);
    expect(copy.val.reset).toBe(false);
    expect(copy.val.bloom).toBeUndefined();
    expect(copy.val.toneMapping).toBeUndefined();
    expect(copy.val.tint).toBeUndefined();
    expect(copy.val.fogColor).toBeUndefined();
    transients.rewind();
    transients.setPost(command);
    expect(copy.val.tint).toBe(tint);
    expect(copy.val.fogColor).toBe(fogColor);
  });
});
