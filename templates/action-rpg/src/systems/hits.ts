/**
 * THE HIT HOOK. Every blow in the game goes through `applyHit`, nowhere else.
 *
 * The characters have physics bodies (eighteen parts as rigid bodies on the engine's
 * physics, following the animation while they stand; `docs/character-physics.md`), so a
 * hit, a fall and a push are ONE command of the core: `character.hit(entity, { at,
 * direction, strength })`. A `'small'` blow is a flinch and back in about a second; a
 * `'big'` one puts the body down on the floor, where it stays; `'shot'` and `'big-shot'`
 * are sharp; a number is a push in newton-seconds. The core answers with `anim-event`s on
 * the clip `ragdoll`: `hit` (the blow landed), `fell` (the floored body came to rest) and
 * `recovered` (back in the animation). This file keeps the damage and the game's own
 * reading of those events (who is reeling, who has fallen); it never writes a reaction of
 * its own: no hurt clips, no position nudges, no sinking into the floor.
 */
import {
  stopMovement,
  actors,
  applyEffect,
  getAttribute,
  setAttributeBase,
  character,
  Health,
  markMoved,
  Transform,
  TRANSFORM_FLAGS,
  type GameContext,
} from 'gameable';

/** How hard a blow lands, in the core's words. */
export type HitStrength = 'small' | 'big';

export interface Hit {
  /** Which way the blow travels, on the floor, unit length. */
  dx: number;
  dz: number;
  /** The blow's strength. */
  strength: HitStrength;
  /** Hit points taken. */
  damage: number;
  source?: number;
}

const MAX_ENTITIES = 512;

/** Seconds a character is still reeling from a small blow (its own movement waits). */
export const stagger = new Float32Array(MAX_ENTITIES);
/** Seconds since the entity was felled (0 when standing). */
export const fallen = new Float32Array(MAX_ENTITIES);
/** How many `fell` events the core reported since the last reset (the bodies that came to rest). */
export let cameToRest = 0;
/** The core answered a blow on this entity (it has a physics body). */
const hasBody = new Uint8Array(MAX_ENTITIES);
/** A felled character the core never answered (no physics body: the sample character) is laid down by its turn after this long. */
const NO_BODY_AFTER = 0.5;
const LIE_SECONDS = 0.45;

/** A small blow holds the character's own movement this long while the body reels (the core's flinch goes on a little longer by itself). */
const REEL_SECONDS = 0.4;
/** Where a blow lands on a standing character: this far above its body's centre (the chest). */
const CHEST_ABOVE_CENTRE = 0.3;
/** Metres from a character's centre down to its feet: the capsules' radius plus half height. */
const CENTRE_ABOVE_FEET = 0.9;

const hitCommand = {
  at: { x: 0, y: 0, z: 0 },
  direction: { x: 0, y: 0, z: 0 },
  strength: 'small' as HitStrength,
};
const hitAudio = { entity: 0, volume: 0.7 };
const at = { x: 0, y: 0, z: 0 };
const along = { x: 0, y: 0, z: 0 };
/** Reused effect options: sparks thrown along the blow, dust where a felled character lands. */
const sparks = { direction: along, scale: 1 };
const feet = { x: 0, y: 0, z: 0 };

export function resetHits(): void {
  stagger.fill(0);
  fallen.fill(0);
  hasBody.fill(0);
  cameToRest = 0;
}

/**
 * The stand-in for a character WITHOUT a physics body (the engine's sample character, which
 * a game's placeholder enemies wear): laid on its back where it stands, by its own turn. An
 * exported character never comes here: the core's physics puts it down.
 */
function lieDown(entity: number, share: number): void {
  const yaw = 2 * Math.atan2(Transform.qy[entity] ?? 0, Transform.qw[entity] ?? 1);
  const tilt = -(Math.PI / 2) * Math.min(1, share);
  const cy = Math.cos(yaw / 2);
  const sy = Math.sin(yaw / 2);
  const ct = Math.cos(tilt / 2);
  const st = Math.sin(tilt / 2);
  Transform.qx[entity] = cy * st;
  Transform.qy[entity] = sy * ct;
  Transform.qz[entity] = -sy * st;
  Transform.qw[entity] = cy * ct;
  markMoved(entity, TRANSFORM_FLAGS.ROTATION);
}

/**
 * Land a blow on a character: take the damage, then the core's one command.
 *
 * @param ctx The frame.
 * @param entity Who is hit.
 * @param hit The blow.
 * @returns True when the blow felled the character.
 */
export function applyHit(ctx: GameContext, entity: number, hit: Hit): boolean {
  if (entity === 0 || fallen[entity] > 0) return false;
  const target = actors.of(entity);
  if (!target) return false;
  setAttributeBase(target, 'baseDamage', hit.damage);
  applyEffect(target, 'damage', actors.of(hit.source ?? 0) ?? undefined);
  const left = getAttribute(target, 'health');
  Health.current[entity] = left;
  const big = hit.strength === 'big' || left <= 0;
  at.x = Transform.x[entity] ?? 0;
  at.y = (Transform.y[entity] ?? 0) + CHEST_ABOVE_CENTRE;
  at.z = Transform.z[entity] ?? 0;
  along.x = hit.dx;
  along.y = 0;
  along.z = hit.dz;
  hitCommand.at = at;
  hitCommand.direction = along;
  hitCommand.strength = big ? 'big' : 'small';
  character.hit(entity, hitCommand);
  sparks.scale = big ? 1.6 : 1;
  ctx.vfx.burst('hit-sparks', at, sparks);
  if (big) {
    const controller = actors.of(Number(target.state.controller ?? 0));
    if (controller) stopMovement(ctx, controller);
    feet.x = at.x;
    feet.z = at.z;
    feet.y = (Transform.y[entity] ?? 0) - CENTRE_ABOVE_FEET;
    ctx.vfx.burst('dust', feet);
    fallen[entity] = ctx.dt;
    hitAudio.entity = entity;
    hitAudio.volume = 0.8;
    ctx.audio.play('sfx.fall', hitAudio);
    return true;
  }
  stagger[entity] = REEL_SECONDS;
  hitAudio.entity = entity;
  hitAudio.volume = 0.7;
  ctx.audio.play('sfx.hit', hitAudio);
  return false;
}

/**
 * Read the core's word on the bodies this frame: `fell` when a floored body came to rest,
 * `recovered` when a reeling one is back in its animation.
 *
 * @param ctx The frame.
 * @returns Nothing.
 */
export function hitEvents(ctx: GameContext): void {
  for (const event of ctx.events) {
    if (event.tag !== 'anim-event' || event.val.clip !== 'ragdoll') continue;
    const e = event.val.entity;
    hasBody[e] = 1;
    if (event.val.name === 'fell') {
      cameToRest += 1;
      if (fallen[e] === 0) fallen[e] = ctx.dt;
    } else if (event.val.name === 'recovered') stagger[e] = 0;
  }
}

/**
 * While a character reels or lies, its own movement waits (the core's physics has the
 * body); count the seconds.
 *
 * @param ctx The frame.
 * @param entity The character.
 * @returns True while the character is reeling or fallen.
 */
export function hitSystemFor(ctx: GameContext, entity: number): boolean {
  if (fallen[entity] > 0) {
    fallen[entity] += ctx.dt;
    ctx.physics.moveCharacter(entity, 0, 0, 0);
    if (hasBody[entity] === 0 && fallen[entity] > NO_BODY_AFTER)
      lieDown(entity, (fallen[entity] - NO_BODY_AFTER) / LIE_SECONDS);
    return true;
  }
  if (stagger[entity] <= 0) return false;
  stagger[entity] = Math.max(0, stagger[entity] - ctx.dt);
  ctx.physics.moveCharacter(entity, 0, 0, 0);
  return true;
}

/**
 * Which way a blow from `from` pushes `to`, on the floor.
 *
 * @param from The striker.
 * @param to The struck.
 * @param out Filled with the unit direction.
 * @returns The distance between them.
 */
export function blowDirection(from: number, to: number, out: { dx: number; dz: number }): number {
  const dx = (Transform.x[to] ?? 0) - (Transform.x[from] ?? 0);
  const dz = (Transform.z[to] ?? 0) - (Transform.z[from] ?? 0);
  const d = Math.hypot(dx, dz) || 1;
  out.dx = dx / d;
  out.dz = dz / d;
  return d;
}
