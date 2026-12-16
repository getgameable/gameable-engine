import { Matrix4 } from 'three/webgpu';
import { expect, it, vi } from 'vitest';

import { createClothPass } from './clothPass.js';

it('sends rig-space vertices and a separate rig-to-sink transform to the cloth passes', () => {
  const writes = new Map<string, ArrayBuffer>();
  const entries: string[] = [];
  const compute = { setBindGroup() {}, setPipeline() {}, dispatchWorkgroups() {}, end() {} };
  const device = {
    createBuffer({ label, size }: GPUBufferDescriptor) {
      return { label, size, destroy() {} };
    },
    queue: {
      writeBuffer(buffer: GPUBuffer, offset: number, data: Uint32Array | Float32Array) {
        expect(offset + data.byteLength).toBeLessThanOrEqual(buffer.size);
        writes.set(buffer.label, data.slice().buffer);
      },
      submit() {},
    },
    createShaderModule() {},
    createBindGroupLayout() {},
    createPipelineLayout() {},
    createComputePipeline({ compute: { entryPoint } }: GPUComputePipelineDescriptor) {
      if (entryPoint) entries.push(entryPoint);
    },
    createBindGroup() {},
    createCommandEncoder: () => ({ beginComputePass: () => compute, finish() {} }),
  } as unknown as GPUDevice;

  vi.stubGlobal('GPUBufferUsage', { STORAGE: 128, COPY_DST: 8, UNIFORM: 64 });
  vi.stubGlobal('GPUShaderStage', { COMPUTE: 4 });
  try {
    const output = {} as GPUBuffer;
    const pass = createClothPass(
      device,
      {
        anchors: {
          count: 1,
          tri: new Uint32Array([0]),
          bary: new Float32Array([1, 0, 0]),
          mu: new Float32Array(3),
          rot: new Float32Array([1, 0, 0, 0]),
          logScale: new Float32Array(3),
          opacity: new Float32Array([1]),
          colour: new Float32Array(3),
        },
        indices: new Uint32Array([0, 1, 2]),
        vertexCount: 3,
      },
      { center: output, covarianceA: output, covarianceB: output },
      7,
    );
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const place = new Matrix4().makeScale(2, 3, 4).setPosition(4, 5, 6);
    const params = (rest: number, matrix: Matrix4) => {
      const upload = writes.get('cloth params');
      expect(upload?.byteLength).toBe(80);
      expect(Array.from(new Uint32Array(upload ?? new ArrayBuffer(0)).slice(0, 4))).toEqual([
        1,
        1,
        7,
        rest,
      ]);
      expect(Array.from(new Float32Array(upload ?? new ArrayBuffer(0), 16))).toEqual(
        matrix.elements,
      );
    };

    pass.update(positions, true, null);
    params(1, new Matrix4());
    pass.update(positions, false, place);
    params(0, place);
    expect(new Float32Array(writes.get('cloth vertices') ?? new ArrayBuffer(0))).toEqual(
      new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0]),
    );
    pass.update(positions, false, null);
    params(0, new Matrix4());
    expect(entries).toEqual(['frames_pass', 'points_pass']);
    pass.dispose();
  } finally {
    vi.unstubAllGlobals();
  }
});
