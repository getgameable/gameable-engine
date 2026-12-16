import {
  actors,
  hitUnderCursor,
  rayToGround,
  screenRay,
  viewport,
  type GameContext,
} from 'gameable';
import { alive, enemies, party, selected, unitCount, units } from './party';
import { project, rig } from './camera';
import { activeSlot, endTurn, toggleTurns } from './turns';
import { goal, order, updatePreview } from './orders';
import { panel } from './hudModel';

const ray = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
const hit = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, entity: 0, distance: 0 };
const screen = { x: 0, y: 0, depth: 0, visible: false };
let lastClick = -100,
  lastUnit = 0,
  padX = 0,
  padY = 0;
let padReady = false;
let dragging = false,
  dragX = 0,
  dragY = 0;

export function initPointer(): void {
  lastClick = -100;
  lastUnit = 0;
  dragging = false;
  padReady = false;
  padX = viewport().width / 2;
  padY = viewport().height / 2;
}

function selectUnit(ctx: GameContext, entity: number, additive: boolean): void {
  if (!alive(entity)) return;
  if (lastUnit === entity && ctx.elapsed - lastClick < 0.3) {
    if (!additive) selected.clear();
    for (let i = 0; i < party.length; i++)
      if (project(party[i], screen) && screen.visible) selected.add(party[i]);
  } else if (additive) selected.add(entity);
  else selected.set(entity);
  lastUnit = entity;
  lastClick = ctx.elapsed;
}
export function controls(ctx: GameContext): void {
  if (!padReady) {
    padX = viewport().width / 2;
    padY = viewport().height / 2;
    padReady = true;
  }
  const input = ctx.input,
    mouse = input.mouse,
    pad = input.gamepad(0);
  if (
    pad &&
    (Math.abs(pad.axes[2] ?? 0) > 0.15 || Math.abs(pad.axes[3] ?? 0) > 0.15 || pad.pressed)
  )
    panel.pad = true;
  if (mouse.dx || mouse.dy || mouse.pressed || input.pressed('Tap')) panel.pad = false;
  if (panel.pad && pad) {
    const v = viewport();
    padX = Math.max(0, Math.min(v.width, padX + (pad.axes[2] ?? 0) * 600 * ctx.dt));
    padY = Math.max(0, Math.min(v.height, padY + (pad.axes[3] ?? 0) * 600 * ctx.dt));
    rig.pan((pad.axes[0] ?? 0) * ctx.dt * 8, -(pad.axes[1] ?? 0) * ctx.dt * 8);
    if (pad.buttons & (1 << 6)) rig.zoom(1 + ctx.dt);
    if (pad.buttons & (1 << 7)) rig.zoom(1 / (1 + ctx.dt));
  }
  panel.cursorX = panel.pad ? padX : mouse.x;
  panel.cursorY = panel.pad ? padY : mouse.y;
  const additive =
    input.isDown('ShiftLeft') || input.isDown('ShiftRight') || !!(pad && pad.buttons & (1 << 4));
  // Physics picking uses the real cursor. Gamepad cursor uses the same SDK screen ray.
  let hovered = 0;
  if (!panel.pad && hitUnderCursor(ctx, hit)) hovered = actors.of(hit.entity)?.entity ?? 0;
  else if (panel.pad) {
    // Screen-space unit hit areas use the same projection as selection and portraits.
    for (let i = 0; i < unitCount; i++)
      if (
        alive(units[i]) &&
        project(units[i], screen) &&
        screen.visible &&
        Math.hypot(screen.x - padX, screen.y - padY) < 22
      ) {
        hovered = units[i];
        break;
      }
  }
  if (party.indexOf(hovered) < 0 && enemies.indexOf(hovered) < 0) hovered = 0;
  const ground = screenRay(ctx, panel.cursorX, panel.cursorY, ray) && rayToGround(ray, 0, goal);
  updatePreview(ctx, ground, hovered);
  for (let i = 0; i < ctx.events.length; i++) {
    const event = ctx.events[i];
    if (event.tag !== 'conversation-event') continue;
    const text = event.val.text;
    if (text.startsWith('portrait:')) {
      const index = Number(text.slice(9));
      if (Number.isInteger(index) && index >= 0 && index < party.length)
        selectUnit(ctx, party[index], additive);
    }
    if (text === 'end-turn' && panel.turnBased && activeSlot() < party.length) endTurn(ctx);
    if (text === 'toggle-turns') {
      toggleTurns(ctx);
    }
  }
  if (input.pressed('Space') || (pad && pad.pressed & (1 << 9)))
    if (panel.turnBased && activeSlot() < party.length) endTurn(ctx);
  if (input.pressed('Escape') || (pad && pad.pressed & (1 << 1))) selected.clear();
  const leftDown = input.mousePressed(1);
  if (leftDown) {
    dragging = true;
    dragX = panel.cursorX;
    dragY = panel.cursorY;
  }
  panel.drag = dragging && Math.hypot(panel.cursorX - dragX, panel.cursorY - dragY) > 8;
  panel.x0 = dragX;
  panel.y0 = dragY;
  panel.x1 = panel.cursorX;
  panel.y1 = panel.cursorY;
  const left = input.mouseReleased(1) || input.pressed('Tap') || !!(pad && pad.pressed & 1);
  const right = input.mousePressed(2) || !!(pad && pad.pressed & (1 << 2));
  if (left && panel.drag)
    selected.box(party, dragX, dragY, panel.cursorX, panel.cursorY, project, additive);
  else if (left || right) {
    if (left && party.indexOf(hovered) >= 0) selectUnit(ctx, hovered, additive);
    else if (enemies.indexOf(hovered) >= 0 && alive(hovered)) order(ctx, hovered);
    else if (ground && !hovered) order(ctx, 0);
  }
  if (left) dragging = false;
}
