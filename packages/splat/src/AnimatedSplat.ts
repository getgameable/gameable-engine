/**
 * The dynamic splat: a fixed-capacity buffer of gaussians that a compute shader owns.
 *
 * This is the producer-facing half of the package and the interface `gameable/character`
 * codes against. It wraps the fork in `src/three-fork/`, the slot allocator in `src/slots.ts`
 * and the private-surface access in `src/backendBuffers.ts`, and exposes to a producer the
 * four gaussian buffers — as TSL storage nodes on either backend, and as raw `GPUBuffer`s on
 * WebGPU — and a way to say "I moved things".
 *
 * On the WebGL2 fallback the sort runs on the CPU. This class reads the deformed centres back
 * with a fence (never stalling a frame), one splat a frame across the page, and sorts them in a
 * worker (`fallbackSort.ts`), handing the order to the fork as its owner's (edit 29) a frame or a
 * few late; a turn of the view past the sort's threshold sorts the last centres again. (A
 * character skinned in the vertex stage instead, with its own order, is
 * `createWebglSkinnedSplat`.)
 *
 * A streaming place (`loadSplatPlace`) is one of these too, with spherical-harmonics bands
 * (`shDegree`), the rest points a point hook reads (`restPoints`), and the CPU copies of its
 * buffers let go once the GPU holds them (`releaseCpuCopies`).
 */
import { storage } from 'three/tsl';
import { Sphere, Vector3 } from 'three/webgpu';
import type {
  Camera,
  Node,
  Object3D,
  StorageBufferAttribute,
  StorageBufferNode,
  WebGPURenderer,
} from 'three/webgpu';

import {
  acquireClearedSplatGPUBuffers,
  acquireStorageGPUBuffer,
  backendKind,
  BYTES_PER_GAUSSIAN,
  clearStorageAttributeRange,
  createStorageReadback,
  getGPUDevice,
  releaseStorageAttribute,
  releaseStorageCopies,
  splatStorageAttributes,
  type SplatGPUBuffers,
  type SplatStorageAttributes,
  type StorageReadback,
} from './backendBuffers.js';
import {
  createFallbackSorter,
  leaveReadbackTurns,
  noteReadbackCost,
  takeReadbackTurn,
  type FallbackSorter,
} from './fallbackSort.js';
import { createSlotAllocator, type SlotAllocator, type SlotRange } from './slots.js';
import { initCountingSortPatch } from './sortPatch.js';
import { AnimatedGaussianSplat, padStorageCapacity } from './three-fork/AnimatedGaussianSplat.js';

export type { SlotRange } from './slots.js';
export type { SplatGPUBuffers } from './backendBuffers.js';

/** A centre as a plain triple, so producers need no three import. */
export type Vec3Tuple = [number, number, number];

/**
 * The names the four storage nodes of every sink carry ({@link SplatStorageNodes}), so a
 * producer's shader text is the same whichever sink it writes.
 */
export const SINK_NODE_NAMES = {
  center: 'aosSplatCenter',
  covarianceA: 'aosSplatCovA',
  covarianceB: 'aosSplatCovB',
  color: 'aosSplatColor',
} as const;

/**
 * The four gaussian buffers as writable TSL storage nodes, `storageCapacity` elements each.
 *
 * Layout as in `backendBuffers.ts`. A compute node that assigns to `element(instanceIndex)` of
 * these writes the splat on WebGPU and on the WebGL fallback alike. On the fallback the compute
 * runs as transform feedback, which has two consequences a producer must respect: invocation
 * `i` writes element `i` (no offsets, no scattered writes), and each dispatch must cover the
 * whole `storageCapacity`, once per frame — a partial dispatch leaves elements from two frames
 * back, because three double-buffers the attribute and swaps after every pass.
 */
export interface SplatStorageNodes {
  /** `vec4`: `xyz` = centre in local space, `w` written 1. */
  readonly center: StorageBufferNode<'vec4'>;
  /** `vec4`: `(c00, c01, c02, c11)`. */
  readonly covarianceA: StorageBufferNode<'vec4'>;
  /** `vec4`: `(c12, c22, 0, 0)`. */
  readonly covarianceB: StorageBufferNode<'vec4'>;
  /** `uint`: `pack4x8unorm(vec4(r, g, b, a))`. */
  readonly color: StorageBufferNode<'uint'>;
}

/**
 * What a producer writes into.
 *
 * Deliberately small and three-free: a lift shader needs slots, buffers and a way to say the
 * gaussians moved, and nothing else.
 */
export interface SplatSink {
  /** Total gaussians this sink can hold. Fixed for its lifetime. */
  readonly capacity: number;

  /**
   * Reserve a contiguous run of slots.
   *
   * @param count How many gaussians.
   * @returns The range, as `{ offset, count }`.
   */
  allocate(count: number): SlotRange;

  /**
   * Give a range back. The slots are **not** cleared; call `clearSlots` first if the caller
   * is not about to overwrite them.
   *
   * @param range A range from `allocate`.
   * @returns Nothing.
   */
  free(range: SlotRange): void;

  /**
   * The four GPU buffers, in the layout documented in `backendBuffers.ts`. WebGPU only: on
   * the WebGL fallback reading this throws; write through {@link SplatSink.nodes} instead.
   */
  readonly buffers: SplatGPUBuffers;

  /** The four buffers as writable TSL storage nodes, on either backend. */
  readonly nodes: SplatStorageNodes;

  /**
   * Elements actually allocated per buffer: `capacity` padded up to the WebGL fallback's PBO
   * texture shape. The slots past `capacity` are never handed out and stay invisible. A
   * compute on the fallback dispatches exactly this many invocations.
   */
  readonly storageCapacity: number;

  /**
   * Tell the splat its gaussians moved, so the next frame re-sorts.
   *
   * Call it once per frame after the compute pass. Without it the sort only runs when the
   * camera turns more than about 1.81 degrees, and a moving avatar seen from a still camera
   * renders in a stale depth order.
   *
   * @returns Nothing.
   */
  markGaussiansChanged(): void;

  /**
   * The rest centre and group of every slot (a vec4 each), for a point hook; allocated on the first call. Optional:
   * a sink that cannot keep them leaves it out and producers skip the rest points.
   */
  restPoints?(): GPUBuffer;

  /**
   * Declare where the gaussians are, in the object's local space.
   *
   * The sort quantises depth into 4096 bins across this sphere, so a sphere that does not
   * contain the splats costs precision, and frustum culling is off precisely because this
   * value is a promise rather than a measurement.
   *
   * @param center Local-space centre.
   * @param radius Local-space radius.
   * @returns Nothing.
   */
  setBoundingSphere(center: Vec3Tuple, radius: number): void;

  /** The scene object. Add it to a scene, move it, parent it — it is an ordinary `Object3D`. */
  readonly object3D: Object3D;
}

/** Options accepted by {@link createAnimatedSplat}. */
export interface CreateAnimatedSplatOptions {
  /** Gaussians to allocate. Fixed for the object's lifetime. */
  readonly capacity: number;
  /**
   * Where the gaussians will be, in local space. Defaults to a unit sphere at the origin,
   * which is almost certainly wrong; set it as soon as the producer knows.
   */
  readonly boundingSphere?: { readonly center: Vec3Tuple; readonly radius: number };
  /**
   * Sort in `onBeforeRender`. Defaults to `true`, which is what a producer wants: paired with
   * `markGaussiansChanged` it gives exactly one sort per frame.
   */
  readonly autoSort?: boolean;
  /** Draw order. Defaults to {@link SPLAT_RENDER_ORDER}. */
  readonly renderOrder?: number;
  /**
   * What the producer's packed colour bytes mean. `'srgb'` (the default) is what nearly every
   * splat holds, a character trained against photographs among them: drawn only by
   * `gameable/core`'s `attachSrgbPass` (which the engine and `gameable/three`
   * attach), blending on its sRGB values as it was trained; without a pass it draws nothing and
   * warns once. `'linear'` is for a splat trained in linear light: three's convention, drawn in
   * the app's own pass.
   */
  readonly colorSpace?: 'linear' | 'srgb';
  /**
   * The gaussian kernel, the fork's edit 18: `'three'` is three's (cut at 2 sigma, opacity reduced
   * as the 2D blur grows) and `'studio'` the Gameable studio's, which exported characters were
   * made on (cut at 2.83 sigma with the tail subtracted, the trained opacity kept, a 0.075 px²
   * blur): less washed-out thin details (lashes, hair) and no grain from the hard 2-sigma edge.
   * The same switch as {@link CreateAnimatedSplatOptions.pointShape}: `'studio'` is
   * `pointShape: 'studio'`, `'three'` is `'engine'`; a `pointShape` wins when both are given.
   */
  readonly kernel?: 'three' | 'studio';
  /**
   * How each point is drawn (the fork's edits 18, 21, 26 and 27). `'engine'` (the default) keeps three's 2-sigma
   * point with its small-point fade (the dilation's opacity compensation); `'studio'` draws each point as the
   * Gameable studio draws it (the studio kernel above); `'full-opacity'` is the studio's first rule alone (a small
   * point keeps its whole opacity) on the engine's point; `'size-aware'` gives a point the engine's soft shape while
   * it is small on screen and the studio's once it is large, blended across a band of sizes (`setSizeAwareBand`):
   * every character's default look, which the character bridge asks for;
   * `'trained'` draws it as the training renderer did (the whole opacity capped at 0.999, a square to the major axis
   * reaching 3 sigma of it, fragments under 1/255 not drawn): the align lab's measuring switch only, rejected for
   * characters; no package, manifest or bridge may ask for it.
   */
  readonly pointShape?: 'engine' | 'studio' | 'full-opacity' | 'trained' | 'size-aware';
  /**
   * Spherical-harmonics bands, 0 (the default) to 3: the splat then has `shBuffers`, one per band, `storageCapacity`
   * gaussians of three's packed words each (3, 4 and 6 words a gaussian), for the producer to write with the
   * gaussians. A streaming place uses it; a character does not. WebGPU only (the buffers are `GPUBuffer`s).
   */
  readonly shDegree?: number;
}

/**
 * Splats draw after opaque geometry.
 *
 * The material is `transparent` with `depthWrite: false`, so three already puts it in the
 * transparent pass; the render order pins splats *after* ordinary transparent meshes, because
 * a splat cloud has no single depth to sort by and would otherwise be interleaved by its
 * object centre.
 */
export const SPLAT_RENDER_ORDER = 1000;

/**
 * The WebGL fallback reads a splat's centres back for the CPU sort at most this often. A
 * character that animates marks its gaussians changed every frame, but its depth order changes
 * slowly; a readback (~2 ms of main thread at 300k gaussians, more while the card is busy) every
 * frame is the cost this saves. Across splats the page starts one read-back a frame
 * (`takeReadbackTurn`). Camera moves still re-sort at once, from the latest centres.
 */
const FALLBACK_SORT_INTERVAL_MS = 50;

/** A dynamic splat: {@link SplatSink} plus lifecycle. */
export class AnimatedSplat implements SplatSink {
  readonly capacity: number;
  readonly storageCapacity: number;
  readonly nodes: SplatStorageNodes;
  /**
   * One `GPUBuffer` per spherical-harmonics band asked for (`shDegree`): band 1 is 3 words a gaussian, band 2 is 4,
   * band 3 is 6, in three's packing, `storageCapacity` gaussians each. Empty without bands, and on the WebGL fallback.
   */
  readonly shBuffers: readonly GPUBuffer[];
  /** The fork instance. Typed as the fork, not as `Object3D`, for `object3D` consumers. */
  readonly splat: AnimatedGaussianSplat;

  /** The WebGPU device, or null on the WebGL fallback. */
  readonly #device: GPUDevice | null;
  readonly #buffers: SplatGPUBuffers | null;
  readonly #attributes: SplatStorageAttributes;
  /** Kept for `dispose`, which has to reach the backend again to free the storage buffers. */
  readonly #renderer: WebGPURenderer;
  readonly #slots: SlotAllocator;
  readonly #center = new Vector3();
  /** WebGL fallback only: the fenced centre readback and the draw order's sorter. */
  readonly #fallback: {
    readback: StorageReadback | null;
    /** Arrays a read-back can land in (the sorter keeps the latest centres, hands the last back). */
    readonly spares: Float32Array[];
    /** An order array the sorter handed back, filled again by the next sort. */
    order: Uint32Array | null;
    sorter: FallbackSorter | null;
    /** A sort is asked for and not answered yet. */
    sorting: boolean;
    /** The sorter holds centres (a view turn can sort them again). */
    sorted: boolean;
    /** Centres landed and not yet sent to the sorter. */
    landed: Float32Array | null;
    /** The view turned while a sort was out: sort again when it answers. */
    again: boolean;
    /** The camera of the last draw, for the order's direction. */
    camera: Camera | null;
    seq: number;
    changed: boolean;
    /** `performance.now()` at the last readback's start. */
    lastStart: number;
  } | null;
  #disposed = false;

  /**
   * Use {@link createAnimatedSplat}; the GPU buffers must be acquired before the object is
   * usable, and that needs an initialised renderer.
   *
   * @param renderer An initialised `WebGPURenderer`, on WebGPU or the WebGL2 fallback.
   * @param options Capacity, bounds and draw order.
   */
  constructor(renderer: WebGPURenderer, options: CreateAnimatedSplatOptions) {
    const { capacity } = options;
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError(
        `@gameable/splat: capacity must be a positive integer, got ${String(capacity)}`,
      );
    }

    const webgl = backendKind(renderer) === 'webgl';
    this.#device = webgl ? null : getGPUDevice(renderer);
    this.#renderer = renderer;
    this.capacity = capacity;
    this.storageCapacity = padStorageCapacity(capacity);
    this.#slots = createSlotAllocator(capacity);

    const bounds = options.boundingSphere;
    const splat = new AnimatedGaussianSplat(
      {
        capacity,
        boundingSphere:
          bounds === undefined
            ? undefined
            : new Sphere(new Vector3(...bounds.center), bounds.radius),
        colorSpace: options.colorSpace ?? 'srgb',
        kernel: options.kernel,
        pointShape: options.pointShape,
        shDegree: options.shDegree,
      },
      { autoSort: options.autoSort ?? true },
    );
    splat.name = 'AnimatedSplat';
    splat.renderOrder = options.renderOrder ?? SPLAT_RENDER_ORDER;

    this.splat = splat;
    this.#attributes = splatStorageAttributes(splat);
    const n = this.storageCapacity;
    const attribute = (a: object): StorageBufferAttribute => a as StorageBufferAttribute;
    // Fixed names, the same on every sink: three keeps one compiled program per shader text and
    // names an unnamed buffer by its node's global id (NodeBuffer_<id>), so a producer writing two
    // sinks (two characters) built two texts and compiled twice. Named, every character of a
    // layout shares one program (Millennial's seven on the team's deformation compiled 13 programs
    // of one layout, 150 to 500 ms each). One shader never writes two sinks.
    this.nodes = {
      center: storage(attribute(this.#attributes.center), 'vec4', n).setName(
        SINK_NODE_NAMES.center,
      ),
      covarianceA: storage(attribute(this.#attributes.covarianceA), 'vec4', n).setName(
        SINK_NODE_NAMES.covarianceA,
      ),
      covarianceB: storage(attribute(this.#attributes.covarianceB), 'vec4', n).setName(
        SINK_NODE_NAMES.covarianceB,
      ),
      color: storage(attribute(this.#attributes.color), 'uint', n).setName(SINK_NODE_NAMES.color),
    };
    // (made empty on the card: the build clears every slot on the GPU, createAnimatedSplat's clearSlots)
    this.#buffers = webgl ? null : acquireClearedSplatGPUBuffers(renderer, splat);
    const bands = (splat as unknown as { _buffers: Record<string, unknown> })._buffers;
    const shBuffers: GPUBuffer[] = [];
    for (let band = 1; band <= (webgl ? 0 : (options.shDegree ?? 0)); band += 1) {
      const attribute = bands[`sphericalHarmonics${String(band)}Attribute`];
      if (attribute !== undefined && attribute !== null) {
        shBuffers.push(acquireStorageGPUBuffer(renderer, attribute));
      }
    }
    this.shBuffers = shBuffers;

    if (webgl) {
      this.#fallback = {
        readback: null,
        spares: [],
        order: null,
        sorter: null,
        sorting: false,
        sorted: false,
        landed: null,
        again: false,
        camera: null,
        seq: 0,
        changed: false,
        lastStart: Number.NEGATIVE_INFINITY,
      };
      // Poll the readback and ask for an order right before the fork draws. The fork's own
      // `onBeforeRender` then takes the owner's order (edit 29) and switches the storage reads
      // to the PBO textures the draw needs, unchanged.
      const upstream = splat.onBeforeRender.bind(splat);
      splat.onBeforeRender = (...args: Parameters<typeof upstream>) => {
        this.#syncSort(args[2]);
        upstream(...args);
      };
    } else {
      this.#fallback = null;
    }
  }

  /**
   * The four GPU buffers. WebGPU only.
   *
   * @returns The buffers, acquired at construction.
   * @throws {Error} On the WebGL fallback, which has no `GPUBuffer`s; use {@link nodes}.
   */
  get buffers(): SplatGPUBuffers {
    if (this.#buffers === null) {
      throw new Error(
        '@gameable/splat: this AnimatedSplat is on the WebGL2 fallback, which has no GPUBuffers. ' +
          'Write the gaussians with a TSL compute node over `sink.nodes` instead.',
      );
    }
    return this.#buffers;
  }

  /**
   * The scene object.
   *
   * @returns The fork instance, which is an ordinary `Object3D`.
   */
  get object3D(): Object3D {
    return this.splat;
  }

  /**
   * Scale each fragment's opacity by a node built from the splat's view-space centre, or
   * pass null to draw as before. See the fork's edit 15.
   *
   * @param builder Returns a float node from the view-space centre (a `vec3` node).
   * @returns Nothing.
   */
  setFragmentAlpha(builder: ((view: Node) => Node) | null): void {
    this.splat.setFragmentAlpha(builder);
  }

  /**
   * Set per-view opacity compensation on owned points. Off by default.
   *
   * @param on Whether to compensate the projected covariance with a 0.075 pixel blur.
   * @param range Slots to change; omitted means the whole cloud.
   * @returns Nothing.
   */
  setAntialiased(on: boolean, range?: SlotRange): void {
    this.splat.setAntialiased(on, range?.offset ?? 0, range?.count ?? this.capacity);
  }

  /**
   * Multiply every gaussian's colour, in linear light after the colour-space decode: a tint and
   * an exposure, to fit a character into a scene's light. `(1, 1, 1)` is the file's colour. Set it
   * as often as you like (a uniform).
   *
   * @param r Red multiplier.
   * @param g Green multiplier.
   * @param b Blue multiplier.
   * @returns Nothing.
   */
  setColorScale(r: number, g: number, b: number): void {
    this.splat.setColorScale(r, g, b);
  }

  /**
   * Slots currently handed out.
   *
   * @returns The count.
   */
  get used(): number {
    return this.#slots.used;
  }

  /**
   * Slots not handed out. Named `available`, because `free` is the method above.
   *
   * @returns The count.
   */
  get available(): number {
    return this.#slots.available;
  }

  /**
   * The longest run of free slots, the most one `allocate` can give.
   *
   * @returns The count.
   */
  get largestFree(): number {
    return this.#slots.largestFree;
  }

  /**
   * Reserve a contiguous run of slots.
   *
   * @param count How many gaussians.
   * @returns The range.
   */
  allocate(count: number): SlotRange {
    this.#assertLive();
    return this.#slots.allocate(count);
  }

  /**
   * Give a range back.
   *
   * @param range A range from {@link AnimatedSplat.allocate}.
   * @returns Nothing.
   */
  free(range: SlotRange): void {
    this.#assertLive();
    this.setAntialiased(false, range);
    this.#slots.free(range);
  }

  /**
   * Zero a slot range, which makes it invisible: a colour word of 0 is alpha 0.
   *
   * This is a `queue.writeBuffer` of zeros, which is allowed here precisely because it is not
   * a per-frame operation — it runs when a branch is allocated or retired. A producer must
   * never upload gaussian data this way; that is what the compute pass is for.
   *
   * @param range The range to clear. Defaults to the whole capacity.
   * @returns Nothing.
   */
  clearSlots(range?: SlotRange): void {
    this.#assertLive();
    const offset = range?.offset ?? 0;
    const count = range?.count ?? this.capacity;
    if (count <= 0) return;
    if (offset < 0 || offset + count > this.capacity) {
      throw new RangeError(
        `@gameable/splat: clearSlots([${String(offset)}, ${String(offset + count)}) ) is outside ` +
          `capacity ${String(this.capacity)}`,
      );
    }

    if (this.#device === null || this.#buffers === null) {
      const a = this.#attributes;
      for (const [attribute, stride] of [
        [a.center, 16],
        [a.covarianceA, 16],
        [a.covarianceB, 16],
        [a.color, 4],
      ] as const) {
        clearStorageAttributeRange(this.#renderer, attribute, offset * stride, count * stride);
      }
      return;
    }

    // Cleared by the GPU itself (clearBuffer): no zeros made and copied on the page thread. Uploading them a megabyte a
    // call took about 0.13 s of the page for a 1.57 M-gaussian character's first build.
    const encoder = this.#device.createCommandEncoder({ label: 'clear splat slots' });
    for (const [buffer, stride] of [
      [this.#buffers.center, 16],
      [this.#buffers.covarianceA, 16],
      [this.#buffers.covarianceB, 16],
      [this.#buffers.color, 4],
    ] as const) {
      encoder.clearBuffer(buffer, offset * stride, count * stride);
    }
    this.#device.queue.submit([encoder.finish()]);
  }

  /**
   * Force a re-sort on the next frame.
   *
   * On the WebGL fallback this asks for a readback of the centres instead (at most one every
   * 50 ms); the sort runs when it lands. Calls while one is in flight coalesce into the next.
   *
   * @returns Nothing.
   */
  markGaussiansChanged(): void {
    this.#assertLive();
    if (this.#fallback !== null) {
      this.#fallback.changed = true;
      return;
    }
    this.splat.markGaussiansChanged();
  }

  /**
   * Declare where the gaussians are, in local space.
   *
   * @param center Local-space centre.
   * @param radius Local-space radius.
   * @returns Nothing.
   */
  setBoundingSphere(center: Vec3Tuple, radius: number): void {
    this.#assertLive();
    this.#center.set(center[0], center[1], center[2]);
    this.splat.setBoundingSphere(this.#center, radius);
  }

  /**
   * The GPU buffer of each point's rest centre and group, for a point hook
   * (`AnimatedGaussianSplat.setPointHook`): a vec4 a slot, xyz the rest centre in the splat's own space, w the group.
   * Allocated on the first call (16 bytes a slot); the producer writes it with `device.queue.writeBuffer`. WebGPU
   * only: on the WebGL fallback it throws (the hook reads `center` for the rest centre there).
   *
   * @returns The buffer.
   * @throws {Error} On the WebGL fallback.
   * @example
   * ```ts
   * const rest = sink.restPoints();
   * device.queue.writeBuffer(rest, range.offset * 16, restData);
   * ```
   */
  restPoints(): GPUBuffer {
    this.#assertLive();
    if (this.#device === null) {
      throw new Error(
        '@gameable/splat: restPoints needs the WebGPU backend; on the WebGL2 fallback a point hook reads center as the rest centre',
      );
    }
    return acquireStorageGPUBuffer(this.#renderer, this.splat.ensureRestPoints());
  }

  /**
   * Let go of the CPU copies three keeps of buffers the GPU already holds: the zero-filled arrays the
   * capacity was uploaded from, the sort's, the colour pass's. A producer that writes the GPU buffers
   * itself never needs them, and at millions of gaussians they are hundreds of megabytes. Buffers not
   * yet on the GPU (the sort's before its first frame) stay: call again after a frame until `waiting`
   * is 0. Nothing happens on the WebGL fallback, whose transform feedback and readback keep the arrays.
   *
   * @returns Bytes freed now, and how many buffers are still waiting for their first frame.
   */
  releaseCpuCopies(): { bytes: number; waiting: number } {
    this.#assertLive();
    const released = releaseStorageCopies(this.#renderer, this.splat.storageAttributes());
    // The sort's own CPU scratch (its WebGL path's bins and counts): a dynamic splat on WebGPU never sorts there.
    const sort = (this.splat as unknown as { _sort?: { _cpuBins?: Uint32Array } })._sort;
    if (this.#device !== null && sort?._cpuBins !== undefined && sort._cpuBins.length > 0) {
      released.bytes += sort._cpuBins.byteLength;
      sort._cpuBins = new Uint32Array(0);
    }
    return released;
  }

  /**
   * Detach from the scene and release the geometry, material and every storage buffer.
   *
   * "Every storage buffer" is nine of them (more with bands, rest points or a place's projected
   * squares): the four gaussian buffers, the spherical-harmonics
   * contribution buffer if the pre-pass ever ran, and the four the sort holds. Three frees none
   * of them on its own — `BufferAttribute.dispose()` dispatches an event nothing listens for on
   * a storage attribute — so a despawned character used to leak about 2 MB of GPU memory.
   *
   * Idempotent, and every mutating method throws afterwards.
   *
   * @returns Nothing.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.splat.removeFromParent();
    const fallback = this.#fallback;
    if (fallback !== null) {
      fallback.readback?.dispose();
      fallback.sorter?.dispose();
      leaveReadbackTurns(this.#renderer, this);
    }
    this.splat.dispose((attribute) => {
      releaseStorageAttribute(this.#renderer, attribute);
    });
    this.#slots.reset();
  }

  /**
   * WebGL fallback: land a finished centre readback and ask the sorter for an order (or again
   * for the last centres when the view turned past the sort's threshold), and start the next
   * read-back when the gaussians changed, at most every 50 ms and only on the page's one turn a
   * frame (`takeReadbackTurn`). Runs from `onBeforeRender`, i.e. after this frame's compute.
   *
   * @param camera The camera of this draw.
   * @returns Nothing.
   */
  #syncSort(camera: Camera): void {
    const fallback = this.#fallback;
    if (fallback === null || this.#disposed) return;
    fallback.camera = camera;
    fallback.readback ??= createStorageReadback(this.#renderer, this.#attributes.center);
    const { readback } = fallback;
    if (fallback.sorter === null) {
      const sorter = createFallbackSorter();
      fallback.sorter = sorter;
      sorter.onOrder = (reply) => {
        this.#takeOrder(reply.order, reply.spare);
      };
    }
    // A finished read-back lands in an array of the splat's own, handed to the sorter.
    if (readback.pending) {
      const into = fallback.spares.pop() ?? new Float32Array(readback.length);
      const t0 = performance.now();
      if (readback.poll(into)) {
        fallback.landed = into;
        // The page waited for the graphics process: the next read-back waits in proportion.
        const t1 = performance.now();
        noteReadbackCost(this.#renderer, t1 - t0, t1);
      } else fallback.spares.push(into);
    }
    if (fallback.landed !== null || (fallback.sorted && this.#viewTurned(camera))) {
      if (fallback.sorting) fallback.again = true;
      else this.#askOrder(camera);
    }
    const now = performance.now();
    if (
      fallback.changed &&
      !readback.pending &&
      fallback.landed === null &&
      now - fallback.lastStart >= FALLBACK_SORT_INTERVAL_MS &&
      takeReadbackTurn(this.#renderer, this, fallback.lastStart, now) &&
      readback.start()
    ) {
      fallback.changed = false;
      fallback.lastStart = now;
    }
  }

  /**
   * Whether the view turned past the sort's threshold since the last order.
   *
   * @param camera The camera.
   * @returns True when a new order is due for the view alone.
   */
  #viewTurned(camera: Camera): boolean {
    const fork = this.splat as unknown as { _buffers: { ownerSorted?: boolean } };
    return fork._buffers.ownerSorted === true && this.splat.sortViewMoved(camera);
  }

  /**
   * Ask the sorter for an order for this camera, with the centres that landed if any.
   *
   * @param camera The camera.
   * @returns Nothing.
   */
  #askOrder(camera: Camera): void {
    const fallback = this.#fallback;
    if (fallback === null || fallback.sorter === null) return;
    const fork = this.splat as unknown as {
      _updateSortUniforms(camera: Camera): void;
      _sortMatrix: { value: { elements: ArrayLike<number> } };
      _sortDepthRange: { value: { x: number; y: number } };
      _sort: { count: number };
    };
    // The fork's own sort values for this camera: the same matrix and depth range its CPU sort
    // used.
    this.splat.updateWorldMatrix(true, false);
    fork._updateSortUniforms(camera);
    const near = fork._sortDepthRange.value.x;
    const range = Math.max(fork._sortDepthRange.value.y - near, 0.0001);
    const centres = fallback.landed;
    fallback.landed = null;
    const order = fallback.order;
    fallback.order = null;
    fallback.sorting = true;
    fallback.again = false;
    fallback.seq += 1;
    if (centres) fallback.sorted = true;
    fallback.sorter.request({
      seq: fallback.seq,
      matrix: Float64Array.from(fork._sortMatrix.value.elements),
      near,
      range,
      count: fork._sort.count,
      ...(centres ? { centres } : {}),
      ...(order ? { order } : {}),
    });
  }

  /**
   * An order from the sorter: the fork's owner order (edit 29) for the last camera, the centres
   * it let go kept for the next read-back, and the next request sent when one waits.
   *
   * @param order Slot indices, back to front.
   * @param spare Centres the sorter let go, or none.
   * @returns Nothing.
   */
  #takeOrder(order: Uint32Array, spare: Float32Array | undefined): void {
    const fallback = this.#fallback;
    if (fallback === null) return;
    fallback.sorting = false;
    // One spare is enough: the sorter holds the latest centres and hands the last ones back.
    if (spare && fallback.spares.length === 0) fallback.spares.push(spare);
    if (this.#disposed) return;
    const camera = fallback.camera;
    if (camera !== null) this.splat.setSortOrder(order, camera);
    fallback.order = order;
    if ((fallback.again || fallback.landed !== null) && camera !== null) this.#askOrder(camera);
  }

  /**
   * Guard every mutating call.
   *
   * @returns Nothing.
   */
  #assertLive(): void {
    if (this.#disposed) {
      throw new Error('@gameable/splat: this AnimatedSplat has been disposed');
    }
  }
}

/**
 * Build a dynamic splat on an initialised renderer.
 *
 * Asynchronous by contract rather than by need: acquiring the buffers is synchronous today,
 * but the call sits on the boundary where a backend could have to be asked for something, and
 * every caller already awaits.
 *
 * Works on WebGPU and on the WebGL2 fallback. On the fallback there are no `GPUBuffer`s: write
 * through `sink.nodes` with a TSL compute node dispatched over `sink.storageCapacity`.
 *
 * @param renderer An initialised `WebGPURenderer`.
 * @param options Capacity, bounds and draw order.
 * @returns The sink, with its GPU buffers already acquired on WebGPU.
 * @throws {Error} When the renderer is not initialised.
 *
 * @example
 * ```ts
 * import { createAnimatedSplat } from 'gameable/splat';
 *
 * const sink = await createAnimatedSplat(renderer, {
 *   capacity: 250_000,
 *   boundingSphere: { center: [0, 1, 0], radius: 1.4 },
 * });
 * scene.add(sink.object3D);
 *
 * const head = sink.allocate(120_000);
 * // ... compute pass writes sink.buffers.* over [head.offset, head.offset + head.count)
 * sink.markGaussiansChanged();
 *
 * // Either backend: a TSL compute node over the storage nodes, one invocation per slot.
 * import { Fn, instanceIndex, vec4 } from 'three/tsl';
 * const lift = Fn(() => {
 *   sink.nodes.center.element(instanceIndex).assign(vec4(0, 1, 0, 1));
 * })().compute(sink.storageCapacity);
 * renderer.compute(lift);
 * sink.markGaussiansChanged();
 * ```
 */
export function createAnimatedSplat(
  renderer: WebGPURenderer,
  options: CreateAnimatedSplatOptions,
): Promise<AnimatedSplat> {
  initCountingSortPatch();
  const splat = new AnimatedSplat(renderer, options);
  // Unallocated capacity must be invisible, not whatever the driver left in the pages.
  // three zero-fills on upload, but say it explicitly: it costs one upload at build time.
  splat.clearSlots();
  return Promise.resolve(splat);
}

/** Bytes one gaussian occupies across the four buffers. Re-exported for capacity budgeting. */
export { BYTES_PER_GAUSSIAN };
