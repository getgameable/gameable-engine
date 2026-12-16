import { describe, expect, it } from 'vitest';

import { meshBounds, readGlbMeshes } from './glb.js';

/**
 * A glb from a document and its binary chunk (the test's own writer).
 *
 * @param doc The JSON document.
 * @param bin The binary chunk.
 * @returns The file's bytes.
 */
function glb(doc: object, bin: Uint8Array): ArrayBuffer {
  let json = JSON.stringify(doc);
  while (json.length % 4 !== 0) json += ' ';
  const jsonBytes = new TextEncoder().encode(json);
  const padded = new Uint8Array(Math.ceil(bin.byteLength / 4) * 4);
  padded.set(bin);
  const total = 12 + 8 + jsonBytes.byteLength + 8 + padded.byteLength;
  const file = new ArrayBuffer(total);
  const view = new DataView(file);
  const bytes = new Uint8Array(file);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonBytes.byteLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(jsonBytes, 20);
  const at = 20 + jsonBytes.byteLength;
  view.setUint32(at, padded.byteLength, true);
  view.setUint32(at + 4, 0x004e4942, true);
  bytes.set(padded, at + 8);
  return file;
}

describe('readGlbMeshes', () => {
  it('reads float meshes in the file frame through their nodes and parents', async () => {
    // A triangle at the origin, under a child node scaled by 2 and raised 1 m, under a parent moved 1 m along x.
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const indices = new Uint16Array([0, 1, 2]);
    const bin = new Uint8Array(positions.byteLength + 8);
    bin.set(new Uint8Array(positions.buffer), 0);
    bin.set(new Uint8Array(indices.buffer), positions.byteLength);
    const file = glb(
      {
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [
          { name: 'parent', translation: [1, 0, 0], children: [1] },
          { name: 'tri', mesh: 0, translation: [0, 1, 0], scale: [2, 2, 2] },
        ],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
        accessors: [
          { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
          { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
        ],
        bufferViews: [
          { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
          { buffer: 0, byteOffset: positions.byteLength, byteLength: 6 },
        ],
        buffers: [{ byteLength: bin.byteLength }],
      },
      bin,
    );
    const meshes = await readGlbMeshes(file);
    expect(meshes).toHaveLength(1);
    expect(meshes[0]?.name).toBe('tri');
    expect(Array.from(meshes[0]?.positions ?? [])).toEqual([1, 1, 0, 3, 1, 0, 1, 1, 2]);
    expect(Array.from(meshes[0]?.indices ?? [])).toEqual([0, 1, 2]);
    expect(meshBounds(meshes)).toEqual({ min: [1, 1, 0], max: [3, 1, 2] });
  });

  it('reads quantized positions (integers scaled by the node) and a rotated node', async () => {
    // Positions as uint16 in a 4-byte-aligned stride of 8, the node scaling them to metres and turning 90 degrees about y.
    const q = new Uint16Array([0, 0, 0, 0, 100, 0, 0, 0, 0, 0, 100, 0]);
    const idx = new Uint32Array([0, 1, 2]);
    const bin = new Uint8Array(q.byteLength + idx.byteLength);
    bin.set(new Uint8Array(q.buffer), 0);
    bin.set(new Uint8Array(idx.buffer), q.byteLength);
    const s = Math.SQRT1_2;
    const file = glb(
      {
        asset: { version: '2.0' },
        nodes: [{ mesh: 0, scale: [0.01, 0.01, 0.01], rotation: [0, s, 0, s] }],
        meshes: [{ name: 'quant', primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
        accessors: [
          { bufferView: 0, componentType: 5123, count: 3, type: 'VEC3' },
          { bufferView: 1, componentType: 5125, count: 3, type: 'SCALAR' },
        ],
        bufferViews: [
          { buffer: 0, byteOffset: 0, byteLength: q.byteLength, byteStride: 8 },
          { buffer: 0, byteOffset: q.byteLength, byteLength: idx.byteLength },
        ],
        buffers: [{ byteLength: bin.byteLength }],
      },
      bin,
    );
    const meshes = await readGlbMeshes(file);
    expect(meshes[0]?.name).toBe('quant');
    const p = Array.from(meshes[0]?.positions ?? []).map((v) => Math.round(v * 1000) / 1000 + 0);
    // (1, 0, 0) turned 90 degrees about y lands on (0, 0, -1); (0, 0, 1) on (1, 0, 0)
    expect(p).toEqual([0, 0, 0, 0, 0, -1, 1, 0, 0]);
  });

  it('refuses a meshopt file without a decoder, and decodes with one', async () => {
    const bin = new Uint8Array(16);
    const doc = {
      asset: { version: '2.0' },
      extensionsRequired: ['EXT_meshopt_compression'],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 1, type: 'VEC3' }],
      bufferViews: [
        {
          buffer: 1,
          byteLength: 12,
          byteStride: 12,
          extensions: {
            EXT_meshopt_compression: {
              buffer: 0,
              byteOffset: 0,
              byteLength: 16,
              byteStride: 12,
              count: 1,
              mode: 'ATTRIBUTES',
            },
          },
        },
      ],
      buffers: [{ byteLength: 16 }, { byteLength: 12 }],
    };
    await expect(readGlbMeshes(glb(doc, bin))).rejects.toThrow('no decoder');
    const seen: string[] = [];
    const meshes = await readGlbMeshes(glb(doc, bin), {
      ready: Promise.resolve(),
      decodeGltfBuffer(target, count, stride, source, mode) {
        seen.push(`${String(count)}x${String(stride)} ${mode} from ${String(source.byteLength)}`);
        new Float32Array(target.buffer, target.byteOffset, 3).set([4, 5, 6]);
      },
    });
    expect(seen).toEqual(['1x12 ATTRIBUTES from 16']);
    expect(Array.from(meshes[0]?.positions ?? [])).toEqual([4, 5, 6]);
    expect(Array.from(meshes[0]?.indices ?? [])).toEqual([0]);
  });
});
