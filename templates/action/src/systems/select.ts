/**
 * The selector: the heroes in a row, every one on screen at full size, each on its
 * turntable (the core's curve: slow while facing you, fast round the back), the own idle
 * and the life on (the core's defaults: nothing to do here), one in focus at the body
 * framing the page computed from that hero's own measures (`frame:` lines). Left and
 * right (keys, the thumb stick, a drag, or the page's arrows) move the focus; a tap, a
 * click or Enter chooses.
 *
 * The camera is set from here with `camera.set`: the framing's eye and target are in the
 * hero's own frame (its feet at the origin, its front toward +Z), so they are added to
 * where the hero stands.
 */
import { actors, camera, destroyActor, input, physics, setYaw, type GameContext } from 'gameable';

import { state, type Frame } from '../state';
import { startPlay } from './hero';

/** The core's turntable curve (`TURN_CURVE` in `gameable/host/characters`), degrees a second. */
const TURN = { frontDeg: 38, backDeg: 200, lingerDeg: 20, fullByDeg: 150 };
const DEG = Math.PI / 180;
/** How long the camera takes to glide from one hero to the next. */
const GLIDE_SECONDS = 0.55;
/** A drag this far (a share of the screen) across the stage moves the focus. */
const DRAG_SHARE = 0.18;

const eye = { x: 0, y: 1.6, z: 3 };
const target = { x: 0, y: 1, z: 0 };
/** `camera.set` takes a rotation; `camera.lookAt` then replaces it. */
const rot = { x: 0, y: 0, z: 0, w: 1 };
let dragged = 0;
let dragEnd = 0;
let dragging = false;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** The core's curve: the turn's speed at this angle off the camera. */
export function turnSpeedDeg(offDeg: number): number {
  const off = Math.abs(((((offDeg + 180) % 360) + 360) % 360) - 180);
  return (
    TURN.frontDeg + (TURN.backDeg - TURN.frontDeg) * smoothstep(TURN.lingerDeg, TURN.fullByDeg, off)
  );
}

/** The default framing until the page sends the hero's own. */
const FALLBACK: Frame = { eye: [0, 1.5, 3.8], target: [0, 0.95, 0], fov: 37.85 };

export function resetSelect(): void {
  dragged = 0;
  dragEnd = 0;
  dragging = false;
}

/** Where hero `i` stands in the row: centred, `spacing` apart, facing +Z (the camera's side). */
export function heroSpot(_ctx: GameContext, i: number): { x: number; z: number } {
  const selector = actors.named('selector');
  const spacing = selector && 'spacing' in selector.props ? Number(selector.props.spacing) : 1.25;
  return {
    x: (selector?.position.x ?? 0) + (i - (state.heroCount - 1) / 2) * spacing,
    z: selector?.position.z ?? 0,
  };
}

/** Move the selector's focus by `by` heroes. */
export function moveFocus(by: number): void {
  if (state.phase !== 'select' || state.heroCount === 0 || by === 0) return;
  const next = Math.max(0, Math.min(state.heroCount - 1, state.focus + by));
  if (next === state.focus) return;
  state.focusFrom = state.focus;
  state.focus = next;
  state.focusBlend = 0;
}

/** Choose the hero in focus, once it has drawn: the others go, play begins. */
export function chooseHero(ctx: GameContext): void {
  if (state.phase !== 'select' || state.heroCount === 0) return;
  if (state.drawn[state.focus] === 0) return;
  const hero = state.heroes[state.focus] ?? 0;
  if (hero === 0) return;
  for (let i = 0; i < state.heroCount; i += 1) {
    const other = state.heroes[i] ?? 0;
    if (i !== state.focus && other !== 0) {
      const actor = actors.of(other);
      if (actor) destroyActor(ctx, actor);
      state.heroes[i] = 0;
    }
  }
  state.hero = hero;
  state.heroIndex = state.focus;
  startPlay(ctx);
}

export function selectSystem(ctx: GameContext): void {
  if (state.phase !== 'select' || state.heroCount === 0) return;

  // The turntables: every hero turns by the curve; the one in focus is read by its angle to the camera.
  for (let i = 0; i < state.heroCount; i += 1) {
    const e = state.heroes[i] ?? 0;
    if (e === 0) continue;
    const off = ((state.turn[i] ?? 0) / DEG) % 360;
    state.turn[i] = ((state.turn[i] ?? 0) + turnSpeedDeg(off) * DEG * ctx.dt) % (Math.PI * 2);
    setYaw(e, state.turn[i] ?? 0);
    // The walker holds its spot; nothing moves it in the selector.
    physics.moveCharacter(e, 0, 0, 0);
  }

  // Focus: keys, the thumb stick's flick, a drag across the stage, a tap or Enter to choose.
  if (input.pressed('ArrowLeft') || input.pressed('KeyA')) moveFocus(-1);
  if (input.pressed('ArrowRight') || input.pressed('KeyD')) moveFocus(1);
  const stick = input.touch.stick('left');
  if (stick.x < -0.6 && !dragging) {
    moveFocus(-1);
    dragging = true;
  } else if (stick.x > 0.6 && !dragging) {
    moveFocus(1);
    dragging = true;
  } else if (Math.abs(stick.x) < 0.2 && dragging && !input.isDown('Drag')) dragging = false;
  // A drag across the stage: one swipe, one hero, judged by where the finger landed and where
  // it lifted (a swipe to the left brings the next hero, as the row would slide).
  if (input.pressed('Drag')) dragged = input.mouse.x;
  if (input.isDown('Drag')) dragEnd = input.mouse.x;
  if (input.released('Drag')) {
    // The pointer is gone once the finger lifts: the last place it was seen is the swipe's end.
    const travel = dragEnd - dragged;
    const step = DRAG_SHARE * 900;
    if (travel > step) moveFocus(-1);
    else if (travel < -step) moveFocus(1);
  }
  // A tap and a mouse click are both the gesture 'Tap' (a finger landing is not a click).
  if (ctx.started) {
    chooseHero(ctx);
    if (state.phase !== 'select') return;
  }

  // The camera: the body framing of the hero in focus, gliding from the one before.
  state.focusBlend = Math.min(1, state.focusBlend + ctx.dt / GLIDE_SECONDS);
  const k = smoothstep(0, 1, state.focusBlend);
  const a = state.frames[state.focusFrom] ?? FALLBACK;
  const b = state.frames[state.focus] ?? FALLBACK;
  const sa = heroSpot(ctx, state.focusFrom);
  const sb = heroSpot(ctx, state.focus);
  eye.x = (sa.x + a.eye[0]) * (1 - k) + (sb.x + b.eye[0]) * k;
  eye.y = a.eye[1] * (1 - k) + b.eye[1] * k;
  eye.z = (sa.z + a.eye[2]) * (1 - k) + (sb.z + b.eye[2]) * k;
  target.x = (sa.x + a.target[0]) * (1 - k) + (sb.x + b.target[0]) * k;
  target.y = a.target[1] * (1 - k) + b.target[1] * k;
  target.z = (sa.z + a.target[2]) * (1 - k) + (sb.z + b.target[2]) * k;
  camera.set(eye, rot, a.fov * (1 - k) + b.fov * k);
  camera.lookAt(target);
}
