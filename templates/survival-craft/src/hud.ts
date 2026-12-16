import { countItem, getAttribute, type GameContext } from 'gameable';
import { itemIds, recipeIds } from './content';
import { affordable } from './crafting';
import { camp } from './state';
import { buildSave } from './persistence';
const rows: Record<string, string> = {};
const model = {
  text: rows,
  bars: {
    health: { value: 100, max: 100 },
    hunger: { value: 100, max: 100 },
    warmth: { value: 100, max: 100 },
  },
  crosshair: false,
  message: '',
  save: '',
};
let lastSecond = -1,
  lastRevision = -1,
  lastPhase = '',
  lastDown = false,
  lastWon = false;
export function publishHud(ctx: GameContext, target: number): void {
  const c = camp(),
    second = Math.floor(ctx.elapsed);
  if (
    second === lastSecond &&
    c.state.revision === lastRevision &&
    c.state.phase === lastPhase &&
    c.state.downed === lastDown &&
    c.state.won === lastWon
  )
    return;
  lastSecond = second;
  lastRevision = Number(c.state.revision);
  lastPhase = String(c.state.phase);
  lastDown = Boolean(c.state.downed);
  lastWon = Boolean(c.state.won);
  rows.phase = `${lastPhase} · night ${String(c.state.night)}/${target}`;
  rows.prompt = 'E gather nearby · F fuel · Q eat · C place fire · B place wall';
  rows.fuel = `Fire: ${Math.ceil(Number(c.state.fuel))}s`;
  rows.notice = String(c.state.notice);
  for (let i = 0; i < itemIds.length; i++) rows[itemIds[i]] = String(countItem(c, itemIds[i]));
  for (let i = 0; i < recipeIds.length; i++)
    rows[String(i + 1)] =
      `${recipeIds[i]} · ${affordable(recipeIds[i]) ? 'materials ready' : 'need materials'}${recipeIds[i] === 'meal' ? ' · lit fire station' : ''}`;
  model.bars.health.value = getAttribute(c, 'health');
  model.bars.hunger.value = getAttribute(c, 'hunger');
  model.bars.warmth.value = getAttribute(c, 'warmth');
  model.message = c.state.won
    ? 'The clearing holds. R: new run'
    : c.state.downed
      ? 'Resting until morning'
      : '';
  const saved = buildSave(ctx);
  model.save = saved ? JSON.stringify(saved) : '';
  // HUD transport needs new nested identities only when the displayed values change.
  ctx.hud.set(model);
}

export function resetHud(): void {
  lastSecond = -1;
  lastRevision = -1;
  lastPhase = '';
  lastDown = false;
  lastWon = false;
}
