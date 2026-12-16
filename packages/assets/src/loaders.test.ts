// A loaded model's reader lets the file's bytes go (`releaseGltfBytes`): the registry keeps every
// loaded model for good, and three's reader kept the whole binary part of each `.glb` with it
// (four machines' models, 52 MB on a phone page).
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';

import { releaseGltfBytes } from './loaders.js';

/**
 * A one-triangle `.glb`: the JSON chunk, then the binary chunk with its three positions.
 *
 * @returns The file.
 */
function triangleGlb(): ArrayBuffer {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: positions.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
  });
  const text = new TextEncoder().encode(json);
  const jsonLength = Math.ceil(text.length / 4) * 4;
  const binLength = positions.byteLength;
  const total = 12 + 8 + jsonLength + 8 + binLength;
  const out = new ArrayBuffer(total);
  const view = new DataView(out);
  const bytes = new Uint8Array(out);
  view.setUint32(0, 0x46546c67, true); // glTF
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true); // JSON
  bytes.fill(0x20, 20, 20 + jsonLength);
  bytes.set(text, 20);
  view.setUint32(20 + jsonLength, binLength, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true); // BIN
  bytes.set(new Uint8Array(positions.buffer), 28 + jsonLength);
  return out;
}

describe('releaseGltfBytes', () => {
  it("lets the reader drop the file's binary part and its read buffers; the model keeps its own", async () => {
    const gltf = await new GLTFLoader().parseAsync(triangleGlb(), '');
    const parser = gltf.parser as unknown as {
      extensions: Record<string, unknown>;
      cache: { get: (key: string) => unknown };
    };
    expect(parser.extensions.KHR_binary_glTF).toBeDefined();
    expect(parser.cache.get('buffer:0')).toBeDefined();

    expect(releaseGltfBytes(gltf)).toBe(gltf);
    expect(parser.extensions.KHR_binary_glTF).toBeUndefined();
    expect(parser.cache.get('buffer:0')).toBeUndefined();

    // what the model draws is its own copy, untouched
    const positions: number[] = [];
    gltf.scene.traverse((node) => {
      const mesh = node as {
        geometry?: { getAttribute: (n: string) => { array: ArrayLike<number> } };
      };
      if (mesh.geometry)
        positions.push(...Array.from(mesh.geometry.getAttribute('position').array));
    });
    expect(positions).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  });

  it('takes a model whose reader has neither', () => {
    const gltf = { parser: {} } as unknown as Parameters<typeof releaseGltfBytes>[0];
    expect(() => releaseGltfBytes(gltf)).not.toThrow();
  });
});
