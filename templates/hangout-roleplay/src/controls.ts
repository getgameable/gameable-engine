/**
 * What the page does with a tap (hangout): a tap or a click on the floor is
 * `goto:<x>,<z>` for the game, which walks the visitor there.
 *
 * Everything else a finger does is the engine's own: the input module makes
 * the first finger the pointer (a drag orbits or looks, as a mouse drag does),
 * two fingers the wheel (zoom), and the left thumb a stick that the game reads
 * with `input.axis2('A', 'D', 'S', 'W')`. A tap and a click are the same
 * gesture, `Tap`, so this one file serves a mouse and a thumb alike.
 */
import type { EngineModule } from 'gameable/core';
import type { InputService } from 'gameable/input';
import type { Camera } from 'three/webgpu';
import type { Stage } from './stage';

/** What a tap needs once the engine is up. */
export interface TapTargets {
  input: InputService | null;
  stage: () => Stage | null;
  camera: Camera;
  goto: (x: number, z: number) => void;
}

/** The page's tap module and the hook that gives it its targets. */
export interface TapControls {
  /** Register with the engine; it reads the step's edges the way the game does. */
  module: EngineModule;
  /** Once the engine is up: where to pick and what to say. */
  bind(targets: TapTargets): void;
}

/**
 * The page's tap module: a fixed-step hook, because the step's edges are
 * cleared by the end of the frame, before a frame listener could read them.
 *
 * @param canvas The stage's canvas, for the tap's place on it.
 * @param walk Whether taps mean anything (hangout).
 * @returns The module and its `bind`.
 */
export function tapControls(canvas: HTMLCanvasElement, walk: boolean): TapControls {
  let targets: TapTargets | null = null;
  return {
    module: {
      id: 'visit-taps',
      order: -50,
      init() {
        return undefined;
      },
      fixedUpdate() {
        const service = targets?.input ?? null;
        if (!walk || targets === null || service === null) return;
        if (!service.actions.pressed('tap')) return;
        const { tapX, tapY } = service.state.touch;
        const rect = canvas.getBoundingClientRect();
        const hit = targets
          .stage()
          ?.pick(
            ((tapX - rect.left) / rect.width) * 2 - 1,
            -((tapY - rect.top) / rect.height) * 2 + 1,
            targets.camera,
          );
        if (hit) targets.goto(hit.x, hit.z);
      },
      dispose() {
        targets = null;
      },
    },
    bind(next) {
      targets = next;
    },
  };
}
