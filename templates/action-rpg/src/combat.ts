import {
  activateAbility,
  actors,
  applyEffect,
  defineAbility,
  defineEffect,
  equipped,
  getAttribute,
  grantAbility,
  input,
  query,
  Enemy,
  Health,
  setAttributeBase,
  unequipItem,
  equipItem,
  removeItem,
  type ActorHandle,
  type GameContext,
} from 'gameable';
import { combo, growth, items } from './content';
import { power } from './equipment';
import { state } from './state';
import { run } from './run';
import { applyHit, blowDirection } from './systems/hits';

for (const id of ['melee', 'flare', 'frost', 'pulse', 'nova', 'drink']) {
  const skill = id !== 'melee' && id !== 'drink';
  defineAbility({
    id,
    cooldown: skill ? 4 : id === 'melee' ? 0.5 : 0.2,
    cost: { attribute: 'mana', amount: skill ? 20 : 0 },
    blockedByTags: skill ? ['cooldown.skill'] : [],
    grantsTagsWhileActive: [
      skill ? 'ability.skill' : id === 'melee' ? 'ability.melee' : 'ability.item',
    ],
    duration: 0.05,
  });
}
// Potion magnitudes are authored once, including upgrade curve samples.
for (const id of items.keys())
  if (items.get(id)!.type === 'potion') {
    for (let level = 1; level <= 3; level++)
      defineEffect({
        id: `${id}.${level}`,
        duration: 'instant',
        modifiers: [
          {
            attribute: 'health',
            op: 'add',
            magnitude: items.get(id)!.power * growth.curve('multiplier', level),
          },
        ],
      });
  }
export const combat = {
  step: 0,
  window: 0,
  damage: 0,
  weapon: 'weapon1',
  skill: 'skill1',
  potion: 'potion1',
};
const foes = [Enemy, Health];
const blow = { dx: 0, dz: 0, strength: 'small' as const, damage: 0, source: 0 };
export function resetCombat(): void {
  combat.step = 0;
  combat.window = 0;
  combat.damage = 0;
  combat.weapon = 'weapon1';
  combat.skill = 'skill1';
  combat.potion = 'potion1';
}
export function prepare(hero: ActorHandle): void {
  for (const id of ['melee', 'flare', 'frost', 'pulse', 'nova', 'drink']) grantAbility(hero, id);
  setAttributeBase(hero, 'health', getAttribute(hero, 'maxHealth'));
  setAttributeBase(hero, 'mana', getAttribute(hero, 'maxMana'));
}
export function melee(hero: ActorHandle): boolean {
  const id = equipped(hero, combat.weapon);
  if (!id || !activateAbility(hero, 'melee')) return false;
  combat.step = combat.window > 0 ? (combat.step % 3) + 1 : 1;
  combat.window = 0;
  combat.damage = power(hero, id) * combo.get(String(combat.step))!.multiplier;
  return true;
}
export function landed(): void {
  combat.window = 0.9;
}
export function skill(ctx: GameContext, hero: ActorHandle): boolean {
  const id = equipped(hero, combat.skill),
    row = id ? items.get(id) : undefined;
  if (!id || !row || !activateAbility(hero, row.grantedAbility)) return false;
  applyEffect(hero, 'cooldown.skill');
  blow.damage = power(hero, id);
  blow.source = hero.entity;
  const enemies = query(ctx.world, foes);
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (Health.current[e] > 0 && blowDirection(hero.entity, e, blow) <= 5) applyHit(ctx, e, blow);
  }
  return true;
}
export function drink(hero: ActorHandle): boolean {
  const id = equipped(hero, combat.potion);
  if (!id || !activateAbility(hero, 'drink')) return false;
  // Equipment holds one dose; consume it and refill from the inventory stack.
  if (!unequipItem(hero, combat.potion) || !removeItem(hero, id)) return false;
  applyEffect(hero, `${id}.${(hero.state.levels as Record<string, number>)[id] ?? 1}`);
  equipItem(hero, combat.potion, id);
  return true;
}
export function combatSystem(ctx: GameContext): void {
  combat.window = Math.max(0, combat.window - ctx.dt);
  if (state.phase !== 'play') return;
  const hero = actors.of(state.hero);
  if (!hero || getAttribute(hero, 'health') <= 0) return;
  if (!run.shop && input.pressed('KeyK')) skill(ctx, hero);
  if (input.pressed('KeyH')) drink(hero);
}
