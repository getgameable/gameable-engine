/**
 * `gnm_blend.wgsl` as a TSL compute node: the GNM head's expression blend, gaze, neck seam and
 * skinning, one invocation per vertex, on WebGPU and on the WebGL2 fallback.
 *
 * What changes against the WGSL, and why:
 *
 * - **Output: one `vec4` per vertex** (xyz, w = 1). On the fallback a compute is transform
 *   feedback, where invocation `v` can write only element `v`; three floats per vertex in a
 *   float array would be three elements. The array is padded to the PBO texture shape
 *   (`padTextureShape`, the same shape as the splat sink's `padStorageCapacity`) and one dispatch covers all of it; padded
 *   invocations write zeros.
 * - **No workgroup memory** on the fallback, so the coefficients (already multiplied by their
 *   fp16 dequantisation scales on the CPU) live in a `vec4` uniform array, and the blend walks
 *   it four coefficients at a time, unrolled, skipping zeros as the WGSL does.
 * - **Per-vertex inputs packed into `vec4`s** (neutral + left eye weight, seam + right eye
 *   weight, the four skin weights, the four skin joints as `uvec4`), to keep texture fetches
 *   down where every storage read is one.
 * - **The fp16 basis is read as it is packed**, two halves per `u32`: each coefficient's three
 *   halves span two words, unpacked with `unpackHalf2x16` (core in WGSL and GLSL ES 3.00).
 */
import {
  Fn,
  If,
  Loop,
  cross,
  dot,
  instanceIndex,
  select,
  storage,
  uint,
  uniform,
  uniformArray,
  unpackHalf2x16,
  vec2,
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

import type { AosRigPack } from './gnmPack.js';

/**
 * The PBO texture shape three's WebGL fallback reads a storage array through, as
 * `gameable/splat`'s `padStorageCapacity` (this package does not import that one).
 *
 * @param n Elements.
 * @returns `width * height` of the texture that holds `n`.
 * @example
 * ```ts
 * padTextureShape(17_821); // 17_920 = 256 x 70
 * ```
 */
export function padTextureShape(n: number): number {
  const width = Math.pow(2, Math.ceil(Math.log2(Math.sqrt(Math.max(1, n)))));
  return width * Math.ceil(n / width);
}

/**
 * Read element 0 of each PBO input once, at the top of a node's function, on the WebGL2
 * fallback. Call it first thing inside the `Fn`.
 *
 * three r186's GLSL builder (`GLSLNodeBuilder.generatePBO`) declares a PBO's texture width in the
 * flow where the buffer is first read, and every later read reuses it. When that first read sits
 * inside an `If`, a read in another branch (or after a skipped one) divides by a width that was
 * never set, and fetches nothing. Reading each buffer once up front sets the width for the whole
 * function. On WebGPU there is no PBO and this does nothing.
 *
 * @param webgl True on the WebGL2 fallback.
 * @param nodes The storage nodes the function reads through PBOs.
 * @returns Nothing.
 * @example
 * ```ts
 * const pass = Fn(() => {
 *   primeTextureReads(webgl, basis, head);
 *   // ... reads of basis and head inside If / Loop are now safe
 * });
 * ```
 */
export function primeTextureReads(
  webgl: boolean,
  ...nodes: readonly { element(index: Node<'uint'>): Node }[]
): void {
  if (!webgl) return;
  nodes.forEach((node, k) => {
    (node.element(uint(0)) as unknown as { toVar(name: string): Node }).toVar(
      `textureWidth${String(k)}`,
    );
  });
}

/** The head pass as a node, and what it reads each frame. */
export interface GnmNode {
  /** Dispatch before the deformation node, in the same `renderer.compute`. */
  readonly compute: ComputeNode;
  /**
   * The posed head, `vec4` per vertex (xyz, w = 1), `capacity` elements: for a later pass to read
   * (on WebGL through its PBO texture).
   */
  readonly outputAttribute: StorageInstancedBufferAttribute;
  /** The output's element count (vertices, padded on WebGL). */
  readonly capacity: number;
  /**
   * Take this frame's values (`GnmRigBackend.frameValues`).
   *
   * @param frame Expression coefficients, the params block, the skin rows.
   * @returns Nothing.
   */
  update(frame: { expr: Float32Array; params: Float32Array; skinRows: Float32Array }): void;
  /** The input and output attributes, for the owner to release. */
  readonly attributes: readonly StorageInstancedBufferAttribute[];
  /**
   * A head on the layout's shared node (`createSharedGnmNode`): point the node at this head and
   * its values; call right before `renderer.compute(head.compute)`. Absent on a node of its own.
   */
  bind?(): void;
  /**
   * A head on the layout's shared node: the node's compile ahead, made once for the layout (the
   * first head to ask runs `compile`, every other one waits for that one).
   *
   * @param compile Compiles nodes ahead (`renderer.compileComputeAsync`).
   * @returns Resolves once the layout's node is built.
   */
  compileOnce?(compile: (nodes: ComputeNode[]) => Promise<void>): Promise<void>;
  /**
   * A head on the layout's shared node: point the node back at its placeholders if it points at
   * this head, before this head's buffers are let go.
   *
   * @returns Nothing.
   */
  release?(): void;
}

/** A head's packed per-vertex inputs and the numbers its text depends on. */
interface HeadInputs {
  readonly V: number;
  readonly E: number;
  readonly J: number;
  readonly groups: number;
  readonly useStitch: boolean;
  readonly neutralEye: Float32Array;
  readonly stitchEye: Float32Array;
  readonly skinW: Float32Array;
  readonly skinI: Uint32Array;
  readonly basisWords: Uint32Array;
}

/**
 * Pack a head's per-vertex inputs.
 *
 * @param pack The parsed `.aosrig` pack.
 * @returns The inputs.
 */
function headInputs(pack: AosRigPack): HeadInputs {
  const V = pack.vertexCount;
  const E = pack.coeffCount;
  const M = pack.maxInfluence;
  if (M > 4) throw new Error(`gnm: ${String(M)} influences per vertex; the TSL head pass takes 4`);
  const J = pack.header.joints.length;
  const neutralEye = new Float32Array(V * 4);
  const stitchEye = new Float32Array(V * 4);
  const skinW = new Float32Array(V * 4);
  const skinI = new Uint32Array(V * 4);
  for (let v = 0; v < V; v++) {
    for (let k = 0; k < 3; k++) {
      neutralEye[v * 4 + k] = pack.neutral[v * 3 + k] ?? 0;
      stitchEye[v * 4 + k] = pack.stitchLocal ? (pack.stitchLocal[v * 3 + k] ?? 0) : 0;
    }
    neutralEye[v * 4 + 3] = pack.eyeWeights[v] ?? 0;
    stitchEye[v * 4 + 3] = pack.eyeWeights[V + v] ?? 0;
    for (let k = 0; k < M; k++) {
      skinW[v * 4 + k] = pack.skinWeight[v * M + k] ?? 0;
      skinI[v * 4 + k] = pack.skinIndex[v * M + k] ?? 0;
    }
  }
  // One spare word: a coefficient's second read may reach one past the last pair.
  const basisWords = new Uint32Array(pack.basis.length + 1);
  basisWords.set(pack.basis);
  return {
    V,
    E,
    J,
    groups: Math.ceil(E / 4),
    useStitch: pack.stitchLocal !== undefined,
    neutralEye,
    stitchEye,
    skinW,
    skinI,
    basisWords,
  };
}

/** A head's per-frame values: what the uniforms hold for it. */
interface HeadValues {
  readonly coeffValues: Vector4[];
  readonly rowValues: Vector4[];
  readonly eye0: Vector4;
  readonly eye1: Vector4;
  readonly rot0: Vector4;
  readonly rot1: Vector4;
}

/**
 * A head's per-frame values, at rest.
 *
 * @param groups Coefficient groups (four a `vec4`).
 * @param J Joints.
 * @returns The values.
 */
function headValues(groups: number, J: number): HeadValues {
  return {
    coeffValues: Array.from({ length: groups }, () => new Vector4()),
    rowValues: Array.from({ length: J * 3 }, () => new Vector4()),
    eye0: new Vector4(),
    eye1: new Vector4(),
    rot0: new Vector4(1, 0, 0, 0),
    rot1: new Vector4(1, 0, 0, 0),
  };
}

/**
 * Write a frame into a head's values.
 *
 * @param scale The head's coefficients' scales (`pack.basisScale`, copied: a view would keep the
 *   pack's whole file for the head's life).
 * @param values The head's values.
 * @param frame The frame (`GnmRigBackend.frameValues`).
 * @param frame.expr Expression coefficients.
 * @param frame.params The params block.
 * @param frame.skinRows The skin rows.
 * @returns Nothing.
 */
function writeHeadFrame(
  scale: Float32Array,
  values: HeadValues,
  frame: { expr: Float32Array; params: Float32Array; skinRows: Float32Array },
): void {
  const s = scale;
  values.coeffValues.forEach((value, g) => {
    const c = g * 4;
    value.set(
      (frame.expr[c] ?? 0) * (s[c] ?? 0),
      (frame.expr[c + 1] ?? 0) * (s[c + 1] ?? 0),
      (frame.expr[c + 2] ?? 0) * (s[c + 2] ?? 0),
      (frame.expr[c + 3] ?? 0) * (s[c + 3] ?? 0),
    );
  });
  values.rowValues.forEach((value, r) => value.fromArray(frame.skinRows, r * 4));
  const f = frame.params;
  values.eye0.set(f[4], f[5], f[6], 0);
  values.eye1.set(f[8], f[9], f[10], 0);
  values.rot0.fromArray(f, 12);
  values.rot1.fromArray(f, 16);
}

/** The head pass's storage nodes. */
interface HeadBuffers {
  readonly neutral: StorageBufferNode<'vec4'>;
  readonly stitch: StorageBufferNode<'vec4'>;
  readonly weights: StorageBufferNode<'vec4'>;
  readonly joints: StorageBufferNode<'uvec4'>;
  readonly basis: StorageBufferNode<'uint'>;
  readonly output: StorageBufferNode<'vec4'>;
}

/**
 * The head pass's function over its buffers and its values' uniforms.
 *
 * @param b The buffers.
 * @param values The values the uniforms hold (their objects, read by reference).
 * @param layout The numbers the text depends on.
 * @param layout.V Vertices.
 * @param layout.E Coefficients.
 * @param layout.groups Coefficient groups.
 * @param layout.useStitch Whether the pack carries the neck seam.
 * @param webgl True on the WebGL2 fallback.
 * @returns The TSL function, to `.compute()`.
 */
function blendFunction(
  b: HeadBuffers,
  values: HeadValues,
  layout: { V: number; E: number; groups: number; useStitch: boolean },
  webgl: boolean,
) {
  const { V, E, groups, useStitch } = layout;
  const neutralNode = b.neutral;
  const stitchNode = b.stitch;
  const weightNode = b.weights;
  const jointNode = b.joints;
  const basisNode = b.basis;
  const output = b.output;
  const coeffs = uniformArray<'vec4'>(values.coeffValues, 'vec4');
  coeffs.setName('gnmCoefficients');
  const rows = uniformArray<'vec4'>(values.rowValues, 'vec4');
  rows.setName('gnmSkinRows');
  const eyePos0 = uniform(values.eye0),
    eyePos1 = uniform(values.eye1),
    eyeRot0 = uniform(values.rot0),
    eyeRot1 = uniform(values.rot1);

  return Fn(() => {
    primeTextureReads(webgl, basisNode);
    const v = instanceIndex;
    const live = v.lessThan(uint(V));
    const at = select(live, v, uint(0)).toVar('vertex');
    const ne = vec4(neutralNode.element(at)).toVar('neutralEye');
    const p = ne.xyz.toVar('p');

    // 1) neutral + sum_c coeff[c] * basis[v][c], four coefficients per uniform vec4
    const row = at.mul(uint(E * 3)).toVar('basisRow');
    Loop(groups, ({ i }: { i: Node<'int'> }) => {
      const g = uint(i).toVar('group');
      const cv = coeffs.element(g).toVar('coeffs');
      for (const [lane, key] of (['x', 'y', 'z', 'w'] as const).entries()) {
        const w = cv[key];
        If(w.notEqual(0), () => {
          const slot = row
            .add(g.mul(uint(12)))
            .add(uint(lane * 3))
            .toVar(`slot${String(lane)}`);
          const word = slot.shiftRight(uint(1)).toVar(`word${String(lane)}`);
          const first = vec2(
            unpackHalf2x16(basisNode.element(word)) as unknown as Node<'vec2'>,
          ).toVar(`pairA${String(lane)}`);
          const second = vec2(
            unpackHalf2x16(basisNode.element(word.add(uint(1)))) as unknown as Node<'vec2'>,
          ).toVar(`pairB${String(lane)}`);
          const odd = slot.bitAnd(uint(1)).equal(uint(1));
          const d = select(
            odd,
            vec3(first.y, second.x, second.y),
            vec3(first.x, first.y, second.x),
          );
          p.addAssign(d.mul(w));
        });
      }
    });

    // 2) gaze: each eye turns about its joint, blended by its skinning weight
    const turn = (q: Node<'vec4'>, x: Node<'vec3'>): Node<'vec3'> => {
      const u = vec3(q.y, q.z, q.w);
      const c = cross(u, x).mul(2);
      return x.add(c.mul(q.x)).add(cross(u, c));
    };
    const se = vec4(stitchNode.element(at)).toVar('stitchEye');
    If(ne.w.notEqual(0), () => {
      const rel = p.sub(eyePos0.xyz).toVar('relL');
      p.addAssign(turn(eyeRot0, rel).sub(rel).mul(ne.w));
    });
    If(se.w.notEqual(0), () => {
      const rel = p.sub(eyePos1.xyz).toVar('relR');
      p.addAssign(turn(eyeRot1, rel).sub(rel).mul(se.w));
    });

    // 3) the neck seam
    if (useStitch) p.addAssign(se.xyz);

    // 4) linear-blend skinning over three row-major vec4 per joint; zero weights skipped
    const p4 = vec4(p, 1).toVar('p4');
    const acc = vec3(0).toVar('acc');
    const weights = vec4(weightNode.element(at)).toVar('skinWeights');
    const joints = jointNode.element(at).toVar('skinJoints');
    for (const key of ['x', 'y', 'z', 'w'] as const) {
      const w = weights[key];
      If(w.notEqual(0), () => {
        const r = joints[key].mul(uint(3)).toVar(`skinRow${key}`);
        acc.addAssign(
          vec3(
            dot(rows.element(r), p4),
            dot(rows.element(r.add(uint(1))), p4),
            dot(rows.element(r.add(uint(2))), p4),
          ).mul(w),
        );
      });
    }

    const result = vec4(acc, 1);
    if (webgl) output.element(v).assign(select(live, result, vec4(0)));
    else
      If(live, () => {
        output.element(v).assign(result);
      });
  });
}

/**
 * A storage node under a fixed name over an attribute.
 *
 * @param attribute The attribute.
 * @param type The element type.
 * @param name The name.
 * @param readOnly Read only.
 * @param webgl True on the WebGL2 fallback (a PBO read).
 * @returns The node.
 */
function namedStorage<T extends 'vec4' | 'uvec4' | 'uint'>(
  attribute: StorageInstancedBufferAttribute,
  type: T,
  name: string,
  readOnly: boolean,
  webgl: boolean,
): StorageBufferNode<T> {
  const node = storage(attribute, type, attribute.count);
  if (readOnly) {
    node.toReadOnly();
    if (webgl) node.setPBO(true);
  }
  node.setName(name);
  return node as unknown as StorageBufferNode<T>;
}

/**
 * A head's six attributes: its five inputs, then its output.
 *
 * @param inputs The packed inputs.
 * @param capacity The output's elements.
 * @returns The attributes.
 */
function headAttributes(inputs: HeadInputs, capacity: number): StorageInstancedBufferAttribute[] {
  return [
    new StorageInstancedBufferAttribute(inputs.neutralEye, 4),
    new StorageInstancedBufferAttribute(inputs.stitchEye, 4),
    new StorageInstancedBufferAttribute(inputs.skinW, 4),
    new StorageInstancedBufferAttribute(inputs.skinI, 4),
    new StorageInstancedBufferAttribute(inputs.basisWords, 1),
    new StorageInstancedBufferAttribute(new Float32Array(capacity * 4), 4),
  ];
}

/** The names of the six buffers, in `headAttributes`' order. Fixed: every head of a shape builds one text. */
const HEAD_NAMES = [
  'gnmNeutral',
  'gnmStitch',
  'gnmSkinWeights',
  'gnmSkinJoints',
  'gnmBasis',
  'gnmOutput',
];

/**
 * The six storage nodes over a head's attributes.
 *
 * @param attributes `headAttributes`' six.
 * @param webgl True on the WebGL2 fallback.
 * @returns The nodes.
 */
function headBuffers(attributes: StorageInstancedBufferAttribute[], webgl: boolean): HeadBuffers {
  const [neutral, stitch, weights, joints, basis, output] = attributes;
  return {
    neutral: namedStorage(neutral, 'vec4', HEAD_NAMES[0], true, webgl),
    stitch: namedStorage(stitch, 'vec4', HEAD_NAMES[1], true, webgl),
    weights: namedStorage(weights, 'vec4', HEAD_NAMES[2], true, webgl),
    joints: namedStorage(joints, 'uvec4', HEAD_NAMES[3], true, webgl),
    basis: namedStorage(basis, 'uint', HEAD_NAMES[4], true, webgl),
    output: namedStorage(output, 'vec4', HEAD_NAMES[5], false, webgl),
  };
}

/**
 * Build the head pass for a parsed pack.
 *
 * @param pack The parsed `.aosrig` pack.
 * @param webgl True on the WebGL2 fallback: PBO inputs, a padded full dispatch.
 * @returns The node.
 * @example
 * ```ts
 * const gnm = createGnmNode(backend.assets, webgl);
 * gnm.update(backend.frameValues());
 * renderer.compute([gnm.compute, deform.compute]);
 * ```
 */
export function createGnmNode(pack: AosRigPack, webgl: boolean): GnmNode {
  const inputs = headInputs(pack);
  // the frame reads the scales alone: a copy, so the node never keeps the pack's file
  const scale = pack.basisScale.slice();
  const capacity = webgl ? padTextureShape(inputs.V) : inputs.V;
  const attributes = headAttributes(inputs, capacity);
  const values = headValues(inputs.groups, inputs.J);
  const compute = blendFunction(headBuffers(attributes, webgl), values, inputs, webgl)().compute(
    capacity,
    [64],
  );
  return {
    compute,
    outputAttribute: attributes[5],
    capacity,
    update(frame) {
      writeHeadFrame(scale, values, frame);
    },
    attributes,
  };
}

/** One head pass per layout and renderer (`createSharedGnmNode`). */
interface SharedHead {
  readonly compute: ComputeNode;
  readonly nodes: { value: object }[];
  readonly placeholders: StorageInstancedBufferAttribute[];
  readonly values: HeadValues;
  compiled: Promise<void> | null;
  bound: object | null;
}

const sharedHeads = new WeakMap<object, Map<string, SharedHead>>();

/** A head's layout: what its shared program is made for (the pack's header says it). */
export interface GnmHeadLayout {
  readonly V: number;
  readonly E: number;
  readonly J: number;
  readonly useStitch: boolean;
}

/** The layout's ONE program on this renderer, made on first ask, on placeholder buffers until a head binds. */
function sharedHeadProgram(layout: GnmHeadLayout, renderer: object): SharedHead {
  let byLayout = sharedHeads.get(renderer);
  if (!byLayout) sharedHeads.set(renderer, (byLayout = new Map<string, SharedHead>()));
  const key = `${String(layout.V)}:${String(layout.E)}:${String(layout.J)}:${String(layout.useStitch)}`;
  let shared = byLayout.get(key);
  if (!shared) {
    const inputs: HeadInputs = {
      V: layout.V,
      E: layout.E,
      J: layout.J,
      useStitch: layout.useStitch,
      groups: Math.ceil(layout.E / 4),
      neutralEye: new Float32Array(4),
      stitchEye: new Float32Array(4),
      skinW: new Float32Array(4),
      skinI: new Uint32Array(4),
      basisWords: new Uint32Array(1),
    };
    const placeholders = headAttributes(inputs, 1);
    const buffers = headBuffers(placeholders, false);
    const sharedValues = headValues(inputs.groups, inputs.J);
    const compute = blendFunction(buffers, sharedValues, inputs, false)().compute(layout.V, [64]);
    shared = {
      compute,
      nodes: [
        buffers.neutral,
        buffers.stitch,
        buffers.weights,
        buffers.joints,
        buffers.basis,
        buffers.output,
      ] as unknown as { value: object }[],
      placeholders,
      values: sharedValues,
      compiled: null,
      bound: null,
    };
    byLayout.set(key, shared);
  }
  return shared;
}

/**
 * Start building a head layout's program now, before any head of it is built: a character's head part (its header)
 * is in long before its points, so the program's graph and its GPU pipeline are made while the points still arrive.
 * Nothing when it is made or being made; a head of the layout built later waits for the same work.
 *
 * @param layout The head's layout (`aosrigHeadLayout`).
 * @param renderer The renderer.
 * @param compile Builds nodes' programs (the deformation's never-throwing compile).
 * @returns Resolves when built.
 */
export function prepareSharedGnmProgram(
  layout: GnmHeadLayout,
  renderer: object,
  compile: (nodes: ComputeNode[]) => Promise<void>,
): Promise<void> {
  const program = sharedHeadProgram(layout, renderer);
  program.compiled ??= compile([program.compute]);
  return program.compiled;
}

/**
 * The head pass of a pack on the layout's ONE node, on WebGPU: every head of the same shape
 * (vertices, coefficients, joints, the neck seam) and renderer dispatches the same compute node,
 * pointed at its own buffers and values first. As the deformation's `sharedBoundProgram`: three
 * builds a node's graph and makes its GPU pipeline per compute node, so a node of its own per
 * character built its graph and waited for its own pipeline (40 to 220 ms, Millennial's seven)
 * though the text was the same.
 *
 * @param pack The parsed `.aosrig` pack.
 * @param renderer The renderer (programs never cross renderers).
 * @returns The head; call `bind()` before each `renderer.compute(head.compute)`.
 * @example
 * ```ts
 * const head = createSharedGnmNode(backend.assets, renderer);
 * head.update(backend.frameValues());
 * head.bind?.();
 * renderer.compute(head.compute);
 * ```
 */
export function createSharedGnmNode(pack: AosRigPack, renderer: object): GnmNode {
  const inputs = headInputs(pack);
  // the frame reads the scales alone: a copy, so the node never keeps the pack's file
  const scale = pack.basisScale.slice();
  const capacity = inputs.V;
  const attributes = headAttributes(inputs, capacity);
  const values = headValues(inputs.groups, inputs.J);
  const program = sharedHeadProgram(inputs, renderer);
  const point = (to: readonly object[]): void => {
    // `to` lists the six in the nodes' order
    program.nodes.forEach((node, k) => {
      const value = to[k];
      if (node.value !== value) node.value = value;
    });
  };
  const self = {};
  const copyValues = (): void => {
    const into = program.values;
    into.coeffValues.forEach((value, g) => value.copy(values.coeffValues[g] ?? value));
    into.rowValues.forEach((value, r) => value.copy(values.rowValues[r] ?? value));
    into.eye0.copy(values.eye0);
    into.eye1.copy(values.eye1);
    into.rot0.copy(values.rot0);
    into.rot1.copy(values.rot1);
  };
  return {
    compute: program.compute,
    outputAttribute: attributes[5],
    capacity,
    update(frame) {
      writeHeadFrame(scale, values, frame);
    },
    attributes,
    bind() {
      point(attributes);
      copyValues();
      program.bound = self;
    },
    compileOnce(compile) {
      if (!program.compiled) {
        point(attributes);
        program.bound = self;
        program.compiled = compile([program.compute]);
      }
      return program.compiled;
    },
    release() {
      if (program.bound !== self) return;
      point(program.placeholders);
      program.bound = null;
    },
  };
}
