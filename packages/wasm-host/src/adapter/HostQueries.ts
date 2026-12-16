/**
 * The synchronous half of `HostApi`: physics queries and manifest lookups.
 *
 * Shared by the page's `createEngineHost` and the server's `createServerHost`,
 * so a raycast a guest makes on the authority answers exactly what the same
 * raycast answers in the browser. Neither host owns anything this class does
 * not: they differ only in where the physics world, the body-to-entity map and
 * the asset registry come from.
 *
 * **No allocation on the query path.** Every hit is a pooled record, valid
 * until the next call of the same query; the guest copies what it needs before
 * it returns.
 */
import type { AssetRegistry } from '@gameable/assets';
import type { PhysicsService, QueryShape as PhysicsQueryShape } from '@gameable/physics-jolt';
import type {
  AssetDesc,
  AssetId,
  HostApi,
  LogLevel,
  OverlapHit,
  QueryFilter,
  QueryShape,
  Quat,
  RayHit,
  RayQuery,
  Vec3,
} from '@gameable/sdk';

import { emitDiagnostic } from './diagnostic';
import { layerBits } from './bodyShapes';

type NativeQueryFilter = NonNullable<Parameters<PhysicsService['castShape']>[6]>;
import { newRayHit, RayCaster } from './RayCaster';

/** The physics world, or a resolver for one that may not exist yet. */
export type PhysicsSource = PhysicsService | (() => PhysicsService | null);

/**
 * The diagnostic code of a guest log line. The guest's own wording is left as it is, because
 * other readers match it (the game API's boot check, the sandbox's fall detection); the code
 * is derived here instead. A line that already starts with a GAMEABLE_* code keeps it.
 *
 * @param message The guest's log line.
 * @returns A GAMEABLE_* code.
 */
export function guestLogCode(message: string): string {
  const leading = /^GAMEABLE_[A-Z_]+(?=\W|$)/.exec(message)?.[0];
  if (leading) return leading;
  if (/^\[physics\] .* fell out of the world/.test(message)) return 'GAMEABLE_FELL_OUT_OF_WORLD';
  if (/^\[level\] .* has no floor/.test(message)) return 'GAMEABLE_NO_FLOOR';
  if (/^asset ".*" is not in the manifest/.test(message)) return 'GAMEABLE_UNKNOWN_ASSET';
  if (/ threw: /.test(message)) return 'GAMEABLE_GUEST_THREW';
  return 'GAMEABLE_GUEST_LOG';
}

/** Options accepted by `HostQueries`. */
export interface HostQueriesOptions {
  /** Root body for an entity exclusion; unknown entities return undefined. */
  bodyOfEntity?: (entity: number) => number | undefined;
  /** Deterministic run seed. Defaults to `0x5eed1234`. */
  seed?: number;
  /** Replaces guest console output (default: `[game]` prefix); warnings and errors still emit diagnostics. */
  log?: (level: string, message: string) => void;
  /** Most hits an `overlap-sphere` may return in one call. Defaults to 64. */
  maxOverlaps?: number;
}

/**
 * The default log sink: the console, with the guest's lines marked.
 *
 * @param level Log level.
 * @param message The line.
 */
function consoleLog(level: string, message: string): void {
  const line = `[game] ${message}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

/**
 * The synchronous `HostApi`, over a physics world, a body map and a registry.
 *
 * Internal to the package: the page reaches it through `createEngineHost`, a
 * server through `createServerHost` from `gameable/host/server`.
 *
 * @example
 * ```ts
 * import { HostQueries } from './HostQueries';
 *
 * const host = new HostQueries(physics, (body) => adapter.entityOfBody(body), engine.assets, {
 *   seed: 1,
 * });
 * const hit = host.raycast({ x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 }, 10, filter);
 * ```
 */
export class HostQueries implements HostApi {
  private readonly source: PhysicsSource;
  private readonly entityOfBody: (body: number) => number;
  private readonly assets: AssetRegistry;
  private readonly seedValue: number;
  private readonly logSink: (level: string, message: string) => void;
  /** The physics world once resolved; a null answer is asked again next time. */
  private resolvedWorld: PhysicsService | null = null;
  private readonly overlapIds: Uint32Array;
  private readonly overlapContacts: Float64Array;
  private readonly overlapPoints: Float64Array;
  private readonly bounds = new Float32Array(13);
  private readonly queryPosition: [number, number, number] = [0, 0, 0];
  private readonly queryRotation: [number, number, number, number] = [0, 0, 0, 1];
  private readonly queryDirection: [number, number, number] = [0, 0, 0];
  private readonly queryBox: [number, number, number] = [0, 0, 0];
  private readonly shapes = {
    box: { kind: 'box' as const, halfExtents: this.queryBox },
    sphere: { kind: 'sphere' as const, radius: 0 },
    capsule: { kind: 'capsule' as const, radius: 0, halfHeight: 0 },
    cylinder: { kind: 'cylinder' as const, radius: 0, halfHeight: 0 },
  };
  private warnedQueryShape = false;
  private readonly shapeHit = newRayHit();
  private excludedEntity = 0;
  private readonly nativeFilter: NativeQueryFilter = {
    ignoreInitialSeparating: true,
    acceptBody: (body) =>
      this.excludedEntity === 0 || this.entityOfBody(body) !== this.excludedEntity,
  };
  private readonly bodyOfEntity: HostQueriesOptions['bodyOfEntity'];
  private readonly shapeOverlapPool: OverlapHit[] = [];
  private readonly shapeOverlapOut: OverlapHit[] = [];
  /** The single-ray caster, with its one reused hit record. */
  private readonly rays: RayCaster;
  /** Centre handed to the physics module, reused every overlap. */
  private readonly center: [number, number, number] = [0, 0, 0];
  /** Pooled `raycast-batch` results and the array they are returned in. */
  private readonly batchHits: RayHit[] = [];
  private readonly batchOut: (RayHit | null)[] = [];
  /** Pooled `overlap-sphere` results, on the same "until the next call" terms. */
  private readonly overlapPool: OverlapHit[] = [];
  private readonly overlapOut: OverlapHit[] = [];

  /**
   * @param physics The physics world, or a resolver called until it answers.
   * @param entityOfBody The body-to-entity map hits report through.
   * @param assets The registry `resolveId` and `describe` read.
   * @param options Seed, log sink and query capacity.
   */
  constructor(
    physics: PhysicsSource,
    entityOfBody: (body: number) => number,
    assets: AssetRegistry,
    options: HostQueriesOptions = {},
  ) {
    this.source = physics;
    this.entityOfBody = entityOfBody;
    this.bodyOfEntity = options.bodyOfEntity;
    this.rays = new RayCaster(entityOfBody, options.bodyOfEntity);
    this.assets = assets;
    this.seedValue = options.seed ?? 0x5eed1234;
    this.logSink = options.log ?? consoleLog;
    this.overlapIds = new Uint32Array(options.maxOverlaps ?? 64);
    this.overlapContacts = new Float64Array(this.overlapIds.length * 5);
    this.overlapPoints = new Float64Array(this.overlapIds.length * 3);
    for (let i = 0; i < this.overlapIds.length; i += 1) {
      this.shapeOverlapPool.push({ body: 0, entity: 0, point: { x: 0, y: 0, z: 0 }, depth: 0 });
    }
  }

  log(level: LogLevel, message: string): void {
    if (level === 'warn' || level === 'error') {
      emitDiagnostic({
        code: /^GAMEABLE_[A-Z_]+\b/.exec(message)?.[0] ?? 'GAMEABLE_GUEST_LOG',
        severity: level === 'warn' ? 'warning' : 'error',
        phase: message.startsWith('GAMEABLE_SAVE_') ? 'runtime' : 'guest',
        source: '@gameable/sdk (guest)',
        message,
      });
    }
    this.logSink(level, message);
  }

  seed(): number {
    return this.seedValue;
  }

  nowMs(): number {
    return performance.now();
  }

  raycast(origin: Vec3, direction: Vec3, maxDistance: number, filter: QueryFilter): RayHit | null {
    const live = this.physicsWorld();
    return live === null ? null : this.rays.cast(live, origin, direction, maxDistance, filter);
  }

  raycastBatch(rays: readonly RayQuery[]): readonly (RayHit | null)[] {
    // One round trip on the wire; the queries themselves are still one each.
    const out = this.batchOut;
    out.length = 0;
    const live = this.physicsWorld();
    for (let i = 0; i < rays.length; i += 1) {
      const ray = rays[i];
      const found =
        live === null
          ? null
          : this.rays.cast(live, ray.origin, ray.direction, ray.maxDistance, ray.filter);
      if (found === null) {
        out.push(null);
        continue;
      }
      let slot = this.batchHits[i] as RayHit | undefined;
      if (slot === undefined) {
        slot = newRayHit();
        this.batchHits[i] = slot;
      }
      // `cast` returns the one shared record, so each result is copied into
      // its own pooled slot before the next ray overwrites it.
      slot.body = found.body;
      slot.entity = found.entity;
      slot.point.x = found.point.x;
      slot.point.y = found.point.y;
      slot.point.z = found.point.z;
      slot.normal.x = found.normal.x;
      slot.normal.y = found.normal.y;
      slot.normal.z = found.normal.z;
      slot.distance = found.distance;
      out.push(slot);
    }
    return out;
  }

  /**
   * Read a joint in boundary units.
   *
   * @param joint The joint.
   * @param axis The axis.
   * @returns The result, or a miss when nothing is found.
   */
  jointValue(joint: number, axis: number): number | null {
    return this.physicsWorld()?.jointValue(joint, axis) ?? null;
  }

  // The WIT shape-kind enum is wider than the SDK's query-only union.
  private queryShape(shape: { kind: string; halfExtents: Vec3 }): PhysicsQueryShape | null {
    if (
      shape.kind !== 'box' &&
      shape.kind !== 'sphere' &&
      shape.kind !== 'capsule' &&
      shape.kind !== 'cylinder'
    ) {
      if (!this.warnedQueryShape) {
        this.warnedQueryShape = true;
        this.logSink(
          'warn',
          'Unsupported query-shape kind; expected box, sphere, capsule or cylinder',
        );
      }
      return null;
    }
    const dims = shape.halfExtents;
    if (shape.kind === 'box') {
      this.queryBox[0] = dims.x;
      this.queryBox[1] = dims.y;
      this.queryBox[2] = dims.z;
      return this.shapes.box;
    }
    const out = this.shapes[shape.kind];
    out.radius = dims.x;
    if ('halfHeight' in out) out.halfHeight = dims.y;
    return out;
  }

  private queryFilter(filter: QueryFilter): NativeQueryFilter {
    const native = this.nativeFilter;
    this.excludedEntity = filter.excludeEntity ?? 0;
    native.ignoreBody =
      filter.excludeBody ??
      (filter.excludeEntity ? this.bodyOfEntity?.(filter.excludeEntity) : undefined);
    native.ignoreSensors = filter.solidOnly;
    return native;
  }

  private orient(rotation: Quat): void {
    this.queryRotation[0] = rotation.x;
    this.queryRotation[1] = rotation.y;
    this.queryRotation[2] = rotation.z;
    this.queryRotation[3] = rotation.w;
  }

  /**
   * Sweep a cached primitive, filtering every body owned by the excluded entity.
   * Retry only for physics implementations that do not apply the native filter.
   *
   * @param shape The shape.
   * @param position The position.
   * @param rotation The rotation.
   * @param direction The direction.
   * @param maxDistance The maxDistance.
   * @param filter The filter.
   * @returns The result, or a miss when nothing is found.
   */
  shapeCast(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    direction: Vec3,
    maxDistance: number,
    filter: QueryFilter,
  ): RayHit | null {
    const query = this.queryShape(shape);
    if (query === null) return null;
    const live = this.physicsWorld();
    if (live === null) return null;
    this.orient(rotation);
    const p = this.queryPosition;
    const d = this.queryDirection;
    const length = Math.hypot(direction.x, direction.y, direction.z);
    if (length === 0 || maxDistance <= 0) return null;
    d[0] = direction.x / length;
    d[1] = direction.y / length;
    d[2] = direction.z / length;
    p[0] = position.x;
    p[1] = position.y;
    p[2] = position.z;
    const nativeFilter = this.queryFilter(filter);
    let travelled = 0;
    for (let attempt = 0; attempt <= 3 && travelled < maxDistance; attempt += 1) {
      const found = live.castShape(
        query,
        p,
        this.queryRotation,
        d,
        maxDistance - travelled,
        layerBits(filter.layers),
        nativeFilter,
      );
      if (found === null) return null;
      const entity = this.entityOfBody(found.body);
      if (
        filter.excludeBody !== found.body &&
        !(
          filter.excludeEntity !== undefined &&
          filter.excludeEntity !== 0 &&
          filter.excludeEntity === entity
        )
      ) {
        const hit = this.shapeHit;
        hit.body = found.body;
        hit.entity = entity;
        hit.point.x = found.px;
        hit.point.y = found.py;
        hit.point.z = found.pz;
        hit.normal.x = found.nx;
        hit.normal.y = found.ny;
        hit.normal.z = found.nz;
        hit.distance = travelled + found.distance;
        return hit;
      }
      const step = found.distance + 1e-3;
      travelled += step;
      p[0] += d[0] * step;
      p[1] += d[1] * step;
      p[2] += d[2] * step;
    }
    return null;
  }

  /**
   * Overlap a cached primitive; report each body's deepest contact point on the other body
   * and real penetration depth. Fall back to its bounds centre only without a contact.
   *
   * @param shape The shape.
   * @param position The position.
   * @param rotation The rotation.
   * @param filter The filter.
   * @param maxResults The maxResults.
   * @returns The result, or a miss when nothing is found.
   */
  overlapShape(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    filter: QueryFilter,
    maxResults: number,
  ): readonly OverlapHit[] {
    const out = this.shapeOverlapOut;
    out.length = 0;
    const query = this.queryShape(shape);
    if (query === null) return out;
    const live = this.physicsWorld();
    if (live === null || maxResults <= 0) return out;
    this.orient(rotation);
    const p = this.queryPosition;
    p[0] = position.x;
    p[1] = position.y;
    p[2] = position.z;
    const ids = this.overlapIds;
    const count = Math.min(
      live.overlapShapeInto(query, p, this.queryRotation, layerBits(filter.layers), ids),
      ids.length,
    );
    const contacts = this.overlapContacts;
    const points = this.overlapPoints;
    const contactCount = Math.min(
      live.overlapShapeContactsInto(
        query,
        p,
        this.queryRotation,
        layerBits(filter.layers),
        contacts,
        this.queryFilter(filter),
        points,
      ),
      contacts.length / 5,
    );
    for (let i = 0; i < count && out.length < maxResults; i += 1) {
      const body = ids[i];
      const entity = this.entityOfBody(body);
      if (
        filter.excludeBody === body ||
        (filter.excludeEntity !== undefined &&
          filter.excludeEntity !== 0 &&
          filter.excludeEntity === entity)
      )
        continue;
      let px = position.x;
      let py = position.y;
      let pz = position.z;
      if (live.readBodyBounds(body, this.bounds, 0)) {
        px = this.bounds[6];
        py = this.bounds[7];
        pz = this.bounds[8];
      }
      const index = out.length;
      const slot = this.shapeOverlapPool[index];
      slot.body = body;
      slot.entity = entity;
      slot.point.x = px;
      slot.point.y = py;
      slot.point.z = pz;
      slot.depth = 0;
      for (let j = 0; j < contactCount; j += 1) {
        const offset = j * 5;
        if (contacts[offset] !== body || contacts[offset + 4] <= slot.depth) continue;
        slot.depth = contacts[offset + 4];
        slot.point.x = points[j * 3];
        slot.point.y = points[j * 3 + 1];
        slot.point.z = points[j * 3 + 2];
      }
      out.push(slot);
    }
    return out;
  }

  overlapSphere(
    center: Vec3,
    radius: number,
    filter: QueryFilter,
    maxResults: number,
  ): readonly OverlapHit[] {
    const out = this.overlapOut;
    out.length = 0;
    const live = this.physicsWorld();
    if (live === null) return out;
    const ids = this.overlapIds;
    const bounds = this.bounds;
    this.center[0] = center.x;
    this.center[1] = center.y;
    this.center[2] = center.z;
    const found = live.overlapSphereInto(this.center, radius, layerBits(filter.layers), ids);
    const limit = Math.min(found, maxResults, ids.length);
    for (let i = 0; i < limit; i += 1) {
      const body = ids[i];
      const entity = this.entityOfBody(body);
      if (filter.excludeBody === body) continue;
      if (filter.excludeEntity !== undefined && filter.excludeEntity !== 0) {
        if (filter.excludeEntity === entity) continue;
      }
      // The physics module reports ids, not points; the body's own origin is
      // the useful answer for the gameplay code that asks.
      let px = center.x;
      let py = center.y;
      let pz = center.z;
      if (live.readBodyBounds(body, bounds, 0)) {
        px = bounds[6];
        py = bounds[7];
        pz = bounds[8];
      }
      const depth = Math.max(0, radius - Math.hypot(px - center.x, py - center.y, pz - center.z));
      const index = out.length;
      let slot = this.overlapPool[index] as OverlapHit | undefined;
      if (slot === undefined) {
        slot = { body: 0, entity: 0, point: { x: 0, y: 0, z: 0 }, depth: 0 };
        this.overlapPool[index] = slot;
      }
      slot.body = body;
      slot.entity = entity;
      slot.point.x = px;
      slot.point.y = py;
      slot.point.z = pz;
      slot.depth = depth;
      out.push(slot);
    }
    return out;
  }

  resolveId(name: string): AssetId {
    return this.assets.resolve(name);
  }

  describe(id: AssetId): AssetDesc | undefined {
    const assets = this.assets;
    const name = assets.idOf(id);
    if (name === undefined) return undefined;
    const entry = assets.entry(name);
    if (entry === undefined) return undefined;
    return {
      id,
      name,
      kind: entry.type,
      tags: entry.tags ?? [],
      ready: assets.get(name) !== undefined,
      hasCollider: entry.collider !== undefined,
      rig: entry.rig?.backend,
    };
  }

  /**
   * The physics world, resolved lazily so a page can build its host before boot.
   *
   * @returns The service, or null when physics is not registered.
   */
  private physicsWorld(): PhysicsService | null {
    const source = this.source;
    if (typeof source !== 'function') return source;
    this.resolvedWorld ??= source();
    return this.resolvedWorld;
  }
}
