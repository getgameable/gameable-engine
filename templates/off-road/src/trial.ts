import { createCircuitRace, vehicleStateOf, type ActorHandle, type GameContext } from 'gameable';
import settings from '../settings.json';
import rules from '../trial.json';

/** Ordered gates and built-in vehicle recovery. @example trial.progress(1); */
export const trial = createCircuitRace({
  id: 'off-road',
  laps: 1,
  maxRacers: 1,
  racerRadius: 2.2,
  gates: ['start', 'hill', 'ridge', 'ditch'],
});
let car: ActorHandle;
let phase: 'ready' | 'countdown' | 'driving' | 'finished' | 'timeout' = 'ready';
let countdownAt = 0;
let startedAt = 0;
let best = 0;
const racer = { racer: 1, seat: 0, entity: 0 };
// Reused HUD model; circuit publication is intentionally replaced by this solo HUD.
const model = {
  text: {
    title: 'Off-road time trial',
    status: 'Press Play',
    'km/h': 0,
    Gate: 1,
    'Total gates': 4,
    'Time (s)': 0,
    'Best (s; 0 = none)': 0,
    Countdown: 0,
    controls: settings.ui.hint.text,
  },
  offroad: { phase: 'ready', speed: 0, gate: 1, total: 4, time: 0, best: 0, countdown: 0 },
};

/** Reset session state on guest initialization. @example initTrial(ctx, car); */
export function initTrial(ctx: GameContext, pawn: ActorHandle): void {
  car = pawn;
  phase = 'ready';
  best = 0;
  countdownAt = startedAt = 0;
  model.offroad.time = 0;
  trial.reset();
  trial.init(ctx);
  racer.entity = car.entity;
  trial.register(ctx, racer);
}

/** Run the solo countdown, clock and recovery controls. @example stepTrial(ctx); */
export function stepTrial(ctx: GameContext): void {
  const reset = ctx.input.action('reset').pressed;
  if (phase === 'ready' && ctx.started) {
    phase = 'countdown';
    countdownAt = ctx.elapsed;
  }
  if ((phase === 'finished' || phase === 'timeout') && reset) {
    // A retry is a structural race transition, just like registration in init.
    trial.reset();
    trial.register(ctx, racer);
    trial.respawn(ctx, 1);
    phase = 'countdown';
    countdownAt = ctx.elapsed;
    model.offroad.time = 0;
  }
  if (phase === 'countdown' && ctx.elapsed >= countdownAt + rules.countdownSeconds) {
    phase = 'driving';
    startedAt = countdownAt + rules.countdownSeconds;
    car.state.frozen = false;
    trial.markTeleported(1);
  }
  if (phase === 'driving') {
    if (reset || car.position.y < -8) trial.respawn(ctx, 1);
    trial.system(ctx);
    const progress = trial.progress(1)!;
    model.offroad.time = Math.max(0, ctx.elapsed - startedAt);
    const finishedInTime =
      progress.finishPlace && progress.finishedAt! - startedAt <= rules.limitSeconds;
    if (finishedInTime) {
      model.offroad.time = Math.max(0, progress.finishedAt! - startedAt);
      if (!best || model.offroad.time < best) best = model.offroad.time;
      phase = 'finished';
    } else if (model.offroad.time >= rules.limitSeconds) {
      model.offroad.time = rules.limitSeconds;
      phase = 'timeout';
    }
    car.state.frozen = phase !== 'driving';
  }
  const progress = trial.progress(1)!;
  const hud = model.offroad;
  hud.phase = phase;
  hud.speed = Math.abs(vehicleStateOf(car)?.speed ?? 0) * 3.6;
  hud.gate = progress.finishPlace || progress.nextGate === 0 ? 4 : progress.nextGate;
  hud.best = best;
  hud.countdown =
    phase === 'countdown'
      ? Math.ceil(Math.max(0, countdownAt + rules.countdownSeconds - ctx.elapsed))
      : 0;
  model.text.status = phase;
  model.text['km/h'] = Math.round(hud.speed);
  model.text.Gate = hud.gate;
  model.text['Time (s)'] = Math.round(hud.time * 100) / 100;
  model.text['Best (s; 0 = none)'] = Math.round(best * 100) / 100;
  model.text.Countdown = hud.countdown;
  ctx.hud.set(model);
}
