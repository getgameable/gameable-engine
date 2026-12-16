import type { GameContext } from '../defineGame';
import { Transform as T, entityExists } from '../ecs';
import { getActiveRuntime, requireRuntime, ownsRealm } from '../state';
import { actorState } from './state';
import { visibility } from '../visibility';
import type { Quat, Vec3 } from '../types';
import { syncActorTransform } from './attachment';
import type {
  ActorClass,
  ActorHandle,
  ActorSource,
  ActorSpawnOptions,
  EndPlayReason,
} from './types';

/**
 * Runtime record and public ECS-backed handle. Allocated only on spawn/restore.
 *
 * @example const handle = new LiveActor(entity, cls, options, components);
 */
export class LiveActor<P extends object = Record<string, unknown>> implements ActorHandle<P> {
  private readonly runtime = requireRuntime();
  private readonly tables = actorState();
  private staleWarned = false;
  readonly state: Record<string, unknown> = {};
  id = 0;
  alive = true;
  begun = false;
  quarantined = false;
  consecutiveThrowingTicks = 0;
  threwThisTick = false;
  remaining = 0;
  pending: EndPlayReason | null = null;
  readonly shapes: Record<string, readonly number[]> = {};
  readonly tags: Set<string>;
  readonly name: string;
  /** The level entry that placed this actor, when one did: an editor may write it back. */
  readonly source?: ActorSource;
  readonly persist: 'level' | 'session';
  readonly props: P;
  owner?: ActorHandle;
  instigator?: ActorHandle;
  private readonly pos = { x: 0, y: 0, z: 0 };
  private readonly rot = { x: 0, y: 0, z: 0, w: 1 };
  readonly class: ActorClass<P>;
  constructor(
    readonly entity: number,
    cls: ActorClass<P>,
    opts: ActorSpawnOptions<P>,
    readonly components: Record<string, number>,
  ) {
    this.class = cls;
    Object.assign(this.pos, opts.position);
    if (opts.rotation) Object.assign(this.rot, opts.rotation);
    else {
      const angle = ((opts.yaw ?? 0) * Math.PI) / 360;
      this.rot.y = Math.sin(angle);
      this.rot.w = Math.cos(angle);
    }
    this.name = opts.name ?? '';
    this.persist = opts.persist ?? 'level';
    if (opts.source) this.source = Object.freeze({ ...opts.source });
    this.props = Object.assign(JSON.parse(JSON.stringify(cls.spec.props ?? {})) as P, opts.props);
    this.tags = new Set([...(cls.spec.tags ?? []), ...(opts.tags ?? [])]);
    this.owner = opts.owner;
    this.instigator = opts.instigator;
  }
  /**
   * Whether this handle still owns a live entity in the active guest.
   *
   * @param method Mutator name to report once when stale.
   * @param readOutsideGuest Allow reads while this guest still owns the realm.
   * @returns Whether the handle can access its entity.
   */
  usable(method?: string, readOutsideGuest = false): boolean {
    const valid =
      (getActiveRuntime() === this.runtime || (readOutsideGuest && getActiveRuntime() === null)) &&
      ownsRealm(this.runtime) &&
      this.alive &&
      !this.pending &&
      this.tables.byEntity.get(this.entity) === this &&
      entityExists(this.runtime.world, this.entity);
    if (!valid && method && !this.staleWarned) {
      this.staleWarned = true;
      this.runtime.host.log(
        'warn',
        `GAMEABLE_STALE_ACTOR: ${this.class.name} "${this.name}" was used after it was destroyed (${method})`,
      );
    }
    return valid;
  }
  /** Cache the final world transform before marking destruction pending. */
  rememberTransform(): void {
    if (!this.usable()) return;
    this.readTransform();
  }
  private readTransform(): void {
    this.pos.x = T.x[this.entity];
    this.pos.y = T.y[this.entity];
    this.pos.z = T.z[this.entity];
    this.rot.x = T.qx[this.entity];
    this.rot.y = T.qy[this.entity];
    this.rot.z = T.qz[this.entity];
    this.rot.w = T.qw[this.entity];
  }
  get hidden(): boolean {
    return this.usable(undefined, true) && (this.runtime.packer.hidden[this.entity] & 2) !== 0;
  }
  setHidden(hidden: boolean): void {
    if (this.usable('setHidden')) visibility.setHidden(this, hidden);
  }
  component(name: string): number {
    if (Object.hasOwn(this.components, name)) return this.components[name];
    if (!this.usable('component', true)) return 0;
    throw new Error(`Unknown actor component: ${name}`);
  }
  hasTag(tag: string): boolean {
    return this.tags.has(tag);
  }
  addTag(tag: string): void {
    if (this.usable('addTag')) this.tags.add(tag);
  }
  removeTag(tag: string): void {
    if (this.usable('removeTag')) this.tags.delete(tag);
  }
  get position(): Readonly<Vec3> {
    if (this.usable(undefined, true)) this.readTransform();
    return this.pos;
  }
  get rotation(): Readonly<Quat> {
    if (this.usable(undefined, true)) this.readTransform();
    return this.rot;
  }
  setPosition(_ctx: GameContext, value: Vec3): void {
    if (!this.usable('setPosition')) return;
    Object.assign(this.pos, value);
    T.x[this.entity] = value.x;
    T.y[this.entity] = value.y;
    T.z[this.entity] = value.z;
    syncActorTransform(this.entity);
  }
  setRotation(_ctx: GameContext, value: Quat): void {
    if (!this.usable('setRotation')) return;
    Object.assign(this.rot, value);
    T.qx[this.entity] = value.x;
    T.qy[this.entity] = value.y;
    T.qz[this.entity] = value.z;
    T.qw[this.entity] = value.w;
    syncActorTransform(this.entity);
  }
}
