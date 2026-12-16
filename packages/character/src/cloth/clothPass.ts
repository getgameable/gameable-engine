/**
 * Cloth points on the card: the cloth runtime's placement (Fight Lab's clothGaussians.ts: each point anchored to a
 * cloth triangle by its GGAN record, the frame rebuilt from the cloth each frame) as two compute passes writing the
 * character's own sink rows (`cloth_points.wgsl`). The runtime hands the garment's current vertices in; the pass
 * writes the centres and covariances of the points after the character's rows; the deformation wrote those rows'
 * colour and harmonics from the package's rows a moment before.
 *
 * WebGPU only (a raw device, the sink's buffers), on either deformation path.
 */
import { Matrix4 } from 'three/webgpu';

import { clothPointsWgsl } from '../generated/cloth_points.wgsl.js';
import type { RegisteredGaussians } from './vendor/gaussians/gaussianLayer';
import { quatColumns } from './vendor/gaussians/gaussianLayer';

/** The sink rows the pass writes, as `@gameable/splat` keeps them. */
export interface ClothSinkBuffers {
  readonly center: GPUBuffer;
  readonly covarianceA: GPUBuffer;
  readonly covarianceB: GPUBuffer;
}

/** One piece's pass. */
export interface ClothPass {
  /** The points it places. */
  readonly points: number;
  /** The garment's triangles. */
  readonly triangles: number;
  /**
   * Place the points on the cloth at these vertex positions (3 per vertex, the rig frame): the frames pass, then
   * the points pass, one submit. `place` carries the rig frame into the sink's where the sink is shared; `rest`
   * on the first call records each triangle's rest size and area (the placement's 10 % and 30 % rules read them).
   *
   * @param positions The garment's vertices.
   * @param rest True once, at the dressed rest.
   * @param place The rig-to-sink transform, or null.
   */
  update(positions: Float32Array, rest: boolean, place: Matrix4 | null): void;
  dispose(): void;
}

const ANCHOR_FLOATS = 20;
const FRAME_FLOATS = 28;
const WORKGROUP = 64;
const PARAM_WORDS = 20;

/**
 * The pass for one piece: its anchors packed once, the triangles once, the frames buffer, the vertex buffer the
 * runtime fills each frame.
 *
 * @param device The WebGPU device.
 * @param piece The piece: its points and the garment's triangles and vertex count.
 * @param piece.anchors The refit points (GGAN0001).
 * @param piece.indices The garment's triangles, 3 vertex indices each.
 * @param piece.vertexCount The garment's vertices.
 * @param sink The sink's rows.
 * @param offset The first sink row of this piece's points.
 * @returns The pass.
 */
export function createClothPass(
  device: GPUDevice,
  piece: { anchors: RegisteredGaussians; indices: Uint32Array; vertexCount: number },
  sink: ClothSinkBuffers,
  offset: number,
): ClothPass {
  const { anchors, indices, vertexCount } = piece;
  const points = anchors.count;
  const triangles = indices.length / 3;
  // the anchors: (tri as bits, bary) (mu, 0) (the three local axis columns: rotation times sigma)
  const packed = new Float32Array(points * ANCHOR_FLOATS);
  const bits = new Uint32Array(packed.buffer);
  const cols = new Float32Array(9);
  for (let g = 0; g < points; g++) {
    const o = g * ANCHOR_FLOATS;
    bits[o] = anchors.tri[g] ?? 0;
    packed[o + 1] = anchors.bary[g * 3] ?? 0;
    packed[o + 2] = anchors.bary[g * 3 + 1] ?? 0;
    packed[o + 3] = anchors.bary[g * 3 + 2] ?? 0;
    packed[o + 4] = anchors.mu[g * 3] ?? 0;
    packed[o + 5] = anchors.mu[g * 3 + 1] ?? 0;
    packed[o + 6] = anchors.mu[g * 3 + 2] ?? 0;
    quatColumns(
      anchors.rot[g * 4] ?? 1,
      anchors.rot[g * 4 + 1] ?? 0,
      anchors.rot[g * 4 + 2] ?? 0,
      anchors.rot[g * 4 + 3] ?? 0,
      cols,
    );
    for (let c = 0; c < 3; c++) {
      const s = Math.exp(anchors.logScale[g * 3 + c] ?? 0);
      for (let k = 0; k < 3; k++) packed[o + 8 + c * 4 + k] = (cols[c * 3 + k] ?? 0) * s;
    }
  }
  const buffers: GPUBuffer[] = [];
  const dispose = (): void => {
    for (const buffer of buffers) buffer.destroy();
    buffers.length = 0;
  };
  const make = (label: string, size: number, usage: number): GPUBuffer => {
    const buffer = device.createBuffer({
      label,
      size: Math.max(16, Math.ceil(size / 16) * 16),
      usage,
    });
    buffers.push(buffer);
    return buffer;
  };
  try {
    const anchorBuffer = make(
      'cloth anchors',
      packed.byteLength,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    device.queue.writeBuffer(anchorBuffer, 0, packed);
    const triBuffer = make(
      'cloth triangles',
      indices.byteLength,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    device.queue.writeBuffer(triBuffer, 0, indices);
    const vertBuffer = make(
      'cloth vertices',
      vertexCount * 16,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    const frameBuffer = make(
      'cloth frames',
      triangles * FRAME_FLOATS * 4,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    const paramBuffer = make(
      'cloth params',
      PARAM_WORDS * 4,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    );
    const module = device.createShaderModule({ label: 'cloth points', code: clothPointsWgsl });
    const layout = device.createBindGroupLayout({
      label: 'cloth points',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const framesPipeline = device.createComputePipeline({
      label: 'cloth frames',
      layout: pipelineLayout,
      compute: { module, entryPoint: 'frames_pass' },
    });
    const pointsPipeline = device.createComputePipeline({
      label: 'cloth points',
      layout: pipelineLayout,
      compute: { module, entryPoint: 'points_pass' },
    });
    const bindGroup = device.createBindGroup({
      label: 'cloth points',
      layout,
      entries: [
        { binding: 0, resource: { buffer: paramBuffer } },
        { binding: 1, resource: { buffer: anchorBuffer } },
        { binding: 2, resource: { buffer: vertBuffer } },
        { binding: 3, resource: { buffer: triBuffer } },
        { binding: 4, resource: { buffer: frameBuffer } },
        { binding: 5, resource: { buffer: sink.center } },
        { binding: 6, resource: { buffer: sink.covarianceA } },
        { binding: 7, resource: { buffer: sink.covarianceB } },
      ],
    });
    const verts = new Float32Array(vertexCount * 4);
    const params = new Uint32Array(PARAM_WORDS);
    const sinkFromRig = new Float32Array(params.buffer, 16);
    const identity = new Matrix4().elements;
    return {
      points,
      triangles,
      update(positions, rest, place) {
        if (buffers.length === 0) return;
        for (let v = 0; v < vertexCount; v++) {
          verts[v * 4] = positions[v * 3] ?? 0;
          verts[v * 4 + 1] = positions[v * 3 + 1] ?? 0;
          verts[v * 4 + 2] = positions[v * 3 + 2] ?? 0;
        }
        device.queue.writeBuffer(vertBuffer, 0, verts);
        params[0] = points;
        params[1] = triangles;
        params[2] = offset;
        params[3] = rest ? 1 : 0;
        sinkFromRig.set(place?.elements ?? identity);
        device.queue.writeBuffer(paramBuffer, 0, params);
        const encoder = device.createCommandEncoder({ label: 'cloth points' });
        const pass = encoder.beginComputePass({ label: 'cloth points' });
        pass.setBindGroup(0, bindGroup);
        pass.setPipeline(framesPipeline);
        pass.dispatchWorkgroups(Math.ceil(triangles / WORKGROUP));
        pass.setPipeline(pointsPipeline);
        pass.dispatchWorkgroups(Math.ceil(points / WORKGROUP));
        pass.end();
        device.queue.submit([encoder.finish()]);
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
