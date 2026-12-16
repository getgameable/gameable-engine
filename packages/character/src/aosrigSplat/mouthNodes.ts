/**
 * The mouth's two GPU passes as TSL compute nodes, so the inside of the mouth draws on WebGPU
 * and on the WebGL2 fallback from one source. They read the head pass's output (`gnmNode.ts`, a
 * `vec4` per vertex).
 *
 * What the fallback asks for, as in `boundSplatNode.ts`: there a compute is transform feedback,
 * so every input is a PBO texture and each invocation writes exactly its own element of each
 * output.
 *
 * - The teeth: on WebGL one dispatch covers the teeth's whole sink, and slots outside their range
 *   are written invisible; on WebGPU the dispatch covers the points and writes at `offset + i`.
 * - The mesh: two `vec4`s per vertex (position and shade, then the normal). Invocation `j` writes
 *   element `j`: vertex `j >> 1`, its position when `j` is even and its normal when odd.
 * - The head joint comes as the three rows of its 3x4 affine, and the covariance is built entry
 *   by entry, so nothing depends on how either shading language indexes a matrix.
 */
import {
  Fn,
  If,
  Loop,
  clamp,
  cross,
  dot,
  floor,
  instanceIndex,
  length,
  max,
  normalize,
  select,
  storage,
  uint,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import {
  StorageInstancedBufferAttribute,
  Vector4,
  type ComputeNode,
  type Node,
  type StorageBufferNode,
} from 'three/webgpu';
import { padTextureShape, primeTextureReads } from '../rig/gnm/gnmNode.js';

/** The posed head, as the head pass leaves it. */
export interface MouthHeadInput {
  /** `vec4` per vertex (xyz, w = 1). */
  readonly attribute: StorageInstancedBufferAttribute;
  /** Its element count (vertices, padded on WebGL). */
  readonly capacity: number;
}

/** The head joint's skin matrix, as three uniform rows. */
interface JointRows {
  readonly rows: readonly [Vector4, Vector4, Vector4];
  /**
   * Take the joint's skin matrix.
   *
   * @param skin Column-major 4x4.
   * @returns Nothing.
   */
  set(skin: ArrayLike<number>): void;
}

function jointRows(): JointRows {
  const rows = [new Vector4(1, 0, 0, 0), new Vector4(0, 1, 0, 0), new Vector4(0, 0, 1, 0)] as const;
  return {
    rows,
    set(skin) {
      for (let r = 0; r < 3; r++) rows[r].set(skin[r], skin[4 + r], skin[8 + r], skin[12 + r]);
    },
  };
}

/** A mouth pass as a node, and what it reads each frame. */
export interface MouthPassNode {
  /** Dispatch with `renderer.compute`, after the head pass. */
  readonly compute: ComputeNode;
  /**
   * Take this frame's head joint.
   *
   * @param skin The head joint's skin matrix, column-major 4x4.
   * @returns Nothing.
   */
  setSkin(skin: ArrayLike<number>): void;
  /** The input attributes, for the owner to release. */
  readonly attributes: readonly StorageInstancedBufferAttribute[];
  /**
   * A pass on its kind's shared node (`renderer` given, WebGPU): point the node at this
   * character's buffers and values; call right before `renderer.compute`. Absent on a node of
   * its own.
   */
  bind?(): void;
  /**
   * A pass on its kind's shared node: the node's compile ahead, made once (the first character
   * to ask runs `compile`, every other one waits for that one).
   *
   * @param compile Compiles nodes ahead (`renderer.compileComputeAsync`).
   * @returns Resolves once the node is built.
   */
  compileOnce?(compile: (nodes: ComputeNode[]) => Promise<void>): Promise<void>;
  /**
   * A pass on its kind's shared node: point the node back at its placeholders if it points at
   * this character, before this character's buffers are let go.
   *
   * @returns Nothing.
   */
  release?(): void;
}

/** The teeth pass's storage nodes. */
interface TeethBuffers {
  readonly F: StorageBufferNode<'vec4'>;
  readonly T: StorageBufferNode<'uvec4'>;
  readonly head: StorageBufferNode<'vec4'>;
  readonly outputs: {
    readonly center: StorageBufferNode<'vec4'>;
    readonly covarianceA: StorageBufferNode<'vec4'>;
    readonly covarianceB: StorageBufferNode<'vec4'>;
    readonly color: StorageBufferNode<'uint'>;
  };
}

/** The teeth pass's uniforms: the head joint's rows, the points' count and first slot. */
interface TeethUniforms {
  readonly rx: Node<'vec4'>;
  readonly ry: Node<'vec4'>;
  readonly rz: Node<'vec4'>;
  readonly countU: Node<'uint'>;
  readonly offsetU: Node<'uint'>;
}

/**
 * The teeth pass's function over its buffers and uniforms.
 *
 * @param b The buffers.
 * @param u The uniforms.
 * @param webgl True on the WebGL2 fallback.
 * @returns The TSL function, to `.compute()`.
 */
function teethFunction(b: TeethBuffers, u: TeethUniforms, webgl: boolean) {
  const { F, T, head, outputs } = b;
  const { rx, ry, rz, countU, offsetU } = u;
  return Fn(() => {
    primeTextureReads(webgl, head, F, T);
    const i = instanceIndex;
    const inRange = webgl
      ? i.greaterThanEqual(offsetU).and(i.lessThan(offsetU.add(countU)))
      : i.lessThan(countU);
    const local = (webgl ? select(inRange, i.sub(offsetU), uint(0)) : i).toVar('local');
    const at = (k: number): Node<'vec4'> => vec4(F.element(local.mul(uint(5)).add(uint(k))));
    const tri = T.element(local).toVar('tri');
    const a = head.element(tri.x).xyz.toVar('a');
    const b = head.element(tri.y).xyz.toVar('b');
    const c = head.element(tri.z).xyz.toVar('c');
    const n = cross(b.sub(a), c.sub(a)).toVar('n');
    const area = length(n);
    const unit = select(area.greaterThan(1e-12), n.div(max(area, 1e-30)), vec3(0));
    const bary = at(0).toVar('bary');
    const off = at(1).toVar('offset');
    const covA = at(2).toVar('covA');
    const covB = at(3).toVar('covB');
    const color = at(4).toVar('color');
    const q = a
      .mul(bary.x)
      .add(b.mul(bary.y))
      .add(c.mul(bary.z))
      .add(unit.mul(bary.w))
      .add(off.xyz)
      .toVar('q');
    const p = vec3(dot(rx.xyz, q).add(rx.w), dot(ry.xyz, q).add(ry.w), dot(rz.xyz, q).add(rz.w));
    // R C R^T entry by entry, from R's rows and C's (symmetric) columns.
    const c0 = vec3(covA.x, covA.y, covA.z),
      c1 = vec3(covA.y, covA.w, covB.x),
      c2 = vec3(covA.z, covB.x, covB.y);
    const times = (v: Node<'vec3'>): Node<'vec3'> => vec3(dot(c0, v), dot(c1, v), dot(c2, v));
    const cx = times(rx.xyz).toVar('cx'),
      cy = times(ry.xyz).toVar('cy'),
      cz = times(rz.xyz).toVar('cz');
    const outCenter = vec4(p, 1);
    const outCovA = vec4(dot(rx.xyz, cx), dot(rx.xyz, cy), dot(rx.xyz, cz), dot(ry.xyz, cy));
    const outCovB = vec4(dot(ry.xyz, cz), dot(rz.xyz, cz), 0, 0);
    // pack4x8unorm by hand: GLSL ES 3.00 has no packUnorm4x8.
    const byte = (v: Node<'float'>): Node<'uint'> => uint(floor(clamp(v, 0, 1).mul(255).add(0.5)));
    const packed = byte(color.x)
      .bitOr(byte(color.y).shiftLeft(uint(8)))
      .bitOr(byte(color.z).shiftLeft(uint(16)))
      .bitOr(byte(color.w).shiftLeft(uint(24)));
    if (webgl) {
      outputs.center.element(i).assign(select(inRange, outCenter, vec4(0)));
      outputs.covarianceA.element(i).assign(select(inRange, outCovA, vec4(0)));
      outputs.covarianceB.element(i).assign(select(inRange, outCovB, vec4(0)));
      outputs.color.element(i).assign(select(inRange, packed, uint(0)));
    } else {
      If(inRange, () => {
        const out = i.add(offsetU);
        outputs.center.element(out).assign(outCenter);
        outputs.covarianceA.element(out).assign(outCovA);
        outputs.covarianceB.element(out).assign(outCovB);
        outputs.color.element(out).assign(packed);
      });
    }
  });
}

/**
 * The teeth's points: each moved with the head triangle it is bound to, then by the head joint.
 *
 * @param o The points (24 lanes each, as `mouthRuntime.ts` packs them), the head, the teeth
 *   sink's nodes and range.
 * @param o.points 24 floats per point: tri (u32 bits) + pad, bary + height, offset, covA, covB, colour.
 * @param o.count Points.
 * @param o.offset First slot in the sink.
 * @param o.head The posed head.
 * @param o.outputs The teeth sink's storage nodes (`'rgba8'` colour).
 * @param o.outputs.color
 * @param o.outputs.covarianceB
 * @param o.outputs.covarianceA
 * @param o.outputs.center
 * @param o.storageCapacity The teeth sink's padded element count: the dispatch on WebGL.
 * @param o.webgl True on the WebGL2 fallback.
 * @param o.renderer On WebGPU, the renderer whose one teeth node every character shares (the
 *   node points at this character's buffers on `bind()`); omit for a node of its own.
 * @returns The node.
 * @example
 * ```ts
 * const teeth = createTeethNode({ points, count: n, offset: range.offset, head,
 *   outputs: sink.nodes, storageCapacity: sink.storageCapacity, webgl });
 * teeth.setSkin(headSkin);
 * renderer.compute(teeth.compute);
 * ```
 */
export function createTeethNode(o: {
  readonly points: Float32Array;
  readonly count: number;
  readonly offset: number;
  readonly head: MouthHeadInput;
  readonly outputs: {
    readonly center: StorageBufferNode<'vec4'>;
    readonly covarianceA: StorageBufferNode<'vec4'>;
    readonly covarianceB: StorageBufferNode<'vec4'>;
    readonly color: StorageBufferNode<'uint'>;
  };
  readonly storageCapacity: number;
  readonly webgl: boolean;
  readonly renderer?: object;
}): MouthPassNode {
  const { count, offset, webgl } = o;
  const floats = new Float32Array(count * 20);
  const tris = new Uint32Array(count * 4);
  const bits = new Uint32Array(o.points.buffer, o.points.byteOffset, o.points.length);
  for (let i = 0; i < count; i++) {
    tris.set(bits.subarray(i * 24, i * 24 + 3), i * 4);
    floats.set(o.points.subarray(i * 24 + 4, i * 24 + 24), i * 20);
  }
  if (o.renderer !== undefined && !webgl) return sharedTeeth(o.renderer, o, floats, tris);
  const attributes: StorageInstancedBufferAttribute[] = [];
  // Fixed names and the count and slot as uniforms: every character of one head shape builds
  // the same text, which three compiles once.
  const input = <T extends 'vec4' | 'uvec4'>(
    array: Float32Array | Uint32Array,
    type: T,
    name: string,
  ): StorageBufferNode<T> => {
    const attribute = new StorageInstancedBufferAttribute(array, 4);
    attributes.push(attribute);
    const node = storage(attribute, type, array.length / 4).toReadOnly();
    node.setName(name);
    if (webgl) node.setPBO(true);
    return node as unknown as StorageBufferNode<T>;
  };
  const F = input(floats, 'vec4', 'mouthTeethF');
  const T = input(tris, 'uvec4', 'mouthTeethT');
  const head = storage(o.head.attribute, 'vec4', o.head.capacity).toReadOnly();
  head.setName('mouthTeethHead');
  if (webgl) head.setPBO(true);
  const joint = jointRows();
  const [rx, ry, rz] = joint.rows.map((r) => uniform(r));
  const countU = uniform(count, 'uint');
  const offsetU = uniform(offset, 'uint');

  const place = teethFunction(
    { F, T, head, outputs: o.outputs },
    { rx, ry, rz, countU, offsetU },
    webgl,
  );

  return {
    compute: place().compute(webgl ? o.storageCapacity : count, [64]),
    setSkin: (skin) => {
      joint.set(skin);
    },
    attributes,
  };
}

/** The mesh pass, plus the buffer it writes (which the mesh's material reads). */
export interface MouthMeshNode extends MouthPassNode {
  /** Two `vec4`s per vertex: (position, shade), then (normal, 0). */
  readonly output: StorageInstancedBufferAttribute;
  /** The output's element count (`2 * vertices`, padded on WebGL). */
  readonly capacity: number;
}

/** The mesh pass's storage nodes. */
interface MeshBuffers {
  readonly vertexNode: StorageBufferNode<'vec4'>;
  readonly idNode: StorageBufferNode<'uint'>;
  readonly startNode: StorageBufferNode<'uint'>;
  readonly trisNode: StorageBufferNode<'uint'>;
  readonly head: StorageBufferNode<'vec4'>;
  readonly out: StorageBufferNode<'vec4'>;
}

/**
 * The mesh pass's function over its buffers and the head joint's rows.
 *
 * @param b The buffers.
 * @param u The head joint's rows.
 * @param u.rx Its first row.
 * @param u.ry Its second row.
 * @param u.rz Its third row.
 * @param nv The mesh's vertices (in the text: one node per vertex count).
 * @param webgl True on the WebGL2 fallback.
 * @returns The TSL function, to `.compute()`.
 */
function meshFunction(
  b: MeshBuffers,
  u: { readonly rx: Node<'vec4'>; readonly ry: Node<'vec4'>; readonly rz: Node<'vec4'> },
  nv: number,
  webgl: boolean,
) {
  const { vertexNode, idNode, startNode, trisNode, head, out } = b;
  const { rx, ry, rz } = u;
  return Fn(() => {
    // Everything here is read inside one branch or the other.
    primeTextureReads(webgl, head, trisNode, startNode, vertexNode, idNode);
    const j = instanceIndex;
    const i = j.shiftRight(uint(1));
    const live = i.lessThan(uint(nv));
    const v = select(live, i, uint(0)).toVar('meshVertex');
    const odd = j.bitAnd(uint(1)).equal(uint(1));
    const vertex = (k: Node<'uint'>): Node<'vec3'> => head.element(trisNode.element(k)).xyz;
    const result = vec4(0).toVar('result');
    If(odd, () => {
      // the normal: summed over the vertex's part triangles (area-weighted), turned by the joint
      const n = vec3(0).toVar('n');
      const end = startNode.element(v.add(uint(1)));
      Loop(
        { start: startNode.element(v), end, type: 'uint', condition: '<' },
        ({ i: t }: { i: Node<'uint'> }) => {
          const a = vertex(t.mul(uint(3))).toVar('a');
          const b = vertex(t.mul(uint(3)).add(uint(1)));
          const c = vertex(t.mul(uint(3)).add(uint(2)));
          n.addAssign(cross(b.sub(a), c.sub(a)));
        },
      );
      const len = length(n);
      const unit = n.div(max(len, 1e-30));
      const turned = vec3(dot(rx.xyz, unit), dot(ry.xyz, unit), dot(rz.xyz, unit));
      const normal = select(len.greaterThan(1e-14), turned, vec3(0, 0, 1));
      result.assign(vec4(normalize(normal), 0));
    }).Else(() => {
      const pv = vertexNode.element(v).toVar('perVertex');
      const q = head.element(idNode.element(v)).xyz.add(pv.xyz).toVar('q');
      const p = vec3(dot(rx.xyz, q).add(rx.w), dot(ry.xyz, q).add(ry.w), dot(rz.xyz, q).add(rz.w));
      result.assign(vec4(p, pv.w));
    });
    if (webgl) {
      out.element(j).assign(select(live, result, vec4(0)));
    } else {
      If(live, () => {
        out.element(j).assign(result);
      });
    }
  });
}

/**
 * The mouth's mesh: each vertex at its head vertex, shifted (and at its own offset from it, for
 * the package's frozen mouth), with its normal from the adjacent
 * triangles, moved by the head joint.
 *
 * @param o The mesh's vertices and adjacency, the shift, the head.
 * @param o.ids The head vertex behind each mesh vertex.
 * @param o.shade Each vertex's shade.
 * @param o.adjStart Where each vertex's triangles start in `adjTris` (vertices + 1 entries).
 * @param o.adjTris Three head vertices per adjacent triangle.
 * @param o.shift The mouth's shift (the set-back), metres.
 * @param o.offsets Each vertex's own offset from its head vertex (x y z, metres), when it has
 *   one: the package's frozen mouth keeps its rest place (`mouthGlb.ts`).
 * @param o.head The posed head.
 * @param o.webgl True on the WebGL2 fallback.
 * @param o.renderer On WebGPU, the renderer whose one mesh node every mouth of the same vertex
 *   count shares (the node points at this character's buffers on `bind()`); omit for a node of
 *   its own.
 * @returns The node and its output.
 * @example
 * ```ts
 * const meshPass = createMouthMeshNode({ ids, shade, adjStart, adjTris, shift, head, webgl });
 * meshPass.setSkin(headSkin);
 * renderer.compute(meshPass.compute);
 * ```
 */
export function createMouthMeshNode(o: {
  readonly ids: ArrayLike<number>;
  readonly shade: ArrayLike<number>;
  readonly adjStart: Uint32Array;
  readonly adjTris: Uint32Array;
  readonly shift: readonly [number, number, number];
  readonly offsets?: ArrayLike<number>;
  readonly head: MouthHeadInput;
  readonly webgl: boolean;
  readonly renderer?: object;
}): MouthMeshNode {
  const { webgl } = o;
  const nv = o.ids.length;
  const capacity = webgl ? padTextureShape(nv * 2) : nv * 2;
  const perVertex = new Float32Array(nv * 4);
  const ids = new Uint32Array(Math.max(1, nv));
  for (let i = 0; i < nv; i++) {
    ids[i] = o.ids[i] ?? 0;
    for (let k = 0; k < 3; k++) perVertex[i * 4 + k] = o.shift[k] + (o.offsets?.[i * 3 + k] ?? 0);
    perVertex[i * 4 + 3] = o.shade[i] ?? 0;
  }
  if (o.renderer !== undefined && !webgl) return sharedMesh(o.renderer, o, perVertex, ids, nv);
  const attributes: StorageInstancedBufferAttribute[] = [];
  // Fixed names, as in the teeth pass.
  const input = <T extends 'vec4' | 'uint'>(
    array: Float32Array | Uint32Array,
    itemSize: number,
    type: T,
    name: string,
  ): StorageBufferNode<T> => {
    const attribute = new StorageInstancedBufferAttribute(array, itemSize);
    attributes.push(attribute);
    const node = storage(attribute, type, array.length / itemSize).toReadOnly();
    node.setName(name);
    if (webgl) node.setPBO(true);
    return node as unknown as StorageBufferNode<T>;
  };
  const vertexNode = input(perVertex, 4, 'vec4', 'mouthMeshVertex');
  const idNode = input(ids, 1, 'uint', 'mouthMeshIds');
  const startNode = input(o.adjStart, 1, 'uint', 'mouthMeshAdjStart');
  const trisNode = input(
    o.adjTris.length > 0 ? o.adjTris : new Uint32Array(3),
    1,
    'uint',
    'mouthMeshAdjTris',
  );
  const head = storage(o.head.attribute, 'vec4', o.head.capacity).toReadOnly();
  head.setName('mouthMeshHead');
  if (webgl) head.setPBO(true);
  const output = new StorageInstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  attributes.push(output);
  const out = storage(output, 'vec4', capacity);
  out.setName('mouthMeshOut');
  const joint = jointRows();
  const [rx, ry, rz] = joint.rows.map((r) => uniform(r));

  const build = meshFunction(
    { vertexNode, idNode, startNode, trisNode, head, out },
    { rx, ry, rz },
    nv,
    webgl,
  );

  return {
    compute: build().compute(webgl ? capacity : nv * 2, [64]),
    setSkin: (skin) => {
      joint.set(skin);
    },
    attributes,
    output,
    capacity,
  };
}

/**
 * One mouth pass node per kind and shape and renderer, on WebGPU (`sharedTeeth`, `sharedMesh`): as
 * the head pass and the deformation, three builds a node's graph and makes its pipeline per
 * compute node, so a pass of its own per character built and waited again for the same text (13
 * pipelines on Millennial's seven). Each character points the node at its own buffers
 * and values before its dispatch.
 */
interface SharedPass {
  readonly compute: ComputeNode;
  /** The node's storage nodes, in the order the characters' values are given. */
  readonly nodes: { value: object }[];
  readonly placeholders: readonly object[];
  /** The head joint's rows the node's uniforms read. */
  readonly rows: JointRows;
  /** The points' count and first slot (the teeth). */
  readonly count?: { value: number };
  readonly offset?: { value: number };
  compiled: Promise<void> | null;
  bound: object | null;
}

const sharedPasses = new WeakMap<object, Map<string, SharedPass>>();

/**
 * The shared pass of a kind and shape on a renderer, made on the first ask.
 *
 * @param renderer The renderer.
 * @param key The kind and shape.
 * @param make Makes the node over placeholders.
 * @returns The pass.
 */
function passOf(
  renderer: object,
  key: string,
  make: () => Omit<SharedPass, 'compiled' | 'bound'>,
): SharedPass {
  let byKey = sharedPasses.get(renderer);
  if (!byKey) sharedPasses.set(renderer, (byKey = new Map<string, SharedPass>()));
  let pass = byKey.get(key);
  if (!pass) {
    pass = { ...make(), compiled: null, bound: null };
    byKey.set(key, pass);
  }
  return pass;
}

/**
 * A character's handle on a shared pass.
 *
 * @param pass The shared pass.
 * @param values This character's attributes, in the pass's nodes' order.
 * @param rows This character's head joint rows.
 * @param attributes This character's own attributes, for its owner to release.
 * @param count This character's points (the teeth), or undefined.
 * @param offset Their first slot, or undefined.
 * @returns The handle.
 */
function handleOf(
  pass: SharedPass,
  values: readonly object[],
  rows: JointRows,
  attributes: StorageInstancedBufferAttribute[],
  count?: number,
  offset?: number,
): MouthPassNode {
  const self = {};
  // `to` lists the attributes in the nodes' order
  const point = (to: readonly object[]): void => {
    pass.nodes.forEach((node, k) => {
      const value = to[k];
      if (node.value !== value) node.value = value;
    });
  };
  const bind = (): void => {
    point(values);
    pass.rows.rows.forEach((row, r) => row.copy(rows.rows[r]));
    if (pass.count && count !== undefined) {
      pass.count.value = count;
      (pass.compute as unknown as { count: number }).count = count;
    }
    if (pass.offset && offset !== undefined) pass.offset.value = offset;
    pass.bound = self;
  };
  return {
    compute: pass.compute,
    setSkin: (skin) => {
      rows.set(skin);
    },
    attributes,
    bind,
    compileOnce(compile) {
      if (!pass.compiled) {
        bind();
        pass.compiled = compile([pass.compute]);
      }
      return pass.compiled;
    },
    release() {
      if (pass.bound !== self) return;
      point(pass.placeholders);
      pass.bound = null;
    },
  };
}

/**
 * A storage node under a fixed name over a placeholder.
 *
 * @param attribute The placeholder.
 * @param type The element type.
 * @param name The name.
 * @param readOnly Read only.
 * @returns The node.
 */
function namedNode<T extends 'vec4' | 'uvec4' | 'uint'>(
  attribute: StorageInstancedBufferAttribute,
  type: T,
  name: string,
  readOnly: boolean,
): StorageBufferNode<T> {
  const node = storage(attribute, type, attribute.count);
  if (readOnly) node.toReadOnly();
  node.setName(name);
  return node as unknown as StorageBufferNode<T>;
}

/**
 * A placeholder attribute: one element.
 *
 * @param type
 * @param itemSize
 */
const placeholder = (type: 'float' | 'uint', itemSize: number): StorageInstancedBufferAttribute =>
  new StorageInstancedBufferAttribute(
    type === 'float' ? new Float32Array(itemSize) : new Uint32Array(itemSize),
    itemSize,
  );

/**
 * The teeth pass on the renderer's one teeth node.
 *
 * @param renderer The renderer.
 * @param o `createTeethNode`'s options.
 * @param o.count Points.
 * @param o.offset First slot in the sink.
 * @param o.head The posed head.
 * @param o.outputs The teeth sink's storage nodes.
 * @param floats The points' floats, 20 a point.
 * @param tris The points' head triangles, 4 a point.
 * @returns The pass.
 */
function sharedTeeth(
  renderer: object,
  o: {
    readonly count: number;
    readonly offset: number;
    readonly head: MouthHeadInput;
    readonly outputs: Record<'center' | 'covarianceA' | 'covarianceB' | 'color', object>;
  },
  floats: Float32Array,
  tris: Uint32Array,
): MouthPassNode {
  const attributes = [
    new StorageInstancedBufferAttribute(floats, 4),
    new StorageInstancedBufferAttribute(tris, 4),
  ];
  const pass = passOf(renderer, 'teeth', () => {
    const ph = [
      placeholder('float', 4),
      placeholder('uint', 4),
      placeholder('float', 4),
      placeholder('float', 4),
      placeholder('float', 4),
      placeholder('float', 4),
      placeholder('uint', 1),
    ];
    const F = namedNode(ph[0], 'vec4', 'mouthTeethF', true);
    const T = namedNode(ph[1], 'uvec4', 'mouthTeethT', true);
    const head = namedNode(ph[2], 'vec4', 'mouthTeethHead', true);
    const outputs = {
      center: namedNode(ph[3], 'vec4', 'mouthTeethOutCenter', false),
      covarianceA: namedNode(ph[4], 'vec4', 'mouthTeethOutCovA', false),
      covarianceB: namedNode(ph[5], 'vec4', 'mouthTeethOutCovB', false),
      color: namedNode(ph[6], 'uint', 'mouthTeethOutColor', false),
    };
    const rows = jointRows();
    const [rx, ry, rz] = rows.rows.map((r) => uniform(r));
    const countU = uniform(0, 'uint');
    const offsetU = uniform(0, 'uint');
    const compute = teethFunction(
      { F, T, head, outputs },
      { rx, ry, rz, countU, offsetU },
      false,
    )().compute(1, [64]);
    return {
      compute,
      nodes: [F, T, head, outputs.center, outputs.covarianceA, outputs.covarianceB, outputs.color],
      placeholders: ph,
      rows,
      count: countU,
      offset: offsetU,
    };
  });
  const value = (node: object): object => (node as { value: object }).value;
  return handleOf(
    pass,
    [
      attributes[0],
      attributes[1],
      o.head.attribute,
      value(o.outputs.center),
      value(o.outputs.covarianceA),
      value(o.outputs.covarianceB),
      value(o.outputs.color),
    ],
    jointRows(),
    attributes,
    o.count,
    o.offset,
  );
}

/**
 * The mesh pass on the renderer's one mesh node for this vertex count.
 *
 * @param renderer The renderer.
 * @param o `createMouthMeshNode`'s options.
 * @param o.adjStart Where each vertex's triangles start in `adjTris`.
 * @param o.adjTris Three head vertices per adjacent triangle.
 * @param o.head The posed head.
 * @param perVertex Each vertex's shift and shade.
 * @param ids The head vertex behind each mesh vertex.
 * @param nv The mesh's vertices.
 * @returns The pass and its output.
 */
function sharedMesh(
  renderer: object,
  o: {
    readonly adjStart: Uint32Array;
    readonly adjTris: Uint32Array;
    readonly head: MouthHeadInput;
  },
  perVertex: Float32Array,
  ids: Uint32Array,
  nv: number,
): MouthMeshNode {
  const capacity = nv * 2;
  const output = new StorageInstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  const attributes = [
    new StorageInstancedBufferAttribute(perVertex, 4),
    new StorageInstancedBufferAttribute(ids, 1),
    new StorageInstancedBufferAttribute(o.adjStart, 1),
    new StorageInstancedBufferAttribute(o.adjTris.length > 0 ? o.adjTris : new Uint32Array(3), 1),
    output,
  ];
  const pass = passOf(renderer, `mesh:${String(nv)}`, () => {
    const ph = [
      placeholder('float', 4),
      placeholder('uint', 1),
      placeholder('uint', 1),
      placeholder('uint', 1),
      placeholder('float', 4),
      placeholder('float', 4),
    ];
    const vertexNode = namedNode(ph[0], 'vec4', 'mouthMeshVertex', true);
    const idNode = namedNode(ph[1], 'uint', 'mouthMeshIds', true);
    const startNode = namedNode(ph[2], 'uint', 'mouthMeshAdjStart', true);
    const trisNode = namedNode(ph[3], 'uint', 'mouthMeshAdjTris', true);
    const head = namedNode(ph[4], 'vec4', 'mouthMeshHead', true);
    const out = namedNode(ph[5], 'vec4', 'mouthMeshOut', false);
    const rows = jointRows();
    const [rx, ry, rz] = rows.rows.map((r) => uniform(r));
    const compute = meshFunction(
      { vertexNode, idNode, startNode, trisNode, head, out },
      { rx, ry, rz },
      nv,
      false,
    )().compute(capacity, [64]);
    return {
      compute,
      // the head's output takes the fifth place, the pass's own output the sixth
      nodes: [vertexNode, idNode, startNode, trisNode, head, out],
      placeholders: ph,
      rows,
    };
  });
  const handle = handleOf(
    pass,
    [attributes[0], attributes[1], attributes[2], attributes[3], o.head.attribute, output],
    jointRows(),
    attributes,
  );
  return { ...handle, output, capacity };
}
