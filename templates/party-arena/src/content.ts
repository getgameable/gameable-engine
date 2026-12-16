import { defineDataTable } from 'gameable';
export const rotation = defineDataTable('party.rotation', {
  description: 'Party arena tuning and rules.',
  rows: {
    knock: {
      next: 'hidden' as const,
      name: 'Rim Rush',
      rules: 'Stay on the shrinking floor. F shoves nearby rivals.',
    },
    hidden: {
      next: 'knock' as const,
      name: 'Quiet Lights',
      rules: 'Runners: light three lanterns with E. Seeker: F tags.',
    },
  },
});
export const difficulty = defineDataTable('party.difficulty', {
  description: 'Party arena tuning and rules.',
  rows: {
    gentle: { speed: 2.2, thinkSeconds: 0.8 },
    normal: { speed: 3.2, thinkSeconds: 0.4 },
  },
});
export const placements = defineDataTable('party.points', {
  description: 'Party arena tuning and rules.',
  rows: {
    '1': { points: 5 },
    '2': { points: 3 },
    '3': { points: 2 },
    '4': { points: 1 },
    '5': { points: 0 },
    '6': { points: 0 },
  },
});
export const collapse = defineDataTable('party.collapse', {
  description: 'Party arena tuning and rules.',
  rows: {
    outer: { at: 8, ring: 2 },
    inner: { at: 16, ring: 1 },
  },
});
export const goals = defineDataTable('party.goals', {
  description: 'Party arena tuning and rules.',
  rows: {
    west: { x: -3, y: 9.4, z: 0 },
    east: { x: 3, y: 9.4, z: 0 },
    north: { x: 0, y: 9.4, z: -3 },
  },
});
export const goalKeys = ['west', 'east', 'north'] as const;
export const roundState = {
  phase: 'waiting',
  round: 0,
  kind: 'knock' as 'knock' | 'hidden',
  elapsed: 0,
  finished: false,
  winnerTeam: 0,
  goals: 0,
  seeker: 0,
  ended: false,
  starts: 0,
  ends: 0,
  revision: 0,
};
