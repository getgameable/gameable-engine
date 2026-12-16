import { named } from '../src/state';
import { addItem } from 'gameable';
import { boot } from './harness';
import { build } from '../src/building';
import { craft } from '../src/crafting';
import { endPhase } from 'gameable';
export function supplies(e: ReturnType<typeof boot>, amount = 20) {
  e.run(() => {
    addItem(e.camp(), 'wood', amount);
    addItem(e.camp(), 'stone', amount);
    addItem(e.camp(), 'berry', amount);
  });
}
export function fire(e: ReturnType<typeof boot>) {
  supplies(e);
  e.run((ctx) => {
    craft(ctx, 'campfire');
    build(ctx, 'campfire');
  });
}
export function night(e: ReturnType<typeof boot>) {
  e.run(endPhase);
  e.run(endPhase);
}
export function node() {
  return named('tree')! as import('gameable').ActorHandle<{ kind: string }>;
}
