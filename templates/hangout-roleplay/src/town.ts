/** Allocation-free clocks and navigation wishes. */
import {
  actors,
  getAttribute,
  setAttributeBase,
  moveTo,
  Transform,
  character,
  type GameContext,
} from 'gameable';
import { greetings } from './content';
import { session as s } from './state';
import { destinations, follow } from './points';
export function townStep(ctx: GameContext): void {
  if (!s.started || s.ended) return;
  if (s.fishing === 'waiting' && ctx.elapsed >= s.bite) {
    s.fishing = 'reeling';
    s.bar = 0;
    s.result = 'Bite! Reel in the middle band';
    s.dirty = true;
  } else if (s.fishing === 'reeling') {
    s.bar += ctx.dt / 2;
    s.dirty = true;
    if (s.bar > 1 || s.zone !== 'pier') {
      s.fishing = 'idle';
      s.result = 'The fish escaped';
    }
  }
  if (s.zone !== 'pier' && s.fishing !== 'idle') {
    s.fishing = 'idle';
    s.result = 'Cast cancelled';
    s.dirty = true;
  }
  if (s.pet && ctx.elapsed >= s.nextCare) {
    s.nextCare = ctx.elapsed + 1;
    setAttributeBase(s.pet, 'happiness', getAttribute(s.pet, 'happiness') - 1);
    s.dirty = true;
  }
  if (s.petAi && ctx.elapsed >= s.nextFollow) {
    s.nextFollow = ctx.elapsed + 0.5;
    follow.x = Transform.x[ctx.player] + 1;
    follow.z = Transform.z[ctx.player] + 1;
    moveTo(ctx, s.petAi, follow);
  }
  if (ctx.elapsed >= s.nextVisit) {
    s.nextVisit = ctx.elapsed + 8;
    s.visit = (s.visit + 1) % 3;
    const first = actors.named('visitorAi1'),
      second = actors.named('visitorAi2');
    if (first) moveTo(ctx, first, destinations[s.visit]);
    if (second) moveTo(ctx, second, destinations[(s.visit + 1) % 3]);
  }
  const visitors = actors.all();
  for (let i = 0; i < visitors.length; i++) {
    const actor = visitors[i];
    if (actor.name !== 'visited' && actor.name !== 'visitor2') continue;
    const near =
      Math.hypot(
        actor.position.x - Transform.x[ctx.player],
        actor.position.z - Transform.z[ctx.player],
      ) < 3;
    if (near && !actor.state.greeted) {
      actor.state.greeted = true;
      character.say(actor.entity, greetings.get('hello')!.text);
    } else if (!near) actor.state.greeted = false;
  }
}
