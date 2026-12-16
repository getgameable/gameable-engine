import { defineDataTable, defineEffect } from 'gameable';
export const items = defineDataTable('clearing.items', {
  description: 'Clearing items content.',
  rows: {
    wood: { stack: 999 },
    stone: { stack: 999 },
    berry: { stack: 999 },
    tool: { stack: 1 },
    meal: { stack: 999 },
    campfire: { stack: 8 },
    wall: { stack: 16 },
  },
});
export const itemIds = ['wood', 'stone', 'berry', 'tool', 'meal', 'campfire', 'wall'] as const;
export const recipes = defineDataTable('clearing.recipes', {
  description: 'Clearing recipes content.',
  rows: {
    tool: { wood: 3, stone: 2, berry: 0, station: false, output: 'tool' },
    meal: { wood: 1, stone: 0, berry: 2, station: true, output: 'meal' },
    campfire: { wood: 4, stone: 3, berry: 0, station: false, output: 'campfire' },
    wall: { wood: 3, stone: 1, berry: 0, station: false, output: 'wall' },
  },
});
export const recipeIds = ['tool', 'meal', 'campfire', 'wall'] as const;
export const nodes = defineDataTable('clearing.nodes', {
  description: 'Clearing nodes content.',
  rows: {
    tree: { item: 'wood', hp: 3, yield: 2, respawn: 30 },
    rock: { item: 'stone', hp: 4, yield: 1, respawn: 40 },
    bush: { item: 'berry', hp: 2, yield: 2, respawn: 20 },
  },
});
export const waves = defineDataTable('clearing.waves', {
  description: 'Clearing waves content.',
  rows: {
    night: { count: 4, every: 4, delay: 1 },
  },
});
export const phases = defineDataTable('clearing.phases', {
  description: 'Clearing phases content.',
  rows: {
    day: { duration: 60, light: 2.1, fog: 0.006 },
    dusk: { duration: 15, light: 0.8, fog: 0.018 },
    night: { duration: 45, light: 0.18, fog: 0.035 },
  },
});
for (const [id, attribute, magnitude] of [
  ['hunger', 'hunger', -1],
  ['cold', 'warmth', -3],
  ['heat', 'warmth', 6],
  ['starve', 'health', -5],
  ['freeze', 'health', -5],
] as const)
  defineEffect({
    id,
    duration: 'infinite',
    period: 1,
    modifiers: [{ attribute, op: 'add', magnitude }],
  });
defineEffect({
  id: 'eat',
  duration: 'instant',
  modifiers: [{ attribute: 'hunger', op: 'add', magnitude: 40 }],
});
