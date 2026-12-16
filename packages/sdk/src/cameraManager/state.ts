import { makePostState } from './postProcess';
import { makeProjectionDefaults } from './projection';
import { makeCameraState } from '../camera';
import { makePOV } from './blend';
import { makeFade } from './fade';
import { makeShakes } from './shake';
import { makeLimits } from './limits';
import { makeModifierState } from './modifiers';
import type { CameraState } from '../types';
import type { ViewTargetBlendFunction } from './types';

/**
 * Controller-owned JSON state; never stores actor handles or callbacks.
 *
 * @example const state = makeManagerState();
 */
export function makeManagerState() {
  return {
    initialized: false,
    enabled: false,
    frame: -1,
    current: 0,
    pending: 0,
    outgoing: 0,
    rig: {
      mode: null as CameraState['mode'] | null,
      roll: 0,
      fixedInitialized: false,
      fixed: makePOV(),
      freeCamOffset: { x: 0, y: 0, z: 0 },
      viewTargetOffset: { x: 0, y: 0, z: 0 },
      first: { eyeHeight: 1.7, fovYDeg: 75 },
      follow: { distance: 4, height: 1.6, fovYDeg: 75 },
    },
    defaultFOV: 75,
    lockedFOV: 0,
    time: 0,
    lastTime: 0,
    nextShake: 1,
    gameCameraCutThisFrame: false,
    cutPending: false,
    projection: makeProjectionDefaults(),
    post: makePostState(),
    limits: makeLimits(),
    final: makePOV(),
    previous: makePOV(),
    base: makePOV(),
    from: makePOV(),
    incoming: makeCameraState(),
    blend: {
      duration: 0,
      elapsed: 0,
      function: 'linear' as ViewTargetBlendFunction,
      exponent: 2,
      lockOutgoing: false,
      active: false,
    },
    fade: makeFade(),
    shakes: makeShakes(),
    modifiers: makeModifierState(),
  };
}
