import {
  createUvAttachmentGpu,
  createUvAttachmentGpuSliced,
  type UvAttachmentGpu,
} from './uvAttachmentNode.js';
import type { PreparedUvAttachment } from './uvAttachment.js';
/**
 * The deformation of `createAosrigSplat`: the head pass (`gnmNode.ts`) and the splat
 * deformation (`boundSplatNode.ts`), both TSL compute nodes, dispatched once a frame. The same
 * nodes run on WebGPU and on the WebGL2 fallback, where three turns them into two
 * transform-feedback passes and the second reads the first's output through its PBO texture.
 *
 * Two shapes, one shader:
 * - **WebGPU: chunks over one shared program.** The character's inputs come as chunks of 262,144
 *   gaussians (`createChunkedInputs`), each uploaded as soon as it is full, between frames; every
 *   chunk of every character of a layout dispatches the one compute node of that layout
 *   (`sharedBoundProgram`), pointed at the chunk first. The second character of a layout builds no
 *   node and waits for no pipeline.
 * - **WebGL2: one node per character** over its whole inputs (`createBoundSplatNode`), since the
 *   transform feedback there writes every slot of the sink in one dispatch.
 *
 * `compile()` builds the passes ahead of their first dispatch (`renderer.compileComputeAsync`:
 * the node graph built with the page given back, the pipeline through the device's own async
 * call). On a first `compute()` three builds them synchronously instead, inside that frame: on
 * Tala's light copy that put the first picture a second later and made a swap's frame 100 ms
 * longer.
 */
import { storage } from 'three/tsl';
import { StorageInstancedBufferAttribute, Vector4, type ComputeNode } from 'three/webgpu';

import {
  padTextureShape,
  prepareSharedGnmProgram,
  type GnmHeadLayout,
  type GnmNode,
} from '../rig/gnm/gnmNode.js';
import type { SplatSink } from '../splatSink.js';
import {
  classifyBoundChunk,
  compactBoundChunk,
  createBoundSplatNode,
  sharedBoundProgram,
  type BoundChunk,
  type BoundInputs,
  type BoundTarget,
  type ChunkedBoundInputs,
} from './boundSplatNode.js';
import { NO_LIP_SHADE, type LipShadeLayout } from './lipShade.js';

/**
 * What the deformation reads of the head pass: a head's (`GnmNode`), or {@link headlessHead}'s for
 * a character without a registered head (a creature), whose pass is none and whose one vertex no
 * point reads (every point's face blend is 0).
 */
export type DeformHead = Omit<GnmNode, 'compute'> & {
  /** The head pass, or null when there is none to dispatch. */
  readonly compute: ComputeNode | null;
};

/**
 * The head of a character without one: no pass, one vertex at the origin (padded to a texture's
 * shape on WebGL), which the deformation binds where a head's output goes and never reads. The
 * deformation's program is the same text as every character's of that layout.
 *
 * @param webgl The renderer is on the WebGL2 fallback.
 * @returns The head.
 * @example
 * ```ts
 * const head = headlessHead(false);
 * const deform = createTslDeform({ chunked, offset, joints, bandAt: 3, head, sink, renderer, webgl: false });
 * ```
 */
export function headlessHead(webgl: boolean): DeformHead {
  const capacity = webgl ? padTextureShape(1) : 1;
  const output = new StorageInstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  return {
    compute: null,
    outputAttribute: output,
    capacity,
    update() {
      // no head, nothing to blend
    },
    attributes: [output],
  };
}

/** The per-frame values the runtime sets before each dispatch. */
export interface TslDeformValues {
  /** Reused opening columns. */
  readonly mouthData: readonly Vector4[];
  /** Camera position in the sink's local space (w unused). */
  readonly camera: Vector4;
  /** The four pose-correction weights. */
  readonly weights: Vector4;
  /** The head's up; w is 1 while the closed mouth's inside points play. */
  readonly up: Vector4;
  /** The head's forward; w is 1 while the lips' band's size cap is on. */
  readonly forward: Vector4;
  /** The mouth's opening on the two halves of the face (x, y), for the lip shade. */
  readonly open: Vector4;
  /**
   * Copy the skin matrices (16 floats per joint, column-major) into the bone uniform.
   *
   * @param matrices 16 floats per joint, at least `joints` of them.
   * @returns Nothing.
   */
  setBones(matrices: Float32Array): void;
  /** Copy studio surface inputs; null restores the original deformation. */
  setSurface(data: Float32Array | null): void;
}

/** What a crowd draws a character from (`TslDeform.crowdSource`). */
export interface CrowdSource {
  readonly chunks: readonly BoundChunk[];
  readonly target: BoundTarget;
  readonly joints: number;
  readonly shCount: number;
  readonly mouthSize: number;
  readonly head: DeformHead;
  /** Whether this character currently deforms its face with UV tables. */
  hasUvAttachment(): boolean;
}

/** A UV packing let go because its character went meanwhile (setUvAttachment's slices). */
const LET_GO = new Error('setUvAttachment: the character went while its tables were packed');

/** The assembled nodes plus what the runtime drives each frame. */
export interface TslDeform {
  /**
   * Replace runtime UV tables on the chunked WebGPU path; null restores today's motion. With `pause`, the tables are
   * packed in slices, the page given back between them.
   */
  setUvAttachment?(
    prepared: PreparedUvAttachment | null,
    headRest: Float32Array,
    device: GPUDevice,
    acquireBuffer: (attribute: object) => GPUBuffer,
    releaseCopy?: (attribute: object) => void,
    decoderRows?: Uint32Array,
    pause?: () => Promise<void>,
  ): Promise<void>;
  /** DEC1's answer on its rows for this pose, or null for the rows' own (UvAttachmentGpu.setDecoderFrame). */
  setFaceDecoderFrame?(frame: Float32Array | null): void;
  /** DEC1's physical cage moves of the GNM1 head vertices, or null for the engine head's (UvAttachmentGpu.setCage). */
  setFaceCage?(moves: Float32Array | null): void;
  /** The attachment's DEC1 rows, or null without them. */
  faceDecoder?(): { rows: number; uncovered: number } | null;

  /** Whether a bound pass uses camera position for view-dependent harmonics. */
  readonly readsCamera: boolean;
  /**
   * The crowd's view of this character (`gameable/three`'s `createCrowd`): its records as packed (never a UV
   * attachment's compact ones), the frame's values it binds, its layout and its head pass. WebGPU's chunked path only.
   */
  crowdSource?(): CrowdSource;
  /** The frame's values. */
  readonly node: TslDeformValues;
  readonly head: DeformHead;
  /**
   * Build the passes' pipelines ahead of the first dispatch, off the frame. Once; a renderer
   * without `compileComputeAsync` (a test double) resolves at once, and a compile that fails
   * is warned and left to the first dispatch.
   *
   * @returns Resolves once the pipelines are built.
   */
  compile(): Promise<void>;
  /**
   * Dispatch the head pass, then the deformation, then `after` (passes that read the head pass,
   * such as the mouth's), in as few `renderer.compute` calls as the path allows: one for the head,
   * the first chunk and `after`, then one per further chunk on WebGPU.
   *
   * @param after Nodes to run after the head pass in the same call, already pointed at their
   *   buffers.
   * @returns Nothing.
   */
  dispatch(after?: readonly ComputeNode[]): void;
  /**
   * Free the inputs and outputs of both nodes.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/** The renderer calls the deformation makes. */
interface ComputeRenderer {
  compute(node: ComputeNode | ComputeNode[], dispatchSize?: number): unknown;
  compileComputeAsync?(nodes: ComputeNode[]): Promise<unknown>;
  getArrayBufferAsync?(attribute: object): Promise<ArrayBuffer>;
}

/**
 * A compile ahead that never throws: warned and left to the first dispatch.
 *
 * @param renderer The renderer.
 * @param nodes The nodes.
 * @returns Resolves once built (or failed).
 */
async function compileAhead(renderer: ComputeRenderer, nodes: ComputeNode[]): Promise<void> {
  if (typeof renderer.compileComputeAsync !== 'function') return;
  try {
    await renderer.compileComputeAsync(nodes);
  } catch (error) {
    console.warn(
      'aosrig-splat: the deformation did not compile ahead; it compiles on its first frame:',
      error,
    );
  }
}

/**
 * A character's two programs started from numbers alone, before its files are all in (it stands first: started with the
 * build, the programs took the last 0.32 s of a 1.1 M-point character's build, after its records were packed). The head
 * pass's from the head's header (its first part is in within the first fifth of a second), the deformation's from the
 * joints, the harmonics (the points file's own header) and the mouth's size. Either may be absent: that one then starts
 * with the build, as before. Never throws.
 *
 * @param renderer The renderer.
 * @param o What is known.
 * @param o.head The head's layout, when its header is in.
 * @param o.joints The skeleton's joints.
 * @param o.shCount Harmonics per gaussian, when the points' header is in.
 * @param o.mouthSize The opening uniform's vec4 count, when it is known before the build (1 with no closed mouth).
 */
export function prepareCharacterPrograms(
  renderer: ComputeRenderer,
  o: {
    head?: GnmHeadLayout | null;
    joints: number;
    shCount?: number | null;
    mouthSize?: number | null;
  },
): void {
  if (o.head)
    void prepareSharedGnmProgram(o.head, renderer, (nodes) => compileAhead(renderer, nodes));
  if (o.shCount != null && o.mouthSize != null) {
    const program = sharedBoundProgram(renderer, o.joints, o.shCount, o.mouthSize);
    program.compiled ??= compileAhead(renderer, [program.compute]);
  }
}

/**
 * Start compiling a layout's shared programs (the head pass's and the deformation's) now, on
 * WebGPU, before the character's records are packed: the graph build and the GPU pipeline then
 * run beside the packing instead of after it (the first character of a layout waited for both
 * once its records were packed). Nodes already compiled, or compiling, are left as they are;
 * `compile()` later waits for the same work.
 *
 * @param renderer The renderer.
 * @param head The character's head pass (`createSharedGnmNode`).
 * @param joints The skeleton's joints.
 * @param shCount Harmonics per gaussian (the widest file's).
 * @param mouthSize The opening uniform's vec4 count.
 * @returns Nothing; the work goes on in the background, never throwing.
 * @example
 * ```ts
 * const head = createSharedGnmNode(backend.assets, renderer);
 * prepareTslDeform(renderer, head, descriptor.jointNames.length, shCount);
 * // ... pack the records, then createTslDeform({ chunked, head, ... }) and compile()
 * ```
 */
export function prepareTslDeform(
  renderer: ComputeRenderer,
  head: DeformHead,
  joints: number,
  shCount: number,
  mouthSize = 1,
): void {
  const program = sharedBoundProgram(renderer, joints, shCount, mouthSize);
  program.compiled ??= compileAhead(renderer, [program.compute]);
  void head.compileOnce?.((nodes) => compileAhead(renderer, nodes));
}

/**
 * Assemble a character's inputs into the TSL deformation, reading the head pass's output.
 *
 * @param o The inputs, the character's first slot, the head pass, the sink.
 * @param o.inputs The gaussians whole (`createBoundInputs`, every chunk added): one node for this
 *   character. The WebGL2 fallback's shape; also taken on WebGPU.
 * @param o.chunked The gaussians as chunks (`createChunkedInputs`, every chunk full): the shared
 *   program of the layout. WebGPU only; takes the place of `inputs`.
 * @param o.offset The character's first slot in the sink.
 * @param o.joints The skeleton's joint count.
 * @param o.bandAt Where the lips' band shapes start in `inputs.extra`.
 * @param o.mouthData The reconstructed opening's reused uniform columns.
 * @param o.head The head pass whose output the deformation reads.
 * @param o.sink The sink the gaussians are written to.
 * @param o.renderer The renderer that owns the sink; runs the nodes.
 * @param o.webgl The renderer is on the WebGL2 fallback.
 * @param o.releaseBuffer Frees a storage attribute's GPU buffers on dispose.
 * @param o.shade The lip shade's layout (`lipShade.ts`), its offsets relative to the tables' start in each chunk's
 *   `extra`; omit for a character without it.
 * @param o.motionAt Where the studio's mouth motion table starts in each chunk's `extra` (`mouthMotionAux`), 0 or
 *   omitted for none: a chunk whose uncovered rows it moves keeps the full program.
 * @returns The deformation.
 * @example
 * ```ts
 * const head = createGnmNode(backend.assets, webgl);
 * const deform = createTslDeform({ chunked, offset: range.offset, joints, bandAt, head, sink,
 *   renderer, webgl: false });
 * await deform.compile();
 * head.update(backend.frameValues());
 * deform.dispatch();
 * ```
 */
export function createTslDeform(o: {
  readonly inputs?: BoundInputs;
  readonly chunked?: ChunkedBoundInputs;
  readonly offset: number;
  readonly joints: number;
  readonly bandAt: number;
  readonly mouthData?: readonly Vector4[];
  readonly head: DeformHead;
  readonly sink: SplatSink;
  readonly renderer: ComputeRenderer;
  readonly webgl: boolean;
  readonly releaseBuffer?: (attribute: object) => void;
  readonly shade?: LipShadeLayout;
  readonly motionAt?: number;
}): TslDeform {
  const { sink, webgl } = o;
  if (!sink.nodes || sink.storageCapacity === undefined)
    throw new Error('aosrig-splat: the deformation needs a sink with storage nodes');
  if (o.chunked && !webgl) return chunkedDeform({ ...o, chunked: o.chunked });
  if (!o.inputs) throw new Error('aosrig-splat: the deformation needs its inputs');
  // The head pass's output, read-only here; on WebGL through its PBO texture.
  const head = storage(o.head.outputAttribute, 'vec4', o.head.capacity).toReadOnly();
  head.setName('aosrigHead');
  if (webgl) head.setPBO(true);

  const node = createBoundSplatNode({
    inputs: o.inputs,
    offset: o.offset,
    joints: o.joints,
    bandAt: o.bandAt,
    ...(o.mouthData ? { mouthData: o.mouthData } : {}),
    head,
    outputs: sink.nodes,
    storageCapacity: sink.storageCapacity,
    webgl,
    ...(o.shade ? { shade: o.shade } : {}),
  });
  const passes = o.head.compute ? [o.head.compute, node.compute] : [node.compute];
  let compiled: Promise<void> | null = null;

  return {
    node,
    readsCamera: Math.floor(o.inputs.shCount / 3) > 0,
    head: o.head,
    compile() {
      compiled ??= compileAhead(o.renderer, passes);
      return compiled;
    },
    dispatch(after) {
      o.renderer.compute(after?.length ? [...passes, ...after] : passes);
    },
    dispose() {
      for (const attribute of [...node.attributes, ...o.head.attributes]) {
        o.releaseBuffer?.(attribute);
        attribute.dispose();
      }
    },
  };
}

/**
 * The WebGPU shape: the layout's shared program, one dispatch per chunk.
 *
 * @param o As {@link createTslDeform}, with `chunked`.
 * @param o.chunked The gaussians as chunks, every chunk full.
 * @param o.offset The character's first slot in the sink.
 * @param o.joints The skeleton's joint count.
 * @param o.bandAt Where the lips' band shapes start in each chunk's `extra`.
 * @param o.mouthData The reconstructed opening's reused uniform columns.
 * @param o.shade The lip shade's layout, when present.
 * @param o.head The head pass whose output the deformation reads.
 * @param o.sink The sink the gaussians are written to.
 * @param o.renderer The renderer that owns the sink; runs the nodes.
 * @param o.releaseBuffer Frees a storage attribute's GPU buffers on dispose.
 * @param o.motionAt Where the studio's mouth motion table starts in `extra`, 0 for none.
 * @returns The deformation.
 */
function chunkedDeform(o: {
  readonly chunked: ChunkedBoundInputs;
  readonly offset: number;
  readonly joints: number;
  readonly bandAt: number;
  readonly mouthData?: readonly Vector4[];
  readonly head: DeformHead;
  readonly sink: SplatSink;
  readonly renderer: ComputeRenderer;
  readonly releaseBuffer?: (attribute: object) => void;
  readonly shade?: LipShadeLayout;
  readonly motionAt?: number;
}): TslDeform {
  const { chunked, renderer } = o;
  const headPass = o.head.compute;
  const nodes = o.sink.nodes as unknown as Record<
    'center' | 'covarianceA' | 'covarianceB' | 'color',
    { value: object }
  >;
  const program = sharedBoundProgram(renderer, o.joints, chunked.shCount, o.mouthData?.length);
  // A chunk every row of which the UV attachment covers is drawn by the compact program, from its records repacked
  // once (`compactBoundChunk`): 112 bytes a gaussian read each frame instead of 192, and none of the uncovered rows'
  // paths. The full records stay: an attachment taken off draws from them again.
  const compactProgram = sharedBoundProgram(
    renderer,
    o.joints,
    chunked.shCount,
    o.mouthData?.length,
    true,
  );
  const programOf = (chunk: BoundChunk) => (chunk.compact ? compactProgram : program);
  let compactAttributes: StorageInstancedBufferAttribute[] = [];
  const releaseCompact = () => {
    for (const attribute of compactAttributes) {
      o.releaseBuffer?.(attribute);
      attribute.dispose();
    }
    compactAttributes = [];
  };
  const originalChunks: readonly BoundChunk[] = chunked.chunks;
  let chunks = originalChunks;
  let uv: UvAttachmentGpu | null = null;
  let attaching = false;
  if (chunks.some((c) => c.attributes.length === 0))
    throw new Error('aosrig-splat: every chunk is added before the deformation is made');
  const bones = new Float32Array(Math.max(1, o.joints) * 16);
  const target: BoundTarget = {
    head: o.head.outputAttribute,
    outputs: {
      center: nodes.center.value,
      covarianceA: nodes.covarianceA.value,
      covarianceB: nodes.covarianceB.value,
      color: nodes.color.value,
    },
    offset: o.offset,
    bandAt: o.bandAt,
    ...(o.mouthData ? { mouthData: o.mouthData } : {}),
    shAt: chunked.shAt,
    shCount: chunked.shCount,
    camera: new Vector4(),
    weights: new Vector4(),
    up: new Vector4(),
    forward: new Vector4(),
    open: new Vector4(),
    bones,
    shade: o.shade ?? NO_LIP_SHADE,
  };
  const values: TslDeformValues = {
    mouthData: target.mouthData ?? [new Vector4()],
    camera: target.camera,
    weights: target.weights,
    up: target.up,
    forward: target.forward,
    open: target.open,
    setSurface(data) {
      target.surface = data;
    },
    setBones(matrices) {
      bones.set(matrices.subarray(0, Math.min(bones.length, matrices.length)));
    },
  };
  let compiled: Promise<void> | null = null;
  let disposed = false;
  // read through a call: dispose() can run while setUvAttachment awaits its compile
  const isDisposed = () => disposed;
  return {
    setFaceDecoderFrame(frame) {
      if (!disposed) uv?.setDecoderFrame(frame);
    },
    setFaceCage(moves) {
      if (!disposed) uv?.setCage(moves);
    },
    faceDecoder() {
      return uv?.decoder ?? null;
    },
    async setUvAttachment(
      prepared,
      headRest,
      device,
      acquireBuffer,
      releaseCopy,
      decoderRows,
      pause,
    ) {
      if (disposed) return;
      if (attaching) throw new Error('setUvAttachment: another attachment is being prepared');
      attaching = true;
      let next: UvAttachmentGpu | null = null;
      let uvCompiled: Promise<unknown> = Promise.resolve();
      // What this call made and has not handed over yet: let go on every way out but the install (a readback or the
      // UV passes' compile that rejects, or a dispose meanwhile). The compact records are 112 bytes a gaussian of video
      // memory (about 88 MB on Soledad).
      let classifies: (ReturnType<typeof classifyBoundChunk> | null)[] = [];
      let repackPasses: ComputeNode[] = [];
      let madeCompact: StorageInstancedBufferAttribute[] = [];
      const releaseClassifies = () => {
        for (const c of classifies) {
          if (!c) continue;
          c.node.dispose();
          o.releaseBuffer?.(c.result);
          c.result.dispose();
        }
        classifies = [];
      };
      const releaseRepackPasses = () => {
        for (const node of repackPasses) node.dispose();
        repackPasses = [];
      };
      const abandon = () => {
        next?.dispose();
        next = null;
        releaseClassifies();
        releaseRepackPasses();
        for (const attribute of madeCompact) {
          o.releaseBuffer?.(attribute);
          attribute.dispose();
        }
        madeCompact = [];
      };
      try {
        if (prepared) {
          const inputs = {
            prepared,
            chunks: originalChunks,
            head: o.head.outputAttribute,
            headRest,
            device,
            acquireBuffer,
            ...(o.releaseBuffer ? { releaseBuffer: o.releaseBuffer } : {}),
            ...(decoderRows ? { decoderRows } : {}),
          };
          // in slices when the build has a pause (a face put on a character already on screen: in one go about 75 ms
          // of the page); a character disposed meanwhile lets go of what was packed
          next = pause
            ? await createUvAttachmentGpuSliced(inputs, async () => {
                await pause();
                if (isDisposed()) throw LET_GO;
              }).catch((error: unknown) => {
                if (error === LET_GO) return null;
                throw error;
              })
            : createUvAttachmentGpu(inputs);
          // Compile failures must reach the caller, so the stage cannot silently show a fallback attachment: awaited
          // below, before anything is installed; compiling meanwhile the chunks are classified and repacked.
          if (next)
            uvCompiled = Promise.resolve(
              renderer.compileComputeAsync?.(
                next.passes.filter((node): node is ComputeNode => node !== null),
              ),
            );
          uvCompiled.catch(() => {});
        }
        if (isDisposed()) {
          abandon();
          return;
        }
        // The covered chunks' compact records, repacked on the GPU once, and the compact program compiled ahead
        // (pointed at the first of them, as the full program is at its first chunk); a chunk the attachment leaves a row
        // of uncovered keeps its full records and program.
        let nextChunks = next?.chunks ?? originalChunks;
        // Which chunks the compact program draws as the full one does: every row UV-covered, or none of the uncovered
        // rows on a legacy expression path (counted on the GPU, once; a renderer that cannot read back keeps the full
        // program for a chunk not wholly covered).
        const drawnCompact: boolean[] = [];
        const read = renderer.getArrayBufferAsync?.bind(renderer);
        if (next && read) {
          // every chunk counted in one call and read back together (one at a time, each waiting for its own read,
          // they were about 0.2 s of a character's load), the compact program compiling meanwhile (pointed at a chunk
          // for its layout only; each dispatch binds its own)
          if (!compactProgram.compiled && nextChunks.length > 0) {
            compactProgram.bind(target, nextChunks[0]);
            compactProgram.compiled = compileAhead(renderer, [compactProgram.compute]);
          }
          classifies = nextChunks.map((chunk) =>
            chunk.uvFull
              ? null
              : classifyBoundChunk(chunk, o.shade ?? NO_LIP_SHADE, o.motionAt ?? 0),
          );
          const counted = classifies;
          const nodes = counted.filter((c) => c !== null).map((c) => c.node);
          if (nodes.length > 0) {
            await compileAhead(renderer, nodes);
            // (disposed meanwhile: the records it would read are released)
            if (isDisposed()) {
              abandon();
              return;
            }
            void renderer.compute(nodes);
          }
          const legacyRows = await Promise.all(
            counted.map(async (c) => (c ? new Uint32Array(await read(c.result))[0] : 0)),
          );
          releaseClassifies();
          nextChunks.forEach((chunk, k) => {
            drawnCompact.push(
              chunk.uvFull === true || (counted[k] !== null && legacyRows[k] === 0),
            );
          });
        } else for (const chunk of nextChunks) drawnCompact.push(chunk.uvFull === true);
        if (isDisposed()) {
          abandon();
          return;
        }
        if (next && drawnCompact.some(Boolean)) {
          const repacked = nextChunks.map((chunk, k) =>
            drawnCompact[k] ? compactBoundChunk(chunk) : null,
          );
          for (const r of repacked) {
            if (!r) continue;
            repackPasses.push(r.node);
            madeCompact.push(...r.attributes);
          }
          await compileAhead(renderer, repackPasses);
          if (isDisposed()) {
            abandon();
            return;
          }
          void renderer.compute(repackPasses);
          releaseRepackPasses();
          nextChunks = nextChunks.map((chunk, k) => {
            const r = repacked[k];
            if (!r) return chunk;
            const [floats, uints] = r.attributes;
            return { ...chunk, compact: true, attributes: [floats, uints, chunk.attributes[2]] };
          });
          const first = nextChunks.find((chunk) => chunk.compact);
          if (first && !compactProgram.compiled) {
            compactProgram.bind(target, first);
            compactProgram.compiled = compileAhead(renderer, [compactProgram.compute]);
          }
          await compactProgram.compiled;
          if (isDisposed()) {
            abandon();
            return;
          }
          if (releaseCopy) for (const attribute of madeCompact) releaseCopy(attribute);
        }
        await uvCompiled;
        if (isDisposed()) {
          abandon();
          return;
        }
        if (next && releaseCopy) next.releaseCopies(releaseCopy);
        for (const chunk of chunks) {
          program.release(chunk);
          compactProgram.release(chunk);
        }
        uv?.dispose();
        releaseCompact();
        uv = next;
        compactAttributes = madeCompact;
        chunks = nextChunks;
        // handed over: the deformation owns them now
        next = null;
        madeCompact = [];
      } catch (error) {
        abandon();
        throw error;
      } finally {
        attaching = false;
      }
    },
    node: values,
    readsCamera: chunks.some((chunk) => chunk.count > 0) && Math.floor(chunked.shCount / 3) > 0,
    head: o.head,
    compile() {
      compiled ??= (async () => {
        // The layout's program is compiled once, by the first character of the layout to ask,
        // pointed at its own first chunk; the others wait for that one compile.
        if (!program.compiled && chunks.length > 0) {
          program.bind(target, chunks[0]);
          program.compiled = compileAhead(renderer, [program.compute]);
        }
        // The head pass the same way when it rides its layout's shared node.
        const head = o.head.compileOnce
          ? o.head.compileOnce((nodes) => compileAhead(renderer, nodes))
          : headPass
            ? compileAhead(renderer, [headPass])
            : Promise.resolve();
        await Promise.all([head, program.compiled]);
      })();
      return compiled;
    },
    crowdSource() {
      return {
        chunks: originalChunks,
        target,
        joints: o.joints,
        shCount: chunked.shCount,
        mouthSize: o.mouthData?.length ?? 1,
        head: o.head,
        hasUvAttachment: () => uv !== null,
      };
    },
    dispatch(after) {
      if (disposed) return;
      // One call for the head pass, the first chunk and the passes after the head (each node's
      // own count is its dispatch: `bind` sets the chunk's), then one per further chunk: three
      // opens a command encoder and submits per call (it was 1 + chunks + mouth calls a
      // character a frame before).
      o.head.bind?.();
      const some = chunks.length > 0;
      const firstProgram = some ? programOf(chunks[0]) : program;
      if (some) firstProgram.bind(target, chunks[0]);
      const firstUv = uv?.passes[0];
      renderer.compute([
        ...(headPass ? [headPass] : []),
        ...(firstUv ? [firstUv] : []),
        ...(some ? [firstProgram.compute] : []),
        ...(after ?? []),
      ]);
      for (let i = 1; i < chunks.length; i++) {
        const chunkProgram = programOf(chunks[i]);
        chunkProgram.bind(target, chunks[i]);
        const uvPass = uv?.passes[i];
        renderer.compute(uvPass ? [uvPass, chunkProgram.compute] : chunkProgram.compute);
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      o.head.release?.();
      const attributes: StorageInstancedBufferAttribute[] = [...o.head.attributes];
      for (const chunk of chunks) {
        program.release(chunk);
        compactProgram.release(chunk);
      }
      uv?.dispose();
      releaseCompact();
      for (const chunk of originalChunks) attributes.push(...chunk.attributes);
      for (const attribute of attributes) {
        o.releaseBuffer?.(attribute);
        attribute.dispose();
      }
    },
  };
}
