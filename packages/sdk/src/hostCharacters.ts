/** Structural character integration contract shared by hosts and optional providers. */
import type {
  AssetId,
  Entity,
  ExpressionSpace,
  MaterialValue,
  Quat,
  StopStyle,
  Vec3,
} from './types';

/**
 * A pooled character animation or motion event.
 *
 * @example
 * ```ts
 * import type { CharacterClipEnd } from 'gameable';
 * const event: CharacterClipEnd = { entity: 1, clip: 'idle', name: 'loop', time: 0 };
 * console.log(event.clip);
 * ```
 */
export interface CharacterClipEnd {
  /** The character. */
  entity: Entity;
  /**
   * The clip's runtime name; `ragdoll` for the physics body's own events; `left-foot` or
   * `right-foot` for a footstep; `motion` for what the movement system says (an action's
   * moments among them: see {@link CharacterClipEnd.motion}).
   */
  clip: string;
  /**
   * `'ended'` (a once-only clip finished) or `'loop'` (a looping clip wrapped); on the clip
   * `ragdoll`: `'hit'` (a blow landed), `'fell'` (the body came to rest on the floor) or
   * `'recovered'` (back in the animation); on `left-foot` / `right-foot`: `'step'` (the foot
   * came down; only with `locomotion.footPlant`). On the clip `motion` it says nothing:
   * what happened is `motion.kind`.
   */
  name: 'ended' | 'loop' | 'step' | 'hit' | 'fell' | 'recovered';
  /**
   * The clip's local time at the report, seconds; the seconds since the hit for `ragdoll`;
   * the seconds since the character's last footstep for a `step` (0 for its first).
   */
  time: number;
  /**
   * What the movement system says (the clip is then `motion`): absent on every other
   * record. The record is reused: copy what you keep. The host loop sends it to the game
   * as a `motion-event`.
   */
  motion?: CharacterMotionSaid;
}

/**
 * Host motion controls for one character.
 *
 * @example
 * ```ts
 * import type { CharacterMotionRequest } from 'gameable';
 * const motion: CharacterMotionRequest = { on: true, stop: 'hard' };
 * console.log(motion.stop);
 * ```
 */
export interface CharacterMotionRequest {
  /** Whether the movement system moves the character at all. */
  on?: boolean;
  /** The set, by name: `'own'`, `'shared'` or a name in the bridge's `motion.sets`. */
  set?: string | undefined;
  /** Whether the take carries the walker. */
  carry?: boolean;
  /** 0 to 1; below 0 keeps what it has. */
  responsiveness?: number;
  naturalness?: number;
  /**
   * Which kind of stop the character makes when it runs and is asked to stand (the stick
   * let go, a walk to a spot given up): `'gradual'` (the default: it slows and stands
   * upright) or `'hard'` (it brakes). Read on a run's stops, where its set has stops of
   * both kinds; a walk's stop and a sprint's stop are the same under both on the shared
   * set. Left out, it keeps the kind it has.
   */
  stop?: StopStyle | undefined;
}

/**
 * A pooled host motion report.
 *
 * @example
 * ```ts
 * import type { CharacterMotionSaid } from 'gameable';
 * function report(event: CharacterMotionSaid): void { console.log(event.kind, event.name); }
 * console.log(typeof report);
 * ```
 */
export interface CharacterMotionSaid {
  /**
   * `'ready'` (the character's motion set has the body: from here it moves by its takes),
   * `'arrived'` (a walk to a spot got there), an action's `'started'`, `'contact'`,
   * `'release'`, `'landed'`, `'done'`, or `'failed'`. Of a walk to a spot, named `'stop'`:
   * `'started'` (its stop begins) and `'done'` (it no longer travels; `'arrived'` follows
   * when it has settled). Of a move played from the seat (seatedMove),
   * named by the move: `'started'`, `'contact'`, `'release'`, `'done'`, `'failed'`.
   */
  kind:
    | 'ready'
    | 'arrived'
    | 'started'
    | 'contact'
    | 'release'
    | 'landed'
    | 'done'
    | 'failed'
    | 'limited';
  /**
   * The action's name; the set's name for `'ready'`; `'walk'` for a walk to a spot, `'face'`
   * for a turn on the spot; the gait for `'limited'` (the speed asked is not one the set
   * covers): `'walk'`, `'run'`, or `'sprint'` on a set that carries a sprint part.
   */
  name: string;
  /**
   * Why, for `'failed'`; empty otherwise. Of an action: `hit` (the body was hit),
   * `clipped` (a limb met the object: the action goes on, the physics body flinches),
   * `no-floor` (nothing under the landing: the body falls), `too-close`, `not-lined-up`,
   * `wrong-foot` (no way in was found), `cancelled`; of a request refused at once:
   * `not-available`, `unknown-action`, `needs-object`, `too-high`, `too-low`, `busy`,
   * `seated` (the character sits on something: see seat). Of a move
   * played from the seat: `replaced`, `cancelled`, `unseated`; and on its `'contact'`:
   * `out-of-range` (a target was given and lay outside the take's reach).
   */
  reason: string;
  /** The limb (0 left hand, 1 right hand, 2 left foot, 3 right foot), or -1. */
  limb: number;
  /** The object's number as the game gave it, or -1. */
  object: number;
  /**
   * Where, world metres, and how fast that point moves, metres a second: the hand or the
   * foot at a `'contact'`, the hand at a `'release'` (the thing let go is given this
   * speed), the limb that clipped. For `'landed'`: where the body landed, at the height of
   * the floor it landed on (a game whose action ends on another floor moves its walker to
   * that height). Otherwise: where the character stands.
   */
  point: [number, number, number];
  velocity: [number, number, number];
  /** The way the character faces there, radians about +Y: where a walk to a spot left it. */
  facing: number;
  /**
   * `'arrived'`: how far from the spot asked it stands, metres (`'face'`: from the facing
   * asked, radians). `'limited'`: the speed it is given, metres a second. `'started'` and
   * `'done'` named `'stop'`: the metres it is from the spot. `'contact'` of a move played
   * from the seat with a target: how far the wrist or ankle is from the target, metres.
   */
  amount: number;
}

/**
 * Spawn data; the host chooses the type of scene parent.
 *
 * @example
 * ```ts
 * import type { HostCharacterSpawn } from 'gameable';
 * const spawn: HostCharacterSpawn = { entity: 1, bundle: 1, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
 * console.log(spawn.entity);
 * ```
 */
export interface HostCharacterSpawn<Parent = unknown> {
  entity: Entity;
  bundle: AssetId;
  parent?: Parent;
  position: Vec3;
  rotation: Quat;
  groundOffset?: number;
  onAttached?: () => void;
}

/**
 * The character operations used by a generic frame adapter, without a rendering runtime.
 *
 * @example
 * ```ts
 * import type { HostCharacters } from 'gameable';
 * function clear(provider: HostCharacters): void { provider.dispose(); }
 * console.log(typeof clear);
 * ```
 */
export interface HostCharacters<Parent = unknown> {
  readonly clipEnds: CharacterClipEnd[];
  spawn(request: HostCharacterSpawn<Parent>): void;
  setState(entity: Entity, state: string, velocity: Vec3, grounded: boolean, facing?: number): void;
  setClipWeights(
    entity: Entity,
    clips: readonly string[],
    weights: ArrayLike<number>,
    timeScale: number,
  ): void;
  setExpression(entity: Entity, space: ExpressionSpace, weights: ArrayLike<number>): void;
  lookAt(entity: Entity, target: Vec3 | undefined, weight: number): void;
  say(entity: Entity, text: string, audio?: AssetId, visemes?: string): void;
  setMaterialParam?(entity: Entity, name: string, value: MaterialValue): boolean;
  /**
   * Said each drawn frame once the game has run a fixed step, before `update`: whatever the game spawned in it has
   * been spawned by now. (The first frames of a page are drawn before the game's first step.)
   */
  stepped?(): void;
  update(dt: number, alpha?: number): void;
  despawn(entity: Entity): void;
  entryOf(entity: Entity): { ragdoll: unknown } | null;
  hit(
    entity: Entity,
    request: {
      at: readonly [number, number, number];
      direction?: readonly [number, number, number];
      strength?: 'small' | 'big' | 'shot' | 'big-shot' | number;
    },
  ): string | null;
  recover(entity: Entity): void;
  setMotion?(entity: Entity, how: Readonly<CharacterMotionRequest>): boolean;
  carriedVelocity?(entity: Entity, out: [number, number]): boolean;
  walkTo?(
    entity: Entity,
    target: Readonly<Vec3>,
    facing: number | undefined,
    pace: number,
    quick?: boolean,
    stop?: StopStyle,
    start?: 'moving',
  ): boolean;
  faceTo?(entity: Entity, facing: number, quick?: boolean): boolean;
  stopWalk?(entity: Entity): boolean;
  stepWalks?(dt: number, moved: (entity: Entity, x: number, z: number, yaw: number) => void): void;
  doAction?(
    entity: Entity,
    name: string,
    target?: Readonly<{
      id: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      height: number;
      width: number;
      depth: number;
    }> | null,
    options?: { plain?: boolean },
  ): Readonly<{ ok: boolean; reason: string }> | null;
  cancelAction?(entity: Entity): boolean;
  motionFailed?(entity: Entity, name: string, reason: string): void;
  motionRefusal?(entity: Entity): string | null;
  dispose(): void;
}
