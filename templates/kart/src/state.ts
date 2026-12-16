import { createCircuitRace, type ActorHandle } from 'gameable';
import { gateNames, rules } from './content';

export const race = createCircuitRace({
  id: 'mint',
  laps: rules.laps,
  maxRacers: 6,
  gates: gateNames,
  racerRadius: 2,
});
export const cars: ActorHandle[] = [];
export const brains: ActorHandle[] = [];
export const drivers = new Uint32Array(6);
export const charge = new Float32Array(6);
export const boost = new Float32Array(6);
export const wrongWay = new Uint8Array(6);
export const gateSeen = new Int16Array(6);
export const stalled = new Float32Array(6);
export const itemClock = new Float32Array(6);
export const held = ['', '', '', '', '', ''];
export const startAt = new Float64Array(6);
export const run = {
  phase: 'waiting',
  seconds: 0,
  countdown: 3,
  wasThrottle: false,
};

export function resetLanes(): void {
  charge.fill(0);
  boost.fill(0);
  wrongWay.fill(0);
  itemClock.fill(0);
  gateSeen.fill(-1);
  stalled.fill(0);
  startAt.fill(-1);
  held.fill('');
  run.seconds = 0;
  run.wasThrottle = false;
}
