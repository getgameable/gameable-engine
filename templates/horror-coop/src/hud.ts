/** Two reusable HUD buffers: nested text references change without allocating frame objects. */
import { actors, gameState, getAttribute, staminaOf, type GameContext } from 'gameable';
import { run } from './state';
const buffers = [makeModel(), makeModel()];
function makeModel() {
  return {
    text: { quota: '', timer: '', cargo: '', battery: '', stamina: '', prompt: '' },
    message: '',
    crosshair: true,
    battery: 100,
    light: true,
    fear: 0,
  };
}
let next = 0;
let at = -1;
export function resetHud(): void {
  at = -1;
  next = 0;
}
export function publishHud(ctx: GameContext): void {
  if (ctx.elapsed < at) {
    // Interactable publishes its own model earlier in the step; preserve the full page bridge.
    ctx.hud.set(buffers[1 - next]);
    return;
  }
  at = ctx.elapsed + 0.15;
  const bag = actors.named('cargo');
  const model = buffers[next];
  next = 1 - next;
  const state = gameState();
  model.battery = bag ? getAttribute(bag, 'battery') : 100;
  model.light = run.light;
  model.fear = bag ? getAttribute(bag, 'fear') : 0;
  model.text.quota = `Day ${run.day}/3 · ${run.sold}/${run.quota} quota`;
  model.text.timer = `${Math.ceil(Number(state?.props.phaseTimeRemaining ?? 0))}s`;
  model.text.cargo = `${run.value} value · ${run.weight}/10 weight`;
  const energy = bag ? staminaOf(bag) : null;
  model.text.stamina = `${Math.ceil(energy ? (energy.value / energy.maximum) * 100 : 100)}% stamina`;
  model.text.battery = `${Math.ceil(model.battery)}% light`;
  model.text.prompt = run.result
    ? 'R: new contract'
    : run.phase === 'briefing'
      ? 'Enter: begin · WASD walk · Shift sprint (noise) · F light · E use · G drop'
      : run.phase === 'extraction'
        ? 'Cargo sold. Enter: next day'
        : run.hidden
          ? 'Hold your breath. E: leave locker'
          : 'Find the breaker. Return to the entry bay. X: extract';
  model.message = run.result;
  model.crosshair = !run.result;
  ctx.hud.set(model);
}
