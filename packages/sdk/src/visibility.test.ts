import { beforeEach, describe, expect, it } from 'vitest';
import { defineGame } from './defineGame';
import { prefab, resetPrefabRegistry } from './prefab';
import { createGuest } from './runtime';
import { createStubHost, stubConfig, stubFrame } from './testing';
import { TRANSFORM_FLAGS, TRANSFORM_STRIDE } from './packing';
import { visibility } from './visibility';
import { defineActor, resetActorRegistry } from './actors/registry';
import { scene, mesh } from './actors/components';
import { spawnActor } from './actors/spawn';
import { destroyActor } from './actors/lifecycle';
import type { ActorHandle } from './actors/types';

beforeEach(() => {
  resetPrefabRegistry();
  resetActorRegistry();
});

describe('visibility', () => {
  it('hides and shows entities, with the last write winning and unchanged state staying clean', () => {
    const Box = prefab({ asset: 'box' });
    let action: () => void = () => undefined;
    const guest = createGuest(
      createStubHost(),
      defineGame({
        spawns: [{ prefab: Box, position: [0, 0, 0] }],
        systems: [() => { action(); }],
      }),
    );
    guest.init(stubConfig());
    guest.tick(stubFrame(0));
    action = () => {
      expect(visibility.isHidden(1)).toBe(false);
      visibility.setHidden(1, true);
      expect(visibility.isHidden(1)).toBe(true);
    };
    expect(guest.tick(stubFrame(1)).transforms[1]).toBe(8 | 64);
    action = () => {
      visibility.setHidden(1, true);
    };
    expect(guest.tick(stubFrame(2)).transforms[0]).toBe(0);
    action = () => {
      visibility.setHidden(1, false);
      visibility.setHidden(1, true);
      visibility.setHidden(1, false);
      expect(visibility.isHidden(1)).toBe(false);
      visibility.setHidden(0, true);
      visibility.setHidden(99999, true);
      expect(visibility.isHidden(99999)).toBe(false);
    };
    expect(guest.tick(stubFrame(3)).transforms[1]).toBe(8);
  });

  it('saves actor and component hiding independently and republishes restored visibility', () => {
    const cls = defineActor('VisibleActor', {
      components: { root: scene(), look: mesh('box'), other: mesh('box') },
    });
    let actor!: ActorHandle;
    let action: () => void = () => undefined;
    const guest = createGuest(
      createStubHost(),
      defineGame({
        init(ctx) {
          actor = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
        },
        systems: [() => { action(); }],
      }),
    );
    guest.init(stubConfig());
    action = () => {
      visibility.setHidden(actor.component('look'), true);
      actor.setHidden(true);
      expect(actor.hidden).toBe(true);
      expect(visibility.isHidden(actor)).toBe(true);
      expect(visibility.isHidden(actor.component('other'))).toBe(true);
    };
    guest.tick(stubFrame(0));
    const saved = guest.snapshot();
    action = () => {
      actor.setHidden(false);
      expect(visibility.isHidden(actor.component('look'))).toBe(true);
      expect(visibility.isHidden(actor.component('other'))).toBe(false);
    };
    guest.tick(stubFrame(1));
    guest.restore(saved);
    expect(actor.hidden).toBe(true);
    action = () => {
      expect(visibility.isHidden(actor.component('other'))).toBe(true);
      expect(visibility.isHidden(actor.component('look'))).toBe(true);
    };
    const rows = guest.tick(stubFrame(1)).transforms;
    for (let i = 0; i < rows.length; i += TRANSFORM_STRIDE)
      expect(rows[i + 1] & (TRANSFORM_FLAGS.VISIBLE | TRANSFORM_FLAGS.HIDDEN)).toBe(8 | 64);
    action = () => {
      actor.setHidden(false);
      expect(visibility.isHidden(actor.component('look'))).toBe(true);
      expect(visibility.isHidden(actor.component('other'))).toBe(false);
    };
    guest.tick(stubFrame(2));
  });

  it('restores older snapshots without visibility as shown', () => {
    const Box = prefab({ asset: 'box' });
    let hide = true;
    const guest = createGuest(
      createStubHost(),
      defineGame({
        spawns: [{ prefab: Box, position: [0, 0, 0] }],
        systems: [
          () => {
            if (hide) visibility.setHidden(1, true);
            else expect(visibility.isHidden(1)).toBe(false);
          },
        ],
      }),
    );
    guest.init(stubConfig());
    guest.tick(stubFrame(0));
    const snapshot = guest.snapshot();
    const jsonLength = new DataView(snapshot.buffer).getUint32(12, true);
    const header = JSON.parse(
      new TextDecoder().decode(snapshot.subarray(16, 16 + jsonLength)),
    ) as Record<string, unknown>;
    delete header.hidden;
    const json = new TextEncoder().encode(JSON.stringify(header));
    const legacy = new Uint8Array(snapshot.length - jsonLength + json.length);
    legacy.set(snapshot.subarray(0, 16));
    new DataView(legacy.buffer).setUint32(12, json.length, true);
    legacy.set(json, 16);
    legacy.set(snapshot.subarray(16 + jsonLength), 16 + json.length);
    guest.restore(legacy);
    hide = false;
    expect(guest.tick(stubFrame(1)).transforms[1]).toBe(8);
  });

  it('ignores stale actors and resets hidden state on recycled entity ids', () => {
    const cls = defineActor('RecycledVisibleActor', { components: { root: scene() } });
    let old!: ActorHandle;
    let fresh!: ActorHandle;
    const guest = createGuest(
      createStubHost(),
      defineGame({
        init(ctx) {
          old = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
          old.setHidden(true);
          destroyActor(ctx, old);
        },
        systems: [
          (ctx) => {
            fresh = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
            visibility.setHidden(old, true);
            expect(visibility.isHidden(old)).toBe(false);
            expect(fresh.hidden).toBe(false);
            expect(visibility.isHidden(fresh.entity)).toBe(false);
          },
        ],
      }),
    );
    guest.init(stubConfig());
    guest.tick(stubFrame(0));
  });
});
