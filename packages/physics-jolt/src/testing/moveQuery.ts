import type { PhysicsWorld, QueryShape, RayHit } from '../world.js';
import type { ShapeQueryFilter } from '../queryFilter.js';

interface Vector {
  x: number;
  y: number;
  z: number;
}
interface Capsule {
  radius: number;
  halfHeight: number;
}
interface Surface {
  isPawn?: boolean;
  canStepUp?: boolean;
  walkableFloorZ?: number;
}
interface Contact {
  isPawn?: boolean;
  normal: Vector;
  depth: number;
  entity: number;
}
interface Hit extends Contact {
  canStepUp?: boolean;
  walkableFloorZ?: number;
  impactNormal: Vector;
  time: number;
  distance: number;
  point: Vector;
  startPenetrating: boolean;
}
interface Query {
  sweep(from: Vector, delta: Vector): Hit | null;
  overlap(at: Vector, inflation?: number): readonly Contact[];
  sweepCapsule(from: Vector, delta: Vector, capsule: Capsule): Hit | null;
  raycast(from: Vector, delta: Vector): Hit | null;
  sweepFloorBox(
    from: Vector,
    delta: Vector,
    radius: number,
    halfHeight: number,
    rotated: boolean,
  ): Hit | null;
}
/**
 * Construct a structural movement adapter; no SDK dependency. Records are borrowed until the next call.
 * Mask selects blocking layers; layer optionally enforces the target's reciprocal response mask.
 * Sensors and self are excluded before choosing the first blocking sweep contact.
 *
 * @param world Real Jolt world.
 * @param capsule Cylinder half-height and radius in metres.
 * @param options Blocking mask, optional self id and mover layer.
 * @param options.mask Optional mask value.
 * @param options.ignoreBody Optional ignoreBody value.
 * @param options.layer Optional layer value.
 * @param options.surfaces Optional cached pawn, slope and stepping metadata.
 * @returns Reusable query adapter for one mover.
 * @example
 * const query = joltMoveQuery(world, {radius:0.35,halfHeight:0.55}, {mask:0xffff,ignoreBody:100,layer:4});
 * const hit = query.sweep({x:0,y:2,z:0}, {x:0,y:-1,z:0});
 */
export function joltMoveQuery(
  world: PhysicsWorld,
  capsule: Capsule,
  options: {
    mask: number;
    ignoreBody?: number;
    layer?: number;
    surfaces?: ReadonlyMap<number, Surface>;
  },
): Query {
  const position: [number, number, number] = [0, 0, 0],
    direction: [number, number, number] = [0, 0, 0];
  const rotation = [0, 0, 0, 1] as const;
  const rotated = [0, Math.sin(Math.PI / 8), 0, Math.cos(Math.PI / 8)] as const;
  const shape: Extract<QueryShape, { kind: 'capsule' }> = {
    kind: 'capsule',
    radius: capsule.radius,
    halfHeight: capsule.halfHeight,
  };
  const box: QueryShape = { kind: 'box', halfExtents: [1, 1, 1] };
  const extents = box.halfExtents as [number, number, number];
  const filter: ShapeQueryFilter = {
    ignoreBody: options.ignoreBody,
    ignoreSensors: true,
    layer: options.layer,
    ignoreInitialSeparating: true,
  };
  const hit: Hit = {
    impactNormal: { x: 0, y: 0, z: 0 },
    time: 1,
    distance: 0,
    normal: { x: 0, y: 0, z: 0 },
    point: { x: 0, y: 0, z: 0 },
    entity: 0,
    startPenetrating: false,
    depth: 0,
  };
  let packed = new Float64Array(64 * 5);
  const pool: Contact[] = Array.from({ length: 64 }, () => ({
    normal: { x: 0, y: 0, z: 0 },
    depth: 0,
    entity: 0,
  }));
  const contacts: Contact[] = [];
  /**
   * Fill the reusable Jolt query origin.
   *
   * @param p Mutable capsule centre in metres.
   *
   * @example origin({x:0,y:1,z:0});
   */
  function origin(p: Vector): void {
    position[0] = p.x;
    position[1] = p.y;
    position[2] = p.z;
  }
  /**
   * Copy a borrowed Jolt result into reusable adapter storage.
   *
   * @param raw Borrowed Jolt hit record.
   *
   * @param length Total requested sweep distance.
   *
   * @returns Computed result; caller owns or borrows it as described above.
   *
   * @example const hit = result(raw, 1);
   */
  function result(raw: RayHit | null, length: number): Hit | null {
    if (!raw) return null;
    hit.time = length > 0 ? raw.distance / length : 0;
    hit.distance = raw.distance;
    hit.normal.x = raw.nx;
    hit.normal.y = raw.ny;
    hit.normal.z = raw.nz;
    hit.point.x = raw.px;
    hit.point.y = raw.py;
    hit.point.z = raw.pz;
    hit.impactNormal.x = raw.impactNx ?? raw.nx;
    hit.impactNormal.y = raw.impactNy ?? raw.ny;
    hit.impactNormal.z = raw.impactNz ?? raw.nz;
    const surface = options.surfaces?.get(raw.body);
    hit.isPawn = surface?.isPawn;
    hit.canStepUp = surface?.canStepUp;
    hit.walkableFloorZ = surface?.walkableFloorZ;
    hit.entity = raw.body;
    hit.startPenetrating = raw.startPenetrating ?? false;
    hit.depth = raw.depth ?? 0;
    return hit;
  }
  /**
   * Sweep one requested capsule without allocating query vectors.
   *
   * @param p Mutable capsule centre in metres.
   *
   * @param d Requested displacement in metres.
   *
   * @param dimensions Capsule dimensions for this probe.
   *
   * @returns Computed result; caller owns or borrows it as described above.
   *
   * @example const hit = cast(position, delta, capsule);
   */
  function cast(p: Vector, d: Vector, dimensions: Capsule): Hit | null {
    origin(p);
    direction[0] = d.x;
    direction[1] = d.y;
    direction[2] = d.z;
    shape.radius = dimensions.radius;
    shape.halfHeight = dimensions.halfHeight;
    const length = Math.hypot(d.x, d.y, d.z);
    return result(
      world.castShape(shape, position, rotation, direction, length, options.mask, filter),
      length,
    );
  }
  return {
    sweep(p, d) {
      return cast(p, d, capsule);
    },
    sweepCapsule(p, d, c) {
      return cast(p, d, c);
    },
    raycast(p, d) {
      origin(p);
      direction[0] = d.x;
      direction[1] = d.y;
      direction[2] = d.z;
      const length = Math.hypot(d.x, d.y, d.z);
      return result(world.raycast(position, direction, length, options.mask, filter), length);
    },
    sweepFloorBox(p, d, radius, halfHeight, diagonal) {
      origin(p);
      direction[0] = d.x;
      direction[1] = d.y;
      direction[2] = d.z;
      extents[0] = extents[2] = Math.SQRT1_2 * radius;
      extents[1] = halfHeight;
      const length = Math.hypot(d.x, d.y, d.z);
      return result(
        world.castShape(
          box,
          position,
          diagonal ? rotated : rotation,
          direction,
          length,
          options.mask,
          filter,
        ),
        length,
      );
    },
    overlap(p, inflation = 0) {
      origin(p);
      shape.radius = capsule.radius + inflation;
      shape.halfHeight = capsule.halfHeight;
      let count = world.overlapShapeContactsInto(
        shape,
        position,
        rotation,
        options.mask,
        packed,
        filter,
      );
      if (count > pool.length) {
        packed = new Float64Array(count * 5);
        while (pool.length < count)
          pool.push({ normal: { x: 0, y: 0, z: 0 }, depth: 0, entity: 0 });
        count = world.overlapShapeContactsInto(
          shape,
          position,
          rotation,
          options.mask,
          packed,
          filter,
        );
      }
      contacts.length = count;
      for (let i = 0; i < count; i++) {
        const c = pool[i],
          offset = i * 5;
        c.entity = packed[offset];
        c.isPawn = options.surfaces?.get(c.entity)?.isPawn;
        c.normal.x = packed[offset + 1];
        c.normal.y = packed[offset + 2];
        c.normal.z = packed[offset + 3];
        c.depth = packed[offset + 4];
        contacts[i] = c;
      }
      return contacts;
    },
  };
}
