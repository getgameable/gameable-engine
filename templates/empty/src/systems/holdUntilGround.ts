import {
  actors,
  markMoved,
  physics,
  RigidBody,
  Transform,
  TRANSFORM_FLAGS,
  type PlayerHandle,
} from 'gameable';
import { MAX_ENTITIES } from '../prefabs';

const probe = { x: 0, y: 0, z: 0 };
const down = { x: 0, y: -1, z: 0 };
const groundLayers = { defaultLayer: true, staticGeometry: true };
const heldBodies = new Uint32Array(MAX_ENTITIES + 1);
// Where PlayerStart stood when a floor was last found under it; NaN until one is.
// A world whose collision loads by tile takes the start's floor out of physics once
// every hero has walked or fallen away from it, so a later miss there is no missing
// floor. Holding on it would disable the hero, and a disabled body asks for no tiles.
const floorFound = { x: NaN, y: NaN, z: NaN };

/** Clear body handles and the found floor from the previous run. */
export function resetGroundHold(): void {
  heldBodies.fill(0);
  floorFound.x = floorFound.y = floorFound.z = NaN;
}

/** Return a held body to the simulation. */
function resume(entity: number): void {
  if (heldBodies[entity] !== 0 && heldBodies[entity] === RigidBody.handle[entity]) {
    physics.setEnabled(entity, true);
  }
  heldBodies[entity] = 0;
}

/** Resume simulation after Start Here has put PlayerStart on a floor. */
export function releaseGroundHold(entity: number): void {
  resume(entity);
  const start = actors.named('playerStart');
  if (!start) return;
  const { x, y, z } = start.position;
  floorFound.x = x;
  floorFound.y = y;
  floorFound.z = z;
}

/**
 * Hold a hero at its PlayerStart until the downward probe first finds a floor there.
 * The probe runs again only after PlayerStart has moved.
 */
export function holdUntilGround(entity: number): boolean {
  const body = RigidBody.handle[entity] ?? 0;
  const start = actors.named('playerStart');
  if (body === 0 || !start) return false;

  const { position, rotation } = start;
  if (position.x === floorFound.x && position.y === floorFound.y && position.z === floorFound.z) {
    resume(entity);
    return false;
  }
  probe.x = position.x;
  probe.y = position.y + 0.05;
  probe.z = position.z;
  if (physics.raycast(probe, down, 50, groundLayers, entity)) {
    resume(entity);
    floorFound.x = position.x;
    floorFound.y = position.y;
    floorFound.z = position.z;
    return false;
  }

  // A disabled character does not integrate gravity or publish physics poses.
  if (heldBodies[entity] !== body) physics.setEnabled(entity, false);
  if (
    Transform.x[entity] !== position.x ||
    Transform.y[entity] !== position.y ||
    Transform.z[entity] !== position.z
  ) {
    Transform.x[entity] = position.x;
    Transform.y[entity] = position.y;
    Transform.z[entity] = position.z;
    markMoved(entity, TRANSFORM_FLAGS.POSITION);
  }
  heldBodies[entity] = body;
  physics.teleport(entity, position.x, position.y, position.z, rotation);
  return true;
}

/** Room controller predicate, evaluated for each possessed hero. */
export function holdPlayerUntilGround(player: PlayerHandle): boolean {
  return holdUntilGround(player.entity);
}
