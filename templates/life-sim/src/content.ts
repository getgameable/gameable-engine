/** Content is authored here; systems only interpret table rows. */
import { defineDataTable, defineEffect } from 'gameable';
import { requiredRow } from './requiredRow';
export const moments = ['morning', 'afternoon', 'evening'] as const;
export const stages = defineDataTable('life.stages', {
  description: 'Relationship stage thresholds.',
  rows: {
    rival: { minimum: -100, label: 'rival' },
    stranger: { minimum: -9, label: 'stranger' },
    acquaintance: { minimum: 10, label: 'acquaintance' },
    friend: { minimum: 30, label: 'friend' },
  },
});
export function stage(value: number): string {
  if (value >= requiredRow(stages, 'friend').minimum) return 'friend';
  if (value >= requiredRow(stages, 'acquaintance').minimum) return 'acquaintance';
  if (value >= requiredRow(stages, 'stranger').minimum) return 'stranger';
  return 'rival';
}
export const schedules = defineDataTable('life.schedules', {
  description: 'Neighbour destinations by moment.',
  rows: {
    arden: { morning: 'garden', afternoon: 'market', evening: 'square' },
    brook: { morning: 'market', afternoon: 'square', evening: 'garden' },
    cleo: { morning: 'square', afternoon: 'garden', evening: 'market' },
    dev: { morning: 'garden', afternoon: 'square', evening: 'market' },
  },
});
export const activities = defineDataTable('life.activities', {
  description: 'Activity labels, prices and effects.',
  rows: {
    eat: { label: 'Eat at the kitchen', cost: 1, coins: 0, effect: 'life.eat' },
    work: { label: 'Help at the market', cost: 1, coins: 4, effect: 'life.work' },
    sit: { label: 'Rest on the bench', cost: 1, coins: 0, effect: 'life.sit' },
    sleep: { label: 'Sleep until the next moment', cost: 0, coins: 0, effect: 'life.sleep' },
  },
});
export const items = defineDataTable('life.items', {
  description: 'Inventory item definitions.',
  rows: { coin: { id: 'coin', stack: 9999 } },
});
export const replies = defineDataTable('life.replies', {
  description: 'Reply effects and personality traits.',
  rows: {
    listen: {
      label: 'Listen and encourage',
      closeness: 12,
      effect: 'life.listen',
      trait: 'kindness',
    },
    tease: { label: 'Dismiss their idea', closeness: -12, effect: 'life.tease', trait: 'boldness' },
    share: { label: 'Share a story', closeness: 5, effect: 'life.share', trait: 'curiosity' },
  },
});
export const replyIds = ['listen', 'tease', 'share'] as const;
export const endings = defineDataTable('life.endings', {
  description: 'Relationship, mood and personality summaries.',
  rows: {
    friend: { text: 'You made room for one another.' },
    acquaintance: { text: 'A new connection is growing.' },
    stranger: { text: 'There are still stories to discover.' },
    rival: { text: 'Your differences left a mark.' },
    rising: { text: 'Your mood grew brighter.' },
    falling: { text: 'Next week, make time for yourself.' },
    steady: { text: 'You found a steady rhythm.' },
    kindness: { text: 'A considerate neighbour' },
    boldness: { text: 'An outspoken neighbour' },
    curiosity: { text: 'An inquisitive neighbour' },
  },
});
// Registered once; the ability component owns clamping, changes and persistence.
const effects = [
  ['eat', 4, 3, 30],
  ['work', -3, -25, -12],
  ['sit', 8, 12, -3],
  ['sleep', 2, 100, -8],
  ['listen', 5, -5, -3],
  ['tease', -7, -5, -3],
  ['share', 3, -5, -3],
] as const;
for (const [id, mood, energy, hunger] of effects)
  defineEffect({
    id: `life.${id}`,
    duration: 'instant',
    modifiers: [
      { attribute: 'mood', op: 'add', magnitude: mood },
      { attribute: 'energy', op: 'add', magnitude: energy },
      { attribute: 'hunger', op: 'add', magnitude: hunger },
    ],
  });
