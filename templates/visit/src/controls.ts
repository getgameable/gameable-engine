/**
 * What the page does with a tap (hangout): a tap or a click on the floor is
 * `goto:<x>,<z>` for the game, which walks the visitor there.
 *
 * And with a move of the view (chat, show): a right-button drag, or two fingers
 * dragged together, is `pan:<x>,<y>` for the game, the drag as shares of the
 * canvas's height, which carries the aim with the picture as the studio's
 * stage does (`src/camera.ts` panMove). Two fingers also pinch (the engine
 * turns that into the wheel); the game skips its turn on a step it is moving.
 *
 * Everything else a finger does is the engine's own: the input module makes
 * the first finger the pointer (a drag orbits or looks, as a mouse drag does),
 * two fingers the wheel (zoom), and the left thumb a stick that the game reads
 * with `input.axis2('A', 'D', 'S', 'W')`. A tap and a click are the same
 * gesture, `Tap`, so this one file serves a mouse and a thumb alike.
 */
import type { EngineModule } from 'gameable/core';
import { MouseButtons, type InputService } from 'gameable/input';
import type { Camera } from 'three/webgpu';
import type { Stage } from './stage';

/** What a tap needs once the engine is up. */
export interface TapTargets {
  input: InputService | null;
  stage: () => Stage | null;
  camera: Camera;
  goto: (x: number, z: number) => void;
  /** A move of the view, shares of the canvas's height (right and down positive). */
  pan: (sx: number, sy: number) => void;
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
  /** Two fingers' centre on the last step, while two are down. */
  let two: { x: number; y: number } | null = null;
  return {
    module: {
      id: 'visit-taps',
      order: -50,
      init() {
        return undefined;
      },
      fixedUpdate() {
        const service = targets?.input ?? null;
        if (targets === null || service === null) return;
        const move = panOf(service, two, Math.max(1, canvas.getBoundingClientRect().height));
        two = move.two;
        if (move.sx !== 0 || move.sy !== 0) targets.pan(move.sx, move.sy);
        if (!walk) return;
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
        two = null;
      },
    },
    bind(next) {
      targets = next;
    },
  };
}

/**
 * This step's move of the view: two fingers dragged together (their centre's travel), else a right-button drag; as
 * shares of the canvas's height. Pure, for the test.
 *
 * @param service The input service, for its mouse and touch state.
 * @param two The two fingers' centre on the last step, or null.
 * @param height The canvas's height, CSS pixels.
 * @returns The move, and the centre to keep for the next step.
 */
export function panOf(
  service: Pick<InputService, 'state'>,
  two: { x: number; y: number } | null,
  height: number,
): { sx: number; sy: number; two: { x: number; y: number } | null } {
  const { touch, mouse } = service.state;
  if (touch.fingers === 2) {
    const centre = { x: touch.centreX, y: touch.centreY };
    return two
      ? { sx: (centre.x - two.x) / height, sy: (centre.y - two.y) / height, two: centre }
      : { sx: 0, sy: 0, two: centre };
  }
  if ((mouse.buttons & MouseButtons.Right) !== 0)
    return { sx: mouse.dx / height, sy: mouse.dy / height, two: null };
  return { sx: 0, sy: 0, two: null };
}
