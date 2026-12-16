/** Reuse one HUD model and save record; the page persists only after load handshake. */
import { actorWidgets, countItem, getAttribute, type GameContext } from 'gameable';
import { session as s, bag } from './state';
import { captureSave, record } from './save';
const model = {
  zone: 'commons',
  coins: 0,
  role: '',
  outfit: '',
  happiness: 0,
  prompt: '',
  fishing: 'idle',
  bar: 0,
  result: '',
  ended: false,
  near: 1,
  walking: 0,
  saveReady: false,
  save: record,
};
export function publish(ctx: GameContext): void {
  if (!bag()) return;
  s.dirty = false;
  model.zone = s.zone;
  model.coins = countItem(bag(), 'coin');
  model.role = s.role;
  model.outfit = s.outfit;
  model.happiness = s.pet ? getAttribute(s.pet, 'happiness') : 0;
  model.prompt =
    s.zone === 'commons'
      ? 'E: choose job at board'
      : s.zone === 'house'
        ? 'E: change outfit'
        : s.zone === 'shop'
          ? 'E: sell fish · cook at stall'
          : 'E: cast · reel';
  model.fishing = s.fishing;
  model.bar = s.bar;
  model.result = s.result;
  model.ended = s.ended;
  model.saveReady = s.loaded;
  captureSave();
  ctx.ui.set(actorWidgets());
  ctx.hud.set(model);
}
