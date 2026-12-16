/** Pointer selection, destination markers and direct gamepad movement. */
import {
  actors,
  addMovementInput,
  hitUnderCursor,
  moveState,
  simpleMoveTo,
  stopMove,
  topDownForward,
  type CursorHit,
  type GameContext,
} from 'gameable';
import { distance } from './actors/Dungeon';
import { rig, updateCamera } from './camera';
import { pursuit, run } from './state';

const hit: CursorHit = {
  point: { x: 0, y: 0, z: 0 },
  normal: { x: 0, y: 1, z: 0 },
  entity: 0,
  distance: 0,
};
const goal = { x: 0, y: 0, z: 0 };
const forward = { x: 0, y: 0, z: 0 };
const direction = { x: 0, y: 0, z: 0 };
const hidden = { x: 0, y: -20, z: 0 };
const markerPoint = { x: 0, y: 0.04, z: 0 };
const groundOrder = { acceptanceRadius: 0.15 };
let usingStick = false;
let markerUntil = 0;

export function resetPointer(): void {
  usingStick = false;
  markerUntil = 0;
  goal.x = goal.y = goal.z = 0;
}

export function updateMarker(ctx: GameContext): void {
  if (run.marker && ctx.elapsed > markerUntil) {
    actors.named('destination')!.setPosition(ctx, hidden);
    run.marker = false;
  }
}

function showMarker(ctx: GameContext, x: number, z: number): void {
  markerPoint.x = x;
  markerPoint.z = z;
  actors.named('destination')!.setPosition(ctx, markerPoint);
  run.marker = true;
  markerUntil = ctx.elapsed + 1;
}

function select(ctx: GameContext, entity: number): void {
  const actor = actors.of(entity);
  if (!actor) return;
  if (actor.class.name === 'ClickGuardian' || actor.name === 'chest' || actor.name === 'exit') {
    run.target = actor.entity;
    pursuit.nextOrder = 0;
  } else if (actor.name.startsWith('floor')) {
    const previousTarget = run.target;
    run.target = 0;
    // Avoid restarting a path each frame while the pointer is held still.
    if (
      previousTarget ||
      moveState(ctx.player) !== 'moving' ||
      Math.hypot(hit.point.x - goal.x, hit.point.z - goal.z) > 0.4
    ) {
      goal.x = hit.point.x;
      goal.y = 0;
      goal.z = hit.point.z;
      simpleMoveTo(ctx, ctx.player, goal, groundOrder);
      showMarker(ctx, goal.x, goal.z);
    }
  }
}

export function controls(ctx: GameContext): void {
  const hero = actors.of(ctx.player);
  if (!hero) return;
  let pad = ctx.input.gamepad(0);
  for (let i = 1; !pad && i < 4; i++) pad = ctx.input.gamepad(i);
  updateCamera(ctx, hero.entity, pad?.pressed ?? 0);
  const found = ctx.input.focused && hitUnderCursor(ctx, hit);
  const hovered = found ? actors.of(hit.entity) : null;
  run.hover =
    hovered &&
    (hovered.class.name === 'ClickGuardian' || hovered.name === 'chest' || hovered.name === 'exit')
      ? hovered.entity
      : 0;
  const glow = actors.named('hover')!;
  if (run.hover && hovered) {
    markerPoint.x = hovered.position.x;
    markerPoint.z = hovered.position.z;
    glow.setPosition(ctx, markerPoint);
  } else glow.setPosition(ctx, hidden);
  if (!ctx.started || run.won || run.hp === 0) return;
  const ax = ctx.input.focused && pad ? pad.axes[0] : 0;
  const ay = ctx.input.focused && pad ? pad.axes[1] : 0;
  const magnitude = Math.hypot(ax, ay);
  if (magnitude > 0.15) {
    if (!usingStick) stopMove(ctx, hero.entity);
    run.target = 0;
    topDownForward(rig.state.yaw, forward);
    direction.x = -forward.z * ax + forward.x * -ay;
    direction.z = forward.x * ax + forward.z * -ay;
    addMovementInput(hero.entity, direction, (Math.min(1, magnitude) - 0.15) / (0.85 * magnitude));
    usingStick = true;
  } else if (usingStick) {
    stopMove(ctx, hero.entity);
    usingStick = false;
  }
  // Tap is emitted on release; a touch drag/pinch never issues a movement order.
  if (
    found &&
    !ctx.input.touch.active &&
    (ctx.input.pressed('Tap') || (ctx.input.mouse.buttons & 1) !== 0)
  )
    select(ctx, hit.entity);
  if (pad && ctx.input.focused && pad.pressed & 1) {
    let nearest = 0,
      best = 3;
    const all = actors.all();
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (a.class.name !== 'ClickGuardian' && a.name !== 'chest' && a.name !== 'exit') continue;
      const d = distance(hero, a);
      if (d < best) {
        nearest = a.entity;
        best = d;
      }
    }
    if (nearest) select(ctx, nearest);
  }
}
