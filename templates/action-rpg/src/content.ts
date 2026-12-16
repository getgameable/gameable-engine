import { defineDataTable } from 'gameable';

export const slots = [
  'weapon1',
  'weapon2',
  'weapon3',
  'skill1',
  'skill2',
  'skill3',
  'potion1',
  'potion2',
  'potion3',
];
export interface Item {
  type: 'weapon' | 'skill' | 'potion' | 'token';
  name: string;
  description: string;
  price: number;
  maxCount: number;
  maxLevel: number;
  grantedAbility: string;
  power: number;
  slot: string;
}
export const items = defineDataTable<Item>('CourtItems', {
  description: 'Equipment, consumables and arena currency.',
  rows: {
    blade: {
      type: 'weapon',
      name: 'Ash blade',
      description: 'A balanced combo weapon.',
      price: 12,
      maxCount: 1,
      maxLevel: 3,
      grantedAbility: 'melee',
      power: 24,
      slot: 'weapon1',
    },
    hammer: {
      type: 'weapon',
      name: 'Court hammer',
      description: 'Heavy combo strikes.',
      price: 20,
      maxCount: 1,
      maxLevel: 3,
      grantedAbility: 'melee',
      power: 36,
      slot: 'weapon1',
    },
    spear: {
      type: 'weapon',
      name: 'Cinder spear',
      description: 'A reserve weapon.',
      price: 16,
      maxCount: 1,
      maxLevel: 3,
      grantedAbility: 'melee',
      power: 28,
      slot: 'weapon2',
    },
    sabre: {
      type: 'weapon',
      name: 'Glass sabre',
      description: 'A third weapon slot.',
      price: 18,
      maxCount: 1,
      maxLevel: 3,
      grantedAbility: 'melee',
      power: 30,
      slot: 'weapon3',
    },
    flare: {
      type: 'skill',
      name: 'Flare ring',
      description: 'A nearby blast; 20 mana.',
      price: 15,
      maxCount: 1,
      maxLevel: 3,
      grantedAbility: 'flare',
      power: 48,
      slot: 'skill1',
    },
    frost: {
      type: 'skill',
      name: 'Still ring',
      description: 'A stronger blast; 20 mana.',
      price: 24,
      maxCount: 1,
      maxLevel: 3,
      grantedAbility: 'frost',
      power: 65,
      slot: 'skill1',
    },
    pulse: {
      type: 'skill',
      name: 'Court pulse',
      description: 'A reserve area skill.',
      price: 18,
      maxCount: 1,
      maxLevel: 3,
      grantedAbility: 'pulse',
      power: 52,
      slot: 'skill2',
    },
    nova: {
      type: 'skill',
      name: 'Ash nova',
      description: 'A third area skill.',
      price: 22,
      maxCount: 1,
      maxLevel: 3,
      grantedAbility: 'nova',
      power: 58,
      slot: 'skill3',
    },
    potion: {
      type: 'potion',
      name: 'Healing draught',
      description: 'Drink to restore health.',
      price: 5,
      maxCount: 9,
      maxLevel: 3,
      grantedAbility: 'drink',
      power: 40,
      slot: 'potion1',
    },
    tonic: {
      type: 'potion',
      name: 'Court tonic',
      description: 'A reserve healing draught.',
      price: 7,
      maxCount: 9,
      maxLevel: 3,
      grantedAbility: 'drink',
      power: 50,
      slot: 'potion2',
    },
    elixir: {
      type: 'potion',
      name: 'Ash elixir',
      description: 'A third healing draught.',
      price: 9,
      maxCount: 9,
      maxLevel: 3,
      grantedAbility: 'drink',
      power: 60,
      slot: 'potion3',
    },
    token: {
      type: 'token',
      name: 'Token',
      description: 'Arena shop currency.',
      price: 0,
      maxCount: 65535,
      maxLevel: 1,
      grantedAbility: '',
      power: 0,
      slot: '',
    },
  },
});
export const growth = defineDataTable('CourtGrowth', {
  description: 'Item power multiplier at each upgrade level.',
  rows: { '1': { multiplier: 1 }, '2': { multiplier: 1.5 }, '3': { multiplier: 2 } },
});
export const combo = defineDataTable('CourtCombo', {
  description: 'Damage multiplier for each landed combo step.',
  rows: { '1': { multiplier: 1 }, '2': { multiplier: 1.25 }, '3': { multiplier: 1.75 } },
});
export const waves = defineDataTable('CourtWaves', {
  description: 'Enemy kind and count for the repeating arena waves.',
  rows: {
    '1': { kind: 'ActionSoldier', count: 2 },
    '2': { kind: 'ActionSoldier', count: 3 },
    '3': { kind: 'ActionSoldier', count: 4 },
    '4': { kind: 'ActionSoldier', count: 5 },
    '5': { kind: 'CourtBoss', count: 1 },
  },
});
export const loot = defineDataTable('CourtLoot', {
  description: 'Weighted enemy rewards and guaranteed token amounts.',
  rows: {
    none: { item: '', weight: 7, tokens: 10 },
    potion: { item: 'potion', weight: 2, tokens: 10 },
    hammer: { item: 'hammer', weight: 1, tokens: 10 },
  },
});
