import { StorageInstancedBufferAttribute } from 'three/webgpu';
import { expect, it, vi } from 'vitest';
import type { GnmNode } from '../rig/gnm/gnmNode.js';
import type { SplatSink } from '../splatSink.js';
import type { BoundChunk, ChunkedBoundInputs } from './boundSplatNode.js';
import type { PreparedUvAttachment } from './uvAttachment.js';
import { createTslDeform } from './tslDeform.js';

const doubles = vi.hoisted(() => ({
  head: { name: 'head' },
  deform: { name: 'deform' },
  uv: [{ name: 'uv0' }, { name: 'uv1' }],
  dispose: vi.fn(),
  releaseCopies: vi.fn(),
  bind: vi.fn<(target: unknown, chunk: BoundChunk) => undefined>(() => undefined),
  release: vi.fn(),
}));
vi.mock('./boundSplatNode.js', () => ({
  createBoundSplatNode: vi.fn(),
  sharedBoundProgram: () => ({
    compute: doubles.deform,
    compiled: Promise.resolve(),
    bind: doubles.bind,
    release: doubles.release,
  }),
}));
vi.mock('./uvAttachmentNode.js', () => ({
  createUvAttachmentGpu: (o: { chunks: readonly BoundChunk[] }) => ({
    chunks: o.chunks.map((c) => ({ ...c, uvAt: 123 })),
    passes: doubles.uv,
    dispose: doubles.dispose,
    releaseCopies: doubles.releaseCopies,
  }),
}));

it('installs UV normals between head and splats atomically, and clearing restores the original chunks', async () => {
  let finish!: () => void;
  const compiling = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const compute = vi.fn<(node: unknown) => undefined>(() => undefined),
    compileComputeAsync = vi.fn(() => compiling);
  const attr = new StorageInstancedBufferAttribute(new Float32Array(4), 4);
  const chunks = [0, 1].map((at) => ({ at, count: 1, shadeAt: 0, attributes: [attr, attr, attr] }));
  const deform = createTslDeform({
    chunked: { chunks, count: 2, shCount: 0, shAt: 0 } as unknown as ChunkedBoundInputs,
    offset: 0,
    joints: 1,
    bandAt: 0,
    head: {
      compute: doubles.head,
      outputAttribute: attr,
      attributes: [],
      capacity: 1,
      update() {},
    } as unknown as GnmNode,
    sink: {
      nodes: Object.fromEntries(
        ['center', 'covarianceA', 'covarianceB', 'color'].map((k) => [k, { value: attr }]),
      ),
      storageCapacity: 2,
    } as unknown as SplatSink,
    renderer: { compute, compileComputeAsync },
    webgl: false,
  });
  const device = {} as GPUDevice,
    acquire = () => ({}) as GPUBuffer,
    rest = new Float32Array(3);
  const loading = deform.setUvAttachment!({} as PreparedUvAttachment, rest, device, acquire);
  await expect(
    deform.setUvAttachment!({} as PreparedUvAttachment, rest, device, acquire),
  ).rejects.toThrow(/another attachment/);
  deform.dispatch();
  expect(compute.mock.calls[0][0]).toEqual([doubles.head, doubles.deform]);
  expect(doubles.bind.mock.calls.at(-1)![1]).toBe(chunks[1]);
  finish();
  await loading;
  compute.mockClear();
  deform.dispatch();
  expect(compute.mock.calls.map((c) => c[0])).toEqual([
    [doubles.head, doubles.uv[0], doubles.deform],
    [doubles.uv[1], doubles.deform],
  ]);
  expect(doubles.bind.mock.calls.at(-1)![1].uvAt).toBe(123);
  await deform.setUvAttachment!(null, rest, device, acquire);
  compute.mockClear();
  deform.dispatch();
  expect(compute.mock.calls.map((c) => c[0])).toEqual([
    [doubles.head, doubles.deform],
    doubles.deform,
  ]);
  expect(doubles.bind.mock.calls.at(-1)![1]).toBe(chunks[1]);
  expect(doubles.dispose).toHaveBeenCalledOnce();
  deform.dispose();
});
