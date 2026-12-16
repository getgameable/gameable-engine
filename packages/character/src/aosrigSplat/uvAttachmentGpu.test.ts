/**
 * The UV attachment's card tables (uvAttachmentNode.ts createUvAttachmentGpu): the cage's adjacency, its bind table and
 * each chunk's table the same to the bit as the per-vertex packing they replace, in one go and in slices,
 * and a sliced packing let go between its pieces leaves nothing behind.
 */
import { describe, expect, it, vi } from 'vitest';
import { StorageInstancedBufferAttribute } from 'three/webgpu';
import type { BoundChunk } from './boundSplatNode.js';
import type { PreparedUvAttachment } from './uvAttachment.js';
import { createUvAttachmentGpu, createUvAttachmentGpuSliced } from './uvAttachmentNode.js';

vi.mock('three/tsl', () => import('./tslCpu.test-support.js'));

/** A made-up cage and binding over three chunks, the middle one uncovered in part and one not covered at all. */
function fixture() {
  let seed = 7;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const vertices = 40,
    faces = 70,
    headVertices = 12;
  const triangles = Uint32Array.from({ length: faces * 3 }, () => Math.floor(rand() * vertices));
  const rest = Float32Array.from({ length: vertices * 3 }, () => rand() * 2 - 1);
  const ids = Uint32Array.from({ length: 25 }, () => Math.floor(rand() * headVertices));
  const count = 30;
  // rows 0-9 covered, 10-14 not, 15-19 covered, 20-29 not at all (the third chunk)
  const map = new Uint32Array(count);
  let n = 0;
  for (let i = 0; i < count; i++) if (i < 10 || (i >= 15 && i < 20)) map[i] = ++n;
  const prepared = {
    binding: {
      antialiased: false,
      count,
      vertices,
      outward: -1,
      rows: [],
      rest,
      triangles,
      first: 5,
      ids,
    },
    normals: Float32Array.from({ length: vertices * 3 }, () => rand() * 2 - 1),
    triangles: Float32Array.from({ length: faces * 16 }, () => rand()),
    rows: Float32Array.from({ length: n * 12 }, () => rand()),
    map,
  } as unknown as PreparedUvAttachment;
  const chunks = [0, 10, 20].map(
    (at) => ({ at, count: 10, attributes: [{}, {}, { count: 20 }] }) as unknown as BoundChunk,
  );
  const head = new StorageInstancedBufferAttribute(new Float32Array(headVertices * 4), 4);
  const headRest = Float32Array.from({ length: headVertices * 3 }, () => rand());
  return { prepared, chunks, head, headRest };
}

/** The tables as the per-vertex packing made them. */
function before(f: ReturnType<typeof fixture>): Uint32Array[] {
  const p = f.prepared,
    b = p.binding;
  const neighbours: number[][] = Array.from({ length: b.vertices }, () => []);
  for (let t = 0; t < b.triangles.length; t += 3)
    for (let k = 0; k < 3; k++)
      neighbours[b.triangles[t + k]].push(
        b.triangles[t + ((k + 1) % 3)],
        b.triangles[t + ((k + 2) % 3)],
      );
  const adjacency = new Uint32Array(b.vertices * 2 + b.triangles.length * 2);
  let cursor = b.vertices * 2;
  neighbours.forEach((list, i) => {
    adjacency[i * 2] = cursor;
    adjacency[i * 2 + 1] = list.length / 2;
    adjacency.set(list, cursor);
    cursor += list.length;
  });
  const bind = new Float32Array(b.vertices * 8);
  for (let v = 0; v < b.vertices; v++) {
    bind.set(b.rest.subarray(v * 3, v * 3 + 3), v * 8);
    const k = v - b.first;
    if (k >= 0 && k < b.ids.length) {
      bind[v * 8 + 3] = b.ids[k] + 1;
      bind.set(f.headRest.subarray(b.ids[k] * 3, b.ids[k] * 3 + 3), v * 8 + 4);
    }
  }
  const out = [new Uint32Array(bind.buffer), adjacency];
  for (const chunk of f.chunks) {
    const uvAt = 20,
      restAt = uvAt + 8,
      posedAt = restAt + b.vertices * 8,
      triAt = posedAt + b.vertices * 8,
      mapAt = triAt + p.triangles.length,
      rowsAt = mapAt + chunk.count;
    let covered = 0;
    for (let i = 0; i < chunk.count; i++) if (p.map[chunk.at + i]) covered++;
    if (!covered) continue;
    const words = new Uint32Array(rowsAt + covered * 12),
      w = new Float32Array(words.buffer);
    words.set([restAt, posedAt, triAt, mapAt, rowsAt], uvAt);
    w[uvAt + 5] = b.outward;
    for (let v = 0; v < b.vertices; v++) {
      w.set(b.rest.subarray(v * 3, v * 3 + 3), restAt + v * 8);
      w.set(p.normals.subarray(v * 3, v * 3 + 3), restAt + v * 8 + 4);
    }
    w.set(p.triangles, triAt);
    let n = 0,
      first = 0;
    for (let i = 0; i < chunk.count; i++) {
      const index = p.map[chunk.at + i];
      if (!index) continue;
      if (!first) first = index;
      words[mapAt + i] = ++n;
    }
    w.set(p.rows.subarray((first - 1) * 12, (first - 1 + n) * 12), rowsAt);
    out.push(words);
  }
  return out;
}

const device = {
  createCommandEncoder: () => ({
    copyBufferToBuffer() {},
    finish: () => ({}),
  }),
  queue: { submit() {} },
} as unknown as GPUDevice;

/** Every table it made, as words, in the order it made them. */
const tables = (gpu: { releaseCopies(release: (a: object) => void): void }): Uint32Array[] => {
  const out: Uint32Array[] = [];
  gpu.releaseCopies((a) => {
    const array = (a as StorageInstancedBufferAttribute).array as Float32Array | Uint32Array;
    out.push(new Uint32Array(array.buffer, array.byteOffset, array.length));
  });
  return out;
};

describe('the UV attachment card tables', () => {
  it('are the per-vertex packing’s to the bit, in one go and in slices', async () => {
    const f = fixture();
    const want = before(f);
    const straight = createUvAttachmentGpu({
      ...f,
      device,
      acquireBuffer: () => ({}) as GPUBuffer,
    });
    let pauses = 0;
    const sliced = await createUvAttachmentGpuSliced(
      { ...f, device, acquireBuffer: () => ({}) as GPUBuffer },
      () => {
        pauses += 1;
        return Promise.resolve();
      },
    );
    expect(want).toHaveLength(4); // the bind table, the adjacency, and the two covered chunks' tables
    for (const got of [tables(straight), tables(sliced)]) {
      expect(got).toHaveLength(want.length);
      got.forEach((words, i) => {
        expect([...words]).toEqual([...want[i]]);
      });
    }
    expect(sliced.passes.map((pass) => pass !== null)).toEqual([true, true, false]);
    expect(pauses).toBeGreaterThanOrEqual(3); // after the cage's tables, and between the chunks
  });

  it('packs the same DEC1 rows and physical cage in slices as in one pass', async () => {
    const inputs = {
      ...fixture(),
      decoderRows: Uint32Array.of(0, 12, 16),
      device,
      acquireBuffer: () => ({}) as GPUBuffer,
    };
    const straight = createUvAttachmentGpu(inputs);
    const sliced = await createUvAttachmentGpuSliced(inputs, () => Promise.resolve());
    expect(tables(sliced)).toEqual(tables(straight));
    expect(sliced.decoder).toEqual({ rows: 3, uncovered: 1 });
    straight.dispose();
    sliced.dispose();
  });

  it('let go between its pieces, it lets go of every table it had made', async () => {
    const f = fixture();
    const released: object[] = [];
    let pauses = 0;
    await expect(
      createUvAttachmentGpuSliced(
        {
          ...f,
          device,
          acquireBuffer: () => ({}) as GPUBuffer,
          releaseBuffer: (a) => released.push(a),
        },
        () => (++pauses === 3 ? Promise.reject(new Error('let go')) : Promise.resolve()),
      ),
    ).rejects.toThrow('let go');
    // the bind table, the adjacency and the first chunk's table were made by then: all three let go
    expect(released).toHaveLength(3);
  });
});
