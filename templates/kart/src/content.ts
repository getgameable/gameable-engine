/** The tuning surface: content belongs in tables, never in per-frame policy. */
import { defineDataTable } from 'gameable';
import cast from './cast.json';

export const kartClasses = defineDataTable('MintKartClasses', {
  description: 'Ground kart classes; SI speed, acceleration, steering degrees and mass.',
  rows: {
    nimble: { speed: 18, accel: 13, handling: 34, weight: 260 },
    balanced: { speed: 20, accel: 11, handling: 30, weight: 320 },
    heavy: { speed: 22, accel: 9, handling: 26, weight: 400 },
  },
});
export const driftTiers = defineDataTable('MintDriftTiers', {
  description: 'Hold Space while steering, then release for seconds of thrust.',
  rows: {
    spark: { charge: 0.6, seconds: 0.6 },
    flare: { charge: 1.4, seconds: 1.2 },
    comet: { charge: 2.4, seconds: 2 },
  },
});
export const items = defineDataTable('MintItems', {
  description: 'Position-sensitive weights: leaders defend; trailing racers get thrust.',
  rows: {
    surge: { id: 'surge', front: 1, middle: 4, back: 9, seconds: 2 },
    bolt: { id: 'bolt', front: 3, middle: 5, back: 3, seconds: 1 },
    slick: { id: 'slick', front: 8, middle: 3, back: 1, seconds: 8 },
  },
});
export const rules = {
  laps: 3,
  countdown: 3,
  timeLimit: 180,
  startWindow: 0.35,
  startBoost: 1,
  padBoost: 1.2,
  boostAcceleration: 16,
  offroadSpeed: 7,
  botRescueSeconds: 18,
};
export const gateNames = ['gate0', 'gate1', 'gate2', 'gate3'];
export const lineNames = Array.from({ length: 16 }, (_, i) => `line${String(i)}`);
export const classNames = cast.drivers.map((driver) => driver.class);
