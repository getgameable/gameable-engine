import { defineDataTable, defineEffect } from 'gameable';

export const waves = defineDataTable('lantern.waves', {
  description: 'Arcade board tuning.',
  rows: {
    '1': { playerSeconds: 0.22, chaserSeconds: 0.38 },
    '2': { playerSeconds: 0.19, chaserSeconds: 0.32 },
    '3': { playerSeconds: 0.16, chaserSeconds: 0.27 },
  },
});
export const timetable = defineDataTable('lantern.schedule', {
  description: 'Arcade board tuning.',
  rows: { scatter: { seconds: 7 }, chase: { seconds: 20 } },
});
export const rewards = defineDataTable('lantern.rewards', {
  description: 'Arcade board tuning.',
  rows: { pellet: { score: 10 }, power: { score: 50 }, chaser: { score: 200 } },
});
export const POWER_SECONDS = 6;
defineEffect({
  id: 'lantern.vulnerable',
  duration: POWER_SECONDS,
  modifiers: [],
  grantTags: ['maze.vulnerable'],
  stacking: 'refresh',
});
