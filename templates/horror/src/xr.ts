/**
 * The headset part of the first-person template, loaded only on the lighter path (`xrBoot` in main.ts: a headset,
 * or a person who pressed the button): THROUGH THE EYES first in a headset (you stand where the player stands, on
 * the arena's floor, looking where you turn your head; the left stick walks, the right stick turns the game's look,
 * face buttons interact with the exit), the whole arena on a table second and alone on a phone. The game is unchanged: the view
 * follows the player's feet and the game's own look each frame.
 */
import type { Engine, EngineModule } from 'gameable/core';
import type { EngineAdapterHandle } from 'gameable/host';
import type { InputModule } from 'gameable/input';
import {
  forgetXrEntry,
  sessionStorageOrNull,
  type XrBoot,
  type XrSupport,
} from 'gameable/xr/support';
import { xr, xrLights, yawOf } from 'gameable/xr';
import { Quaternion, Vector3 } from 'three/webgpu';

import { EYE_OFFSET, PLAYER_CENTRE } from './prefabs';

/** The look's sensitivity, radians a pixel: the `player` block's in `src/game.ts` (mirrored for the headset's turn). */
const LOOK_SENSITIVITY = 0.0022;

/** The part: its engine modules, and a bind once the engine and the host adapter exist. */
export interface TemplateXr {
  modules: EngineModule[];
  bind(engine: Engine, adapter: EngineAdapterHandle): void;
}

/**
 * Make the part.
 *
 * @param inputs The browser's answer, the boot and the input module (the right stick turns the game's look).
 * @returns The part.
 */
export function createTemplateXr(inputs: {
  support: XrSupport;
  boot: XrBoot;
  inputModule: InputModule;
}): TemplateXr {
  let adapterForXr: EngineAdapterHandle | null = null;
  const xrPosition = new Float32Array(3);
  const xrQuaternion = new Float32Array(4);
  const xrForward = new Vector3();
  const xrRotation = new Quaternion();
  const xrModule = xr({
    support: inputs.support,
    views: { vr: ['throughEyes', 'tabletop'], ar: ['tabletop'] },
    content: () => ({ anchor: [0, 0, 0], facing: 0 }),
    numbers: { standBack: 1.4, tabletopScale: 0.08, tableHeight: 0.75 },
    follow: {
      at: () => {
        const a = adapterForXr;
        if (a === null || !a.transforms.has(0)) return null;
        // Slot 0 is the first-person camera; derive feet without assuming a player id.
        a.transforms.getPosition(0, xrPosition);
        a.transforms.getQuaternion(0, xrQuaternion);
        xrRotation.set(xrQuaternion[0], xrQuaternion[1], xrQuaternion[2], xrQuaternion[3]);
        xrForward.set(0, 0, -1).applyQuaternion(xrRotation);
        return {
          at: [xrPosition[0], xrPosition[1] - EYE_OFFSET - PLAYER_CENTRE, xrPosition[2]],
          facing: yawOf(xrForward.x, xrForward.z),
        };
      },
      // The right stick's turn goes to the game's own look (the input module's look turn, in the mouse's
      // pixels: a left turn is a move to the left), so the hero turns with the view.
      turn: (radians) => {
        inputs.inputModule.service?.look(-radians / LOOK_SENSITIVITY, 0);
      },
    },
    arShow: 'all',
  });
  return {
    // The lights module after the game's own: a table view's scale would brighten every point light.
    modules: [xrModule, xrLights(xrModule)],
    bind(engine, adapter) {
      adapterForXr = adapter;
      const service = engine.get('xr');
      // A page reloaded into this path on a press: the button is ready, and leaving puts the ordinary page back.
      if (inputs.boot.entering !== null) {
        service.note(
          `Ready. Press ${inputs.boot.entering === 'vr' ? 'Enter VR' : 'View in your room'}.`,
        );
        service.on('start', () => {
          service.note(null);
        });
        service.on('end', () => {
          forgetXrEntry(sessionStorageOrNull());
          location.reload();
        });
      }
    },
  };
}
