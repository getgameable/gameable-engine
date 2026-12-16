import level from '../src/level.json';
export function placement(name: string) {
  const entry = level.actors.find((actor) => actor.name === name);
  if (!entry) throw new Error(`Missing level actor ${name}`);
  return entry;
}
