/**
 * The splat-character facade.
 *
 * A character is an entity with a `Character` component and a bundle asset.
 * The guest never touches vertices or blendshapes: it states intent
 * (`'run'`, look at this point, say this line) and the host's animator and rig
 * backend do the work.
 */
import { Character, Transform } from './ecs';
import { assetId } from './assets';
import { requireRuntime } from './state';
import type {
  ActionObject,
  ExpressionSpace,
  FightHitCmd,
  FightStateCmd,
  StopStyle,
  Vec3,
  WalkStart,
} from './types';

/** The take under a fighter's state (the fight pack's name) and how it plays; every field but the name optional. */
export interface FightBaseOptions {
  name: string;
  /** Looped (a stance, a walk); once by default. */
  loop?: boolean;
  /** Playback rate, 1 as captured. */
  rate?: number;
  /** Frames to cross-fade in over. */
  fade?: number;
  /** A still: the take held at this fraction of its length. */
  hold?: number;
  /** A window of the take (fractions) stretched over `frames` game frames. */
  from?: number;
  to?: number;
  frames?: number;
  /** The body above the hips from this take instead (a walk's legs under the fighter's own stance). */
  upper?: string;
}

/** A strike under way: the pack's strike id and its frame (0 the first); the rest optional. */
export interface FightStrikeOptions {
  id: string;
  frame: number;
  /** The fighter's speed stretch on the startup and the recovery, 1 as written. */
  speed?: number;
  /** Frames added to the recovery. */
  extra?: number;
  /**
   * Where the striking part is aimed (world), pulled there by `aimWeight` (0 to 1, 1 by default). None: aimed at the
   * state's `target` fighter's body as the pack's strike says (the face, the chin, the ribs, the nearer thigh, the
   * raised gloves), the pull growing through the wind-up, held while it can hit, let go in the recovery; with no
   * target either, the take as captured.
   */
  aim?: Vec3;
  aimWeight?: number;
}

/** What a fighter's body is doing this step; every field optional (the defaults: standing still on its feet). */
export interface FightStateOptions {
  /** The take under the state, or null for the key-pose stance. */
  base?: FightBaseOptions | null;
  /** The key-pose stance is the crouch. */
  crouched?: boolean;
  /** Blocking: the guard laid on the stance, the gloves up, the chin down. */
  guardUp?: boolean;
  /** The take whose hands make the fists in the guard (the fighter's idle); none: the base's own hands. */
  fists?: string;
  /** Facing the other way: the pose is the mirror image. */
  mirrored?: boolean;
  /** +1 or -1 along its line (1 by default). */
  facing?: number;
  /** A standing state: the feet plant, the crouch applies (true by default). */
  grounded?: boolean;
  /** The crouch wanted. */
  crouch?: boolean;
  /** The fists brought up to the face, 0 none to 1. */
  guard?: number;
  /** The spine and neck kept near how the character is built (true by default). */
  posture?: boolean;
  /** A point the face turns to (world), by `lookWeight` (0 none to 1). */
  look?: Vec3 | null;
  lookWeight?: number;
  strike?: FightStrikeOptions | null;
  /** Turning round on the spot: how much of the half turn is still to show, 0 to 1. */
  turning?: number;
  /**
   * The impact freeze after this step (the takes, the stagger and the blend stand still), and `held`, the freeze as
   * it was at the start of the step (the blows' springs, the legs' give, the rag-doll, the reaction and the rise stand
   * still): a game whose freeze counts down inside its step says both. `held` follows `frozen` when left out.
   */
  frozen?: boolean;
  held?: boolean;
  /** The idle's bounce on the key-pose stance, 0 to 1. */
  bounce?: number;
  /**
   * The other fighter (an entity): a strike with no aim of its own is aimed at that body, and met against it: a
   * `fight-contact` event in `ctx.events` every step the striking part is in it while the strike can hit (the part
   * struck, the point, the nearer leg); your rules take the first and decide what the blow does.
   */
  target?: number;
  /** The fighter's real reach, metres: the glove lands that much further than the figure's own arm (none: the figure's). */
  reach?: number;
  /** How thick the body is to a blow (the hurt areas' radius, squared), 1 as built. */
  bulk?: number;
  /**
   * Frames to blend from the pose as it was, said on the step the state changes (0 none). Left out, the driver blends
   * four frames on its own whenever what plays changes.
   */
  blend?: number;
  /** A jump with no strike in it: where in its arc (0 leaving the floor, 1 landing), its way (+1 in, -1 back, 0 up), a somersault. */
  arc?: number;
  jumpDir?: number;
  flip?: boolean;
  /** Nudges on the springs this step: the legs' give (a landing, a dash, a special's wind-up), the spine's pitch (an armored hit). */
  squash?: number;
  pitch?: number;
  /** The legs' give cleared (a jump leaving the floor). */
  squashReset?: boolean;
  /** The striker's own recoil this step, by the blow's strength. */
  recoil?: number;
  /** The base take's root: 0 as the take moves, 1 started where the fighter stands (a celebration), 2 held in place (a dance). */
  anchor?: number;
  /** A turn about the vertical laid on the pose, radians (a winner turning to the camera). */
  turnTo?: number;
  /**
   * A round starts again: the blows' push, the stagger, the springs and the rag-doll cleared, the body standing where
   * the entity is; its takes cross-fade on. Say it on the round's first step.
   */
  reset?: boolean;
}

/** A blow on a fighter, as `character.fightHit` takes it. */
export interface FightHitOptions {
  /** Where: 0 the head, 1 the body, 2 the legs. */
  zone: number;
  /** How hard, 0 to 1. */
  k: number;
  /** From which side: +1 the fighter's left, -1 its right, 0 straight on. */
  side?: number;
  /** An uppercut: it lifts the chin. */
  rising?: boolean;
  /** +1 the left leg was struck, -1 the right. */
  leg?: number;
  /** The way the blow came along the floor: +1 / -1, the striker's facing. */
  dir: number;
  /** The striker's line's turn (rad); 0 one on one. */
  turn?: number;
  /** The reaction take laid on top (the pack's `hit_head_left` and the like), its amount (0 to 1) and frames. */
  reaction?: { clip: string; amount?: number; frames?: number } | null;
  /** The stagger (a big blow throws the body loose above the knees for a moment): from which side, up (1 for a rising blow). */
  stagger?: { side?: number; up?: number } | null;
  /** Taken on the guard: the block's push on the arms and the legs' give by `k`, nothing else. */
  blocked?: boolean;
  /** The blow throws the body (a {@link character.fightFall} follows): the push on the joints only. */
  throws?: boolean;
}

/** One scratch for `character.fight`, filled and copied by the buffer each call. */
const fightScratch: Omit<FightStateCmd, 'entity'> = {
  on: true,
  place: { x: 0, y: 0, z: 0 },
  yaw: 0,
  base: { name: '', looped: false, rate: 1, fade: 0, hold: -1, start: -1, end: -1, frames: -1, upper: '' },
  crouched: false,
  guardUp: false,
  fists: '',
  mirrored: false,
  facing: 1,
  grounded: true,
  crouch: false,
  guard: 0,
  posture: true,
  look: undefined,
  lookWeight: 0,
  strike: { id: '', frame: 0, speed: 1, extra: 0, aim: undefined, aimWeight: 1 },
  turning: 0,
  frozen: false,
  held: false,
  bounce: 0,
  target: 0,
  reach: 0,
  bulk: 1,
  blend: -1,
  arc: -1,
  jumpDir: 0,
  flip: false,
  squash: 0,
  pitch: 0,
  squashReset: false,
  recoil: 0,
  anchor: 0,
  turnTo: 0,
  reset: false,
};
/** One scratch for `character.fightHit`. */
const hitScratch: Omit<FightHitCmd, 'entity'> = {
  zone: 0,
  k: 0,
  side: 0,
  rising: false,
  leg: 1,
  dir: 1,
  turn: 0,
  reaction: '',
  reactionAmount: 0,
  reactionFrames: 0,
  stagger: false,
  staggerSide: 0,
  staggerUp: 0,
  blocked: false,
  throws: false,
};

/** How the movement system moves a character: every field optional, the defaults the engine's. */
export interface CharacterMotionOptions {
  /** `false` turns the movement system off for this character (it walks by the clips' blend). Default true. */
  on?: boolean;
  /** The set to move by: `'own'` (its package's), `'shared'` (the engine's), or a name the page gave its bridge. */
  set?: string;
  /**
   * Whether the take carries the walker (default true): the character's body travels at the
   * take's own speed, so nothing slides and a start or a stop takes the time the performer
   * took. `false`: the body travels exactly as the game moves it.
   */
  carry?: boolean;
  /** How hard the search follows the request, 0 to 1 (the engine's default 0.6). */
  responsiveness?: number;
  /** How far the drawn character may leave the body to move as the take does, 0 to 1 (default 0.6). */
  naturalness?: number;
  /**
   * Which kind of stop it makes when it runs and is asked to stand (the stick let go, a walk
   * to a spot given up): `'gradual'` (the default: it slows and stands upright) or `'hard'`
   * (it brakes). Read on a run's stops, where its set has stops of both kinds (the engine's
   * shared set); a walk's stop and a sprint's stop are the same under both there. One walk
   * to a spot can state its own (`character.walkTo`'s `stop`).
   */
  stop?: StopStyle;
}

/** Coefficient counts each expression space expects. */
export const EXPRESSION_DIMS: Readonly<Record<ExpressionSpace, number>> = Object.freeze({
  arkit52: 52,
  gnm: 387,
  gnm68: 68,
});

/**
 * The character facade.
 *
 * @example
 * ```ts
 * import { character } from 'gameable';
 *
 * character.setState(npc, 'walk', 0, 0, 1.4, true);
 * character.lookAt(npc, { x: 0, y: 1.6, z: 0 });
 * ```
 */
/** How a move from the seat is played (`character.seatedMove`). */
export interface SeatedMoveOptions {
  /** The side it goes to; left out, the set's own (the first take of that move). */
  side?: 'left' | 'right';
  /** Played that many times quicker than performed; left out, the take's own rate. */
  rate?: number;
  /** What the hands that do not act do: `follow` the lean off the bars, `hold` both on them; left out, as performed. */
  hands?: 'follow' | 'hold';
  /** Hold the pose the move ends in (a thing carried) until the next move or `stopSeatedMove`. */
  hold?: boolean;
  /** A point the acting wrist or ankle is bent to at the strike, world space. */
  target?: Vec3 | null;
}

/** The motion a character is thrown off with (`character.eject`). */
export interface EjectMotion {
  /** Metres a second, world space: the speed of what it rode, where it sat. */
  linear: Vec3;
  /** Radians a second, world space: the turn of what it rode. Left out: none. */
  angular?: Vec3;
  /** The point the turn is about, world space. Left out: the hips. */
  centre?: Vec3;
}

const ZERO: Vec3 = { x: 0, y: 0, z: 0 };

export const character = {
  /**
   * Drive the locomotion state machine.
   *
   * @param entity Entity with a `Character` component.
   * @param state State name, for example `'idle' | 'walk' | 'run'`.
   * @param vx World-space velocity x, drives the locomotion blend.
   * @param vy World-space velocity y.
   * @param vz World-space velocity z.
   * @param grounded Whether the character is on the ground.
   * @param facing Optional held world yaw in radians; permits backpedalling without turning.
   * @returns Nothing.
   */
  setState(
    entity: number,
    state: string,
    vx: number,
    vy: number,
    vz: number,
    grounded = true,
    facing?: number,
  ): void {
    if (facing === undefined)
      requireRuntime().commands.setCharacterState(entity, state, vx, vy, vz, grounded);
    else requireRuntime().commands.setCharacterState(entity, state, vx, vy, vz, grounded, facing);
  },

  /**
   * Set explicit per-clip weights on the body layer.
   *
   * @param entity Entity with a `Character` component.
   * @param clips Clip names.
   * @param weights Positional weights; must be the same length as `clips`.
   * @param timeScale Playback rate for the whole layer. Default 1.
   * @returns Nothing.
   */
  setClipWeights(
    entity: number,
    clips: readonly string[],
    weights: readonly number[] | Float32Array,
    timeScale = 1,
  ): void {
    requireRuntime().commands.setClipWeights(entity, clips, weights, timeScale);
  },

  /**
   * Set facial expression coefficients.
   *
   * @param entity Entity with a `Character` component.
   * @param space Coordinate space: 52 ARKit, 387 GNM, or the 68-float view.
   * @param weights Coefficients; length must match the space.
   * @returns Nothing.
   */
  setExpression(
    entity: number,
    space: ExpressionSpace,
    weights: readonly number[] | Float32Array,
  ): void {
    const rt = requireRuntime();
    const expected = EXPRESSION_DIMS[space];
    if (weights.length !== expected) {
      rt.host.log(
        'warn',
        `setExpression(${String(entity)}, '${space}') expects ${String(expected)} weights, got ${String(weights.length)}`,
      );
      return;
    }
    rt.commands.setExpression(entity, space, weights);
  },

  /**
   * Aim the head and eyes at a world point.
   *
   * @param entity Entity with a `Character` component.
   * @param target The point, or `null` to release and return to the idle.
   * @param weight Blend weight in 0..1. Default 1.
   * @returns Nothing.
   */
  lookAt(entity: number, target: Vec3 | null, weight = 1): void {
    requireRuntime().commands.lookAt(entity, target, weight);
  },

  /**
   * Speak a line.
   *
   * @param entity Entity with a `Character` component.
   * @param text Subtitle text; the host decides whether to show it.
   * @param voice Manifest string id or handle of a voice line.
   * @param visemes Viseme track as JSON, matching the bundle's space.
   * @returns Nothing.
   */
  say(entity: number, text: string, voice?: string | number, visemes?: string): void {
    const rt = requireRuntime();
    const id = typeof voice === 'string' ? assetId(voice) : voice;
    rt.commands.say(entity, text, id, visemes);
  },

  /**
   * A blow. Every exported character has a physics body (its parts on the engine's
   * physics); the nearest part to `at` takes the blow along `direction`, and the body
   * reacts for real: a small hit flinches and recovers over about a second, a big one
   * falls onto the floor and stays down until {@link character.recover}, a shot is
   * sharper, a push shoves. Use this before writing a reaction of your own.
   *
   * What happened comes back as `anim-event`s on the clip `ragdoll`: `hit`, `fell` (the
   * body came to rest on the floor), `recovered`.
   *
   * @param entity Entity with a `Character` component.
   * @param blow Where it lands (`at`, world), which way it travels (`direction`, world;
   *   omitted: from the character's front) and how hard (`strength`: `'small'`, `'big'`,
   *   `'shot'`, `'big-shot'`, or a push's newton-seconds: 40 staggers, 90 and over floors).
   * @returns Nothing.
   *
   * @example
   * ```ts
   * character.hit(enemy, { at: swordTip, direction: swing, strength: 'small' });
   * character.hit(enemy, { at: swordTip, direction: swing, strength: 'big' }); // down
   * ```
   */
  hit(
    entity: number,
    blow: { at: Vec3; direction?: Vec3; strength: 'small' | 'big' | 'shot' | 'big-shot' | number },
  ): void {
    requireRuntime().commands.hitCharacter(entity, blow.at, blow.direction ?? null, blow.strength);
  },

  /**
   * Back into the animation: a character that is down (or reacting) blends back over
   * about a second, where it stood. Move the entity to where the body lies first
   * (`anim-event` `fell`; the head and root joints read where it lies) to have it get up
   * there.
   *
   * @param entity Entity with a `Character` component.
   * @returns Nothing.
   */
  recover(entity: number): void {
    requireRuntime().commands.recoverCharacter(entity);
  },

  /**
   * The fight kit's script door: what this fighter's body is doing this step. The host's fight driver makes the
   * pose on the character's own body from the fight pack (the page's bridge names the set) and lays it on the
   * bones after the character's own clips: the base take under the state, the stance or the crouch, the guard,
   * the look, the strike by the pack's id and its frame pulled to its aim, the posture, the lean, the planted feet.
   * Say it every step. Where the fighter stands is its entity's transform: set the position (x, up, z) and the
   * rotation (the yaw, `facing * PI / 2 + turn`) yourself. The host answers with `motion-event`s in `ctx.events`:
   * `down` (a thrown body came to rest, `kind` `landed`) and `risen` (the get-up finished, `kind` `done`), each with
   * `point` where the body is and `facing` the yaw it faces: put the entity there. Name the other fighter
   * (`target`) and the strike is aimed at its body and met against it: a `fight-contact` event says where. The
   * pack's own table of moves comes once as a `fight-set` event (its fight block, JSON text).
   *
   * @param entity Entity with a `Character` component.
   * @param state What the body is doing; every field optional. `null` ends the fight on this body (a round's
   *   reset): the clips have it again, and the next call starts afresh, standing.
   * @returns Nothing.
   *
   * @example
   * ```ts
   * character.fight(me, { base: { name: 'fight_idle_bounce', loop: true, fade: 10 }, facing: 1, bounce: 0.7 });
   * character.fight(me, { base: null, strike: { id: 'jab', frame, aim: theirHead } });
   * ```
   */
  fight(entity: number, state: FightStateOptions | null = {}): void {
    const s = fightScratch;
    if (state === null) {
      s.on = false;
      requireRuntime().commands.fightState(entity, s);
      return;
    }
    s.on = true;
    s.place.x = Transform.x[entity] ?? 0;
    s.place.y = Transform.y[entity] ?? 0;
    s.place.z = Transform.z[entity] ?? 0;
    s.yaw = 2 * Math.atan2(Transform.qy[entity] ?? 0, Transform.qw[entity] ?? 1);
    const b = state.base ?? null;
    s.base.name = b?.name ?? '';
    s.base.looped = b?.loop ?? false;
    s.base.rate = b?.rate ?? 1;
    s.base.fade = b?.fade ?? 0;
    s.base.hold = b?.hold ?? -1;
    s.base.start = b?.from ?? -1;
    s.base.end = b?.to ?? -1;
    s.base.frames = b?.frames ?? -1;
    s.base.upper = b?.upper ?? '';
    s.crouched = state.crouched ?? false;
    s.guardUp = state.guardUp ?? false;
    s.fists = state.fists ?? '';
    s.mirrored = state.mirrored ?? false;
    s.facing = state.facing ?? 1;
    s.grounded = state.grounded ?? true;
    s.crouch = state.crouch ?? false;
    s.guard = state.guard ?? 0;
    s.posture = state.posture ?? true;
    s.look = state.look ?? undefined;
    s.lookWeight = state.lookWeight ?? (state.look ? 1 : 0);
    const k = state.strike ?? null;
    s.strike.id = k?.id ?? '';
    s.strike.frame = k?.frame ?? 0;
    s.strike.speed = k?.speed ?? 1;
    s.strike.extra = k?.extra ?? 0;
    s.strike.aim = k?.aim;
    s.strike.aimWeight = k?.aimWeight ?? 1;
    s.turning = state.turning ?? 0;
    s.frozen = state.frozen ?? false;
    s.held = state.held ?? s.frozen;
    s.bounce = state.bounce ?? 0;
    s.target = state.target ?? 0;
    s.reach = state.reach ?? 0;
    s.bulk = state.bulk ?? 1;
    s.blend = state.blend ?? -1;
    s.arc = state.arc ?? -1;
    s.jumpDir = state.jumpDir ?? 0;
    s.flip = state.flip ?? false;
    s.squash = state.squash ?? 0;
    s.pitch = state.pitch ?? 0;
    s.squashReset = state.squashReset ?? false;
    s.recoil = state.recoil ?? 0;
    s.anchor = state.anchor ?? 0;
    s.turnTo = state.turnTo ?? 0;
    s.reset = state.reset ?? false;
    requireRuntime().commands.fightState(entity, s);
  },

  /**
   * A blow on a fighter on the fight kit's door: the push on its joints, the stagger and the reaction take, as
   * the fight pack's own blows do. Your rules decide the damage and the stun; this is the body's answer.
   *
   * @param entity Entity with a `Character` component.
   * @param hit The blow.
   * @returns Nothing.
   */
  fightHit(entity: number, hit: FightHitOptions): void {
    const h = hitScratch;
    h.zone = hit.zone;
    h.k = hit.k;
    h.side = hit.side ?? 0;
    h.rising = hit.rising ?? false;
    h.leg = hit.leg ?? 1;
    h.dir = hit.dir;
    h.turn = hit.turn ?? 0;
    const r = hit.reaction ?? null;
    h.reaction = r?.clip ?? '';
    h.reactionAmount = r?.amount ?? 1;
    h.reactionFrames = r?.frames ?? 20;
    const st = hit.stagger ?? null;
    h.stagger = st !== null;
    h.staggerSide = st?.side ?? 0;
    h.staggerUp = st?.up ?? 0;
    h.blocked = hit.blocked ?? false;
    h.throws = hit.throws ?? false;
    requireRuntime().commands.fightHit(entity, h);
  },

  /**
   * A fighter thrown into the fight kit's rag-doll: it flies at `velocity` (metres a second, world), turning at
   * `spin`, falls, bounces, slides and comes to rest; the entity follows the body; the `motion-event` `down` says
   * when it lies still and where. Then {@link character.fightGetUp}.
   *
   * @param entity Entity with a `Character` component.
   * @param velocity Metres a second, world.
   * @param spin Radians a second about the axis across the blow's line (0.4 to 3 reads as a knockdown).
   * @param turn The blow's line's angle on the floor (0 along x).
   * @param kick The body is thrown already (a hit in the air): the blow is blended into its flight.
   * @returns Nothing.
   */
  fightFall(entity: number, velocity: Vec3, spin = 2, turn = 0, kick = false): void {
    requireRuntime().commands.fightFall(entity, velocity, spin, turn, kick);
  },

  /**
   * A fighter up off the floor: the get-up take chosen by how the body lies (on its back the spring-up, or the
   * kip-up when `quick`; face down the stomach get-up), facing the way the head points. Keep saying
   * {@link character.fight} with `grounded: false` while it rises; the `motion-event` `risen` says when it stands,
   * where, and which way (`facing`, a yaw).
   *
   * @param entity Entity with a `Character` component.
   * @param quick The kip-up.
   * @returns Nothing.
   */
  fightGetUp(entity: number, quick = false): void {
    requireRuntime().commands.fightGetUp(entity, quick);
  },

  /**
   * How the movement system moves a character. A character with a motion set (its
   * package's own, else the engine's shared one) is moved by whole takes of a performer
   * matched to the velocity given to {@link character.setState}: its starts, stops and
   * turns are the performer's own, its feet are held where they land. That is the default;
   * this call changes it for one character: off, another set, whether the take carries the
   * walker, the two dials, and which kind of stop it makes from a run. What is left out
   * stays as it is.
   *
   * @param entity Entity with a `Character` component.
   * @param options What to change.
   * @returns Nothing.
   *
   * @example
   * ```ts
   * character.motion(hero, { responsiveness: 0.9 }); // a snappier hero
   * character.motion(guard, { on: false }); // this one by the clips' blend, as before
   * character.motion(hero, { stop: 'hard' }); // from a run it brakes, instead of slowing to a stand
   * ```
   */
  motion(entity: number, options: CharacterMotionOptions = {}): void {
    requireRuntime().commands.setCharacterMotion(
      entity,
      options.on ?? true,
      options.set,
      options.carry ?? true,
      options.responsiveness ?? -1,
      options.naturalness ?? -1,
      options.stop,
    );
  },

  /**
   * Send a character to a spot: it turns, walks or runs there and arrives facing the way
   * asked. The `motion-event` `arrived` (in `ctx.events`) says it got there; `failed` says
   * why not; `started` and then `done`, both named `stop`, say when its stop begins and
   * when it no longer travels; `limited` says once that the speed it is given (`amount`) is
   * not the one asked. A velocity given to {@link character.setState} while it walks takes
   * over.
   *
   * @param entity Entity with a `Character` component.
   * @param target The spot, world space, on the floor.
   * @param how The facing to arrive with (`facing`, radians about +Y, 0 faces +Z; left out:
   *   as it arrives), the pace (`pace`, metres a second; left out: the set's own walk; above
   *   the speeds its walk covers it runs, when its set has a run and the spot is far enough
   *   to run to), how it stops (`arrive`: `'easy'`, the default, the takes' unhurried stops; `'quick'`,
   *   the shortest stops and turns the set has) and which kind of stop this one walk ends
   *   with (`stop`: `'gradual'`, it slows and stands upright; `'hard'`, it brakes; left out:
   *   the character's own, see `character.motion`). `arrive` says how soon it must be there,
   *   `stop` says which kind of stop; a `'quick'` walk that states no `stop` stops as a quick
   *   walk always did. A kind is read on a run's stops: a walk's stop and a sprint's stop
   *   are the same under both on the engine's shared set. And how it is begun (`start`:
   *   `'moving'`, the game says the body is under way already: it comes out of a get-up, it
   *   was carried or thrown; the walk is then planned as of a body under way: no turn on
   *   the spot first, no start from standing; left out: as its takes have the body).
   * @returns Nothing.
   *
   * @example
   * ```ts
   * character.walkTo(guide, { x: 2, y: 0, z: -3 }, { facing: Math.PI });
   * character.walkTo(rider, bikeSide, { pace: 3.4 }); // a run's pace: it runs there
   * character.walkTo(rider, bikeSide, { pace: 3.4, stop: 'hard' }); // and brakes at the spot
   * character.walkTo(rider, bikeSide, { pace: 3.4, start: 'moving' }); // out of a get-up: no turn on the spot first
   * ```
   */
  walkTo(
    entity: number,
    target: Vec3,
    how: {
      facing?: number;
      pace?: number;
      arrive?: 'easy' | 'quick';
      stop?: StopStyle;
      start?: WalkStart;
    } = {},
  ): void {
    requireRuntime().commands.walkCharacterTo(
      entity,
      target,
      how.facing,
      how.pace ?? 0,
      how.arrive === 'quick',
      how.stop,
      how.start,
    );
  },

  /**
   * Turn a character on the spot to face a way, by its set's own turns. The
   * `motion-event` `arrived` named `'face'` says when it faces there.
   *
   * @param entity Entity with a `Character` component.
   * @param facing Radians about +Y (0 faces +Z).
   * @param arrive `'easy'` (the default: an unhurried turn) or `'quick'` (the quickest the set has).
   * @returns Nothing.
   *
   * @example
   * ```ts
   * character.face(guide, Math.PI / 2);
   * ```
   */
  face(entity: number, facing: number, arrive: 'easy' | 'quick' = 'easy'): void {
    requireRuntime().commands.faceCharacter(entity, facing, arrive === 'quick');
  },

  /**
   * Give up a walk to a spot: the character stops where it is, as its takes stop.
   *
   * @param entity Entity with a `Character` component.
   * @returns Nothing.
   */
  stopWalk(entity: number): void {
    requireRuntime().commands.stopCharacterWalk(entity);
  },

  /**
   * Ask a character to do an action of its motion set (a hurdle, a jump, a sit), at an
   * object when the action needs one. What follows comes as `motion-event`s in
   * `ctx.events`: `started`, `contact`, `release` (with the point and its velocity, for a
   * thing let go), `landed`, `done`, or `failed` with its reason.
   *
   * @param entity Entity with a `Character` component.
   * @param action The action's name in the set.
   * @param object The thing it is done at, as the game has it; left out for an action without one.
   * @param plain The plain way, for a comparison: the take simply started, nothing fitted.
   * @returns Nothing.
   *
   * @example
   * ```ts
   * character.do(hero, 'hurdle', { id: bar, position: barAt, yaw: 0, height: 0.6, width: 1.2, depth: 0.05 });
   * ```
   */
  do(entity: number, action: string, object?: Readonly<ActionObject>, plain = false): void {
    requireRuntime().commands.doCharacterAction(entity, action, object ?? null, plain);
  },

  /**
   * Take an action's request back (it cannot be taken back between its gathering and its landing).
   *
   * @param entity Entity with a `Character` component.
   * @returns Nothing.
   */
  cancelAction(entity: number): void {
    requireRuntime().commands.cancelCharacterAction(entity);
  },

  /**
   * A performed move from the seat of the thing the character sits on (`things.getOn`): a
   * kick, a punch, a grab, a throw, a reaction, by the move's name in the riding set. The
   * take plays over the seated pose on the limb it was performed with; around its strike the
   * acting wrist or ankle is bent to `target` when one is given (move it with `seatedTarget`
   * as what is struck moves). What follows comes as `motion-event`s in `ctx.events` named by
   * the move: `started`, `contact` (the point, `amount` metres short, `reason` `out-of-range`),
   * `release` (the point and velocity of the wrist, for a thing thrown), `done`, or `failed`
   * with its reason (`not-seated`, `not-available`, `unknown-move`, `replaced`, `cancelled`).
   *
   * @param entity Entity with a `Character` component, seated.
   * @param move The move's name in the set (`kick`, `punch`, `grab`, `throw`, `hit` ...).
   * @param options The side, the rate, the hands, a held end pose, the target.
   * @returns Nothing.
   *
   * @example
   * ```ts
   * character.seatedMove(rider, 'kick', { side: 'right', target: rivalHips });
   * ```
   */
  seatedMove(entity: number, move: string, options: Readonly<SeatedMoveOptions> = {}): void {
    requireRuntime().commands.seatedMove(
      entity,
      move,
      options.side ?? 'either',
      options.rate ?? 0,
      options.hands ?? 'performed',
      options.hold ?? false,
      options.target ?? null,
    );
  },

  /**
   * Let go of the move a seated character is playing: its limb eases back onto its spot, a
   * held pose is let go.
   *
   * @param entity Entity with a `Character` component.
   * @returns Nothing.
   */
  stopSeatedMove(entity: number): void {
    requireRuntime().commands.stopSeatedMove(entity);
  },

  /**
   * Where the move from the seat is aimed now: the target moved with what is struck. Left
   * out or passed as null, the target is cleared.
   *
   * @param entity Entity with a `Character` component.
   * @param target The point in world space, or null to clear it.
   * @returns Nothing.
   */
  seatedTarget(entity: number, target: Vec3 | null = null): void {
    requireRuntime().commands.seatedTarget(entity, target);
  },

  /**
   * Thrown off what it sits on: the body leaves the seat on the physics, every part moving as
   * what it rode moved, and the seat is let go. A blow may land on it next with `hit`. The
   * `anim-event`s `fell` and `recovered` on the clip `ragdoll` say where it came to rest and
   * when it stood again; `recover` brings it up.
   *
   * @param entity Entity with a `Character` component, seated.
   * @param motion The speed of what it rode (`linear`, metres a second), its turn (`angular`,
   *   radians a second) about `centre` (world space; left out: the hips).
   * @returns Nothing.
   *
   * @example
   * ```ts
   * character.eject(rider, { linear: bikeVelocity, angular: bikeSpin, centre: bikeMiddle });
   * ```
   */
  eject(entity: number, motion: Readonly<EjectMotion>): void {
    requireRuntime().commands.ejectCharacter(
      entity,
      motion.linear,
      motion.angular ?? ZERO,
      motion.centre ?? null,
    );
  },

  /**
   * The character bundle handle attached to an entity, or 0.
   *
   * @param entity Entity id.
   * @returns The bundle asset handle.
   */
  bundleOf(entity: number): number {
    return Character.bundle[entity] ?? 0;
  },
};
