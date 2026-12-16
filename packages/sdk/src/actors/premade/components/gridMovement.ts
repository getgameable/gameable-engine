import { lowerCollision } from '../../../collision/lower';
import type { ActorComponent } from '../../components';
import { describeComponent } from '../../componentCatalog';
import {
  faceGrid,
  gridDirections,
  gridKey,
  gridRecords,
  gridWalkers,
  teleportToTile,
  type GridRecord,
} from './gridMovementRuntime';
import { gridInputFromKeys } from './gridMovementInput';
import type { GridMovementOptions } from './gridMovementTypes';

const rotation = { x: 0, y: 0, z: 0, w: 1 };
const position = { x: 0, y: 0, z: 0 };

/**
 * Kinematic tile stepping. Use as the actor root; north is -Z. Origin is tile (0,0)'s centre.
 * Requests made in actor ticks/systems are consumed on the following component step.
 * A fresh hold spends turnInPlaceSeconds turning before walking; continuing steps have no delay.
 *
 * @param options Tile geometry, timing, collision policy and borrowed-tile callbacks.
 * @returns A kinematic capsule or box component.
 * @example const root = gridMovement({ stepSeconds: 0.22, collision: 'Pawn' });
 */
export function gridMovement(options: GridMovementOptions = {}): ActorComponent {
  const size = options.tileSize ?? 1,
    seconds = options.stepSeconds ?? 0.22;
  const multiplier = options.runMultiplier ?? 1.8,
    turn = options.turnInPlaceSeconds ?? 0.08;
  const ox = options.origin?.x ?? 0,
    oz = options.origin?.z ?? 0;
  const dims = options.dims ?? [0.35, 0.55];
  if (
    ![size, seconds, multiplier, ...dims].every((v) => Number.isFinite(v) && v > 0) ||
    !Number.isFinite(turn) ||
    turn < 0 ||
    !Number.isFinite(ox) ||
    !Number.isFinite(oz) ||
    ![4, 8].includes(options.directions ?? 4) ||
    !['linear', 'smoothstep'].includes(options.interpolation ?? 'linear')
  )
    throw new Error('Invalid grid movement options');
  const mask = options.blockMask ?? lowerCollision(options.collision ?? 'Pawn').mask;
  const halfHeight = dims.length === 3 ? dims[1] : dims[0] + dims[1];
  const extents = { x: size * 0.45, y: halfHeight * 0.9, z: size * 0.45 };
  return {
    kind: dims.length === 3 ? 'box' : 'capsule',
    dims,
    body: 'kinematic',
    collision: options.collision ?? 'Pawn',
    create(self, ctx, name) {
      if (name !== 'root') throw new Error('gridMovement must be the root component');
      gridInputFromKeys(ctx);
      const records = gridRecords(ctx.world);
      let reservations = new Map<number, number>();
      for (const other of records.values()) {
        if (other.size === size && other.ox === ox && other.oz === oz) {
          reservations = other.reservations;
          break;
        }
      }
      const state = {
        tile: {
          x: Math.round((self.position.x - ox) / size),
          z: Math.round((self.position.z - oz) / size),
        },
        facing: 'south' as const,
        moving: false,
        progress: 0,
        bumped: false,
      };
      self.state[name] = state;
      records.set(self.entity, {
        self,
        ctx,
        options,
        state,
        target: { x: 0, z: 0 },
        requested: undefined,
        previous: undefined,
        frame: -2,
        run: false,
        held: 0,
        duration: seconds,
        size,
        ox,
        oz,
        y: self.position.y,
        reservations,
        reserved: undefined,
      });
      gridWalkers(ctx.world).push(records.get(self.entity) as GridRecord);
      teleportToTile(self.entity, state.tile);
    },
    step(self, ctx) {
      const r = gridRecords(ctx.world).get(self.entity) as GridRecord;
      const s = r.state;
      const dir = r.frame >= ctx.frame - 1 ? r.requested : undefined;
      s.bumped = false;
      let remaining = ctx.dt;
      if (!dir) {
        r.held = 0;
        r.previous = undefined;
      } else if (dir !== r.previous) {
        r.held = 0;
        r.previous = dir;
      }
      while (remaining > 1e-10 || (!s.moving && dir !== undefined && r.held >= turn)) {
        if (!s.moving) {
          if (!dir) break;
          faceGrid(r, dir);
          const delay = Math.min(remaining, Math.max(0, turn - r.held));
          r.held += delay;
          remaining -= delay;
          if (r.held + 1e-10 < turn) break;
          const delta = gridDirections[dir];
          r.target.x = s.tile.x + delta[0];
          r.target.z = s.tile.z + delta[1];
          const key = gridKey(r.target.x, r.target.z);
          let hit = r.reservations.get(key);
          const walkers = gridWalkers(ctx.world);
          for (let i = 0; i < walkers.length; i++) {
            const other = walkers[i];
            if (
              other !== r &&
              other.reservations === r.reservations &&
              other.state.tile.x === r.target.x &&
              other.state.tile.z === r.target.z
            ) {
              hit = other.self.entity;
              break;
            }
          }
          position.x = ox + r.target.x * size;
          position.y = r.y;
          position.z = oz + r.target.z * size;
          if (hit === undefined) {
            const hits = ctx.physics.overlapBox(position, extents, rotation, 16, mask, self.entity);
            if (hits.length > 0) hit = hits[0].entity;
          }
          if (hit !== undefined) {
            s.bumped = true;
            options.onBump?.(self, r.target, hit, ctx);
            break;
          }
          r.reservations.set(key, self.entity);
          r.reserved = key;
          r.duration = seconds / (r.run ? multiplier : 1);
          s.moving = true;
          s.progress = 0;
          options.onStepStart?.(self, r.target, ctx);
          if (!activeStep(r)) break;
        }
        const used = Math.min(remaining, (1 - s.progress) * r.duration);
        s.progress = Math.min(1, s.progress + used / r.duration);
        remaining -= used;
        const t =
          options.interpolation === 'smoothstep'
            ? s.progress * s.progress * (3 - 2 * s.progress)
            : s.progress;
        position.x = ox + (s.tile.x + (r.target.x - s.tile.x) * t) * size;
        position.z = oz + (s.tile.z + (r.target.z - s.tile.z) * t) * size;
        position.y = r.y;
        self.setPosition(ctx, position);
        if (s.progress >= 1 - 1e-10) {
          s.tile.x = r.target.x;
          s.tile.z = r.target.z;
          s.moving = false;
          s.progress = 1;
          if (r.reserved !== undefined) r.reservations.delete(r.reserved);
          r.reserved = undefined;
          options.onStepEnd?.(self, s.tile, ctx);
          if (!self.alive) break;
        }
      }
    },
    destroy(self, ctx) {
      const records = gridRecords(ctx.world),
        r = records.get(self.entity) as GridRecord;
      if (r.reserved !== undefined) r.reservations.delete(r.reserved);
      records.delete(self.entity);
      const walkers = gridWalkers(ctx.world),
        index = walkers.indexOf(r);
      for (let i = index; i < walkers.length - 1; i++) walkers[i] = walkers[i + 1];
      walkers.length--;
    },
  };
}

/**
 *
 * @param r Walker record.
 * @returns Whether a step remains active after a callback.
 */
function activeStep(r: GridRecord): boolean {
  return r.self.alive && r.state.moving;
}

describeComponent({
  name: 'gridMovement',
  description: 'Kinematic tile stepping with turn-in-place, collision bumps and reservations.',
  options: {
    tileSize: { description: 'Tile spacing, default 1 metre.', type: 'number', min: 0 },
    origin: { description: 'World X/Z centre of tile zero.', type: 'object' },
    stepSeconds: {
      description: 'Walking step duration, default 0.22 seconds.',
      type: 'number',
      min: 0,
    },
    runMultiplier: {
      description: 'Running speed multiplier, default 1.8.',
      type: 'number',
      min: 0,
    },
    directions: {
      description: 'Four or eight compass directions.',
      type: 'number',
    },
    turnInPlaceSeconds: {
      description: 'Initial hold delay, default 0.08 seconds.',
      type: 'number',
      min: 0,
    },
    interpolation: {
      description: 'Step interpolation.',
      type: 'enum',
      values: ['linear', 'smoothstep'],
    },
    blockMask: { description: 'Override layers blocked by the collision profile.', type: 'object' },
    collision: { description: 'Body collision profile or policy, default Pawn.', type: 'object' },
    dims: { description: 'Capsule radius/half height or box half extents.', type: 'array' },
  },
  events: [
    { name: 'onStepStart', description: 'Target tile reserved; step begins.' },
    { name: 'onStepEnd', description: 'Walker reaches a tile centre.' },
    { name: 'onBump', description: 'Target blocked; receives tile and blocking entity.' },
  ],
});
