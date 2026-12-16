/** Original Night Ledger content; tune rows rather than the fixed-step rules. */
import { defineDataTable, defineEffect } from 'gameable';
export const loot = defineDataTable('night.loot', {
  description: 'Night Ledger authored content.',
  rows: {
    relay: { value: 40, weight: 3 },
    spool: { value: 65, weight: 5 },
    core: { value: 100, weight: 8 },
    key: { value: 0, weight: 0 },
  },
});
export const itemIds = ['relay', 'spool', 'core', 'key'] as const;
export const days = defineDataTable('night.days', {
  description: 'Night Ledger authored content.',
  rows: {
    '1': { quota: 80 },
    '2': { quota: 180 },
    '3': { quota: 300 },
  },
});
export const mission = defineDataTable('night.mission', {
  description: 'Night Ledger authored content.',
  rows: {
    archive: { switch: 'breaker', door: 'archiveDoor' },
  },
});
export const threats = defineDataTable('night.threats', {
  description: 'Night Ledger authored content.',
  rows: {
    listener: { speed: 2.4, sight: 7, hearing: 10, reach: 0.85 },
  },
});
defineEffect({
  id: 'night.burden',
  duration: 'infinite',
  modifiers: [{ attribute: 'moveSpeed', op: 'multiply', magnitude: 0.5 }],
});

export const sprint = defineDataTable('night.sprint', {
  description: 'Player sprint energy and speed tuning.',
  rows: { player: { maximum: 5, drain: 1, regen: 0.5, recoveryDelay: 1, speedMultiplier: 1.4 } },
});
