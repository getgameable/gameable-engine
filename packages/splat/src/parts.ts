/**
 * Parts that move inside one splat.
 *
 * Splats sort only against others in the same object (`docs/concepts/splats.md`, Draw order), so
 * a thing made of points that stands in a place made of points has to be in the place's own
 * object to be hidden by what is in front of it and to hide what is behind. This file is that:
 * a splat asset grown by room for a number of parts, each part a group of gaussians that moves
 * as one, by a matrix, and is drawn and sorted with everything else in the object.
 *
 * A part's gaussians are kept at rest (in the part's own frame) in four small storage buffers.
 * When a part moves, one compute pass writes every part's gaussians into the object's own
 * buffers (centre through the matrix, covariance as `M S M^T`), and the object sorts again. A
 * part that is not shown is written with no opacity, so it costs the sort its share and nothing
 * else. WebGPU only: on the WebGL fallback a compute pass must write every slot of a buffer, the
 * place's too, so there the caller draws a moving thing as an object of its own.
 */
import { createGaussianSplatGeometry } from 'three/addons/utils/GaussianSplatUtils.js';
import {
  Fn,
  If,
  dot,
  instanceIndex,
  select,
  storage,
  uint,
  uniform,
  uniformArray,
  vec3,
  vec4,
} from 'three/tsl';
import {
  Matrix4,
  StorageInstancedBufferAttribute,
  Vector4,
  type ComputeNode,
  type Node,
  type StorageBufferAttribute,
  type WebGPURenderer,
} from 'three/webgpu';

import { splatStorageAttributes } from './backendBuffers.js';
import type { SlotRange } from './slots.js';
import type { SplatAsset } from './static.js';

/** The object a set of parts writes into: the fork, made from {@link SplatParts.asset}. */
interface PartsTarget {
  /** Tells the object its gaussians moved, so its next draw sorts again. */
  markGaussiansChanged(): void;
}

/** Parts that move inside a splat that already has room for them ({@link createSplatPartsIn}). */
export interface SplatPartsIn {
  /** Where each part's gaussians are in the object, in the order the counts were given. */
  readonly ranges: readonly SlotRange[];
  /**
   * Name the object the parts are written into. Call once, with the object made from
   * {@link SplatParts.asset} (or, for {@link createSplatPartsIn}, the object that has the room).
   *
   * @param object The splat object.
   * @returns Nothing.
   */
  bind(object: object): void;
  /**
   * Give a part its gaussians, at rest in the part's own frame. More than the part has room
   * for are left out; the part stays hidden until {@link SplatParts.show}.
   *
   * @param part Which part.
   * @param asset The part's gaussians (spherical-harmonics bands are not carried).
   * @returns How many gaussians were taken.
   */
  fill(part: number, asset: SplatAsset): number;
  /**
   * Show or hide a part.
   *
   * @param part Which part.
   * @param shown True to draw it.
   * @returns Nothing.
   */
  show(part: number, shown: boolean): void;
  /**
   * Put a part somewhere.
   *
   * @param part Which part.
   * @param matrix From the part's own frame to the object's local frame. Copied.
   * @returns Nothing.
   */
  move(part: number, matrix: Matrix4): void;
  /**
   * Write what changed since the last call. Call once a frame, before the render.
   *
   * @param renderer The renderer the object is drawn with.
   * @returns True when a pass ran.
   */
  flush(renderer: WebGPURenderer): boolean;
  /**
   * Let go of the rest buffers. The object is the caller's to dispose.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/** Parts that move inside one splat. */
export interface SplatParts extends SplatPartsIn {
  /** The base asset grown by room for the parts: make the object from this one. */
  readonly asset: SplatAsset;
}

/**
 * Grow a splat asset by room for parts that move.
 *
 * The object made from the result draws the base as before; each part is a group of gaussians
 * appended to it, filled from an asset of its own, moved by a matrix and sorted with the rest.
 * WebGPU only (check `isWebGPUBackend(renderer)` first).
 *
 * @param base The splat the parts stand in (a place). Its geometry is copied, not changed.
 * @param counts How many gaussians each part has room for.
 * @returns The parts, with the grown asset to make the object from.
 *
 * @example
 * ```ts
 * import { createSplatObject, createSplatParts } from 'gameable/splat';
 *
 * const parts = createSplatParts(place, [trunk.count]);
 * const object = createSplatObject(parts.asset, { receiveShadows: true });
 * scene.add(object);
 * parts.bind(object);
 * parts.fill(0, trunk);
 * parts.show(0, true);
 * parts.move(0, trunkToPlace); // then, each frame: parts.flush(renderer)
 * ```
 */
export function createSplatParts(base: SplatAsset, counts: readonly number[]): SplatParts {
  const baseCount = base.count;
  let total = 0;
  for (const count of counts) total += Math.max(0, Math.floor(count));
  const all = baseCount + total;

  // ---- the grown asset: the base's own gaussians, then the parts' room, empty
  const from = base.geometry;
  const grow = <T extends Float32Array | Uint8ClampedArray | Uint32Array>(
    name: string,
    make: (length: number) => T,
    size: number,
  ): T => {
    const source = from.getAttribute(name).array as unknown as ArrayLike<number>;
    const out = make(all * size);
    out.set(source);
    return out;
  };
  const centers = grow('position', (n) => new Float32Array(n), 3);
  const covariances = grow('covariance', (n) => new Float32Array(n), 6);
  const colors = grow('color', (n) => new Uint8ClampedArray(n), 4);
  // Room not yet filled stands at the base's middle, a speck with no opacity.
  const middle = base.boundingSphere.center;
  for (let i = baseCount; i < all; i += 1) {
    centers[i * 3] = middle.x;
    centers[i * 3 + 1] = middle.y;
    centers[i * 3 + 2] = middle.z;
    covariances[i * 6] = 1e-8;
    covariances[i * 6 + 3] = 1e-8;
    covariances[i * 6 + 5] = 1e-8;
  }
  const bands: Record<string, Uint32Array> = {};
  for (let degree = 1; degree <= base.shDegree; degree += 1) {
    const name = `sphericalHarmonics${String(degree)}`;
    const words = from.getAttribute(name).itemSize;
    // A band's zero is the byte 128: a part has no view-dependent colour.
    bands[`sh${String(degree)}`] = grow(name, (n) => new Uint32Array(n).fill(0x80808080), words);
  }
  const geometry = createGaussianSplatGeometry(centers, covariances, colors, bands);
  geometry.userData.colorSpace = from.userData.colorSpace as unknown;
  geometry.boundingSphere = base.boundingSphere.clone();
  const asset: SplatAsset = {
    geometry,
    count: all,
    shDegree: base.shDegree,
    boundingSphere: base.boundingSphere.clone(),
    format: base.format,
    url: base.url,
    // What stands in the base's own frame goes on with it: the parts' room adds no points there.
    // (A bake is per gaussian, and the count has grown: it is not carried.)
    ...(base.shadowSources !== undefined ? { shadowSources: base.shadowSources } : {}),
    ...(base.lightProbes !== undefined ? { lightProbes: base.lightProbes } : {}),
  };

  return { asset, ...createSplatPartsIn(baseCount, counts) };
}

/**
 * Parts that move inside a splat that already has room for them: the same as
 * {@link createSplatParts}, for an object whose own slots from `first` on are kept free for
 * the parts (a dynamic splat made with the capacity, say: the joined places of a world).
 * WebGPU only (check `isWebGPUBackend(renderer)` first).
 *
 * @param first The object's first slot kept for the parts; the parts follow one another from it.
 * @param counts How many gaussians each part has room for.
 * @returns The parts; `bind` them to the object.
 *
 * @example
 * ```ts
 * import { createAnimatedSplat, createSplatPartsIn } from 'gameable/splat';
 *
 * const sink = await createAnimatedSplat(renderer, { capacity: 1_000_000 + trunk.count });
 * const parts = createSplatPartsIn(1_000_000, [trunk.count]);
 * parts.bind(sink.splat);
 * parts.fill(0, trunk);
 * parts.show(0, true); // then, each frame: parts.flush(renderer)
 * ```
 */
export function createSplatPartsIn(first: number, counts: readonly number[]): SplatPartsIn {
  const baseCount = Math.max(0, Math.floor(first));
  const ranges: SlotRange[] = [];
  let total = 0;
  for (const count of counts) {
    const n = Math.max(0, Math.floor(count));
    ranges.push({ offset: baseCount + total, count: n });
    total += n;
  }

  // ---- the parts at rest
  const room = Math.max(1, total);
  const restCenter = new Float32Array(room * 4);
  const restCovA = new Float32Array(room * 4);
  const restCovB = new Float32Array(room * 4);
  const restColor = new Uint32Array(room);
  // The part's index rides beside each centre.
  ranges.forEach((range, part) => {
    for (let i = 0; i < range.count; i += 1) {
      restCenter[(range.offset - baseCount + i) * 4 + 3] = part;
    }
  });
  const attributes = {
    center: new StorageInstancedBufferAttribute(restCenter, 4),
    covA: new StorageInstancedBufferAttribute(restCovA, 4),
    covB: new StorageInstancedBufferAttribute(restCovB, 4),
    color: new StorageInstancedBufferAttribute(restColor, 1),
  };
  const matrices = Array.from({ length: Math.max(1, counts.length) }, () => new Matrix4());
  const shown = Array.from({ length: Math.max(1, counts.length) }, () => new Vector4(0, 0, 0, 0));

  let target: PartsTarget | null = null;
  let compute: ComputeNode | null = null;
  let dirty = false;

  /**
   * The pass that writes every part's gaussians into the object's own buffers.
   *
   * @param object The object made from the grown asset.
   * @returns The compute node.
   */
  const build = (object: object): ComputeNode => {
    const out = splatStorageAttributes(object);
    // Every slot the object's buffers hold (a dynamic splat's are padded past its capacity).
    const all = (out.center as { count: number }).count;
    const write = <T extends 'vec4' | 'uint'>(attribute: object, type: T, name: string) => {
      const node = storage(attribute as StorageBufferAttribute, type, all);
      node.setName(name);
      return node;
    };
    const read = <T extends 'vec4' | 'uint'>(
      attribute: StorageInstancedBufferAttribute,
      type: T,
      name: string,
    ) => {
      const node = storage(attribute, type, room).toReadOnly();
      node.setName(name);
      return node;
    };
    const outCenter = write(out.center, 'vec4', 'splatPartsOutCenter');
    const outCovA = write(out.covarianceA, 'vec4', 'splatPartsOutCovA');
    const outCovB = write(out.covarianceB, 'vec4', 'splatPartsOutCovB');
    const outColor = write(out.color, 'uint', 'splatPartsOutColor');
    const inCenter = read(attributes.center, 'vec4', 'splatPartsCenter');
    const inCovA = read(attributes.covA, 'vec4', 'splatPartsCovA');
    const inCovB = read(attributes.covB, 'vec4', 'splatPartsCovB');
    const inColor = read(attributes.color, 'uint', 'splatPartsColor');
    const matrixOf = uniformArray<'mat4'>(matrices, 'mat4');
    matrixOf.setName('splatPartsMatrix');
    const shownOf = uniformArray<'vec4'>(shown, 'vec4');
    shownOf.setName('splatPartsShown');
    const first = uniform(baseCount, 'uint');
    const count = uniform(total, 'uint');

    const place = Fn(() => {
      const i = instanceIndex;
      If(i.lessThan(count), () => {
        const rest = vec4(inCenter.element(i)).toVar('rest');
        const part = uint(rest.w).toVar('part');
        const m = matrixOf.element(part).toVar('m');
        const p = m.mul(vec4(rest.xyz, 1)).xyz;
        // The matrix's columns, and from them its rows.
        const j0 = m.mul(vec4(1, 0, 0, 0)).xyz.toVar('j0');
        const j1 = m.mul(vec4(0, 1, 0, 0)).xyz.toVar('j1');
        const j2 = m.mul(vec4(0, 0, 1, 0)).xyz.toVar('j2');
        const r0 = vec3(j0.x, j1.x, j2.x).toVar('r0');
        const r1 = vec3(j0.y, j1.y, j2.y).toVar('r1');
        const r2 = vec3(j0.z, j1.z, j2.z).toVar('r2');
        const a = vec4(inCovA.element(i)).toVar('a');
        const b = vec4(inCovB.element(i)).toVar('b');
        // The covariance at rest as three rows (it is symmetric), then M S M^T.
        const c0 = vec3(a.x, a.y, a.z).toVar('c0');
        const c1 = vec3(a.y, a.w, b.x).toVar('c1');
        const c2 = vec3(a.z, b.x, b.y).toVar('c2');
        const through = (v: Node<'vec3'>): Node<'vec3'> => vec3(dot(c0, v), dot(c1, v), dot(c2, v));
        const t0 = through(r0).toVar('t0');
        const t1 = through(r1).toVar('t1');
        const t2 = through(r2).toVar('t2');
        const slot = i.add(first).toVar('slot');
        outCenter.element(slot).assign(vec4(p, 1));
        outCovA.element(slot).assign(vec4(dot(r0, t0), dot(r0, t1), dot(r0, t2), dot(r1, t1)));
        outCovB.element(slot).assign(vec4(dot(r1, t2), dot(r2, t2), 0, 0));
        outColor
          .element(slot)
          .assign(select(shownOf.element(part).x.greaterThan(0.5), inColor.element(i), uint(0)));
      });
    });
    return place().compute(room, [64]);
  };

  return {
    ranges,
    bind(object) {
      target = object as PartsTarget;
      compute = total > 0 ? build(object) : null;
      dirty = total > 0;
    },
    fill(part, source) {
      if (part < 0 || part >= ranges.length) return 0;
      const range = ranges[part];
      const take = Math.min(range.count, source.count);
      const at = range.offset - baseCount;
      const position = source.geometry.getAttribute('position').array as ArrayLike<number>;
      const covariance = source.geometry.getAttribute('covariance').array as ArrayLike<number>;
      const color = source.geometry.getAttribute('color').array as ArrayLike<number>;
      for (let i = 0; i < take; i += 1) {
        const o = (at + i) * 4;
        restCenter[o] = position[i * 3] ?? 0;
        restCenter[o + 1] = position[i * 3 + 1] ?? 0;
        restCenter[o + 2] = position[i * 3 + 2] ?? 0;
        restCovA[o] = covariance[i * 6] ?? 0;
        restCovA[o + 1] = covariance[i * 6 + 1] ?? 0;
        restCovA[o + 2] = covariance[i * 6 + 2] ?? 0;
        restCovA[o + 3] = covariance[i * 6 + 3] ?? 0;
        restCovB[o] = covariance[i * 6 + 4] ?? 0;
        restCovB[o + 1] = covariance[i * 6 + 5] ?? 0;
        restColor[at + i] =
          ((color[i * 4] ?? 0) |
            ((color[i * 4 + 1] ?? 0) << 8) |
            ((color[i * 4 + 2] ?? 0) << 16) |
            ((color[i * 4 + 3] ?? 0) << 24)) >>>
          0;
      }
      // What the part has room for and the file did not fill stays invisible.
      for (let i = take; i < range.count; i += 1) restColor[at + i] = 0;
      attributes.center.needsUpdate = true;
      attributes.covA.needsUpdate = true;
      attributes.covB.needsUpdate = true;
      attributes.color.needsUpdate = true;
      dirty = true;
      return take;
    },
    show(part, on) {
      if (part < 0 || part >= ranges.length) return;
      const flag = shown[part];
      if (flag.x === (on ? 1 : 0)) return;
      flag.x = on ? 1 : 0;
      dirty = true;
    },
    move(part, matrix) {
      if (part < 0 || part >= ranges.length) return;
      matrices[part].copy(matrix);
      dirty = true;
    },
    flush(renderer) {
      if (!dirty || compute === null || target === null) return false;
      dirty = false;
      void renderer.compute(compute);
      target.markGaussiansChanged();
      return true;
    },
    dispose() {
      compute?.dispose();
      compute = null;
      target = null;
    },
  };
}
