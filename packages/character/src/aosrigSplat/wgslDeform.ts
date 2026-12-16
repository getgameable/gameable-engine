/**
 * The WGSL deformation of `createAosrigSplat` (`deform: 'wgsl'`): `bound_splat.wgsl` as a compute
 * pipeline on the renderer's own device, one dispatch per chunk of gaussians, encoded after the
 * head pack's own blend (`gnm_blend.wgsl`, `GnmRigBackend.encode`) in one command buffer a frame.
 * WebGPU only. The TSL passes (`tslDeform.ts`) are the default on both backends; this path is the
 * one measured on Tala Me This, and `tools/test-aosrig-splat.mjs` checks its
 * shader on a real card.
 *
 * The same shape as `tslDeform.ts` where the runtime touches it: chunks are added as they are
 * packed (each chunk's records go to the GPU at once and are let go), the frame's values are set,
 * then one dispatch. The compute stage binds eight storage buffers (the records, the head's
 * vertices, the harmonics, the head at rest with the band shapes, and the sink's four), the number
 * every WebGPU device allows a page that asks for no limits.
 */
import { boundSplatWgsl } from '../generated/index.js';
import type { GnmRigBackend } from '../rig/gnm/GnmRigBackend.js';
import type { SplatSink } from '../splatSink.js';
import { NO_LIP_SHADE, type LipShadeLayout } from './lipShade.js';

/**
 * The floats of one chunk's params: count, offset, shCount, where the band shapes start in
 * the aux buffer; the camera; the four correction weights; the head's up (its w: the hidden
 * points play) and forward (its w: the band's size cap is on); then the lip shade's layout
 * (`LipShadeLayout`, with the chunk's first row) and the mouth's opening.
 */
const PARAMS_FLOATS = 36;

/** Bytes a gaussian takes in the records buffer (44 floats). */
const RECORD_BYTES = 176;

/** What the runtime sets each frame before the dispatch. */
export interface WgslDeformFrame {
  /** The camera in the sink's local space. */
  readonly camera: { x: number; y: number; z: number };
  /** The four pose-correction weights. */
  readonly weights: Float32Array;
  /** The head's up (floats 0 to 2) and forward (4 to 6), for the closed mouth's inside points. */
  readonly axes: Float32Array;
  /** Whether the closed mouth's inside points play. */
  readonly hidden: boolean;
  /** Whether the lips' band's size cap is on. */
  readonly bandCap: boolean;
  /** The skin matrices, 16 floats a joint, column-major. */
  readonly bones: Float32Array;
  /** Optional studio surface table, zero when absent. */
  readonly surface?: Float32Array;
  /** The mouth's opening on the two halves of the face (the lip shade), or none. */
  readonly open?: ArrayLike<number>;
  /** Reconstructed sheet header and opening columns. */
  readonly mouthData?: Float32Array;
  /** Studio displacement table's word offset in aux; 0 retains frame motion. */
  readonly mouthMotionAt?: number;
}

/** The pipeline, its chunks and what the runtime drives each frame. */
export interface WgslDeform {
  /** Whether any added chunk uses camera position for view-dependent harmonics. */
  readonly readsCamera: boolean;
  /** The device the pipeline runs on. */
  readonly device: GPUDevice;
  /** The head pack's expressed vertices, which the mouth's WGSL passes read too. */
  readonly headVerts: GPUBuffer;
  /** The most gaussians one chunk may hold on this device (its storage binding limit). */
  readonly maxChunk: number;
  /**
   * Add a packed chunk (`packGaussianChunk`, lanes written) at gaussian `at` among the
   * character's: its records and harmonics go to the GPU now.
   *
   * @param records Its 44-float records.
   * @param sh Its harmonics, `shCount` a gaussian.
   * @param shCount Its harmonics count (0 for none).
   * @param count Its gaussians (at most `maxChunk`).
   * @param at Its first gaussian among the character's.
   * @returns Nothing.
   */
  add(records: Float32Array, sh: Float32Array, shCount: number, count: number, at: number): void;
  /**
   * Take this frame's values.
   *
   * @param frame The values.
   * @returns Nothing.
   */
  setFrame(frame: WgslDeformFrame): void;
  /**
   * Encode the head's blend, the skin pass over every chunk and, when given, the mouth's passes
   * into one command buffer, and submit it.
   *
   * @param encodeMouth Records the mouth's dispatches into the skin pass, after the chunks.
   * @returns Nothing.
   */
  dispatch(encodeMouth?: (pass: GPUComputePassEncoder) => void): void;
  /**
   * Destroy every buffer this made.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/**
 * Build the WGSL deformation for one character.
 *
 * @param o The device, the head pack's backend (`init` run on that device), the sink and the
 *   character's first slot.
 * @param o.device The renderer's own device.
 * @param o.backend The head pack, initialised with `o.device` (`vertsBuffer` and `encode` live); null for a
 *   character without a head (a creature): one empty vertex is bound in its place and no head pass runs.
 * @param o.sink The sink the gaussians are written to (its four `GPUBuffer`s).
 * @param o.offset The character's first slot in the sink.
 * @param o.aux The head at rest (xyz per vertex), then the band splats' shapes, then the lip shade's tables
 *   (`lipShadeTables`, as bits: a `Uint32Array` view keeps them exact).
 * @param o.bandAt Where the band shapes start in `aux`, in floats.
 * @param o.mouthSize The opening uniform's vec4 count.
 * @param o.boneCount The bone uniform's matrix count.
 * @param o.shade The lip shade's layout in `aux` (`lipShadeLayout`), or none.
 * @returns The deformation, to `add` every chunk to.
 * @example
 * ```ts
 * const deform = await createWgslDeform({ device, backend, sink, offset: range.offset, aux, bandAt });
 * deform.add(records, sh, shCount, count, 0);
 * deform.setFrame({ camera, weights, axes, hidden: true, bandCap: true, bones: matrices });
 * deform.dispatch();
 * ```
 */
export async function createWgslDeform(o: {
  readonly device: GPUDevice;
  readonly backend: GnmRigBackend | null;
  readonly sink: SplatSink;
  readonly offset: number;
  readonly aux: Float32Array | Uint32Array;
  readonly mouthSize?: number;
  readonly bandAt: number;
  readonly shade?: LipShadeLayout;
  /**
   * The bone table's size: the rig's joints and, with strand hair, its slots after them (at least 128, at most
   * 1024: a 64 KB uniform). The shader's array is sized to it.
   */
  readonly boneCount?: number;
}): Promise<WgslDeform> {
  const { device, backend, sink, offset, bandAt } = o;
  const shade = o.shade ?? NO_LIP_SHADE;
  const owned: GPUBuffer[] = [];
  const makeBuffer = (label: string, data: ArrayBufferView, usage: number): GPUBuffer => {
    const buffer = device.createBuffer({
      label,
      size: Math.max(16, Math.ceil(data.byteLength / 4) * 4),
      usage: usage | GPUBufferUsage.COPY_DST,
    });
    owned.push(buffer);
    device.queue.writeBuffer(buffer, 0, data.buffer, data.byteOffset, data.byteLength);
    return buffer;
  };
  try {
    const boneCount = Math.min(1024, Math.max(128, o.boneCount ?? 128));
    const matrices = new Float32Array(boneCount * 16);
    const boneBuffer = makeBuffer('aosrig-splat bones', matrices, GPUBufferUsage.UNIFORM);
    const surfaceData = new Float32Array((5 + boneCount * 3) * 4);
    const surfaceBuffer = makeBuffer('aosrig-splat surface', surfaceData, GPUBufferUsage.UNIFORM);
    const shader = device.createShaderModule({
      code: boundSplatWgsl
        .replace('array<vec4f,389>', `array<vec4f,${String(5 + boneCount * 3)}>`)
        .replace('array<mat4x4f,128>', `array<mat4x4f,${String(boneCount)}>`)
        .replace('array<vec4f,1>', `array<vec4f,${String(o.mouthSize ?? 1)}>`),
      label: 'aosrig-splat deformation',
    });
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: shader, entryPoint: 'main' },
    });
    const outputs = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(1),
      entries: [
        sink.buffers.center,
        sink.buffers.covarianceA,
        sink.buffers.covarianceB,
        sink.buffers.color,
      ].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    // Both the default storage-binding limit and the workgroup dispatch limit are respected.
    const maxChunk = Math.min(
      262144,
      Math.floor(device.limits.maxStorageBufferBindingSize / RECORD_BYTES),
    );
    if (maxChunk < 1) throw new Error('aosrig-splat: storage buffer limit is too small');
    const mouthData = new Float32Array((o.mouthSize ?? 1) * 4);
    const mouthBuffer = makeBuffer(
      'aosrig-splat opening columns',
      mouthData,
      GPUBufferUsage.UNIFORM,
    );
    const aux = makeBuffer('aosrig-splat head rest and band shapes', o.aux, GPUBufferUsage.STORAGE);
    // A character without a head binds one empty vertex there, which no point reads.
    const headVerts = backend
      ? backend.vertsBuffer
      : makeBuffer('aosrig-splat no head', new Float32Array(4), GPUBufferUsage.STORAGE);
    const chunks: {
      group: GPUBindGroup;
      uniform: GPUBuffer;
      params: Float32Array;
      count: number;
    }[] = [];
    let disposed = false;
    let readsCamera = false;
    return {
      device,
      headVerts,
      maxChunk,
      get readsCamera() {
        return readsCamera;
      },
      add(records, sh, shCount, count, at) {
        if (count > maxChunk)
          throw new Error(`aosrig-splat: a chunk of ${String(count)} is over this device's limit`);
        const source = makeBuffer('aosrig-splat rest', records, GPUBufferUsage.STORAGE);
        const harmonics = makeBuffer('aosrig-splat SH', sh, GPUBufferUsage.STORAGE);
        const params = new Float32Array(PARAMS_FLOATS),
          ints = new Uint32Array(params.buffer);
        ints.set([count, offset + at, shCount, bandAt]);
        // the lip shade: the chunk's first row among the character's, the bands' rows, the tables' places
        ints.set(
          [
            at,
            shade.nSeam,
            shade.contactStart,
            shade.nContact,
            shade.seamAt,
            shade.lipsAt,
            shade.nLip0,
            shade.nLip1,
            shade.contactAt,
            shade.candAt,
            shade.candPerRow,
            shade.cageAt,
          ],
          20,
        );
        params[32] = shade.s0Min;
        const uniform = makeBuffer('aosrig-splat params', params, GPUBufferUsage.UNIFORM);
        const group = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            source,
            headVerts,
            harmonics,
            boneBuffer,
            uniform,
            aux,
            mouthBuffer,
            surfaceBuffer,
          ].map((buffer, binding) => ({ binding, resource: { buffer } })),
        });
        chunks.push({ group, uniform, params, count });
        readsCamera ||= count > 0 && Math.floor(shCount / 3) > 0;
      },
      setFrame(frame) {
        surfaceData.fill(0);
        if (frame.surface) surfaceData.set(frame.surface);
        device.queue.writeBuffer(surfaceBuffer, 0, surfaceData);
        if (frame.mouthData) mouthData.set(frame.mouthData);
        device.queue.writeBuffer(mouthBuffer, 0, mouthData);
        if (disposed) return;
        device.queue.writeBuffer(
          boneBuffer,
          0,
          frame.bones.buffer,
          frame.bones.byteOffset,
          Math.min(frame.bones.byteLength, boneCount * 64),
        );
        for (const chunk of chunks) {
          chunk.params[4] = frame.camera.x;
          chunk.params[5] = frame.camera.y;
          chunk.params[6] = frame.camera.z;
          chunk.params.set(frame.weights.subarray(0, 4), 8);
          chunk.params.set(frame.axes.subarray(0, 8), 12);
          chunk.params[15] = frame.hidden ? 1 : 0;
          chunk.params[19] = frame.bandCap ? 1 : 0;
          chunk.params[33] = frame.open?.[0] ?? 0;
          chunk.params[34] = frame.open?.[1] ?? 0;
          chunk.params[35] = frame.mouthMotionAt ?? 0;
          device.queue.writeBuffer(chunk.uniform, 0, chunk.params as Float32Array<ArrayBuffer>);
        }
      },
      dispatch(encodeMouth) {
        if (disposed) return;
        const encoder = device.createCommandEncoder({ label: 'aosrig-splat frame' });
        backend?.encode(encoder);
        // The label is what the align lab's compute timer reads the skin pass by.
        const pass = encoder.beginComputePass({ label: 'aosrig-splat skin' });
        pass.setPipeline(pipeline);
        pass.setBindGroup(1, outputs);
        for (const chunk of chunks) {
          pass.setBindGroup(0, chunk.group);
          pass.dispatchWorkgroups(Math.ceil(chunk.count / 64));
        }
        encodeMouth?.(pass);
        pass.end();
        device.queue.submit([encoder.finish()]);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        for (const buffer of owned) buffer.destroy();
        owned.length = 0;
        chunks.length = 0;
      },
    };
  } catch (error) {
    for (const buffer of owned) buffer.destroy();
    throw error;
  }
}
