/** Editable content; systems contain no item prices or dialogue catalogs. */
import { defineDataTable } from 'gameable';
export const outfits = defineDataTable('commons.outfits', {
  description: 'Character material grades.',
  rows: {
    mint: { r: 0.455, g: 0.925, b: 0.776, label: 'Sea glass' },
    pink: { r: 1, g: 0.478, b: 0.722, label: 'Shell rose' },
    pearl: { r: 0.949, g: 0.949, b: 0.957, label: 'Pearl' },
  },
});
export const roles = defineDataTable('commons.roles', {
  description: 'Board roles and paid activities.',
  rows: {
    cook: { outfit: 'pink', zone: 'shop', reward: 3, label: 'Stall cook' },
    angler: { outfit: 'mint', zone: 'pier', reward: 2, label: 'Pier angler' },
  },
});
export const fish = defineDataTable('commons.fish', {
  description: 'Weights choose species; chance is the successful timed reel probability.',
  rows: {
    silverfin: { id: 'silverfin', weight: 8, chance: 0.95, price: 4 },
    moonray: { id: 'moonray', weight: 2, chance: 0.55, price: 12 },
  },
});
export const shop = defineDataTable('commons.shop', {
  description: 'One local shop.',
  rows: { companion: { price: 5 }, food: { price: 1 } },
});
export const greetings = defineDataTable('commons.greetings', {
  description: 'Visitor speech.',
  rows: { hello: { text: 'Lovely tide today. Meet me by the pier!' } },
});
export const items = [
  { id: 'coin', stack: 65535 },
  { id: 'food', stack: 999 },
  { id: 'silverfin', stack: 999 },
  { id: 'moonray', stack: 999 },
];
export const itemIds = ['coin', 'food', 'silverfin', 'moonray'];
