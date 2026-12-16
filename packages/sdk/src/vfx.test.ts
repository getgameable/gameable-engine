import { describe, expect, it } from 'vitest';

import { defineGame } from './defineGame';
import { createGuest } from './runtime';
import { createStubHost, stubConfig, stubFrame } from './testing';
import { vfx } from './vfx';

describe('vfx facade', () => {
  it('bursts with id 0 and defaults, and exposes the same facade on ctx', () => {
    const guest = createGuest(
      createStubHost(),
      defineGame({
        systems: [
          (ctx) => {
            expect(ctx.vfx).toBe(vfx);
            ctx.vfx.burst('hit-sparks', { x: 1, y: 2, z: 3 });
          },
        ],
      }),
    );
    guest.init(stubConfig());
    expect(guest.tick(stubFrame(0)).commands).toContainEqual({
      tag: 'effect',
      val: {
        action: 'play',
        effect: 0,
        preset: 'hit-sparks',
        position: { x: 1, y: 2, z: 3 },
        direction: { x: 0, y: 0, z: 0 },
        entity: undefined,
        scale: 1,
        intensity: 1,
        tint: undefined,
      },
    });
  });

  it('mints sequential handles, moves and stops, and ignores id 0', () => {
    const ids: number[] = [];
    const guest = createGuest(
      createStubHost(),
      defineGame({
        systems: [
          () => {
            vfx.stop(0);
            vfx.move(0, { x: 9, y: 9, z: 9 });
            const id = vfx.start('trail', {
              entity: 4,
              at: { x: 1, y: 0, z: 0 },
              direction: { x: 0, y: 1, z: 0 },
              scale: 2,
              intensity: 3,
              tint: { x: 4, y: 5, z: 6 },
            });
            ids.push(id);
            vfx.move(id, { x: 7, y: 8, z: 9 });
            vfx.stop(id);
          },
        ],
      }),
    );
    guest.init(stubConfig());
    const out = guest.tick(stubFrame(0));
    expect(out.commands.filter((c) => c.tag === 'effect')).toEqual([
      {
        tag: 'effect',
        val: {
          action: 'play',
          effect: 1,
          preset: 'trail',
          entity: 4,
          position: { x: 1, y: 0, z: 0 },
          direction: { x: 0, y: 1, z: 0 },
          scale: 2,
          intensity: 3,
          tint: { x: 4, y: 5, z: 6 },
        },
      },
      {
        tag: 'effect',
        val: {
          action: 'move',
          effect: 1,
          preset: '',
          entity: undefined,
          position: { x: 7, y: 8, z: 9 },
          direction: { x: 0, y: 0, z: 0 },
          scale: 1,
          intensity: 1,
          tint: undefined,
        },
      },
      {
        tag: 'effect',
        val: {
          action: 'stop',
          effect: 1,
          preset: '',
          entity: undefined,
          position: { x: 0, y: 0, z: 0 },
          direction: { x: 0, y: 0, z: 0 },
          scale: 1,
          intensity: 1,
          tint: undefined,
        },
      },
    ]);
    guest.tick(stubFrame(1));
    expect(ids).toEqual([1, 2]);
  });

  it('copies supplied post fields and reset without copying unknown fields or mutating input', () => {
    const tint = { x: 1, y: 2, z: 3 };
    const settings = { reset: true, tint, bloom: 0.5, unknown: 9 };
    const guest = createGuest(
      createStubHost(),
      defineGame({
        systems: [
          () => {
            vfx.post(settings);
          },
        ],
      }),
    );
    guest.init(stubConfig());
    const c = guest.tick(stubFrame(0)).commands.find((c) => c.tag === 'set-post');
    if (c?.tag !== 'set-post') throw new Error('post missing');
    expect(c.val.reset).toBe(true);
    expect(c.val.bloom).toBe(0.5);
    expect(c.val.exposure).toBeUndefined();
    expect(c.val.tint).toEqual(tint);
    expect(c.val.tint).not.toBe(tint);
    expect(c.val).not.toHaveProperty('unknown');
    expect(settings.unknown).toBe(9);
  });

  it('snapshots the next handle and resets it on init', () => {
    const ids: number[] = [];
    const guest = createGuest(
      createStubHost(),
      defineGame({
        systems: [
          () => {
            ids.push(vfx.start('smoke', {}));
          },
        ],
      }),
    );
    guest.init(stubConfig());
    guest.tick(stubFrame(0));
    const snapshot = guest.snapshot();
    guest.tick(stubFrame(1));
    guest.restore(snapshot);
    guest.tick(stubFrame(1));
    expect(ids).toEqual([1, 2, 2]);
    guest.init(stubConfig());
    guest.tick(stubFrame(0));
    expect(ids[3]).toBe(1);
  });
});
