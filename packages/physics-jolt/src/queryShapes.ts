import type { JoltInstance, JoltModule, JoltShape } from './jolt.js';
import type { Quat, QueryShape, Vec3 } from './world.js';

interface Entry {
  kind: QueryShape['kind'];
  x: number;
  y: number;
  z: number;
  shape: JoltShape;
  cast: JoltInstance<'RShapeCast'>;
}

/** Bounded convex-shape cache and reusable query scratch. */
export class QueryShapes {
  readonly scale: JoltInstance<'Vec3'>;
  readonly matrix: JoltInstance<'RMat44'>;
  readonly bounds: JoltInstance<'AABox'>;
  activeCast: JoltInstance<'RShapeCast'> | null = null;
  readonly settings: JoltInstance<'ShapeCastSettings'>;
  readonly collector: JoltInstance<'CastShapeClosestHitCollisionCollector'>;
  readonly filteredCollector: JoltInstance<'CastShapeAllHitCollisionCollector'>;
  readonly #entries: Entry[] = [];
  readonly #v: JoltInstance<'Vec3'>;
  readonly #r: JoltInstance<'RVec3'>;
  #next = 0;

  constructor(readonly jolt: JoltModule) {
    this.scale = new jolt.Vec3(1, 1, 1);
    this.#v = new jolt.Vec3(0, 0, 0);
    this.#r = new jolt.RVec3(0, 0, 0);
    this.matrix = new jolt.RMat44();
    this.bounds = new jolt.AABox();
    this.settings = new jolt.ShapeCastSettings();
    this.collector = new jolt.CastShapeClosestHitCollisionCollector();
    this.filteredCollector = new jolt.CastShapeAllHitCollisionCollector();
    this.transform([0, 0, 0], [0, 0, 0, 1]);
  }

  /**
   * Compare scalar dimensions directly, without allocating a string key.
   *
   * @returns Cached shape and reusable cast.
   * @param query Convex shape dimensions in metres.
   */
  get(query: QueryShape): Entry {
    const x = query.kind === 'box' ? query.halfExtents[0] : query.radius;
    const y =
      query.kind === 'box' ? query.halfExtents[1] : query.kind === 'sphere' ? 0 : query.halfHeight;
    const z = query.kind === 'box' ? query.halfExtents[2] : 0;
    for (let i = 0; i < this.#entries.length; i += 1) {
      const entry = this.#entries[i];
      if (entry.kind === query.kind && entry.x === x && entry.y === y && entry.z === z)
        return entry;
    }
    const jolt = this.jolt;
    this.#v.Set(x, y, z);
    const shape =
      query.kind === 'box'
        ? new jolt.BoxShape(this.#v, Math.min(0.05, Math.min(x, y, z) * 0.25))
        : query.kind === 'sphere'
          ? new jolt.SphereShape(x)
          : query.kind === 'capsule'
            ? new jolt.CapsuleShape(y, x)
            : new jolt.CylinderShape(y, x, Math.min(0.05, Math.min(x, y) * 0.25));
    shape.AddRef();
    this.#v.Set(0, 0, 0);
    const cast = new jolt.RShapeCast(shape, this.scale, this.matrix, this.#v);
    const entry = { kind: query.kind, x, y, z, shape, cast };
    if (this.#entries.length < 32) this.#entries.push(entry);
    else {
      const old = this.#entries[this.#next];
      jolt.destroy(old.cast);
      old.shape.Release();
      this.#entries[this.#next] = entry;
      this.#next = (this.#next + 1) % 32;
    }
    return entry;
  }

  /**
   * Fill the rotation columns directly; no temporary matrices from Jolt factories.
   *
   * @param position World-space query centre.
   * @param q Orientation, xyzw.
   * @param matrix Reused destination transform.
   */
  transform(position: Vec3, q: Quat, matrix = this.matrix): void {
    const x = q[0],
      y = q[1],
      z = q[2],
      w = q[3];
    this.#v.Set(1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w));
    matrix.SetAxisX(this.#v);
    this.#v.Set(2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w));
    matrix.SetAxisY(this.#v);
    this.#v.Set(2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y));
    matrix.SetAxisZ(this.#v);
    this.#r.Set(position[0], position[1], position[2]);
    matrix.SetTranslation(this.#r);
  }

  dispose(): void {
    for (const entry of this.#entries) {
      this.jolt.destroy(entry.cast);
      entry.shape.Release();
    }
    this.#entries.length = 0;
    this.jolt.destroy(this.collector);
    this.jolt.destroy(this.filteredCollector);
    this.jolt.destroy(this.settings);
    this.jolt.destroy(this.matrix);
    this.jolt.destroy(this.bounds);
    this.jolt.destroy(this.scale);
    this.jolt.destroy(this.#v);
    this.jolt.destroy(this.#r);
  }
}
