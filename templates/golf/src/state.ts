import type { ActorHandle } from 'gameable';
import document from './course.json';

export const holes = document.holes;
export const roster = Array.from({ length: 4 }, (_, seat) => ({
  seat,
  name: ['You', 'Fern', 'Pebble', 'Reed'][seat],
  ball: null as ActorHandle | null,
  golfer: 0,
  controller: null as ActorHandle | null,
  stats: null as ActorHandle<{ score: number }> | null,
  strokes: 0,
  total: 0,
  relative: 0,
  done: false,
  played: false,
  restX: 0,
  restY: 0,
  restZ: 0,
  scores: new Int16Array(9),
}));
export const golf = {
  hole: 0,
  turn: 0,
  aimEntity: 0,
  flyTime: 0,
  phase: 'waiting',
  rolling: false,
  resting: 0,
  shotAge: 0,
  yaw: 0,
  power: 0,
  meterTime: 0,
  charging: false,
  think: 0,
  dirty: true,
  seed: 1,
  winners: [] as number[],
};
/** The seed is assigned in init, never at module evaluation. */
export function random(): number {
  golf.seed = (Math.imul(golf.seed, 1664525) + 1013904223) >>> 0;
  return golf.seed / 4294967296;
}
