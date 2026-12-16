import { actors, type GameContext } from 'gameable';
import cast from './cast.json';
import { boost, cars, charge, drivers, held, race, run, wrongWay } from './state';

export const model = {
  kart: {
    title: 'Mint Circuit',
    boxes: [true, true, true, true],
    phase: 'waiting',
    countdown: 3,
    seconds: 0,
    position: 1,
    lap: 1,
    laps: 3,
    item: '',
    charge: 0,
    boost: 0,
    wrongWay: false,
    rows: cast.drivers.map((driver, i) => ({
      racer: i + 1,
      entity: 0,
      driver: 0,
      name: driver.name,
      place: i + 1,
      lap: 0,
      finish: 0,
    })),
  },
};
const boxNames = ['box2', 'box6', 'box10', 'box14'];
export type KartHud = typeof model.kart;

export function publishHud(ctx: GameContext): void {
  const hud = model.kart,
    player = race.progress(1);
  hud.phase = run.phase;
  hud.countdown = Math.ceil(run.countdown);
  hud.seconds = Math.floor(run.seconds * 10) / 10;
  hud.position = player?.place ?? 1;
  hud.lap = Math.min(3, (player?.completedLaps ?? 0) + 1);
  hud.item = held[0];
  hud.charge = charge[0];
  hud.boost = boost[0];
  hud.wrongWay = wrongWay[0] !== 0;
  for (let i = 0; i < hud.rows.length; i++) {
    const row = hud.rows[i],
      progress = race.progress(i + 1);
    row.entity = cars[i].entity;
    row.driver = drivers[i];
    row.place = progress?.place ?? i + 1;
    row.lap = progress?.completedLaps ?? 0;
    row.finish = progress?.finishPlace ?? 0;
  }
  for (let i = 0; i < boxNames.length; i++) {
    const box = actors.named(boxNames[i]);
    hud.boxes[i] = (box?.state.pickup as { cooldown: number } | undefined)?.cooldown === 0;
  }
  // One publisher owns this page's model; circuit authority remains in race.
  ctx.hud.set(model);
}
