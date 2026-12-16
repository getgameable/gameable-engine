import { defineDataTable } from 'gameable';

export const catalog = defineDataTable('workshop.catalog', {
  description: 'Producer purchase prices and cycle yields.',
  rows: {
    press: { id: 'press', price: 25, output: 10, cycle: 4, upgrade: 30, maxLevel: 3 },
    planter: { id: 'planter', price: 40, output: 18, cycle: 6, upgrade: 45, maxLevel: 3 },
    assembler: { id: 'assembler', price: 60, output: 24, cycle: 5, upgrade: 60, maxLevel: 3 },
  },
});
export const progression = defineDataTable('workshop.curves', {
  description: 'Level multipliers for output, cycle time and upgrade cost.',
  rows: {
    '1': { output: 1, cycle: 1, price: 1 },
    '2': { output: 2, cycle: 0.8, price: 2 },
    '3': { output: 4, cycle: 0.6, price: 4 },
  },
});
export const settings = defineDataTable('workshop.settings', {
  description: 'Starting wallet, equipment prices and economy limits.',
  rows: {
    main: {
      startingCoins: 100,
      offlineCap: 3600,
      rebirthTarget: 500,
      collectorPrice: 80,
      guardPrice: 60,
      capacity: 200,
      defendRange: 3,
    },
  },
}).get('main')!;
export const rivalSchedule = defineDataTable('workshop.rival', {
  description: 'Rival visit interval, theft fraction and walking speed.',
  rows: { main: { interval: 15, fraction: 0.5, speed: 2.5, reach: 1 } },
}).get('main')!;
export const padNames = ['pad0', 'pad1', 'pad2', 'pad3'];
export const productIds = ['press', 'planter', 'assembler'];
export function product(id: string) {
  return catalog.get(id)!;
}
export function output(id: string, level: number): number {
  return product(id).output * progression.curve('output', level);
}
export function cycle(id: string, level: number): number {
  return product(id).cycle * progression.curve('cycle', level);
}
export function upgradePrice(id: string, level: number): number {
  return product(id).upgrade * progression.curve('price', level);
}
