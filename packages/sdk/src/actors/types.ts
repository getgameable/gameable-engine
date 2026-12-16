import type { PropMeta } from './metadata';
import type { CameraPOV } from '../cameraManager/types';
import type { GameContext } from '../defineGame';
import type { PlaceholderSpec, PrefabDef, PrefabSpec } from '../prefab';
import type { Contact, Quat, Vec3 } from '../types';
import type { ActorComponent } from './components';

/**
 * Why an actor left play.
 *
 * @example const reason: EndPlayReason = 'destroyed';
 */
export type EndPlayReason = 'destroyed' | 'lifeSpan' | 'killZ' | 'levelUnload';
/**
 * The other participant in an overlap or blocking contact; players use entity ids.
 *
 * @example const other: ActorOther = 1;
 */
export type ActorOther = ActorHandle | number;
/**
 * Attribution attached to a damage operation.
 *
 * @example const info: DamageInfo = { type: 'fire' };
 */
export interface DamageInfo {
  /** Actor responsible for the damage. */
  instigator?: ActorHandle;
  /** Actor directly causing the damage. */
  causer?: ActorHandle;
  /** Game-defined damage category. */
  type?: string;
}
/**
 * Default components, plain props and authority lifecycle hooks.
 *
 * @example const spec: ActorSpec = { components: { root: scene() } };
 */
export interface ActorSpec<P extends object = Record<string, unknown>> {
  /** One-sentence purpose for authoring tools. */
  description?: string;
  /** Place Actors group; user classes may supply any string. */
  category?: 'Markers' | 'Volumes' | 'Gameplay' | 'Scene' | (string & {});
  /** Descriptions and constraints for declared default props. */
  propsMeta?: Record<string, PropMeta>;
  /** Callbacks or events exposed to game code. */
  events?: readonly { name: string; description: string }[];

  /** Per-player prompt; null excludes this actor from interaction selection. */
  interactPrompt?(self: ActorHandle<P>, seat: number, ctx: GameContext): string | null;
  /** Optional interaction callback invoked by an interactable component. */
  onInteract?(self: ActorHandle<P>, who: number, ctx: GameContext): void;
  /** A lever changes signal; who is the last activator, or zero for a startOn reset. */
  onSwitched?(self: ActorHandle<P>, on: boolean, who: number, ctx: GameContext): void;
  /** A pressure plate reaches its required occupancy. */
  onPressed?(self: ActorHandle<P>, ctx: GameContext): void;
  /** A pressure plate releases after its hold time. */
  onReleased?(self: ActorHandle<P>, ctx: GameContext): void;
  /** A kit door reached its fully open pose. */
  onOpened?(self: ActorHandle<P>, ctx: GameContext): void;
  /** A kit door reached its fully closed pose. */
  onClosed?(self: ActorHandle<P>, ctx: GameContext): void;
  /** A player attempted to open a kit door without its key. */
  onLocked?(self: ActorHandle<P>, who: number, ctx: GameContext): void;
  /** A player unlocked a kit door. */
  onUnlocked?(self: ActorHandle<P>, who: number, ctx: GameContext): void;
  /** A player crossed a kit door's closed plane while not closed. */
  onPassed?(self: ActorHandle<P>, who: number, ctx: GameContext): void;
  /** A level door accepted a crossing; clear or redirect toLevel before loading. */
  onTravel?(self: ActorHandle<P>, who: number, ctx: GameContext): void;
  /** Optional custom pickup callback. */
  onPickedUp?(self: ActorHandle<P>, who: number, ctx: GameContext): void;
  /** Exactly one component named root. */
  components: Record<string, ActorComponent>;
  /** Plain JSON-safe default properties. */
  props?: P;
  /**
   * Initial prefab overrides by component name, evaluated from instance props before spawn.
   * Keeps the declared component graph; use for assets, scale and body dimensions.
   */
  configureComponents?(
    props: P,
  ): Readonly<
    Record<string, Pick<PrefabSpec, 'asset' | 'character' | 'body' | 'scale'> & PlaceholderSpec>
  >;
  /** Initial tags. */
  tags?: readonly string[];
  /** Initial root hit points. */
  health?: number;
  /** Generate overlap events on volumes. */
  overlaps?: boolean;
  /** Seconds until destruction; zero means forever. */
  lifeSpan?: number;
  /** Copy external bookkeeping into JSON-safe state immediately before an actor snapshot. */
  saveState?(self: ActorHandle<P>): void;
  /** Rebuild external bookkeeping from state after all actor handles and ownership are restored. */
  restoreState?(self: ActorHandle<P>): void;
  /** Runs synchronously after spawn properties are applied. */
  construct?(self: ActorHandle<P>, ctx: GameContext): void;
  /** Runs at the beginning of the next actor step. */
  beginPlay?(self: ActorHandle<P>, ctx: GameContext): void;
  /** Authority and solo fixed-step update. */
  tick?(self: ActorHandle<P>, ctx: GameContext): void;
  /** Client cosmetic fixed-step update. */
  clientTick?(self: ActorHandle<P>, ctx: GameContext): void;
  /** Runs exactly once on authority destruction. */
  endPlay?(self: ActorHandle<P>, ctx: GameContext, reason: EndPlayReason): void;
  /** An eligible actor or player entered an overlap shape. */
  onBeginOverlap?(self: ActorHandle<P>, other: ActorOther, ctx: GameContext): void;
  /** An eligible actor or player exited an overlap shape. */
  onEndOverlap?(self: ActorHandle<P>, other: ActorOther, ctx: GameContext): void;
  /** A reporting blocking component received a contact. */
  onHit?(self: ActorHandle<P>, other: ActorOther, ctx: GameContext, contact: Contact): void;
  /** Receives damage before health is reduced. */
  onDamage?(self: ActorHandle<P>, amount: number, info: DamageInfo, ctx: GameContext): void;
  /** This actor became a seat's view target. */
  onBecomeViewTarget?(self: ActorHandle<P>, controller: ActorHandle, ctx: GameContext): void;
  /** This actor stopped being a seat's view target. */
  onEndViewTarget?(self: ActorHandle<P>, controller: ActorHandle, ctx: GameContext): void;
  /** Fill a reusable explicit eye view; true overrides component camera resolution. */
  calcCamera?(self: ActorHandle<P>, ctx: GameContext, out: CameraPOV): boolean;
  /** Override whether automatic component camera resolution is enabled. */
  hasActiveCameraComponent?(self: ActorHandle<P>, ctx: GameContext): boolean;
  /** Fill the eye pose; defaults to the actor root pose. */
  getEyesViewPoint?(self: ActorHandle<P>, ctx: GameContext, out: CameraPOV): void;
  /** This controller took a pawn. */
  onPossess?(self: ActorHandle<P>, pawn: number, ctx: GameContext): void;
  /** This controller let its pawn go. */
  onUnPossess?(self: ActorHandle<P>, pawn: number, ctx: GameContext): void;
  /** This pawn was taken by a controller. */
  possessedBy?(self: ActorHandle<P>, controller: ActorHandle, ctx: GameContext): void;
  /** This pawn's controller let it go. */
  unPossessed?(self: ActorHandle<P>, controller: ActorHandle, ctx: GameContext): void;
}
/**
 * A registered, validated actor definition.
 *
 * @example const cls = defineActor('Marker', { components: { root: scene() } });
 */
export interface ActorClass<P extends object = object> {
  /** Unique registry name. */
  readonly name: string;
  /** Declaration and hooks. */
  readonly spec: ActorSpec<P>;
  /** Component names sorted parent before child. */
  readonly order: readonly string[];
  /** Resolved prefab declarations, in component order. */
  readonly prefabs: Readonly<Record<string, PrefabDef & PlaceholderSpec>>;
}
/**
 * A live actor backed by ECS entities.
 *
 * @example const actor: ActorHandle = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
 */
export interface ActorHandle<P extends object = object> {
  /** JSON-safe instance state, included in actor snapshots. Allocate scratch separately. */
  readonly state: Record<string, unknown>;
  /** Root ECS entity. */
  readonly entity: number;
  /** Actor class. */
  readonly class: ActorClass<P>;
  /** Optional instance name. */
  readonly name: string;
  /** Mutable instance properties. */
  readonly props: P;
  /** False once destruction completes. */
  readonly alive: boolean;
  /** True after eight consecutive failing actor steps; rendering and collision continue. */
  readonly quarantined: boolean;
  /** Owning actor, if any. */
  readonly owner?: ActorHandle;
  /** Actor responsible for this spawn, if any. */
  readonly instigator?: ActorHandle;
  /** The level entry that placed this actor, when one did: an editor may write it back. */
  readonly source?: ActorSource;
  /** Travel lifetime; session actors join the keep-list. */
  readonly persist: 'level' | 'session';
  /** Actor-wide hidden state; component visibility remains independent. */
  readonly hidden: boolean;
  /** Hide or show all actor components without changing physics or ticking. */
  setHidden(hidden: boolean): void;
  /** Find a component entity; throws on unknown names. */
  component(name: string): number;
  /** Test an instance tag. */
  hasTag(tag: string): boolean;
  /** Add an instance tag once. */
  addTag(tag: string): void;
  /** Remove an instance tag. */
  removeTag(tag: string): void;
  /** Borrowed current world position; do not mutate. */
  readonly position: Readonly<Vec3>;
  /** Set world position and teleport any body. */
  setPosition(ctx: GameContext, value: Vec3): void;
  /** Borrowed current world quaternion; do not mutate. */
  readonly rotation: Readonly<Quat>;
  /** Set world quaternion and teleport any body. */
  setRotation(ctx: GameContext, value: Quat): void;
}
/**
 * Where a level file placed an actor: the level's name and the entry's index in
 * its `actors`. An actor with a source is one an editor may edit and write back;
 * an actor spawned from code has none.
 *
 * @example const source: ActorSource = { level: 'main', entry: 3 };
 */
export interface ActorSource {
  /** The level's name: the key in `defineGame({ levels })`, `'main'` for a bare `level`. */
  level: string;
  /** The entry's index in the level file's `actors`. */
  entry: number;
}

/**
 * Instance overrides used by spawnActor.
 *
 * @example const options: ActorSpawnOptions = { position: { x: 0, y: 0, z: 0 }, yaw: 90 };
 */
export interface ActorSpawnOptions<P extends object = Record<string, unknown>> {
  /** World root position. */
  position: Vec3;
  /** World quaternion; takes precedence over yaw. */
  rotation?: Quat;
  /** Degrees about +Y, zero faces +Z. */
  yaw?: number;
  /**
   * Root scale `[x, y, z]`. Attached components inherit it; a body does not
   * (a body has no scale), so a box or capsule keeps its authored dims.
   */
  scale?: readonly [number, number, number];
  /** The level entry this actor came from, when a level file placed it. */
  source?: ActorSource;
  /** Defaults to level: destroyed on travel. */
  persist?: 'level' | 'session';
  /** Override default properties. */
  props?: Partial<P>;
  /** Additional instance tags. */
  tags?: readonly string[];
  /** Owning actor. */
  owner?: ActorHandle;
  /** Actor responsible for this spawn. */
  instigator?: ActorHandle;
  /** Instance lookup name. */
  name?: string;
}
