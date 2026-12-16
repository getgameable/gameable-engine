/**
 * `applyGuestOutput`'s handling of a client guest's own `set-player-camera`:
 * it only means something when the page predicts its own body.
 * Without a predictor it must never reach the adapter, so it cannot win the
 * adapter's local-camera gate and shadow the authority's replicated camera
 * (`ReplicaWriter.applyCamera`, applied right after in the same step).
 */
import type { CameraState, FrameOutput } from '@gameable/sdk';
import { describe, expect, it } from 'vitest';

import { testClientAdapter } from './clientTesting.js';
import { applyGuestOutput } from './guestOutput.js';
import { LocalIds } from './LocalIds.js';
import type { Predictor } from './Predictor.js';
import { ReplicaWriter } from './ReplicaWriter.js';
import { ScriptedNet } from './scriptedNet.js';

const ENTITY_BASE = 4096;

/**
 * @param fovYDeg Distinguishes one camera from another in an assertion.
 * @returns A minimal camera state.
 */
function cam(fovYDeg: number): CameraState {
  return {
    mode: 'first-person',
    projection: 'perspective',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    target: undefined,
    fovYDeg,
    near: 0.1,
    far: 1000,
    follow: undefined,
    armLength: 0,
    offset: { x: 0, y: 0, z: 0 },
  };
}

/**
 * @param camera The client guest's own `set-player-camera` target.
 * @returns A one-command frame: a client guest aiming its own camera at player 0.
 */
function frameWithOwnCamera(camera: CameraState): FrameOutput {
  return {
    transforms: new Float32Array(0),
    commands: [{ tag: 'set-player-camera', val: { player: 0, camera } }],
    localCommands: [],
    camera: cam(50),
    hud: undefined,
    ui: undefined,
  };
}

describe("applyGuestOutput: a client guest's own set-player-camera", () => {
  it('is dropped before it reaches the adapter when the page does not predict', () => {
    const adapter = testClientAdapter();
    const net = new ScriptedNet();
    const replica = new ReplicaWriter(adapter, net, ENTITY_BASE);
    const ids = new LocalIds(ENTITY_BASE);
    applyGuestOutput(adapter, frameWithOwnCamera(cam(90)), net, replica, ids, null);
    expect(adapter.by('setPlayerCamera')).toHaveLength(0);
  });

  it('still reaches the adapter when the page predicts', () => {
    const adapter = testClientAdapter();
    const net = new ScriptedNet();
    const replica = new ReplicaWriter(adapter, net, ENTITY_BASE);
    const ids = new LocalIds(ENTITY_BASE);
    const predictor = {} as Predictor; // only its identity (not null) matters here
    applyGuestOutput(adapter, frameWithOwnCamera(cam(90)), net, replica, ids, predictor);
    expect(adapter.by('setPlayerCamera')).toHaveLength(1);
    expect(adapter.by('setPlayerCamera')[0]?.args).toEqual([0, cam(90)]);
  });
});
