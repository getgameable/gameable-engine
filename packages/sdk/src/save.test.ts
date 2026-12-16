import { beforeEach, describe, expect, it } from 'vitest';
import { hashFrameOutput } from '@gameable/test-harness';

import { defineGame } from './defineGame';
import { Health, RigidBody, Transform } from './ecs';
import { prefab, resetPrefabRegistry } from './prefab';
import { createGuest } from './runtime';
import { SNAPSHOT_VERSION, peekSnapshotHeader } from './save';
import { createStubHost, stubConfig, stubFrame } from './testing';

/**
 * A game that drifts every frame, so a snapshot taken mid-run is meaningfully
 * different from a fresh `init`.
 *
 * @returns The definition and the prefab it spawns.
 */
function makeGame(): ReturnType<typeof defineGame> {
  const Box = prefab({ asset: 'box', health: 50, body: { shape: 'box', kind: 'dynamic' } });
  return defineGame({
    spawns: [
      { prefab: Box, position: [0, 0, 0] },
      { prefab: Box, position: [1, 0, 0] },
    ],
    systems: [
      (ctx) => {
        Transform.x[1] = Transform.x[1] + ctx.rng.float();
        Health.current[2] = Health.current[2] - 0.25;
        ctx.hud.set({ x: Math.round(Transform.x[1] * 1000) });
      },
    ],
    snapshot: () => ({ marker: 'user-state', at: Transform.x[1] }),
    restore: (state) => {
      restored = state;
    },
  });
}

let restored: unknown;

describe('snapshot and restore', () => {
  beforeEach(() => {
    resetPrefabRegistry();
    restored = undefined;
  });

  it('round-trips component arrays, counters and the RNG', () => {
    const game = makeGame();
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());
    for (let frame = 0; frame < 40; frame += 1) guest.tick(stubFrame(frame));

    RigidBody.groundState[1] = 1;
    const snapshot = guest.snapshot();
    RigidBody.groundState[1] = 4;
    expect(snapshot).toBeInstanceOf(Uint8Array);
    expect(snapshot[0]).toBe(0x41); // 'A'
    expect(new DataView(snapshot.buffer).getUint32(4, true)).toBe(SNAPSHOT_VERSION);

    const expected: number[] = [];
    for (let frame = 40; frame < 50; frame += 1) {
      guest.tick(stubFrame(frame));
      expected.push(Transform.x[1], Health.current[2]);
    }

    // The header alone, without a runtime: what a page's editor reads.
    const peeked = peekSnapshotHeader(snapshot);
    expect(peeked.frame).toBe(39);
    expect(peeked.player).toBe(0);
    expect((peeked.user as { marker: string }).marker).toBe('user-state');
    expect(() => peekSnapshotHeader(new Uint8Array(4))).toThrow(
      expect.objectContaining({ code: 'snapshot-version-mismatch' }),
    );

    guest.restore(snapshot);
    expect(RigidBody.groundState[1]).toBe(1);
    const user = restored as { marker: string; at: number };
    expect(user.marker).toBe('user-state');
    expect(typeof user.at).toBe('number');
    expect(user.at).toBe((peeked.user as { at: number }).at);

    const actual: number[] = [];
    for (let frame = 40; frame < 50; frame += 1) {
      guest.tick(stubFrame(frame));
      actual.push(Transform.x[1], Health.current[2]);
    }
    expect(actual).toEqual(expected);
  });

  it('restores into a second guest instance', () => {
    const game = makeGame();
    const first = createGuest(createStubHost(), game);
    first.init(stubConfig());
    for (let frame = 0; frame < 20; frame += 1) first.tick(stubFrame(frame));
    const snapshot = first.snapshot();
    const expected = first.tick(stubFrame(20));
    const expectedTransforms = Array.from(expected.transforms);

    const second = createGuest(createStubHost(), game);
    second.init(stubConfig());
    second.restore(snapshot);
    const actual = second.tick(stubFrame(20));
    expect(Array.from(actual.transforms)).toEqual(expectedTransforms);
  });

  it('restores a legacy v3 snapshot without the optional allocator and pending header fields', () => {
    const game = makeGame();
    const first = createGuest(createStubHost(), game);
    first.init(stubConfig());
    for (let frame = 0; frame < 20; frame++) first.tick(stubFrame(frame));
    const snapshot = first.snapshot();
    const view = new DataView(snapshot.buffer);
    expect(view.getUint32(4, true)).toBe(3);
    const jsonLength = view.getUint32(12, true);
    const header = JSON.parse(
      new TextDecoder().decode(snapshot.subarray(16, 16 + jsonLength)),
    ) as Record<string, unknown>;
    delete header.entityIndex;
    delete header.pending;
    delete header.initialPitch;
    delete header.hidden;
    const legacyHeader = new TextEncoder().encode(JSON.stringify(header));
    const legacy = new Uint8Array(snapshot.length - jsonLength + legacyHeader.length);
    legacy.set(snapshot.subarray(0, 16));
    new DataView(legacy.buffer).setUint32(12, legacyHeader.length, true);
    legacy.set(legacyHeader, 16);
    legacy.set(snapshot.subarray(16 + jsonLength), 16 + legacyHeader.length);
    const expected: number[] = [];
    for (let frame = 20; frame < 25; frame++)
      expected.push(hashFrameOutput(first.tick(stubFrame(frame))));

    const second = createGuest(createStubHost(), game);
    second.init(stubConfig());
    second.restore(legacy);
    expect(restored).toEqual(header.user);
    const actual: number[] = [];
    for (let frame = 20; frame < 25; frame++)
      actual.push(hashFrameOutput(second.tick(stubFrame(frame))));
    expect(actual).toEqual(expected);
  });

  it('refuses foreign and mis-versioned payloads', () => {
    const game = makeGame();
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());

    expect(() => {
      guest.restore(new Uint8Array(4));
    }).toThrow();
    expect(() => {
      guest.restore(new Uint8Array(64));
    }).toThrow();

    const snapshot = guest.snapshot();
    new DataView(snapshot.buffer).setUint32(4, SNAPSHOT_VERSION + 1, true);
    expect(() => {
      guest.restore(snapshot);
    }).toThrow(/snapshot version/);
  });

  it('accepts a plain array, the way a non-typed-array host might send one', () => {
    const game = makeGame();
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());
    guest.tick(stubFrame(0));
    const snapshot = Array.from(guest.snapshot());
    expect(() => {
      guest.restore(snapshot);
    }).not.toThrow();
  });
});

it('rejects incompatible binary length before overwriting live component stores', () => {
  const guest = createGuest(createStubHost(), makeGame());
  guest.init(stubConfig());
  const saved = guest.snapshot();
  Transform.x[1] = 123;
  expect(() => {
    guest.restore(saved.subarray(0, saved.length - 1));
  }).toThrow(expect.objectContaining({ code: 'snapshot-version-mismatch' }));
  expect(Transform.x[1]).toBe(123);
});
