import { actors, staminaOf, type GameContext } from 'gameable';
import { survival } from './state';
let lastItems = -1;
const model = {
  text: {
    items: '',
    battery: '',
    prompt: '',
    controls:
      'WASD / left stick / left thumb: move · Mouse / right stick / right thumb: look · Shift / LB / SPRINT: sprint · F / Y / LIGHT: flashlight · E / A / USE: door',
  },
  bars: { stamina: { value: 5, max: 5 }, battery: { value: 100, max: 100 } },
  message: '',
  crosshair: true,
};
/** Persistent flat leaves avoid per-step allocations. */
export function updateHud(ctx: GameContext): void {
  const owner = actors.named('survivor');
  if (!owner) return;
  const s = staminaOf(owner);
  if (lastItems !== survival.items) {
    lastItems = survival.items;
    model.text.items = 'Keys / notes: ' + lastItems + ' / 3';
  }
  model.text.battery = survival.light ? 'Flashlight ON' : 'Flashlight OFF';
  model.text.prompt = !ctx.started
    ? 'Click to explore'
    : s.exhausted
      ? 'Catch your breath; stamina must recover fully'
      : survival.items < 3
        ? 'Find three keys / notes. Sprinting can be heard.'
        : 'Exit unlocked. Open the door and leave.';
  model.bars.stamina.value = s.value;
  model.bars.battery.value = survival.battery;
  model.message = survival.outcome;
  ctx.hud.set(model);
}
