import { physics } from '../physics';
import { characterMovementState } from '../actors/premade/components/characterMovementState';
import type { CollisionLayers, OverlapHit, RayHit, Vec3 } from '../types';
import type { Capsule, MoveQuery, Penetration, SweepHit } from './types';

/**
 * Adapt guest physics queries to the movement solver. Results are borrowed until the next call.
 * The guest supplies contact points rather than penetration normals; normals point from the contact
 * toward the closest capsule segment point, with a deterministic horizontal escape at zero distance.
 *
 * @param entity Mover entity to exclude from every probe.
 * @param capsule Radius and straight-section half height in metres.
 * @param mask Blocking layers, or all layers when omitted.
 * @returns Reusable query adapter.
 * @example const query = hostMoveQuery(player, { radius: 0.35, halfHeight: 0.55 });
 */
export function hostMoveQuery(entity: number, capsule: Capsule, mask?: CollisionLayers): MoveQuery {
  const identity = { x: 0, y: 0, z: 0, w: 1 };
  const diagonal = { x: 0, y: Math.sin(Math.PI / 8), z: 0, w: Math.cos(Math.PI / 8) };
  const extents = { x: 0, y: 0, z: 0 };
  const hit: SweepHit = {
    time: 1,
    distance: 0,
    normal: { x: 0, y: 0, z: 0 },
    point: { x: 0, y: 0, z: 0 },
    entity: 0,
    startPenetrating: false,
    depth: 0,
  };
  const pool: Penetration[] = Array.from({ length: 64 }, () => ({
    normal: { x: 0, y: 0, z: 0 },
    depth: 0,
    entity: 0,
  }));
  const contacts: Penetration[] = [];
  let hitBody = 0;
  /**
   * Copy borrowed guest hit data.
   *
   * @param raw Host hit.
   * @param length Travel length.
   * @returns Borrowed hit.
   */
  function result(raw: RayHit | null, length: number): SweepHit | null {
    if (!raw) return null;
    hitBody = raw.body;
    hit.time = length > 0 ? Math.max(0, Math.min(1, raw.distance / length)) : 0;
    hit.distance = raw.distance;
    Object.assign(hit.normal, raw.normal);
    Object.assign(hit.point, raw.point);
    hit.entity = raw.entity;
    hit.isPawn = characterMovementState(raw.entity) !== undefined;
    hit.startPenetrating = false;
    hit.depth = 0;
    return hit;
  }
  /**
   * Mark a zero-distance sweep from its matching starting contact.
   *
   * @param overlaps Borrowed starting contacts.
   */
  function startingContact(overlaps: readonly OverlapHit[]): void {
    for (let i = 0; i < overlaps.length; i++) {
      const contact = overlaps[i];
      if (contact.body !== hitBody || contact.entity !== hit.entity || contact.depth <= hit.depth)
        continue;
      hit.startPenetrating = true;
      hit.depth = contact.depth;
    }
  }
  /**
   * Sweep a capsule.
   *
   * @param p Centre.
   * @param d Displacement.
   * @param c Dimensions.
   * @returns Borrowed hit.
   */
  function cast(p: Vec3, d: Vec3, c: Capsule): SweepHit | null {
    const length = Math.hypot(d.x, d.y, d.z);
    const found = result(
      physics.capsuleCast(p, c.radius, c.halfHeight, identity, d, length, mask, entity),
      length,
    );
    if (found && found.distance <= 1e-4) {
      startingContact(
        physics.overlapCapsule(p, c.radius, c.halfHeight, identity, pool.length, mask, entity),
      );
    }
    return found;
  }
  return {
    sweep(p, d) {
      return cast(p, d, capsule);
    },
    sweepCapsule: cast,
    raycast(p, d) {
      const length = Math.hypot(d.x, d.y, d.z);
      return result(physics.raycast(p, d, length, mask, entity), length);
    },
    sweepFloorBox(p, d, radius, halfHeight, rotated) {
      extents.x = extents.z = Math.SQRT1_2 * radius;
      extents.y = halfHeight;
      const length = Math.hypot(d.x, d.y, d.z);
      const found = result(
        physics.boxCast(p, extents, rotated ? diagonal : identity, d, length, mask, entity),
        length,
      );
      if (found && found.distance <= 1e-4) {
        startingContact(
          physics.overlapBox(p, extents, rotated ? diagonal : identity, pool.length, mask, entity),
        );
      }
      return found;
    },
    overlap(p, inflation = 0) {
      const raw = physics.overlapCapsule(
        p,
        capsule.radius + inflation,
        capsule.halfHeight,
        identity,
        pool.length,
        mask,
        entity,
      );
      let count = 0;
      for (let i = 0; i < raw.length && count < pool.length; i++) {
        const r = raw[i];
        if (r.entity === entity || r.depth <= 0) continue;
        const c = pool[count];
        const segmentY = Math.max(
          p.y - capsule.halfHeight,
          Math.min(p.y + capsule.halfHeight, r.point.y),
        );
        const x = p.x - r.point.x,
          y = segmentY - r.point.y,
          z = p.z - r.point.z;
        const length = Math.hypot(x, y, z);
        c.normal.x = length > 1e-8 ? x / length : 1;
        c.normal.y = length > 1e-8 ? y / length : 0;
        c.normal.z = length > 1e-8 ? z / length : 0;
        c.depth = r.depth;
        c.entity = r.entity;
        c.isPawn = characterMovementState(r.entity) !== undefined;
        contacts[count++] = c;
      }
      contacts.length = count;
      return contacts;
    },
  };
}
