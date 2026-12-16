import type { GameContext } from 'gameable';
import { padNames, product, productIds, settings, upgradePrice } from './content';
import { coins, incomePerSecond, pad, padState, state } from './economy';

import { buildSave } from './gameSave';

const promptKeys = ['pad0Prompt', 'pad1Prompt', 'pad2Prompt', 'pad3Prompt'];
const collectorKeys = ['pad0Collector', 'pad1Collector', 'pad2Collector', 'pad3Collector'];
const guardKeys = ['pad0Guard', 'pad1Guard', 'pad2Guard', 'pad3Guard'];
const storeKeys = ['pad0Store', 'pad1Store', 'pad2Store', 'pad3Store'];
const prompts: Record<string, string[]> = {};
const labels: Record<string, string[]> = {};
for (const id of productIds) {
  prompts[id] = [`E: buy ${id} (${product(id).price})`];
  labels[id] = [`${id} · empty · buy ${product(id).price}`];
  for (let level = 1; level <= product(id).maxLevel; level++) {
    const price = upgradePrice(id, level);
    prompts[id].push(level < product(id).maxLevel ? `E: upgrade (${price})` : 'Maximum level');
    labels[id].push(
      `${id} · level ${level} · U upgrade ${price} · C collector ${settings.collectorPrice} · G guard ${settings.guardPrice}`,
    );
  }
}
const model: Record<string, unknown> = {
  coins: 0,
  income: 0,
  rebirths: 0,
  away: 0,
  stolen: 0,
  rebirth: false,
  pad0: '',
  pad1: '',
  pad2: '',
  pad3: '',
  pad0Store: 0,
  pad1Store: 0,
  pad2Store: 0,
  pad3Store: 0,
  crosshair: false,
};
for (let i = 0; i < padNames.length; i++) {
  model[promptKeys[i]] = '';
  model[collectorKeys[i]] = false;
  model[guardKeys[i]] = false;
}
export function resetHud(): void {
  model.coins = -1;
}
/** A flat preallocated model: strings are authored once, counters remain numbers. */
export function updateHud(ctx: GameContext): void {
  model.coins = coins();
  model.income = incomePerSecond();
  model.rebirths = state().rebirths;
  model.away = state().away;
  model.stolen = state().stolen;
  model.rebirth = coins() >= settings.rebirthTarget;
  for (let i = 0; i < padNames.length; i++) {
    const s = padState(i);
    const p = pad(i);
    const id = s.id || String(p.props.product);
    p.props.prompt = s.store >= 1 ? 'E: collect output' : prompts[id][s.level];
    model[padNames[i]] = labels[id][s.level];
    model[storeKeys[i]] = s.store;
    model[promptKeys[i]] = p.props.prompt;
    model[collectorKeys[i]] = s.collector;
    model[guardKeys[i]] = s.guard;
  }
  model.save = buildSave();
  ctx.hud.set(model);
}
