import {
  Transform,
  orderMove,
  previewPath,
  simpleMoveTo,
  worldToScreen,
  type GameContext,
} from 'gameable';
import { alive, party, rules, selected, targets, units } from './party';
import { allowed } from './turns';
import { panel } from './hudModel';

const path = new Float32Array(768);
const preview = {
  count: 0,
  length: 0,
  reachable: false,
  endX: 0,
  endZ: 0,
  budgetX: 0,
  budgetZ: 0,
  withinBudget: false,
};
const options = { budget: Infinity };
const from = { x: 0, y: 0, z: 0 };
export const goal = { x: 0, y: 0, z: 0 };
export function move(ctx: GameContext, i: number): void {
  const entity = units[i];
  from.x = Transform.x[entity];
  from.y = 0;
  from.z = Transform.z[entity];
  options.budget = panel.turnBased ? panel.movement : Infinity;
  previewPath(ctx, from, goal, path, preview, options);
  if (!preview.reachable || (panel.turnBased && panel.movement <= 0.05)) return;
  const gx = goal.x,
    gz = goal.z;
  if (panel.turnBased && !preview.withinBudget) {
    goal.x = preview.budgetX;
    goal.z = preview.budgetZ;
  }
  simpleMoveTo(ctx, entity, goal);
  goal.x = gx;
  goal.z = gz;
}
export function order(ctx: GameContext, enemy: number): void {
  if (!selected.entities.length) return;
  if (!panel.turnBased && !enemy) {
    orderMove(ctx, selected.entities, goal, rules);
    for (let i = 0; i < party.length; i++) if (selected.has(units[i])) targets[i] = 0;
    return;
  }
  for (let i = 0; i < party.length; i++) {
    if (!alive(units[i]) || !selected.has(units[i]) || !allowed(i)) continue;
    if (enemy && panel.turnBased && !panel.action) continue;
    targets[i] = enemy;
    if (enemy) {
      goal.x = Transform.x[enemy];
      goal.y = 0;
      goal.z = Transform.z[enemy];
    }
    move(ctx, i);
  }
}
export function updatePreview(ctx: GameContext, ground: boolean, hovered: number): void {
  panel.destination.visible = panel.budget.visible = false;
  panel.pathCount = 0;
  if (ground && selected.entities.length && !hovered) {
    const entity = panel.turnBased ? panel.active : selected.entities[0];
    if (alive(entity) && (!panel.turnBased || selected.has(entity))) {
      from.x = Transform.x[entity];
      from.y = 0;
      from.z = Transform.z[entity];
      options.budget = panel.turnBased ? panel.movement : Infinity;
      previewPath(ctx, from, goal, path, preview, options);
      if (preview.reachable) {
        panel.pathCount = preview.count;
        for (let i = 0; i < preview.count; i++) {
          from.x = path[i * 3];
          from.y = path[i * 3 + 1] + 0.08;
          from.z = path[i * 3 + 2];
          worldToScreen(ctx, from, panel.path[i]);
        }
        from.x = preview.endX;
        from.y = 0.08;
        from.z = preview.endZ;
        worldToScreen(ctx, from, panel.destination);
        from.x = preview.budgetX;
        from.z = preview.budgetZ;
        worldToScreen(ctx, from, panel.budget);
      }
    }
  }
}
