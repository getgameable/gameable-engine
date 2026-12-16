/**
 * Still things kept out of the per-frame place update.
 *
 * Every frame the renderer works out each object's place in the scene again from its position,
 * turn and size, for every object, moving or not. A world of a thousand things, each a model of
 * several objects, spent a seventh of a phone's frame on that (the racing game's page thread)
 * though nearly all of them stood still. A thing that moves only as its body does (no moving parts,
 * no rider's seat, not a vehicle) has its holder placed only when the body moves, and its model's
 * objects worked out once: the renderer then only carries the holder's place down to them when the
 * holder moves.
 */
import type { Object3D, Quaternion, Vector3 } from 'three/webgpu';

/**
 * Whether a loose thing is kept still: the game asked for it (`WorldLoadOptions.stillThings`) and
 * the thing moves only as its body does (no moving parts, no rider's seat, not a vehicle).
 *
 * @param made The thing as the package makes it.
 * @param made.parts Its moving parts.
 * @param made.rider Its rider's seats.
 * @param made.vehicle Its vehicle, or null.
 * @param asked Whether the game asked for still things.
 * @returns Whether it is kept still.
 */
export function isStillThing(
  made: {
    readonly parts: readonly unknown[];
    readonly rider: readonly unknown[];
    readonly vehicle: unknown;
  },
  asked: boolean,
): boolean {
  return asked && made.parts.length === 0 && made.rider.length === 0 && made.vehicle === null;
}

/**
 * Put a still thing's holder at a place, working out its matrix only if the place changed.
 *
 * @param holder The holder (`matrixAutoUpdate` false).
 * @param x Where, metres.
 * @param y Where, metres.
 * @param z Where, metres.
 * @param q Its turn.
 * @returns Whether it moved.
 */
export function placeStill(
  holder: Object3D,
  x: number,
  y: number,
  z: number,
  q: Quaternion,
): boolean {
  const p: Vector3 = holder.position;
  const r: Quaternion = holder.quaternion;
  if (
    p.x === x &&
    p.y === y &&
    p.z === z &&
    r.x === q.x &&
    r.y === q.y &&
    r.z === q.z &&
    r.w === q.w
  )
    return false;
  p.set(x, y, z);
  r.copy(q);
  holder.updateMatrix();
  return true;
}

/**
 * Work out every object's own matrix under `root` once and keep it (`matrixAutoUpdate` false); an
 * object already kept by hand (a part's joint) is left as it is.
 *
 * @param root The model, placed under its holder.
 * @returns How many objects were kept still.
 */
export function freezeStill(root: Object3D): number {
  let n = 0;
  root.traverse((o) => {
    if (!o.matrixAutoUpdate) return;
    o.updateMatrix();
    o.matrixAutoUpdate = false;
    n += 1;
  });
  return n;
}
