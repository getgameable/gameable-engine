import type { GameContext } from '../defineGame';
import { getMaxEntities, Transform, Velocity } from '../ecs';
import { faceToward } from '../facing';
import {
  AgentState,
  type CrowdAgentOptions,
  type CrowdOptions,
  type FlowField,
  type NavPoint,
  type NavQuery,
} from './types';

/**
 * A fixed-capacity crowd. Live slots are visited in ascending order; removing
 * an agent leaves a hole, reused by the next add. Queries write caller-owned storage.
 *
 * @example
 * ```ts
 * import { createCrowd, createNavGrid, type Crowd } from 'gameable';
 * const nav = createNavGrid({ min: [-10, -10], max: [10, 10] });
 * nav.buildFlat();
 * const crowd: Crowd = createCrowd(nav);
 * crowd.add(1);
 * crowd.moveTo(1, 5, 5);
 * crowd.step(1 / 60);
 * ```
 */
export interface Crowd {
  /** Number of live agents. */
  readonly count: number;
  /**
   * Add an entity with optional agent tuning.
   *
   * @param entity Entity id.
   * @param options Agent tuning.
   * @returns False if full, invalid or present.
   */
  add(entity: number, options?: CrowdAgentOptions): boolean;
  /**
   * Remove an entity from the crowd.
   *
   * @param entity Entity to remove.
   * @returns Nothing.
   */
  remove(entity: number): void;
  /**
   * Check whether an entity belongs to this crowd.
   *
   * @param entity Entity id.
   * @returns Whether it belongs to this crowd.
   */
  has(entity: number): boolean;
  /**
   * Set an agent's simulated position.
   *
   * @param entity Entity id.
   * @param x World x.
   * @param z World z.
   * @returns Nothing.
   */
  setPosition(entity: number, x: number, z: number): void;
  /**
   * Read an agent's simulated position.
   *
   * @param entity Entity id.
   * @param out Position destination.
   * @returns Whether found.
   */
  position(entity: number, out: NavPoint): boolean;
  /**
   * Read an agent's simulated velocity.
   *
   * @param entity Entity id.
   * @param out Velocity destination.
   * @returns Whether found.
   */
  velocity(entity: number, out: NavPoint): boolean;
  /**
   * Plan a path towards a goal.
   *
   * @param entity Entity id.
   * @param x Goal x.
   * @param z Goal z.
   * @returns Whether a path exists.
   */
  moveTo(entity: number, x: number, z: number): boolean;
  /**
   * Follow a shared navigation field.
   *
   * @param entity Entity id.
   * @param field Shared navigation field.
   * @returns Nothing.
   */
  follow(entity: number, field: FlowField): void;
  /**
   * Stop an agent and let it decelerate.
   *
   * @param entity Entity id.
   * @returns Nothing; becomes Idle and decelerates.
   */
  stop(entity: number): void;
  /**
   * Read an agent's current state.
   *
   * @param entity Entity id.
   * @returns Current state, or Idle for unknown entities.
   */
  state(entity: number): AgentState;
  /**
   * Advance the crowd simulation.
   *
   * @param dt Elapsed seconds; nonpositive values do nothing.
   * @returns Nothing.
   */
  step(dt: number): void;
  /**
   * Read transforms and apply movement and facing.
   *
   * @param ctx Frame context; reads Transform and applies velocity and facing.
   * @returns Nothing.
   */
  update(ctx: GameContext): void;
}

/**
 * Construct deterministic, allocation-free crowd simulation in the guest.
 * Navigation queries must also honour their allocation-free contract.
 *
 * @param nav Navigation queries over walkable ground.
 * @param options Capacity, avoidance and application settings.
 * @returns A crowd with all storage reserved at construction.
 * @example
 * ```ts
 * import { createNavGrid, createCrowd } from 'gameable';
 * const nav = createNavGrid({ min: [-10, -10], max: [10, 10] });
 * nav.buildFlat();
 * const crowd = createCrowd(nav, { maxAgents: 50 });
 * crowd.add(1);
 * crowd.setPosition(1, -5, 0);
 * crowd.moveTo(1, 5, 0);
 * crowd.step(1 / 60);
 * ```
 */
export function createCrowd(nav: NavQuery, options: CrowdOptions = {}): Crowd {
  const capacity = Math.max(1, Math.floor(options.maxAgents ?? 128));
  const maxPoints = Math.max(2, Math.floor(options.maxPathPoints ?? 64));
  const range = Math.max(0.001, options.neighbourRadius ?? 3);
  const horizon = Math.max(0, options.timeHorizon ?? 2);
  const slots = new Int32Array(getMaxEntities()).fill(-1);
  const entities = new Int32Array(capacity).fill(-1);
  const px = new Float32Array(capacity);
  const pz = new Float32Array(capacity);
  const vx = new Float32Array(capacity);
  const vz = new Float32Array(capacity);
  const nextVx = new Float32Array(capacity);
  const nextVz = new Float32Array(capacity);
  const radius = new Float32Array(capacity);
  const speed = new Float32Array(capacity);
  const accel = new Float32Array(capacity);
  const arrive = new Float32Array(capacity);
  const goalX = new Float32Array(capacity);
  const goalZ = new Float32Array(capacity);
  const timers = new Float32Array(capacity);
  const states = new Uint8Array(capacity);
  const modes = new Uint8Array(capacity);
  const counts = new Int32Array(capacity);
  const corners = new Int32Array(capacity);
  const paths = new Float32Array(capacity * maxPoints * 3);
  const pathViews: Float32Array[] = new Array<Float32Array>(capacity);
  const fields = new Array<FlowField | null>(capacity).fill(null);
  for (let i = 0; i < capacity; i += 1) {
    pathViews[i] = paths.subarray(i * maxPoints * 3, (i + 1) * maxPoints * 3);
  }
  const buckets = capacity * 4 + 1;
  const head = new Int32Array(buckets);
  const next = new Int32Array(capacity);
  const cellBucket = new Int32Array(capacity);
  const neighbours = new Int32Array(capacity * 9);
  const neighbourStart = new Int32Array(buckets);
  const neighbourEnd = new Int32Array(buckets);
  const cellX = new Float64Array(capacity);
  const cellZ = new Float64Array(capacity);
  const scratch: NavPoint = { x: 0, z: 0 };
  let count = 0;
  let spatialDirty = true;

  /**
   * Find an entity's live slot.
   *
   * @param entity Entity id.
   * @returns Its slot, or -1.
   */
  function slot(entity: number): number {
    return slots[entity] ?? -1;
  }

  /**
   * Plan an agent's path.
   *
   * @param i Live slot.
   * @returns Whether planning succeeded.
   */
  function plan(i: number): boolean {
    counts[i] = nav.findPath(px[i], pz[i], goalX[i], goalZ[i], pathViews[i]);
    // NavQuery includes the starting position; it is not a destination corner.
    corners[i] = counts[i] > 1 ? 1 : 0;
    timers[i] = 0.5;
    states[i] = counts[i] > 0 ? AgentState.Moving : AgentState.NoPath;
    if (counts[i] === 0) modes[i] = 0;
    return counts[i] > 0;
  }

  const crowd: Crowd = {
    get count() {
      return count;
    },
    add(entity, tuning) {
      if (
        entity < 0 ||
        entity >= slots.length ||
        Math.floor(entity) !== entity ||
        slot(entity) >= 0
      )
        return false;
      for (let i = 0; i < capacity; i += 1) {
        if (entities[i] >= 0) continue;
        entities[i] = entity;
        slots[entity] = i;
        // Start where the entity stands, so a moveTo right after add plans from there.
        px[i] = Transform.x[entity] ?? 0;
        pz[i] = Transform.z[entity] ?? 0;
        vx[i] = 0;
        vz[i] = 0;
        radius[i] = Math.max(0, tuning?.radius ?? nav.agentRadius);
        speed[i] = Math.max(0, tuning?.maxSpeed ?? 3.5);
        accel[i] = Math.max(0, tuning?.maxAccel ?? 20);
        arrive[i] = Math.max(0, tuning?.arriveDistance ?? 0.3);
        states[i] = AgentState.Idle;
        modes[i] = 0;
        timers[i] = 0;
        counts[i] = 0;
        corners[i] = 0;
        fields[i] = null;
        spatialDirty = true;
        count += 1;
        return true;
      }
      return false;
    },
    remove(entity) {
      const i = slot(entity);
      if (i < 0) return;
      slots[entity] = -1;
      entities[i] = -1;
      fields[i] = null;
      spatialDirty = true;
      count -= 1;
    },
    has(entity) {
      return slot(entity) >= 0;
    },
    setPosition(entity, x, z) {
      const i = slot(entity);
      if (i >= 0) {
        px[i] = x;
        pz[i] = z;
      }
    },
    position(entity, out) {
      const i = slot(entity);
      if (i < 0) return false;
      out.x = px[i];
      out.z = pz[i];
      return true;
    },
    velocity(entity, out) {
      const i = slot(entity);
      if (i < 0) return false;
      out.x = vx[i];
      out.z = vz[i];
      return true;
    },
    moveTo(entity, x, z) {
      const i = slot(entity);
      if (i < 0) return false;
      goalX[i] = x;
      goalZ[i] = z;
      fields[i] = null;
      modes[i] = 1;
      return plan(i);
    },
    follow(entity, field) {
      const i = slot(entity);
      if (i < 0) return;
      fields[i] = field;
      modes[i] = 2;
      states[i] = AgentState.Moving;
    },
    stop(entity) {
      const i = slot(entity);
      if (i < 0) return;
      fields[i] = null;
      modes[i] = 0;
      states[i] = AgentState.Idle;
    },
    state(entity) {
      const i = slot(entity);
      return i < 0 ? AgentState.Idle : (states[i] as AgentState);
    },
    step(dt) {
      if (!(dt > 0) || dt === Infinity) return;
      const localCapacity = capacity;
      const localMaxPoints = maxPoints;
      const localRange = range;
      const localHorizon = horizon;
      const localEntities = entities;
      const localPx = px;
      const localPz = pz;
      const localVx = vx;
      const localVz = vz;
      const localNextVx = nextVx;
      const localNextVz = nextVz;
      const localRadius = radius;
      const localSpeed = speed;
      const localAccel = accel;
      const localArrive = arrive;
      const localGoalX = goalX;
      const localGoalZ = goalZ;
      const localTimers = timers;
      const localStates = states;
      const localModes = modes;
      const localCounts = counts;
      const localCorners = corners;
      const localPaths = paths;
      const localPathViews = pathViews;
      const localFields = fields;
      const localBuckets = buckets;
      const localHead = head;
      const localNext = next;
      const localCellBucket = cellBucket;
      const localNeighbours = neighbours;
      const localNeighbourStart = neighbourStart;
      const localNeighbourEnd = neighbourEnd;
      const localCellX = cellX;
      const localCellZ = cellZ;
      const localScratch = scratch;
      const localNav = nav;
      const rangeSquared = localRange * localRange;
      const floor = Math.floor;
      const sqrt = Math.sqrt;
      const abs = Math.abs;
      const moving = AgentState.Moving;
      const arrived = AgentState.Arrived;
      const noPath = AgentState.NoPath;
      let firstAgent = -1;
      let commonVelocityX = 0;
      let commonVelocityZ = 0;
      let uniformVelocity = true;
      let rebuild = spatialDirty;
      for (let i = 0; i < localCapacity; i += 1) {
        if (localEntities[i] < 0) continue;
        if (firstAgent < 0) {
          firstAgent = i;
          commonVelocityX = localVx[i];
          commonVelocityZ = localVz[i];
          uniformVelocity =
            commonVelocityX < Infinity &&
            commonVelocityX > -Infinity &&
            commonVelocityZ < Infinity &&
            commonVelocityZ > -Infinity;
        } else if (localVx[i] !== commonVelocityX || localVz[i] !== commonVelocityZ) {
          uniformVelocity = false;
        }
        const x = floor(localPx[i] / localRange);
        const z = floor(localPz[i] / localRange);
        if (x !== localCellX[i] || z !== localCellZ[i]) rebuild = true;
        localCellX[i] = x;
        localCellZ[i] = z;
      }
      // Cell membership alone determines these lists. Positions and velocities
      // below are always read afresh, even when the lists can be reused.
      if (rebuild) {
        localHead.fill(-1);
        for (let i = 0; i < localCapacity; i += 1) {
          if (localEntities[i] < 0) continue;
          const value = localCellX[i] * 73856093 + localCellZ[i] * 19349663;
          let h = value - floor(value / localBuckets) * localBuckets;
          // Keep each bucket's list in one cell, resolving hash collisions here.
          while (
            localHead[h] >= 0 &&
            (localCellX[localHead[h]] !== localCellX[i] ||
              localCellZ[localHead[h]] !== localCellZ[i])
          ) {
            h += 1;
            if (h === localBuckets) h = 0;
          }
          localCellBucket[i] = h;
          localNext[i] = localHead[h];
          localHead[h] = i;
        }
        // Flatten the nine cell lists once per occupied cell, in the same x/z order.
        // Each agent occurs in at most nine lists, so capacity * 9 entries suffice.
        let offset = 0;
        for (let i = 0; i < localCapacity; i += 1) {
          if (localEntities[i] < 0 || localHead[localCellBucket[i]] !== i) continue;
          const bucketX = localCellX[i];
          const bucketZ = localCellZ[i];
          localNeighbourStart[localCellBucket[i]] = offset;
          for (let cx = bucketX - 1; cx <= bucketX + 1; cx += 1) {
            for (let cz = bucketZ - 1; cz <= bucketZ + 1; cz += 1) {
              const value = cx * 73856093 + cz * 19349663;
              let h = value - floor(value / localBuckets) * localBuckets;
              let first = localHead[h];
              while (first >= 0 && (localCellX[first] !== cx || localCellZ[first] !== cz)) {
                h += 1;
                if (h === localBuckets) h = 0;
                first = localHead[h];
              }
              for (let j = first; j >= 0; j = localNext[j]) {
                localNeighbours[offset] = j;
                offset += 1;
              }
            }
          }
          localNeighbourEnd[localCellBucket[i]] = offset;
        }
        spatialDirty = false;
      }
      // Read only the old positions and velocities while computing forces.
      for (let i = 0; i < localCapacity; i += 1) {
        if (localEntities[i] < 0) continue;
        const positionX = localPx[i];
        const positionZ = localPz[i];
        const velocityX = localVx[i];
        const velocityZ = localVz[i];
        const agentRadius = localRadius[i];
        const agentSpeed = localSpeed[i];
        const agentAccel = localAccel[i];
        let desiredX = 0;
        let desiredZ = 0;
        if (localModes[i] === 1 && localStates[i] === moving) {
          const remaining = localTimers[i] - dt;
          localTimers[i] = remaining > 0 ? remaining : 0;
          let offset = i * localMaxPoints * 3 + localCorners[i] * 3;
          if (
            localTimers[i] <= 0 &&
            !localNav.lineOfSight(positionX, positionZ, localPaths[offset], localPaths[offset + 2])
          ) {
            localCounts[i] = localNav.findPath(
              positionX,
              positionZ,
              localGoalX[i],
              localGoalZ[i],
              localPathViews[i],
            );
            localCorners[i] = localCounts[i] > 1 ? 1 : 0;
            localTimers[i] = 0.5;
            localStates[i] = localCounts[i] > 0 ? moving : noPath;
            if (localCounts[i] === 0) localModes[i] = 0;
            offset = i * localMaxPoints * 3 + localCorners[i] * 3;
          }
          if (localStates[i] === moving) {
            let dx = localPaths[offset] - positionX;
            let dz = localPaths[offset + 2] - positionZ;
            let distance = sqrt(dx * dx + dz * dz);
            const arrival = localArrive[i];
            const cornerDistance = arrival > agentRadius ? arrival : agentRadius;
            while (localCorners[i] < localCounts[i] - 1 && distance <= cornerDistance) {
              localCorners[i] += 1;
              offset += 3;
              dx = localPaths[offset] - positionX;
              dz = localPaths[offset + 2] - positionZ;
              distance = sqrt(dx * dx + dz * dz);
            }
            const last = localCorners[i] === localCounts[i] - 1;
            if (last && distance <= localArrive[i]) localStates[i] = arrived;
            else if (distance > 0) {
              const arrivalSpeed = distance / 0.5;
              const scale =
                (last && arrivalSpeed < agentSpeed ? arrivalSpeed : agentSpeed) / distance;
              desiredX = dx * scale;
              desiredZ = dz * scale;
            }
          }
        } else if (
          localModes[i] === 2 &&
          (localStates[i] === moving || localStates[i] === noPath)
        ) {
          // NoPath on a field is not final: an obstacle edit can reopen the way.
          const field = localFields[i];
          if (field !== null) {
            if (field.direction(positionX, positionZ, localScratch)) {
              localStates[i] = moving;
              desiredX = localScratch.x * agentSpeed;
              desiredZ = localScratch.z * agentSpeed;
            } else {
              const distance = field.distance(positionX, positionZ);
              localStates[i] = distance < Infinity && distance > -Infinity ? arrived : noPath;
            }
          }
        }
        // Reach the desired velocity in maxSpeed / maxAccel seconds, so maxAccel sets the run-up.
        const relax = agentSpeed > 0 ? agentAccel / agentSpeed : 0;
        let fx = (desiredX - velocityX) * relax;
        let fz = (desiredZ - velocityZ) * relax;
        // Overlap pushes are kept apart from the steering forces: they are not limited by maxAccel,
        // so a crowd converging on one goal cannot squeeze agents into each other.
        let sx = 0;
        let sz = 0;
        const cell = localCellBucket[i];
        const end = localNeighbourEnd[cell];
        for (let neighbour = localNeighbourStart[cell]; neighbour < end; neighbour += 1) {
          const j = localNeighbours[neighbour];
          if (j === i) continue;
          if (uniformVelocity) {
            // With no relative motion only overlaps can contribute. Reject
            // separated axes before the squared-distance and prediction math.
            const r = agentRadius + localRadius[j];
            const x = positionX - localPx[j];
            if (x >= r || x <= -r) continue;
            const z = positionZ - localPz[j];
            if (z >= r || z <= -r) continue;
            const d2 = x * x + z * z;
            if (d2 > rangeSquared) continue;
            const c = d2 - r * r;
            if (c < 0) {
              const d = sqrt(d2);
              if (d > 0.000001) {
                const push = ((r - d) * 120) / d;
                sx += x * push;
                sz += z * push;
              } else {
                sx += i < j ? -r * 120 : r * 120;
              }
            }
            continue;
          }
          let x = positionX - localPx[j];
          let z = positionZ - localPz[j];
          const d2 = x * x + z * z;
          if (d2 > rangeSquared) continue;
          const r = agentRadius + localRadius[j];
          const c = d2 - r * r;
          if (c < 0) {
            const d = sqrt(d2);
            if (d > 0.000001) {
              const push = ((r - d) * 120) / d;
              sx += x * push;
              sz += z * push;
            } else {
              sx += i < j ? -r * 120 : r * 120;
            }
          } else {
            const ux = velocityX - localVx[j];
            const uz = velocityZ - localVz[j];
            const a = ux * ux + uz * uz;
            if (a <= 0.000001) continue;
            const b = x * ux + z * uz;
            if (b >= 0) continue;
            const disc = b * b - a * c;
            if (disc <= 0) continue;
            const tau = c / (-b + sqrt(disc));
            if (tau <= 0 || tau >= localHorizon) continue;
            x += ux * tau;
            z += uz * tau;
            const d = sqrt(x * x + z * z);
            if (d > 0.000001) {
              x /= d;
              z /= d;
            }
            const u = sqrt(a);
            // Facing +Z, right is +X. Relative motion gives opposite
            // right-hand biases for a symmetric approaching pair.
            if (d <= 0.000001 || abs(x * ux + z * uz) > u * 0.85) {
              x += uz / u;
              z -= ux / u;
              const norm = sqrt(x * x + z * z);
              x /= norm;
              z /= norm;
            }
            // Scaled with the goal force (relax is 2 at the classic 0.5 s), so a snappier agent
            // still yields to others as strongly as it heads for its goal.
            const magnitude = ((localHorizon - tau) / (tau + 0.1)) * relax * 0.5;
            fx += x * magnitude;
            fz += z * magnitude;
          }
        }
        const force = sqrt(fx * fx + fz * fz);
        if (force > agentAccel) {
          fx *= agentAccel / force;
          fz *= agentAccel / force;
        }
        let ux = velocityX + (fx + sx) * dt;
        let uz = velocityZ + (fz + sz) * dt;
        const magnitude = sqrt(ux * ux + uz * uz);
        if (magnitude > agentSpeed) {
          ux *= agentSpeed / magnitude;
          uz *= agentSpeed / magnitude;
        }
        localNextVx[i] = ux;
        localNextVz[i] = uz;
      }
      for (let i = 0; i < localCapacity; i += 1) {
        if (localEntities[i] < 0) continue;
        let ux = localNextVx[i];
        let uz = localNextVz[i];
        const x = localPx[i];
        const z = localPz[i];
        let dx = ux * dt;
        let dz = uz * dt;
        if (!localNav.isWalkable(x + dx, z + dz)) {
          if (localNav.isWalkable(x + dx, z)) {
            uz = 0;
            dz = 0;
          } else if (localNav.isWalkable(x, z + dz)) {
            ux = 0;
            dx = 0;
          } else {
            ux = 0;
            uz = 0;
            dx = 0;
            dz = 0;
          }
        }
        localVx[i] = ux;
        localVz[i] = uz;
        localPx[i] = x + dx;
        localPz[i] = z + dz;
      }
    },
    update(ctx) {
      for (let i = 0; i < capacity; i += 1) {
        const entity = entities[i];
        if (entity >= 0) crowd.setPosition(entity, Transform.x[entity], Transform.z[entity]);
      }
      crowd.step(ctx.dt);
      for (let i = 0; i < capacity; i += 1) {
        const entity = entities[i];
        if (entity < 0) continue;
        if (options.move === 'velocity') {
          Velocity.x[entity] = vx[i];
          Velocity.z[entity] = vz[i];
        } else ctx.physics.moveCharacter(entity, vx[i], 0, vz[i]);
        if (options.face !== false && vx[i] * vx[i] + vz[i] * vz[i] > 0.0025) {
          scratch.x = Transform.x[entity] + vx[i];
          scratch.z = Transform.z[entity] + vz[i];
          faceToward(entity, scratch);
        }
      }
    },
  };
  return crowd;
}
