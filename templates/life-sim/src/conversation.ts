import { applyEffect, type GameContext } from 'gameable';
import cast from './cast.json';
import { requiredRow } from './requiredRow';
import { moments, replies, stage } from './content';
import { conversations } from './dialogue';
import { life, resident } from './state';
import { spend, stand } from './choices';
export function conversation() {
  const s = life();
  return requiredRow(
    conversations,
    `${cast.neighbours[s.talking].id}.${stage(s.closeness[s.talking])}.${moments[s.moment]}`,
  );
}
export function beginTalk(ctx: GameContext, index: number): boolean {
  const s = life();
  if (
    !ctx.started ||
    s.ended ||
    s.day === 0 ||
    s.actions <= 0 ||
    s.talking >= 0 ||
    index < 0 ||
    index >= cast.neighbours.length
  )
    return false;
  stand();
  s.talking = index;
  const lines = conversation().lines;
  const last = s.lastLines[index];
  let choice = Math.floor(ctx.rng.float() * (lines.length - (last >= 0 ? 1 : 0)));
  if (last >= 0 && choice >= last) choice++;
  s.line = choice;
  s.lastLines[index] = choice;
  s.revision++;
  return true;
}
export function reply(ctx: GameContext, index: number): boolean {
  const s = life();
  if (s.talking < 0 || s.ended) return false;
  const id = conversation().replies[index];
  if (!id) return false;
  const row = requiredRow(replies, id),
    who = s.talking;
  s.closeness[who] = Math.max(-100, Math.min(100, s.closeness[who] + row.closeness));
  applyEffect(resident(), row.effect);
  if (row.trait === 'kindness') s.kindness++;
  else if (row.trait === 'boldness') s.boldness++;
  else s.curiosity++;
  s.talking = -1;
  spend(ctx, 1);
  return true;
}
