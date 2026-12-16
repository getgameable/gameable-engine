/**
 * The dynamic splat on the WebGL fallback: a fixed capacity of gaussians whose centres,
 * covariances and colours the vertex stage computes from a source of the owner's (fork edit
 * 28) and whose draw order the owner sorts on the CPU (fork edit 29).
 *
 * The WebGPU path (`AnimatedSplat`) hands a compute pass four `GPUBuffer`s; the fallback has no
 * compute pass and no `GPUDevice`, so this object hands out nothing: the owner gives it a
 * gaussian source (a builder of nodes that reads the owner's own textures and uniforms) and
 * feeds it an order. Same fork, same material, same picture after the reads.
 */
import { Sphere, Vector3 } from 'three/webgpu';
import type { Camera, Node, Object3D, StorageBufferAttribute, WebGPURenderer } from 'three/webgpu';

/** The fork's buffer record, as far as the sink reads it. */
interface SplatBuffers {
  gaussianSourceStandIns?: boolean;
  ownerSorted?: boolean;
  centerRead: { value: StorageBufferAttribute };
  covarianceARead: { value: StorageBufferAttribute };
  covarianceBRead: { value: StorageBufferAttribute };
  colorRead: { value: StorageBufferAttribute };
}

import { SPLAT_RENDER_ORDER } from './AnimatedSplat.js';
import { isWebGPUBackend, releaseStorageAttribute } from './backendBuffers.js';
import { attachLowResDraw, type LowResDraw } from './lowResDraw.js';
import {
  AnimatedGaussianSplat,
  padStorageCapacity,
  type SplatGaussianSourceBuilder,
} from './three-fork/AnimatedGaussianSplat.js';

/** Options accepted by {@link createWebglSkinnedSplat}. */
export interface CreateWebglSkinnedSplatOptions {
  /** Gaussians to allocate. Fixed for the object's lifetime. */
  readonly capacity: number;
  /** Where the gaussians will be, in local space (the owner's promise; culling is off). */
  readonly boundingSphere?: {
    readonly center: readonly [number, number, number];
    readonly radius: number;
  };
  /** Draw order. Defaults to {@link SPLAT_RENDER_ORDER}. */
  readonly renderOrder?: number;
  /** What the source's colour bytes mean; `'srgb'` decodes each gaussian before blending (fork edit 14). */
  readonly colorSpace?: 'linear' | 'srgb';
  /**
   * How each point is drawn (fork edits 18, 21, 26 and 27), the same names as `createAnimatedSplat` takes: the look a
   * character gets on the WebGPU path is the look it gets here, so the head reads the same on both.
   */
  readonly pointShape?: 'engine' | 'studio' | 'full-opacity' | 'trained' | 'size-aware';
}

/**
 * A dynamic splat fed by a gaussian source and an owner's order, for the WebGL fallback.
 *
 * @example
 * ```ts
 * import { createWebglSkinnedSplat } from 'gameable/splat';
 * import { vec3, vec4 } from 'three/tsl';
 *
 * const splat = createWebglSkinnedSplat(renderer, { capacity: 144_492, colorSpace: 'srgb' });
 * splat.setGaussianSource(({ index }) => ({ center: vec3(0), covA: vec4(0.01, 0, 0, 0.01), covB: vec4(0, 0.01, 0, 0), color: vec4(1) }));
 * scene.add(splat.object3D);
 * ```
 */
export class WebglSkinnedSplat {
  readonly capacity: number;
  /**
   * Slots the fork really holds: `capacity` padded to the fallback's texture shape (fork edit 17,
   * `padStorageCapacity`). The source is asked for the first `capacity` only; an order from the
   * owner may cover `capacity` or all of these.
   */
  readonly storageCapacity: number;
  /** The fork instance. */
  readonly splat: AnimatedGaussianSplat;
  readonly #renderer: WebGPURenderer;
  readonly #center = new Vector3();
  #disposed = false;
  /** The small-buffer draw, once asked for (`lowResDraw`). */
  #lowRes: LowResDraw | null = null;

  /**
   * Use {@link createWebglSkinnedSplat}.
   *
   * @param renderer An initialised renderer on the WebGL fallback.
   * @param options Capacity, bounds, draw order and colour space.
   */
  constructor(renderer: WebGPURenderer, options: CreateWebglSkinnedSplatOptions) {
    const { capacity } = options;
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError(
        `@gameable/splat: capacity must be a positive integer, got ${String(capacity)}`,
      );
    }
    if (isWebGPUBackend(renderer)) {
      throw new Error(
        '@gameable/splat: createWebglSkinnedSplat is the WebGL fallback path; on WebGPU use createAnimatedSplat',
      );
    }
    this.#renderer = renderer;
    this.capacity = capacity;
    this.storageCapacity = padStorageCapacity(capacity);
    const bounds = options.boundingSphere;
    const splat = new AnimatedGaussianSplat(
      {
        capacity,
        boundingSphere:
          bounds === undefined
            ? undefined
            : new Sphere(new Vector3(...bounds.center), bounds.radius),
        colorSpace: options.colorSpace,
        pointShape: options.pointShape,
      },
      { autoSort: true },
    );
    splat.name = 'WebglSkinnedSplat';
    splat.renderOrder = options.renderOrder ?? SPLAT_RENDER_ORDER;
    this.splat = splat;
  }

  /**
   * The scene object.
   *
   * @returns The fork instance, an ordinary `Object3D`.
   */
  get object3D(): Object3D {
    return this.splat;
  }

  /**
   * Whether the splat is drawn: the scene object's own flag (a page that sets `visible` on this handle, as it would
   * on the WebGPU path's object, hides the fork instance; before, the flag landed on the handle and nothing changed).
   *
   * @returns True when drawn.
   */
  get visible(): boolean {
    return this.splat.visible;
  }

  set visible(on: boolean) {
    this.splat.visible = on;
  }

  /**
   * The gaussian source: where each gaussian's centre, covariance and colour come from.
   *
   * @param builder The source, or null to draw from the four buffers again (`attributes()`).
   * @param options `attributesOnly`: the source reads nothing by index (per-instance attributes already in draw
   *   order), so the vertex stage fetches no texture at all (fork edit 28).
   * @returns Nothing.
   */
  setGaussianSource(
    builder: SplatGaussianSourceBuilder | null,
    options: { attributesOnly?: boolean } = {},
  ): void {
    this.#assertLive();
    this.splat.setGaussianSource(builder, this.capacity, options);
  }

  /**
   * The splat drawn into a smaller buffer and scaled up (`attachLowResDraw`), made once and kept: for a headset
   * chip whose fill is the limit. The character package reaches it through this handle, never through an import
   * of this package (see `WebglSkinTarget` in `gameable/character`).
   *
   * @returns The helper; `setScale(1)` steps it aside.
   */
  lowResDraw(): LowResDraw {
    this.#assertLive();
    this.#lowRes ??= attachLowResDraw(this.#renderer, this.splat);
    return this.#lowRes;
  }

  /**
   * The four storage attributes the fork's vertex stage reads when no gaussian source is set (`capacity`
   * entries each: centre xyz + pad, covariance c00 c01 c02 c11, covariance c12 c22 + pad, colour packed as four
   * bytes), for an owner that writes them itself: the fallback's skin pass runs a compute node over them (three's
   * WebGL backend runs a compute as transform feedback and copies each written buffer into the texture the vertex
   * stage reads it through). Only when no gaussian source is set; with one set the four are one-element stand-ins.
   *
   * @returns The attributes.
   */
  attributes(): {
    center: StorageBufferAttribute;
    covarianceA: StorageBufferAttribute;
    covarianceB: StorageBufferAttribute;
    color: StorageBufferAttribute;
  } {
    this.#assertLive();
    const buffers = (this.splat as unknown as { _buffers: SplatBuffers })._buffers;
    if (buffers.gaussianSourceStandIns === true)
      throw new Error(
        '@gameable/splat: the buffers are stand-ins while a gaussian source is set; clear it first',
      );
    // The owner that writes the points is the owner that orders them (fork edit 25): until its first order comes
    // the gaussians draw in slot order rather than edit 9 refusing the fallback.
    buffers.ownerSorted = true;
    return {
      center: buffers.centerRead.value,
      covarianceA: buffers.covarianceARead.value,
      covarianceB: buffers.covarianceBRead.value,
      color: buffers.colorRead.value,
    };
  }

  /**
   * The fork's draw order as the vertex stage reads it: the node (`sort.orderRead`, a storage read that the fallback
   * serves as a texture) and the attribute behind it, for an owner whose own pass reads the points in draw order.
   *
   * @returns The order's node and attribute.
   */
  order(): { read: Node; attribute: StorageBufferAttribute } {
    this.#assertLive();
    const sort = (this.splat as unknown as { _sort: { orderRead: Node; orderAttribute: StorageBufferAttribute } })
      ._sort;
    return { read: sort.orderRead, attribute: sort.orderAttribute };
  }

  /**
   * The draw order, from the owner's CPU sort (far first).
   *
   * @param order `capacity` slot indices (or `storageCapacity`; the padding goes last by itself).
   * @param camera The camera the order was made for.
   * @param textureOnly Skip the buffer's upload once the order's texture exists (the fallback's vertex stage reads
   *   the texture alone): half the bytes a re-sort. Default false.
   * @returns Nothing.
   */
  setSortOrder(order: Uint32Array, camera: Camera, textureOnly = false): void {
    this.#assertLive();
    this.splat.setSortOrder(order, camera, textureOnly);
  }

  /**
   * Whether the view turned past the sort's threshold since the last order.
   *
   * @param camera The camera.
   * @returns True when a new order is due for the camera alone.
   */
  sortViewMoved(camera: Camera): boolean {
    this.#assertLive();
    return this.splat.sortViewMoved(camera);
  }

  /**
   * How far each point's square reaches, as a share of the shape's own reach (fork edit 33): 1 the whole shape,
   * 0.85 a 1.7-sigma square for the engine's 2-sigma point, 0.75 a 1.5-sigma one. Fragments fall by the square of
   * the share; the fall-off stays the shape's, its tail pulled to zero at the new edge. A uniform, no rebuild.
   *
   * @param share 0.25 to 1.
   * @returns Nothing.
   */
  setExtentShare(share: number): void {
    this.#assertLive();
    (this.splat as unknown as { setExtentShare(s: number): void }).setExtentShare(share);
  }

  /**
   * Do not draw a point whose whole contribution on screen (opacity x 2 pi x the root of its blurred footprint's
   * determinant, pixels) is under this (fork edit 34): the faintest and smallest go first. 0 draws every one.
   *
   * @param pixels 0 or more.
   * @returns Nothing.
   */
  setMinimumContribution(pixels: number): void {
    this.#assertLive();
    (this.splat as unknown as { setMinimumContribution(p: number): void }).setMinimumContribution(pixels);
  }

  /**
   * Cap a point's square on screen at this many pixels from its centre along either axis (fork edit 35); 0 is no
   * cap. A uniform.
   *
   * @param px Pixels, 0 or more.
   */
  setFootprintCapPx(px: number): void {
    this.#assertLive();
    (this.splat as unknown as { setFootprintCapPx(p: number): void }).setFootprintCapPx(px);
  }

  /**
   * The vertex stage that draws the points (fork edit 35): 'full' (upstream's) or 'disc' (the cheap one for a far or
   * small character). Rebuilds the material's vertex node.
   *
   * @param shape The shape.
   */
  setDrawShape(shape: 'full' | 'disc'): void {
    this.#assertLive();
    (this.splat as unknown as { setDrawShape(s: 'full' | 'disc'): void }).setDrawShape(shape);
  }

  /**
   * Scale each fragment's opacity by a node built from the view-space centre (fork edit 15).
   *
   * @param builder Returns a float node, or null to draw as before.
   * @returns Nothing.
   */
  setFragmentAlpha(builder: ((view: Node) => Node) | null): void {
    this.#assertLive();
    this.splat.setFragmentAlpha(builder);
  }

  /**
   * Declare where the gaussians are, in local space.
   *
   * @param center Local-space centre.
   * @param radius Local-space radius.
   * @returns Nothing.
   */
  setBoundingSphere(center: readonly [number, number, number], radius: number): void {
    this.#assertLive();
    this.#center.set(center[0], center[1], center[2]);
    this.splat.setBoundingSphere(this.#center, radius);
  }

  /**
   * Detach from the scene and release the geometry, the material and every attribute (its
   * WebGL buffer and the float texture the fallback reads it through). Idempotent.
   *
   * @returns Nothing.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#lowRes?.dispose();
    this.#lowRes = null;
    this.splat.removeFromParent();
    this.splat.setGaussianSource(null);
    this.splat.dispose((attribute) => {
      releaseStorageAttribute(this.#renderer, attribute);
    });
  }

  /**
   * Guard every mutating call.
   *
   * @returns Nothing.
   */
  #assertLive(): void {
    if (this.#disposed) {
      throw new Error('@gameable/splat: this WebglSkinnedSplat has been disposed');
    }
  }
}

/**
 * Build a dynamic splat for the WebGL fallback, fed by a gaussian source.
 *
 * @param renderer An initialised renderer on the WebGL fallback.
 * @param options Capacity, bounds, draw order and colour space.
 * @returns The splat.
 * @throws {Error} When the renderer is on WebGPU (use `createAnimatedSplat` there).
 *
 * @example
 * ```ts
 * import { createWebglSkinnedSplat } from 'gameable/splat';
 *
 * const splat = createWebglSkinnedSplat(renderer, {
 *   capacity: 144_492,
 *   boundingSphere: { center: [0, 0.9, 0], radius: 1.2 },
 *   colorSpace: 'srgb',
 * });
 * scene.add(splat.object3D);
 * ```
 */
export function createWebglSkinnedSplat(
  renderer: WebGPURenderer,
  options: CreateWebglSkinnedSplatOptions,
): WebglSkinnedSplat {
  return new WebglSkinnedSplat(renderer, options);
}
