import type { LifeSave } from './save';
import cast from './cast.json';
import { conversations } from './dialogue';
import { stage, moments, activities } from './content';
function array(value: unknown): value is unknown[] {
  return Array.isArray(value);
}
function integers(value: unknown, count: number, min: number, max: number): value is number[] {
  return array(value) && value.length === count && value.every((v) => integer(v, min, max));
}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function number(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}
function integer(value: unknown, min: number, max: number): value is number {
  return number(value, min, max) && Number.isInteger(value);
}
function text(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 10000;
}
function position(value: unknown): boolean {
  return object(value) && [value.x, value.y, value.z].every((v) => number(v, -100000, 100000));
}
/** Reject an entire incompatible record before any gameplay or host effects. */
export function validSave(value: unknown): value is LifeSave {
  if (!object(value) || value.saveVersion !== 2) return false;
  const s = value.life,
    needs = value.needs,
    rng = value.rng;
  if (!integer(value.days, 1, 1000) || !integer(value.actionsPerMoment, 1, 1000)) return false;
  if (!object(s) || !object(needs) || !object(rng)) return false;
  if (
    !integer(s.day, 1, value.days) ||
    !integer(s.moment, 0, 2) ||
    !integer(s.actions, 0, value.actionsPerMoment) ||
    typeof s.ended !== 'boolean' ||
    !integer(s.revision, 0, Number.MAX_SAFE_INTEGER) ||
    !integer(s.talking, -1, cast.neighbours.length - 1) ||
    !integer(s.line, -1, 1000)
  )
    return false;
  if (
    !integers(s.closeness, cast.neighbours.length, -100, 100) ||
    !integers(s.lastLines, cast.neighbours.length, -1, 1000)
  )
    return false;
  if (
    ![s.kindness, s.boldness, s.curiosity].every((v) => integer(v, 0, 1000000)) ||
    !number(s.initialMood, 0, 100) ||
    !text(s.summary) ||
    !text(s.notice) ||
    !text(s.seatedAt)
  )
    return false;
  if (
    ![needs.mood, needs.energy, needs.hunger].every((v) => number(v, 0, 100)) ||
    !integer(value.coins, 0, 9999) ||
    ![rng.s0, rng.s1, rng.s2, rng.s3].every((v) => integer(v, 0, 0xffffffff)) ||
    !(rng.s0 || rng.s1 || rng.s2 || rng.s3) ||
    !position(value.hero)
  )
    return false;
  if (
    !array(value.neighbours) ||
    value.neighbours.length !== cast.neighbours.length ||
    !value.neighbours.every(
      (who, i) => object(who) && who.id === cast.neighbours[i].id && position(who.position),
    )
  )
    return false;
  if (!array(value.places) || value.places.length > 32) return false;
  const names = new Set<string>();
  for (const place of value.places) {
    if (
      !object(place) ||
      !text(place.name) ||
      !place.name ||
      names.has(place.name) ||
      !position(place.position) ||
      !object(place.props)
    )
      return false;
    // Place names must not collide with the authored framework, cast or signs.
    if (
      ['calendar', 'playerStart', 'navigation', 'garden', 'market', 'square'].includes(
        place.name,
      ) ||
      cast.neighbours.some((who) => place.name === who.id || place.name === `${who.id}.ai`) ||
      place.name.endsWith('Sign')
    )
      return false;
    names.add(place.name);
    const p = place.props;
    if (
      !text(p.activity) ||
      !activities.get(p.activity) ||
      !text(p.prompt) ||
      !text(p.action) ||
      !number(p.range, 0, 1000) ||
      !number(p.facingDegrees, 0, 180) ||
      typeof p.once !== 'boolean' ||
      typeof p.enabled !== 'boolean' ||
      (p.asset !== undefined && !text(p.asset))
    )
      return false;
  }
  if (!s.ended && s.actions === 0) return false;
  if (s.seatedAt && (!names.has(s.seatedAt) || s.talking >= 0)) return false;
  if (s.ended && (s.day !== value.days || s.moment !== 2 || s.talking !== -1 || s.seatedAt))
    return false;
  for (let i = 0; i < cast.neighbours.length; i++) {
    const row = conversations.get(
      `${cast.neighbours[i].id}.${stage(s.closeness[i])}.${moments[s.moment]}`,
    );
    if (!row || s.lastLines[i] >= row.lines.length) return false;
    if (s.talking === i && (!integer(s.line, 0, row.lines.length - 1) || s.line !== s.lastLines[i]))
      return false;
  }
  return true;
}
