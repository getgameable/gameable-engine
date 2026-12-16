/** Town actions, shared by keyboard interactions and the page's pickers. */
import {
  activeRuntime,
  Transform,
  addItem,
  removeItem,
  countItem,
  getAttribute,
  setAttributeBase,
  spawnActor,
  AIController,
  possess,
  type GameContext,
} from 'gameable';
import { outfits, roles, fish, shop } from './content';
import { Companion } from './resident';
import { session as s, bag } from './state';
const petAt = { x: 0, y: 0.85, z: 0 };
const petProps = { character: 'char.pet', animation: '' };
const petSpawn = { position: petAt, props: petProps };
const aiSpawn = { position: petAt, props: { moveSpeed: 3, acceptanceRadius: 0.35 } };
const grade = { tag: 'color' as const, val: { r: 1, g: 1, b: 1, a: 1 } };
export function wear(ctx: GameContext, id: string): void {
  const row = outfits.get(id);
  if (!row) return;
  s.outfit = id;
  grade.val.r = row.r;
  grade.val.g = row.g;
  grade.val.b = row.b;
  activeRuntime().commands.setMaterialParam(ctx.player, 'color', grade);
  s.dirty = true;
}
export function adopt(ctx: GameContext, happiness = 80): void {
  if (s.pet) return;
  petAt.x = Transform.x[ctx.player] + 1;
  petAt.z = Transform.z[ctx.player] + 1;
  s.pet = spawnActor(ctx, Companion, petSpawn);
  s.petAi = spawnActor(ctx, AIController, aiSpawn);
  possess(ctx, s.petAi, s.pet);
  setAttributeBase(s.pet, 'happiness', happiness);
  s.nextCare = ctx.elapsed + 1;
  s.dirty = true;
}
export function action(ctx: GameContext, command: string): void {
  if (!s.started || s.ended || !bag()) return;
  if (command.startsWith('role:') && s.zone === 'commons') {
    const id = command.slice(5),
      row = roles.get(id);
    if (row) {
      s.role = id;
      wear(ctx, row.outfit);
    }
  } else if (command === 'work') {
    const row = roles.get(s.role);
    if (row?.zone === s.zone && s.role === 'cook' && ctx.elapsed >= s.jobReady) {
      addItem(bag(), 'coin', row.reward);
      s.jobReady = ctx.elapsed + 2;
      s.result = 'Meal served';
    }
  } else if (command === 'cast' && s.zone === 'pier' && s.fishing === 'idle') {
    s.species = fish.pickWeighted(ctx.rng, 'weight').id;
    s.bite = ctx.elapsed + ctx.rng.range(1, 3);
    s.fishing = 'waiting';
    s.bar = 0;
    s.result = 'Wait for the bite';
  } else if (command === 'reel' && s.fishing !== 'idle') {
    const row = fish.get(s.species)!;
    if (s.fishing === 'reeling' && s.bar >= 0.35 && s.bar <= 0.65 && ctx.rng.float() < row.chance) {
      if (addItem(bag(), row.id) === 0) {
        s.result = 'Caught ' + row.id;
        if (s.role === 'angler') addItem(bag(), 'coin', roles.get('angler')!.reward);
      }
    } else s.result = 'The fish escaped';
    s.fishing = 'idle';
  } else if (command === 'sell' && s.zone === 'shop') {
    for (const id of fish.keys()) {
      const amount = countItem(bag(), id);
      if (amount && removeItem(bag(), id, amount))
        addItem(bag(), 'coin', amount * fish.get(id)!.price);
    }
    s.result = 'Fish sold';
  } else if (command === 'adopt' && s.zone === 'shop' && !s.pet) {
    if (removeItem(bag(), 'coin', shop.get('companion')!.price)) adopt(ctx);
  } else if (command === 'food' && s.zone === 'shop') {
    if (countItem(bag(), 'food') < 999 && removeItem(bag(), 'coin', shop.get('food')!.price))
      addItem(bag(), 'food');
  } else if (command === 'feed' && s.pet) {
    if (removeItem(bag(), 'food'))
      setAttributeBase(s.pet, 'happiness', getAttribute(s.pet, 'happiness') + 20);
  } else if (command.startsWith('outfit:') && s.zone === 'house') wear(ctx, command.slice(7));
  else if (command === 'leave') {
    s.ended = true;
    s.fishing = 'idle';
    s.result = 'Visit ended. Restart to return.';
  }
  s.dirty = true;
}
