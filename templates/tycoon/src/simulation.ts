import { actors, moveTo, stopMovement, Transform, type GameContext } from 'gameable';
import { cycle, output, padNames, product, rivalSchedule, settings } from './content';
import {
  buy,
  collect,
  equipment,
  offline,
  pad,
  padState,
  rebirth,
  state,
  upgrade,
  multiplier,
} from './economy';

import { applySave, closeSaveLoading } from './gameSave';

function nearby(ctx: GameContext, index: number): boolean {
  const p = pad(index).position;
  const dx = Transform.x[ctx.player] - p.x;
  const dz = Transform.z[ctx.player] - p.z;
  return dx * dx + dz * dz <= settings.defendRange * settings.defendRange;
}
/** The rival chooses a store on its schedule; AIController owns every walking step. */
function rival(ctx: GameContext): void {
  const s = state();
  const ai = actors.named('rivalController')!;
  const pawn = actors.named('rival')!;
  s.rivalClock += ctx.dt;
  if (s.target < 0 && s.rivalClock >= rivalSchedule.interval) {
    s.rivalClock = 0;
    for (let i = 0; i < padNames.length; i++) {
      if (padState(i).store < 1 || padState(i).guard || nearby(ctx, i)) continue;
      s.target = i;
      moveTo(ctx, ai, pad(i));
      break;
    }
  }
  if (s.target < 0) return;
  const store = padState(s.target);
  if (store.guard || nearby(ctx, s.target) || store.store < 1) {
    s.target = -1;
    stopMovement(ctx, ai);
    return;
  }
  const p = pad(s.target).position;
  const dx = pawn.position.x - p.x;
  const dz = pawn.position.z - p.z;
  if (dx * dx + dz * dz > rivalSchedule.reach * rivalSchedule.reach) return;
  const stolen = Math.ceil(store.store * rivalSchedule.fraction);
  store.store -= stolen;
  s.stolen += stolen;
  s.target = -1;
  stopMovement(ctx, ai);
}
/** UI and keyboard use the same transactions; UI is range-checked at the guest. */
export function workshopSystem(ctx: GameContext): void {
  for (let e = 0; e < ctx.events.length; e++) {
    const event = ctx.events[e];
    if (event.tag !== 'ui') continue;
    if (event.val.id === 'load-save') applySave(event.val.value);
    if (event.val.id === 'offline' && Number.isFinite(Number(event.val.value)))
      offline(Number(event.val.value));
    if (event.val.id === 'save-time' && Number.isFinite(Number(event.val.value)))
      state().lastSave = Number(event.val.value);
  }
  if (!ctx.started) return;
  closeSaveLoading();
  for (let i = 0; i < padNames.length; i++) {
    const s = padState(i);
    if (!s.id) continue;
    s.clock += ctx.dt;
    const seconds = cycle(s.id, s.level);
    if (s.clock + 1e-6 >= seconds) {
      const cycles = Math.floor((s.clock + 1e-6) / seconds);
      s.clock = Math.max(0, s.clock - cycles * seconds);
      s.store = Math.min(
        settings.capacity,
        s.store + cycles * output(s.id, s.level) * multiplier(),
      );
      if (s.collector) collect(i);
    }
  }
  for (let e = 0; e < ctx.events.length; e++) {
    const event = ctx.events[e];
    if (event.tag !== 'ui') continue;
    if (event.val.id === 'rebirth') rebirth();
    for (let i = 0; i < padNames.length; i++) {
      if (event.val.id !== padNames[i] || !nearby(ctx, i)) continue;
      const action = event.val.value;
      if (action === 'collect') collect(i);
      else if (action === 'upgrade') upgrade(i);
      else if (action === 'collector' || action === 'guard') equipment(i, action);
      else if (product(action)) buy(i, action);
    }
  }
  for (let i = 0; i < padNames.length; i++) {
    if (!nearby(ctx, i)) continue;
    if (ctx.input.pressed('U')) upgrade(i);
    if (ctx.input.pressed('C')) equipment(i, 'collector');
    if (ctx.input.pressed('G')) equipment(i, 'guard');
  }
  if (ctx.input.pressed('B')) rebirth();
  rival(ctx);
}
