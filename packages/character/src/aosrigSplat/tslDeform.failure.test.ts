import { StorageInstancedBufferAttribute } from 'three/webgpu';
import { beforeEach, expect, it, vi } from 'vitest';
import type { GnmNode } from '../rig/gnm/gnmNode.js';
import type { SplatSink } from '../splatSink.js';
import type { BoundChunk, ChunkedBoundInputs } from './boundSplatNode.js';
import type { PreparedUvAttachment } from './uvAttachment.js';
import { createTslDeform } from './tslDeform.js';

// What setUvAttachment makes on its way: the counting passes (a node and a one-number result each), the repack passes
// and the compact records they write. Each records whether it was let go.
const made = vi.hoisted(() => ({
  classifies: [] as {
    node: { dispose: () => void; gone: boolean };
    result: { dispose: () => void; gone: boolean };
  }[],
  repacks: [] as {
    node: { dispose: () => void; gone: boolean };
    attributes: { dispose: () => void; gone: boolean }[];
  }[],
  uvDispose: { count: 0 },
}));
const thing = () => {
  const t = { gone: false, dispose: () => (t.gone = true) };
  return t;
};
vi.mock('./boundSplatNode.js', () => ({
  createBoundSplatNode: vi.fn(),
  sharedBoundProgram: () => ({
    compute: { name: 'deform' },
    compiled: Promise.resolve(),
    bind: () => undefined,
    release: () => undefined,
  }),
  classifyBoundChunk: () => {
    const c = { node: thing(), result: thing() };
    made.classifies.push(c);
    return c;
  },
  compactBoundChunk: () => {
    const r = { node: thing(), attributes: [thing(), thing()] };
    made.repacks.push(r);
    return r;
  },
}));
vi.mock('./uvAttachmentNode.js', () => ({
  createUvAttachmentGpu: (o: { chunks: readonly BoundChunk[] }) => ({
    chunks: o.chunks.map((c) => ({ ...c, uvAt: 1 })),
    passes: [{ name: 'uv' }],
    dispose: () => made.uvDispose.count++,
    releaseCopies: () => undefined,
  }),
}));

beforeEach(() => {
  made.classifies.length = 0;
  made.repacks.length = 0;
  made.uvDispose.count = 0;
});

function deformWith(renderer: object, released: object[]) {
  const attr = new StorageInstancedBufferAttribute(new Float32Array(4), 4);
  const chunks = [0, 1].map((at) => ({ at, count: 1, shadeAt: 0, attributes: [attr, attr, attr] }));
  return createTslDeform({
    chunked: { chunks, count: 2, shCount: 0, shAt: 0 } as unknown as ChunkedBoundInputs,
    offset: 0,
    joints: 1,
    bandAt: 0,
    head: {
      compute: { name: 'head' },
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
    renderer: renderer as never,
    webgl: false,
    releaseBuffer: (a: object) => {
      released.push(a);
    },
  });
}

const attach = (deform: ReturnType<typeof createTslDeform>) =>
  deform.setUvAttachment!(
    {} as PreparedUvAttachment,
    new Float32Array(3),
    {} as GPUDevice,
    () => ({}) as GPUBuffer,
  );

it('lets go the counting passes and their results when a readback is refused', async () => {
  const released: object[] = [];
  const deform = deformWith(
    {
      compute: () => undefined,
      compileComputeAsync: () => Promise.resolve(),
      getArrayBufferAsync: () => Promise.reject(new Error('device lost')),
    },
    released,
  );
  await expect(attach(deform)).rejects.toThrow(/device lost/);
  expect(made.classifies).toHaveLength(2);
  for (const c of made.classifies) {
    expect(c.node.gone).toBe(true);
    expect(c.result.gone).toBe(true);
    expect(released).toContain(c.result);
  }
  expect(made.uvDispose.count).toBe(1);
  deform.dispose();
});

it("lets go the compact records made when the UV passes' compile is refused", async () => {
  const released: object[] = [];
  const deform = deformWith(
    {
      compute: () => undefined,
      // the UV passes' compile fails; every other compile (ahead, warned) succeeds
      compileComputeAsync: (nodes: { name?: string }[]) =>
        nodes.some((n) => n.name === 'uv')
          ? Promise.reject(new Error('uv shader'))
          : Promise.resolve(),
      // no uncovered row on a legacy path: every chunk is repacked compact
      getArrayBufferAsync: () => Promise.resolve(new Uint32Array([0]).buffer),
    },
    released,
  );
  await expect(attach(deform)).rejects.toThrow(/uv shader/);
  expect(made.repacks).toHaveLength(2);
  for (const r of made.repacks) {
    expect(r.node.gone).toBe(true);
    for (const a of r.attributes) {
      expect(a.gone).toBe(true);
      expect(released).toContain(a);
    }
  }
  expect(made.uvDispose.count).toBe(1);
  // nothing was installed: a next attachment can still be made
  deform.dispose();
});

it('keeps the compact records it installed', async () => {
  const released: object[] = [];
  const deform = deformWith(
    {
      compute: () => undefined,
      compileComputeAsync: () => Promise.resolve(),
      getArrayBufferAsync: () => Promise.resolve(new Uint32Array([0]).buffer),
    },
    released,
  );
  await attach(deform);
  for (const r of made.repacks) for (const a of r.attributes) expect(a.gone).toBe(false);
  expect(made.uvDispose.count).toBe(0);
  deform.dispose();
  for (const r of made.repacks) for (const a of r.attributes) expect(a.gone).toBe(true);
});

it('counts nothing on a character disposed while the counting passes compile', async () => {
  const released: object[] = [];
  let compiled: () => void = () => undefined;
  const compiling = new Promise<void>((resolve) => {
    compiled = resolve;
  });
  const compute = vi.fn(() => undefined);
  const deform = deformWith(
    {
      compute,
      // the counting passes' compile waits; every other compile is done
      compileComputeAsync: (nodes: object[]) =>
        nodes.some((n) => made.classifies.some((c) => c.node === n)) ? compiling : undefined,
      getArrayBufferAsync: () => Promise.resolve(new Uint32Array([0]).buffer),
    },
    released,
  );
  const attaching = attach(deform);
  await vi.waitFor(() => {
    expect(made.classifies).toHaveLength(2);
  });
  deform.dispose();
  compiled();
  await attaching;
  // its records' buffers are released: no pass that reads them is run
  expect(compute).not.toHaveBeenCalled();
  for (const c of made.classifies) {
    expect(c.node.gone).toBe(true);
    expect(released).toContain(c.result);
  }
  expect(made.repacks).toHaveLength(0);
  expect(made.uvDispose.count).toBe(1);
});
