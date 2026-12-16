import { Health, Transform, worldToScreen, type GameContext } from 'gameable';
import cast from './cast.json';
import { alive, party, selected, unitCount, units } from './party';
import settings from '../settings.json';

export const panel = {
  started: false,
  phase: 'ready',
  turnBased: false,
  active: 0,
  movement: 6,
  action: true,
  drag: false,
  x0: 0,
  y0: 0,
  x1: 0,
  y1: 0,
  cursorX: 0,
  cursorY: 0,
  pad: false,
  pathCount: 0,
  path: Array.from({ length: 256 }, () => ({ x: 0, y: 0, depth: 0, visible: false })),
  destination: { x: 0, y: 0, depth: 0, visible: false },
  budget: { x: 0, y: 0, depth: 0, visible: false },
  units: Array.from({ length: 7 }, () => ({
    entity: 0,
    name: '',
    hp: 100,
    selected: false,
    enemy: false,
    x: 0,
    y: 0,
    depth: 0,
    visible: false,
  })),
};
const hud = { text: panel };
export type StrategyHud = typeof hud;
const point = { x: 0, y: 0, z: 0 };

export function initHud(): void {
  for (let i = 0; i < panel.units.length; i++) {
    const row = panel.units[i];
    row.hp = 0;
    row.visible = false;
    row.entity = 0;
    if (i < unitCount) {
      row.entity = units[i];
      row.name = i < party.length ? cast.heroes[i].name : 'Sentinel';
      row.enemy = i >= party.length;
    }
  }
  panel.pathCount = 0;
  panel.drag = false;
  panel.destination.visible = false;
  panel.budget.visible = false;
  panel.turnBased = settings.turnBased;
  panel.phase = 'ready';
  panel.started = false;
  panel.pad = false;
}

export function updateHud(ctx: GameContext): void {
  for (let i = 0; i < unitCount; i++) {
    const row = panel.units[i],
      e = units[i];
    row.hp = Math.max(0, Health.current[e]);
    row.selected = selected.has(e);
    point.x = Transform.x[e];
    point.y = 0.08;
    point.z = Transform.z[e];
    if (alive(e)) worldToScreen(ctx, point, row);
    else row.visible = false;
  }
  ctx.hud.set(hud);
}
