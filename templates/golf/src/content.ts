import { defineDataTable } from 'gameable';

/** Rolling deceleration in metres/second squared. */
export const surfaces = defineDataTable('golf.surfaces', {
  description: 'Rolling surface deceleration.',
  rows: {
    grass: { drag: 1.4, tint: [14 / 255, 31 / 255, 26 / 255] },
    sand: { drag: 3.5, tint: [95 / 255, 96 / 255, 105 / 255] },
    ice: { drag: 0.25, tint: [154 / 255, 155 / 255, 163 / 255] },
  },
});
/** Skill error in radians, and power multiplier. */
export const skills = defineDataTable('golf.skills', {
  description: 'CPU shot accuracy and power.',
  rows: {
    fern: { error: 0.06, power: 0.94 },
    pebble: { error: 0.12, power: 1.04 },
    reed: { error: 0.035, power: 1 },
  },
});
