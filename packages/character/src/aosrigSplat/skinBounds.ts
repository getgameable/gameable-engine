import { Matrix4, Sphere, Vector3 } from 'three/webgpu';
import type { SplatSink } from '../splatSink.js';

/**
 * Keep a standalone sink's sort volume in the same frame as its skinned points.
 *
 * @example
 * ```ts
 * const bounds = new SkinBounds(sink, descriptor.bounds, rootJoint);
 * bounds.update(skinMatrices);
 * ```
 */
export class SkinBounds {
  private readonly rest: Sphere;
  private readonly posed = new Sphere();
  private readonly skin = new Matrix4();
  private readonly center: [number, number, number] = [0, 0, 0];

  /**
   * Capture the package bounds and the skeleton root's slot once, before animation.
   *
   * @param sink The standalone character's sink.
   * @param bounds The exported rest volume.
   * @param bounds.center The rest center in the character's frame.
   * @param bounds.radius The rest radius in metres.
   * @param root The root joint's slot in the skin matrices.
   */
  constructor(
    private readonly sink: SplatSink,
    bounds: { readonly center: readonly [number, number, number]; readonly radius: number },
    private readonly root: number,
  ) {
    this.rest = new Sphere(new Vector3(...bounds.center), bounds.radius);
  }

  /**
   * Follow the root skin, which carries walking performed inside the skeleton.
   *
   * @param matrices This frame's column-major skin matrices, sixteen floats per joint.
   */
  update(matrices: Float32Array): void {
    this.skin.fromArray(matrices, this.root * 16);
    this.posed.copy(this.rest).applyMatrix4(this.skin);
    this.posed.center.toArray(this.center);
    this.sink.setBoundingSphere(this.center, this.posed.radius);
  }
}
