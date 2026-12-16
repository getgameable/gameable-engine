/**
 * The headset part of the third-person template, loaded only on the lighter path (`xrBoot` in main.ts: a headset,
 * or a person who pressed the button): OVER THE SHOULDER first in a headset (you stand behind the hero, on the
 * hero's floor; the left stick walks the hero, the right stick turns the game's look), the whole scene on a table
 * second and alone on a phone. The game is unchanged: the view follows the hero's feet and the game's own look.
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

import { HERO_CENTRE } from './prefabs';

/** The look's sensitivity, radians a pixel: the `player` block's in `src/game.ts` (mirrored for the headset's turn). */
const LOOK_SENSITIVITY = 0.0024;

/** The part: its engine modules, and a bind once the engine and the host adapter exist. */
export interface TemplateXr {
  modules: EngineModule[];
  bind(engine: Engine, adapter: EngineAdapterHandle, hero: () => number): void;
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
  let heroOf: () => number = () => 0;
  const xrPosition = new Float32Array(3);
  const xrQuaternion = new Float32Array(4);
  const xrForward = new Vector3();
  const xrRotation = new Quaternion();
  const xrModule = xr({
    support: inputs.support,
    views: { vr: ['overShoulder', 'tabletop'], ar: ['tabletop'] },
    content: () => ({ anchor: [0, 0, 0], facing: 0 }),
    numbers: { standBack: 1.4, tabletopScale: 0.08, tableHeight: 0.75 },
    follow: {
      at: () => {
        const a = adapterForXr;
        const hero = heroOf();
        if (a === null || hero === 0 || !a.transforms.has(hero)) return null;
        // The hero's feet, and the way the game's camera (transform slot 0) looks.
        a.transforms.getPosition(hero, xrPosition);
        a.transforms.getQuaternion(0, xrQuaternion);
        xrRotation.set(xrQuaternion[0], xrQuaternion[1], xrQuaternion[2], xrQuaternion[3]);
        xrForward.set(0, 0, -1).applyQuaternion(xrRotation);
        return {
          at: [xrPosition[0], xrPosition[1] - HERO_CENTRE, xrPosition[2]],
          facing: yawOf(xrForward.x, xrForward.z),
        };
      },
      turn: (radians) => {
        inputs.inputModule.service?.look(-radians / LOOK_SENSITIVITY, 0);
      },
    },
    arShow: 'all',
  });
  return {
    // The lights module after the game's own: a table view's scale would brighten every point light.
    modules: [xrModule, xrLights(xrModule)],
    bind(engine, adapter, hero) {
      adapterForXr = adapter;
      heroOf = hero;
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
